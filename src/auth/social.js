// 카카오 · 네이버 · 구글 로그인 (세션 D 소유) — 한공구(han/backend/src/routes/social.js · userLogins.js)를 본떴다.
// 스텝 규칙: 소셜로 새 계정을 만들지 않는다(계정은 본사 관리자가 만듦).
//   ① 아이디·비밀번호로 로그인 → '내 정보'에서 [카카오 연결] → 다음부터 로그인 화면의 그 버튼으로 바로 들어감
//   ② 연결 안 된 소셜 계정으로 누르면 "연결된 계정이 없습니다" 안내
// 열쇠가 없으면 버튼 옆 '준비 중'. 시험 모드(STEP_TEST_LOGIN=1 + 이 PC)에서만 모의 연결·모의 로그인(이름으로 만든 가짜 소셜 id).
// 콜백 주소(각 개발자센터에 등록): <주소>/api/auth/oauth/kakao/callback · /naver/callback · /google/callback
// 제한 값(한공구와 같음): 로그인 요청(state) 10분 · 모의 로그인/연결 같은 IP 15분에 30번
const crypto = require('crypto');
const keys = require('./keys');
const { makeIpLimit } = require('./recovery');

const STATE_TTL_MS = 10 * 60e3;
const STATE_COOKIE = 'step_oauth';
const P = keys.PROVIDERS;

