// 지문 · 얼굴 로그인 주소 (세션 D 소유) — 판단 · 검증은 core/passkey.js, 여기는 주소만 (한공구 routes/passkey.js 와 같은 주소 모양)
//   GET    /api/auth/passkey/status              → { available, allowed }  (로그인 화면 · 내 정보 버튼 표시용)
//   POST   /api/auth/passkey/register/options    (로그인 · A 방법)  → { ticket, options }
//   POST   /api/auth/passkey/register/verify     { ticket, response, device_name }
//   POST   /api/auth/passkey/login/options       (로그인 전)        → { ticket, options }
//   POST   /api/auth/passkey/login/verify        { ticket, response } → 로그인 (세션 쿠키)
//   GET    /api/auth/passkeys · DELETE /api/auth/passkeys/:id   (내 기기)
const keys = require('./keys');
const PK = require('../../core/passkey');

module.exports = function passkey(ctx) {
  const { db, r, err, awrap, requireLogin, loginBlock, finishLogin, log, LM } = ctx;
  PK.ensure(db);
  const rp = (req) => PK.rpFor(req.headers.origin, keys.get('STEP_PUBLIC_BASE_URL'));
  const OFF = '이 대리점은 지문 · 얼굴 로그인을 쓰지 않습니다 (A 방법(전부 열기)일 때만)';
  const allowed = (userId) => LM.allows(db, userId, 'passkey');

  r.get('/passkey/status', awrap((req) => ({ available: PK.available(), any: LM.anyAllows(db, 'passkey'), allowed: req.user ? allowed(req.user.id) : null, here: !!rp(req) })));

  r.post('/passkey/register/options', requireLogin, awrap(async (req) => {
    if (!allowed(req.user.id)) throw err(403, OFF);
    return PK.registerOptions(db, req.user.id, rp(req));
  }));
  r.post('/passkey/register/verify', requireLogin, awrap(async (req) => {
    if (!allowed(req.user.id)) throw err(403, OFF);
    const out = await PK.registerVerify(db, req.user.id, req.body || {});
    log(req.user.login_id, req.user.id, true, 'passkey_add', req.ip);
    return out;
  }));

  r.post('/passkey/login/options', awrap(async (req) => {
    if (!LM.anyAllows(db, 'passkey')) throw err(403, OFF);
    return PK.loginOptions(rp(req));
  }));
  r.post('/passkey/login/verify', awrap(async (req, res) => {
    const { user_id } = await PK.loginVerify(db, req.body || {});
    const row = db.prepare(`SELECT u.*, (u.locked_until > datetime('now','localtime')) AS locked, a.status AS agent_status FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.id = ?`).get(user_id);
    if (!row) throw err(401, '계정을 찾을 수 없습니다');
    const block = loginBlock(row);
    if (block) { log(row.login_id, row.id, false, `passkey_${block.code}`, req.ip); throw err(403, block.message); }
    if (!allowed(row.id)) { log(row.login_id, row.id, false, 'passkey_off', req.ip); throw err(403, OFF); }
    return finishLogin(req, res, row, 'passkey');
  }));

  r.get('/passkeys', requireLogin, awrap((req) => PK.list(db, req.user.id)));
  r.delete('/passkeys/:id', requireLogin, awrap((req) => { const out = PK.remove(db, req.user.id, req.params.id); log(req.user.login_id, req.user.id, true, 'passkey_remove', req.ip); return out; }));
};
