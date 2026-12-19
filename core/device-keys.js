// '이 컴퓨터 기억' 부품 (세션 D 소유 · 2026-12-09) — 한공구 adminDevices.js · buyerDevices.js 를 스텝 모양(express 없음, 첫 인자 db)으로 다시 짬
//  · 로그인할 때 [이 컴퓨터 기억]을 체크하면 기기 열쇠(무작위 32바이트)를 HttpOnly 쿠키(step_dk · Path=/api/auth)에만 넣는다. 서버에는 sha256만.
//  · 세션(8시간)이 끝나 로그인 화면이 열리면 그 쿠키로 /api/auth/device-login → 새 세션. 쓸 때마다 기간 연장, 그 기간 동안 안 쓰면 끝.
//  · 끊김: 그 컴퓨터에서 [로그아웃] · 내 정보 [이 컴퓨터 끊기] · [모두 끊기] · 비밀번호가 바뀌면(임시 비밀번호 발급 포함) 그 사람 열쇠 모두
//          · 계정 중지 · 해촉/퇴사 · 잠김. 열쇠 값은 어디에도 남기지 않음(화면에서도 못 읽음).
//  · 한공구는 관리자(adminDevices · 1년) · 구매자(buyerDevices · 10년, 두 주소 같이)로 나눴지만 스텝은 계정 표가 하나(auth_users)라 표도 하나(auth_devices).
//    구매자처럼 다른 주소와 같이 쓰기(Domain 쿠키)는 창고 이사 때 '이 사람 누구?' 토큰(core/auth-token.js)으로 한다.
//
// 쓰는 법 (로그인 길이 부름)
//   const DK = require('../../core/device-keys');
//   DK.ensure(db)                              // 표 만들기
//   DK.issue(db, userId, userAgent)            // → { token, device_id, days }  — 쿠키에 넣을 값(한 번만)
//   DK.use(db, token, okFn)                    // → { user_id, device_id }  | 예외(401/403, 그 열쇠는 폐기)
//   DK.revokeToken(db, token, why) · DK.list(db, userId) · DK.revokeOne(db, userId, id) · DK.revokeAll(db, userId, why)
//   DK.daysFor(db, userId)                   // 그 사람 대리점의 기억 기간 (core/login-methods.deviceDaysFor, 기본 · 최대 365일)
//   DK.readCookie(cookieHeader) · DK.cookieOpts(secure) · DK.COOKIE · DK.MAX_DAYS
'use strict';

const crypto = require('crypto');

const COOKIE = process.env.CLO_DK_COOKIE || 'clo_dk'; // 클로 로그인: 스텝(step_dk)과 이름을 나눔
// 기간 (사장님 결정 2026-12-11): 제한 없음 · 대리점이 줄이는 기능 없음 · 기기 수 제한 없음 · 비밀번호 바뀌어도 안 끊음.
// 날짜 칸이 필요해 100년으로 둠(브라우저 쿠키는 쓸 때마다 다시 심음).
const MAX_DAYS = 36500;
function daysFor() { return require('./login-rules').rememberDays(); } // 규칙 한곳(core/login-rules)