module.exports = function social(ctx) {
  const { db, r, testOn, log, err, awrap, requireLogin, loginBlock, finishLogin, parseCookies, LM } = ctx;
  // 대리점 설정 ① (core/login-methods) — 꺼진 대리점 사람은 소셜 로그인 · 연결을 못 함
  const SOCIAL_OFF = '이 대리점은 카카오 · 네이버 · 구글 간편 로그인을 쓰지 않습니다. 아이디로 로그인하거나, 비밀번호를 잊었으면 상위 관리자나 총무에게 임시 비밀번호를 받으세요';
  const socialOn = (userId) => LM.allows(db, userId, 'social');
  const ipLimit = makeIpLimit();
  const states = new Map(); // state → { provider, at, linkUser, next }
  const sweep = () => { const t = Date.now(); for (const [k, v] of states) if (t - v.at > STATE_TTL_MS) states.delete(k); };
  const baseUrl = (req) => keys.get('STEP_PUBLIC_BASE_URL').replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
  const safeNext = (h) => (/^#[\w\-%.:]*$/.test(String(h || '')) ? String(h) : '');
  const mockId = (p, name) => 'mock-' + crypto.createHash('sha256').update(`${p}:${name}`).digest('hex').slice(0, 16);
  const findOwner = (p, pid) => db.prepare(`SELECT user_id FROM auth_social WHERE provider = ? AND provider_id = ?`).get(p, String(pid));

  function list(userId) {
    const rows = db.prepare(`SELECT provider, email, linked_at FROM auth_social WHERE user_id = ?`).all(userId);
    return Object.keys(P).map((p) => {
      const x = rows.find((y) => y.provider === p);
      return { provider: p, label: P[p].label, linked: !!x, linked_at: x ? x.linked_at : null, email: x ? x.email : null, live: keys.live(p) };
    });
  }

  // 연결: 그 소셜 계정을 이 계정에 (다른 계정에 붙어 있으면 거절, 같은 업체 다른 계정이 이미 있으면 거절) — userLogins.link 와 같은 규칙
  function link(userId, p, pid, email, how, ip) {
    if (!socialOn(userId)) throw err(403, SOCIAL_OFF);
    const owner = findOwner(p, pid);
    if (owner && owner.user_id !== userId) throw err(409, `이 ${P[p].label} 계정은 이미 다른 스텝 계정에 연결되어 있습니다`);
    if (owner) return;
    if (db.prepare(`SELECT 1 FROM auth_social WHERE user_id = ? AND provider = ?`).get(userId, p)) throw err(409, `이미 다른 ${P[p].label} 계정이 연결되어 있습니다. 먼저 연결을 해제해 주세요`);
    db.prepare(`INSERT INTO auth_social (user_id, provider, provider_id, email) VALUES (?,?,?,?)`).run(userId, p, String(pid), email ? String(email).slice(0, 120) : null);
    const u = db.prepare(`SELECT login_id FROM auth_users WHERE id = ?`).get(userId);
    log(u && u.login_id, userId, true, `social_link:${p}${how ? ':' + how : ''}`, ip);
  }

  // 소셜 id 로 로그인 — 성공하면 사용자 행, 아니면 예외
  function socialLogin(req, res, p, pid, how) {
    const owner = findOwner(p, pid);
    if (!owner) {
      log(`${p}:${String(pid).slice(0, 20)}`, null, false, `social_unlinked:${p}`, req.ip);
      throw err(404, `이 ${P[p].label} 계정과 연결된 스텝 계정이 없습니다. 아이디로 로그인한 뒤 '내 정보'에서 ${P[p].label} 연결을 해 주세요`);
    }
    const row = db.prepare(`SELECT u.*, a.status AS agent_status FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.id = ?`).get(owner.user_id);
    const block = loginBlock(row);
    if (block) { log(row.login_id, row.id, false, `social_${block.code}`, req.ip); throw err(403, block.message); }
    if (!socialOn(row.id)) { log(row.login_id, row.id, false, 'social_off', req.ip); throw err(403, SOCIAL_OFF); }
    return finishLogin(req, res, row, `social:${p}${how ? ':' + how : ''}`);
  }

  // ---------- 로그인 화면용: 무엇이 켜져 있나 ----------
  r.get('/providers', awrap((req) => {
    const t = testOn(req);
    // methods_any: 어느 대리점이든 켜 둔 방식 (로그인 화면은 사람을 모르므로 — 실제로 되는지는 사람을 안 뒤에 다시 판단)
    const out = { test: t, identity: keys.portoneLive() ? 'portone' : t ? 'mock' : 'off',
      methods_any: { social: LM.anyAllows(db, 'social'), passkey: LM.anyAllows(db, 'passkey'), temp: LM.anyAllows(db, 'temp'), sms: LM.anyAllows(db, 'sms') } };
    for (const p of Object.keys(P)) out[p] = { label: P[p].label, live: keys.live(p), mock: !keys.live(p) && t };
    return out;
  }));

  // ---------- 실제 연동 (OAuth) ----------
  // 브라우저가 직접 여는 주소: /api/auth/oauth/kakao/start?mode=login&next=%23dashboard  또는  ?mode=link (로그인한 사람만)
  r.get('/oauth/:p/start', (req, res) => {
    const p = req.params.p;
    if (!P[p]) return res.status(404).send('지원하지 않는 로그인입니다');
    if (!keys.live(p)) return res.status(409).send(`${P[p].label} 로그인은 준비 중입니다 (열쇠가 아직 없습니다)`);
    const linkMode = req.query.mode === 'link';
    if (linkMode && !req.user) return res.redirect('/login.html');
    if (linkMode && !socialOn(req.user.id)) return res.redirect('/#my-info--' + encodeURIComponent('error:' + SOCIAL_OFF));
    sweep();
    const state = crypto.randomBytes(18).toString('hex');
    states.set(state, { provider: p, at: Date.now(), linkUser: linkMode ? req.user.id : null, next: safeNext(req.query.next) });
    // state 를 이 브라우저 쿠키에도 묶는다 — 남이 만든 콜백 주소로 남의 계정에 로그인되는 것(로그인 CSRF)을 막음
    res.append('Set-Cookie', `${STATE_COOKIE}=${state}; Path=/api/auth/oauth; HttpOnly; SameSite=Lax; Max-Age=600${process.env.STEP_COOKIE_SECURE === '1' ? '; Secure' : ''}`);
    const redirect = `${baseUrl(req)}/api/auth/oauth/${p}/callback`;
    const q = new URLSearchParams({ response_type: 'code', client_id: P[p].id(), redirect_uri: redirect, state,
      ...(p === 'google' ? { scope: 'openid email profile', prompt: 'select_account' } : {}) });
    res.redirect(p === 'kakao' ? `https://kauth.kakao.com/oauth/authorize?${q}`
      : p === 'google' ? `https://accounts.google.com/o/oauth2/v2/auth?${q}`
        : `https://nid.naver.com/oauth2.0/authorize?${q}`);
  });

  r.get('/oauth/:p/callback', async (req, res) => {
    const p = req.params.p, stKey = String(req.query.state || ''), st = states.get(stKey);
    states.delete(stKey);
    res.append('Set-Cookie', `${STATE_COOKIE}=; Path=/api/auth/oauth; HttpOnly; SameSite=Lax; Max-Age=0`);
    const toLogin = (msg) => res.redirect('/login.html#social_error=' + encodeURIComponent(msg));
    const toMine = (v) => res.redirect('/#my-info--' + encodeURIComponent(v));
    const back = (msg) => (st && st.linkUser ? toMine('error:' + msg) : toLogin(msg));
    try {
      if (!P[p] || !st || st.provider !== p || parseCookies(req.headers.cookie)[STATE_COOKIE] !== stKey) return back('로그인 요청이 만료되었습니다. 다시 시도해 주세요');
      if (Date.now() - st.at > STATE_TTL_MS) return back('로그인 요청이 만료되었습니다. 다시 시도해 주세요');
      if (req.query.error) return back(String(req.query.error_description || req.query.error));
      const redirect = `${baseUrl(req)}/api/auth/oauth/${p}/callback`;
      const code = String(req.query.code || '');
      let profile;
      if (p === 'kakao') {
        const tk = await (await fetch('https://kauth.kakao.com/oauth/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
          body: new URLSearchParams({ grant_type: 'authorization_code', client_id: P.kakao.id(), redirect_uri: redirect, code, ...(P.kakao.secret() ? { client_secret: P.kakao.secret() } : {}) }), signal: AbortSignal.timeout(15000) })).json();
        if (!tk.access_token) throw new Error(tk.error_description || '카카오 확인에 실패했습니다');
        const me = await (await fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: `Bearer ${tk.access_token}` }, signal: AbortSignal.timeout(15000) })).json();
        profile = { id: me.id, email: (me.kakao_account || {}).email };
      } else if (p === 'google') {
        const tk = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'authorization_code', client_id: P.google.id(), client_secret: P.google.secret(), redirect_uri: redirect, code }), signal: AbortSignal.timeout(15000) })).json();
        if (!tk.access_token) throw new Error(tk.error_description || tk.error || '구글 확인에 실패했습니다');
        const me = await (await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tk.access_token}` }, signal: AbortSignal.timeout(15000) })).json();
        profile = { id: me.sub, email: me.email };
      } else {
        const tk = await (await fetch(`https://nid.naver.com/oauth2.0/token?${new URLSearchParams({ grant_type: 'authorization_code', client_id: P.naver.id(), client_secret: P.naver.secret(), code, state: stKey })}`, { signal: AbortSignal.timeout(15000) })).json();
        if (!tk.access_token) throw new Error(tk.error_description || '네이버 확인에 실패했습니다');
        const me = await (await fetch('https://openapi.naver.com/v1/nid/me', { headers: { Authorization: `Bearer ${tk.access_token}` }, signal: AbortSignal.timeout(15000) })).json();
        profile = { id: (me.response || {}).id, email: (me.response || {}).email };
      }
      if (!profile.id) throw new Error('회원 정보를 받지 못했습니다');
      if (st.linkUser) { link(st.linkUser, p, profile.id, profile.email, null, req.ip); return toMine('linked:' + p); }
      socialLogin(req, res, p, profile.id, null);
      return res.redirect('/' + (st.next || ''));
    } catch (e) { return back(e.message); }
  });

  // ---------- 모의 (열쇠가 없을 때 · 시험 모드에서만) ----------
  const mockGuard = (req, p) => {
    if (!testOn(req)) throw err(404, '없는 주소입니다');
    if (!P[p]) throw err(400, '지원하지 않는 로그인입니다');
    if (keys.live(p)) throw err(409, `${P[p].label} 실제 로그인이 켜져 있습니다`);
  };
  r.post('/oauth/mock-login', ipLimit('oauthmock'), awrap((req, res) => {
    const b = req.body || {}, name = String(b.name || '').trim();
    mockGuard(req, b.provider);
    if (!name) throw err(400, '모의 계정 이름을 입력해 주세요');
    return socialLogin(req, res, b.provider, mockId(b.provider, name), 'mock');
  }));
  r.post('/oauth/mock-link', ipLimit('oauthmock'), requireLogin, awrap((req) => {
    const b = req.body || {}, name = String(b.name || '').trim();
    mockGuard(req, b.provider);
    if (!name) throw err(400, '모의 계정 이름을 입력해 주세요');
    link(req.user.id, b.provider, mockId(b.provider, name), null, 'mock', req.ip);
    return { socials: list(req.user.id), test: true };
  }));

  // ---------- 내 소셜 연결 ----------
  r.get('/social', requireLogin, awrap((req) => ({ socials: list(req.user.id), test: testOn(req) })));
  // 직원 계정은 아이디·비밀번호 로그인이 항상 있으므로 해제는 언제나 가능
  r.delete('/social/:p', requireLogin, awrap((req) => {
    const p = req.params.p;
    if (!P[p]) throw err(400, '지원하지 않는 로그인입니다');
    const n = db.prepare(`DELETE FROM auth_social WHERE user_id = ? AND provider = ?`).run(req.user.id, p).changes;
    if (!n) throw err(404, `${P[p].label} 로그인은 연결되어 있지 않습니다`);
    log(req.user.login_id, req.user.id, true, `social_unlink:${p}`, req.ip);
    return { socials: list(req.user.id), test: testOn(req) };
  }));
};
