// 아이디 찾기 · 비밀번호 찾기 (휴대폰 본인인증) · 내 휴대폰 등록 — 세션 D 소유
// 한공구(han/backend/src/routes/social.js 관리자 비밀번호 찾기)를 본떴다.
//  - 본인인증: 포트원 V2 (열쇠: PORTONE_STORE_ID · PORTONE_IDV_CHANNEL_KEY · PORTONE_API_SECRET — keys.js)
//  - 열쇠가 없으면: 시험 모드(STEP_TEST_LOGIN=1 + 이 PC)에서만 모의 인증(등록된 휴대폰 번호를 직접 입력), 그 밖은 '준비 중'(503)
//  - 등록된 휴대폰 = 연결된 FC(agents.phone), 없으면 계정의 휴대폰(auth_users.phone — '내 정보'·계정 관리에서 등록)
// 제한 값(한공구와 같음): 요청 하나는 30분 유효 · 확인 시도 5번 넘으면 처음부터 · 같은 IP 15분에 30번
const crypto = require('crypto');
const keys = require('./keys');

const REQ_TTL_MS = 30 * 60e3;
const MAX_TRIES = 5;
const IP_WINDOW_MS = 15 * 60e3;
const IP_LIMIT = 30;

const digits = (v) => String(v || '').replace(/\D/g, '');
const maskPhone = (d) => (d.length >= 8 ? `${d.slice(0, 3)}-****-${d.slice(-4)}` : '등록 번호');
// 아이디는 앞 3글자만 보여 준다 (한공구 maskId 와 같은 규칙)
const maskId = (s) => { s = String(s || ''); return s.length <= 3 ? s[0] + '*'.repeat(Math.max(s.length - 1, 1)) : s.slice(0, 3) + '*'.repeat(s.length - 3); };

function makeIpLimit() {
  const buckets = new Map();
  return (name) => (req, res, next) => {
    const key = `${name}|${req.ip}`, now = Date.now();
    let b = buckets.get(key);
    if (!b || now - b.at > IP_WINDOW_MS) b = { at: now, n: 0 };
    b.n++; buckets.set(key, b);
    if (buckets.size > 20000) for (const [k, v] of buckets) if (now - v.at > IP_WINDOW_MS) buckets.delete(k);
    if (b.n > IP_LIMIT) return res.status(429).json({ error: '시도 횟수가 너무 많습니다. 15분 뒤에 다시 시도해 주세요' });
    next();
  };
}