const sha = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
const pwSig = (hash) => sha('pw:' + (hash || ''));
const fail = (status, msg) => { throw Object.assign(new Error(msg), { status }); };

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS auth_devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    name TEXT,                                   -- 'Chrome · Windows' (알아보기용)
    token_hash TEXT NOT NULL UNIQUE,             -- 열쇠의 sha256 (열쇠 값은 저장 안 함)
    pw_sig TEXT NOT NULL,                        -- 발급 때 비밀번호 지문 — 비밀번호가 바뀌면 못 씀
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    last_used_at TEXT,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    revoked_why TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_auth_devices_user ON auth_devices (user_id, revoked_at);`);
}

// 브라우저 · OS 요약 — 한공구 adminDevices.deviceName 과 같은 규칙
function deviceName(ua) {
  const u = String(ua || '');
  const b = /Edg\//.test(u) ? 'Edge' : /Whale\//.test(u) ? '웨일' : /SamsungBrowser/.test(u) ? '삼성 인터넷' : /Chrome\//.test(u) ? 'Chrome' : /Firefox\//.test(u) ? 'Firefox' : /Safari\//.test(u) ? 'Safari' : '브라우저';
  const o = /Windows/.test(u) ? 'Windows' : /Android/.test(u) ? '안드로이드' : /iPhone|iPad/.test(u) ? '아이폰 · 아이패드' : /Mac OS X/.test(u) ? '맥' : /Linux/.test(u) ? '리눅스' : '';
  return o ? `${b} · ${o}` : b;
}

const userOf = (db, id) => db.prepare(`SELECT u.*, (u.locked_until > datetime('now','localtime')) AS locked, a.status AS agent_status
  FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.id = ?`).get(id);
const revokeRow = (db, id, why) => db.prepare(`UPDATE auth_devices SET revoked_at = datetime('now','localtime'), revoked_why = ? WHERE id = ? AND revoked_at IS NULL`).run(why, id).changes;

// 2026-12-11 사장님: 웹(무료 Render)은 잠들었다 깨면 DB가 처음으로 돌아감 → 기억을 DB에 기대지 않음.
// 쿠키 = 'v2.' + base64url({l: 아이디, n: 무작위}) + '.' + 서명(STEP_TOKEN_SECRET). 기한 없음. DB 줄은 '기억한 기기' 목록 · 끊기용(없어도 통과).
const AT = () => require('./auth-token');
function signedToken(loginId) {
  const body = Buffer.from(JSON.stringify({ l: String(loginId), n: crypto.randomBytes(6).toString('base64url') })).toString('base64url');
  return 'v2.' + body + '.' + AT().macFor('dk', body);
}
function readSigned(t) {
  const m = /^v2\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(t); if (!m) return null;
  const want = Buffer.from(AT().macFor('dk', m[1])), got = Buffer.from(m[2]);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  try { const p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); return p && p.l ? p : null; } catch { return null; }
}
function issue(db, userId, ua) {
  const u = userOf(db, userId);
  if (!u || !u.active) fail(403, '사용할 수 없는 계정입니다');
  const token = signedToken(u.login_id);
  const r = db.prepare(`INSERT INTO auth_devices (user_id, name, token_hash, pw_sig, last_used_at, expires_at) VALUES (?, ?, ?, ?, datetime('now','localtime'), datetime('now','localtime', ?))`)
    .run(u.id, deviceName(ua), sha(token), pwSig(u.password_hash), `+${daysFor(db, u.id)} days`);
  return { token, device_id: Number(r.lastInsertRowid), days: daysFor(db, u.id) };
}

// 열쇠로 로그인 → { user_id, device_id, row } (못 쓰면 이유와 함께 거절 · 그 열쇠는 폐기)
// block(row) = 로그인 길의 계정 상태 검사(loginBlock) — 막히면 { message }
function use(db, token, block) {
  const t = String(token || '');
  if (t.length < 20 || t.length > 300) fail(401, '기억한 로그인 정보가 없습니다. 다시 로그인해 주세요');
  let d = db.prepare('SELECT * FROM auth_devices WHERE token_hash = ?').get(sha(t));
  if (d && d.revoked_at) fail(401, '이 컴퓨터 기억이 끊겼습니다. 다시 로그인해 주세요');
  let u;
  if (d) u = userOf(db, d.user_id);
  else { // DB에 없음(서버가 다시 켜짐) → 서명으로 확인하고 다시 적어 둠
    const p = readSigned(t);
    if (!p) fail(401, '기억한 로그인 정보가 없습니다. 다시 로그인해 주세요');
    const row = db.prepare('SELECT id FROM auth_users WHERE login_id = ?').get(p.l) || require('./login-rename').now(db, p.l); // 사번이 바뀐 사람의 예전 기억도 이어짐 (2026-12-18)
    u = row && userOf(db, row.id);
    if (u) {
      const r = db.prepare("INSERT INTO auth_devices (user_id, name, token_hash, pw_sig, last_used_at, expires_at) VALUES (?, ?, ?, '', datetime('now','localtime'), datetime('now','localtime', ?))")
        .run(u.id, '다시 켠 뒤', sha(t), '+' + MAX_DAYS + ' days');
      d = { id: Number(r.lastInsertRowid) };
    }
  }
  if (!u) fail(401, '계정을 찾을 수 없습니다');
  const days = daysFor(db, u.id);
  const b = block ? block(u) : (!u.active ? { message: '사용이 중지된 계정입니다' } : null);
  if (b) { if (!u.locked) revokeRow(db, d.id, '쓸 수 없는 계정'); fail(403, b.message); }
  db.prepare(`UPDATE auth_devices SET last_used_at = datetime('now','localtime'), expires_at = datetime('now','localtime', ?) WHERE id = ?`).run(`+${days} days`, d.id);
  return { user_id: u.id, device_id: d.id, row: u, days };
}

function revokeToken(db, token, why = '로그아웃') {
  const d = db.prepare(`SELECT id FROM auth_devices WHERE token_hash = ?`).get(sha(String(token || '')));
  return d ? revokeRow(db, d.id, why) : 0;
}
// 내 기억한 컴퓨터 (열쇠 · 해시는 안 줌)
function list(db, userId, currentToken) {
  const cur = currentToken ? sha(currentToken) : null;
  return db.prepare(`SELECT id, name, created_at, last_used_at, expires_at, token_hash FROM auth_devices
    WHERE user_id = ? AND revoked_at IS NULL ORDER BY COALESCE(last_used_at, created_at) DESC`).all(userId)
    .map(({ token_hash, ...r }) => ({ ...r, this_device: token_hash === cur }));
}
function revokeOne(db, userId, id) {
  const d = db.prepare(`SELECT id FROM auth_devices WHERE id = ? AND user_id = ?`).get(Number(id), userId);
  if (!d) fail(404, '기기를 찾을 수 없습니다');
  revokeRow(db, d.id, '직접 끊기');
}
function revokeAll(db, userId, why = '모두 끊기') {
  return db.prepare(`UPDATE auth_devices SET revoked_at = datetime('now','localtime'), revoked_why = ? WHERE user_id = ? AND revoked_at IS NULL`).run(why, userId).changes;
}

// 쿠키 (express 없이 값만 다룸 — 심기 · 지우기는 로그인 길이 res.cookie 로)
function readCookie(header) {
  const m = String(header || '').split(/;\s*/).find((x) => x.startsWith(COOKIE + '='));
  let v = ''; try { v = m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : ''; } catch { v = ''; }
  return v.length >= 20 && v.length <= 300 ? v : '';
}
const cookieOpts = (secure) => ({ httpOnly: true, sameSite: 'lax', path: '/api/auth', ...(secure ? { secure: true } : {}) });

module.exports = { COOKIE, MAX_DAYS, daysFor, ensure, deviceName, issue, use, revokeToken, list, revokeOne, revokeAll, readCookie, cookieOpts };