// 포트원 서버에 본인인증 결과를 직접 물어본다 (화면이 보낸 값은 믿지 않음)
async function portoneResult(id) {
  const p = keys.portone();
  const r = await fetch(`https://api.portone.io/identity-verifications/${encodeURIComponent(id)}`, {
    headers: { Authorization: `PortOne ${p.secret}` }, signal: AbortSignal.timeout(20000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.status !== 'VERIFIED') throw Object.assign(new Error(`본인인증이 완료되지 않았습니다 (${j.status || j.message || r.status})`), { status: 400 });
  const c = j.verifiedCustomer || {};
  return { name: String(c.name || '').trim(), phone: digits(c.phoneNumber) };
}

module.exports = function recovery(ctx) {
  const { db, r, testOn, log, err, awrap, requireLogin, pw, ROLES, LOGIN_ROLES, LM } = ctx;
  // 대리점 설정 ③ (core/login-methods) — 휴대폰 인증은 유료라 대리점이 켰을 때만. 비용은 그 대리점이 냄
  const SMS_OFF = '이 대리점은 휴대폰 인증 찾기를 쓰지 않습니다. 카카오 · 네이버 · 구글로 로그인해 [내 정보]에서 새 비밀번호를 정하거나, 상위 관리자나 총무에게 임시 비밀번호를 받으세요';
  const ipLimit = makeIpLimit();
  const reqs = new Map(); // 인증 요청 id → { kind:'pw'|'id', userId?, name?, at, tries }
  const sweep = () => { const t = Date.now(); for (const [k, v] of reqs) if (t - v.at > REQ_TTL_MS) reqs.delete(k); };

  // 이 요청에서 쓸 본인인증 방식: portone | mock | off
  const mode = (req) => (keys.portoneLive() ? 'portone' : testOn(req) ? 'mock' : 'off');
  const offErr = () => err(503, '휴대폰 본인인증 준비 중입니다(포트원 연결 전). 상위 관리자나 총무에게 임시 비밀번호를 요청하세요');
  const startBody = (req, id, extra) => {
    const m = mode(req);
    const p = keys.portone();
    return { mode: m, identity_verification_id: id, ...(m === 'portone' ? { store_id: p.store, channel_key: p.channel } : {}), ...extra };
  };
  const USER_SQL = `SELECT u.*, a.name AS agent_name, a.phone AS agent_phone, a.status AS agent_status
    FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id`;
  const regPhone = (u) => digits(u.agent_phone || u.phone);
  const nameOf = (u) => String(u.agent_name || u.display_name || '').trim();
  const usable = (u) => u.active && LOGIN_ROLES.includes(u.role) && u.agent_status !== '해촉' && u.agent_status !== '퇴사';

  // 요청 꺼내기 + 시도 횟수
  function takeReq(id, kind) {
    sweep();
    const s = reqs.get(String(id || ''));
    if (!s || s.kind !== kind) throw err(400, '요청 시간이 지났습니다. 처음부터 다시 해 주세요');
    if (++s.tries > MAX_TRIES) { reqs.delete(String(id)); throw err(429, '시도 횟수를 넘었습니다. 처음부터 다시 해 주세요'); }
    return s;
  }
  // 인증한 휴대폰(과 이름) 얻기 — 포트원이면 포트원 결과, 모의면 화면에 입력한 번호
  async function verified(req, id, b) {
    const m = mode(req);
    if (m === 'off') throw offErr();
    if (m === 'portone') return portoneResult(id);
    return { name: null, phone: digits(b.phone), mock: true };
  }

  // ---------- 비밀번호 찾기: 아이디 → 본인인증 → 새 비밀번호 ----------
  r.post('/pw-reset/start', ipLimit('pwreset'), awrap((req) => {
    const login_id = String((req.body || {}).login_id || '').trim();
    if (!login_id) throw err(400, '아이디를 입력해 주세요');
    const u = db.prepare(`${USER_SQL} WHERE u.login_id = ?`).get(login_id);
    if (!u || !usable(u)) throw err(404, '사용 중인 아이디를 찾을 수 없습니다');
    if (!LM.allows(db, u.id, 'sms')) { log(u.login_id, u.id, false, 'pw_reset_sms_off', req.ip); throw err(403, SMS_OFF); }
    const ph = regPhone(u);
    if (ph.length < 10) throw err(409, '이 계정에 등록된 휴대폰 번호가 없습니다. 본사 관리자에게 임시 비밀번호를 요청하고, 로그인한 뒤 \'내 정보\'에서 휴대폰을 등록하세요');
    if (mode(req) === 'off') throw offErr();
    sweep();
    const id = `spw-${crypto.randomUUID()}`;
    reqs.set(id, { kind: 'pw', userId: u.id, at: Date.now(), tries: 0 });
    return startBody(req, id, { phone_hint: maskPhone(ph) });
  }));

  r.post('/pw-reset/complete', ipLimit('pwreset'), awrap(async (req) => {
    const b = req.body || {};
    const s = takeReq(b.identity_verification_id, 'pw');
    const bad = pw.checkStrength(b.new_password);
    if (bad) throw err(400, bad);
    const u = db.prepare(`${USER_SQL} WHERE u.id = ?`).get(s.userId);
    if (!u || !usable(u)) throw err(404, '계정을 찾을 수 없습니다');
    const v = await verified(req, b.identity_verification_id, b);
    if (!v.phone || v.phone !== regPhone(u)) {
      log(u.login_id, u.id, false, v.mock ? 'pw_reset_mock_mismatch' : 'pw_reset_mismatch', req.ip);
      throw err(403, v.mock ? '등록된 휴대폰 번호와 다릅니다 (시험 서버 모의 인증)' : '본인인증한 휴대폰 번호가 이 계정에 등록된 번호와 다릅니다');
    }
    reqs.delete(String(b.identity_verification_id));
    db.prepare(`UPDATE auth_users SET password_hash = ?, must_change_pw = 0, failed_count = 0, locked_until = NULL,
      pw_changed_at = datetime('now','localtime'), updated_at = datetime('now','localtime') WHERE id = ?`).run(await pw.hash(b.new_password), u.id);
    db.prepare(`DELETE FROM auth_sessions WHERE user_id = ?`).run(u.id); // 다른 곳의 로그인은 모두 끊는다
    log(u.login_id, u.id, true, v.mock ? 'pw_reset_mock' : 'pw_reset_portone', req.ip);
    return { changed: true, login_id: u.login_id };
  }));

  // ---------- 아이디 찾기: 이름 + 본인인증 → 아이디 일부 가려 보여 주기 ----------
  r.post('/find-id/start', ipLimit('findid'), awrap((req) => {
    const name = String((req.body || {}).name || '').trim();
    if (!name) throw err(400, '이름을 입력해 주세요');
    if (!LM.anyAllows(db, 'sms')) throw err(403, '휴대폰 인증 찾기를 쓰는 대리점이 없습니다. 아이디는 상위 관리자나 총무에게 물어보세요');
    if (mode(req) === 'off') throw offErr();
    sweep();
    const id = `sid-${crypto.randomUUID()}`;
    reqs.set(id, { kind: 'id', name, at: Date.now(), tries: 0 });
    return startBody(req, id, {});
  }));

  r.post('/find-id/complete', ipLimit('findid'), awrap(async (req) => {
    const b = req.body || {};
    const s = takeReq(b.identity_verification_id, 'id');
    const v = await verified(req, b.identity_verification_id, b);
    if (!v.phone) throw err(400, '휴대폰 번호를 입력해 주세요');
    // 포트원이면 인증한 실명과 입력한 이름이 같아야 함
    if (v.name && v.name !== s.name) throw err(403, '본인인증한 이름과 입력한 이름이 다릅니다');
    const rows = db.prepare(USER_SQL).all().filter((u) => usable(u) && nameOf(u) === s.name && regPhone(u) === v.phone && LM.allows(db, u.id, 'sms'));
    if (!rows.length) {
      log(s.name, null, false, v.mock ? 'find_id_mock_none' : 'find_id_none', req.ip);
      throw err(404, '이름과 휴대폰 번호가 맞는 계정이 없습니다. 본사 관리자에게 문의하세요');
    }
    reqs.delete(String(b.identity_verification_id));
    for (const u of rows) log(u.login_id, u.id, true, v.mock ? 'find_id_mock' : 'find_id_portone', req.ip);
    return { ids: rows.map((u) => ({ login_id: maskId(u.login_id), role: u.role })) };
  }));

  // ---------- 내 휴대폰 (비밀번호 찾기용) ----------
  r.get('/my-phone', requireLogin, awrap((req) => {
    const u = db.prepare(`${USER_SQL} WHERE u.id = ?`).get(req.user.id);
    const a = digits(u.agent_phone), own = digits(u.phone);
    return {
      agent_phone: a ? maskPhone(a) : null, // FC 정보(조직·인사)의 휴대폰 — 이것이 먼저 쓰임
      phone: own ? maskPhone(own) : null,   // 계정에 직접 등록한 휴대폰
      used: a ? 'agent' : own ? 'account' : null,
      mode: mode(req),
    };
  }));

  // { password, phone } — 지금 비밀번호 확인 후 저장. phone 을 비우면 지움
  r.put('/my-phone', requireLogin, awrap(async (req) => {
    const b = req.body || {};
    const row = db.prepare(`SELECT password_hash FROM auth_users WHERE id = ?`).get(req.user.id);
    if (!(await pw.verify(String(b.password || ''), row.password_hash))) throw err(403, '지금 비밀번호가 맞지 않습니다');
    const ph = digits(b.phone);
    if (ph && !/^01\d{8,9}$/.test(ph)) throw err(400, '휴대폰 번호를 정확히 입력해 주세요 (예: 010-1234-5678)');
    db.prepare(`UPDATE auth_users SET phone = ?, updated_at = datetime('now','localtime') WHERE id = ?`).run(ph || null, req.user.id);
    log(req.user.login_id, req.user.id, true, ph ? 'phone_set' : 'phone_clear', req.ip);
    return { ok: true, phone: ph ? maskPhone(ph) : null };
  }));

  return { mode, digits, maskPhone };
};

module.exports.digits = digits;
module.exports.maskPhone = maskPhone;
module.exports.maskId = maskId;
module.exports.makeIpLimit = makeIpLimit;
