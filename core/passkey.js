// 지문 · 얼굴 로그인 (패스키 · WebAuthn) 부품 (세션 D 소유 · 2026-12-09) — 한공구 routes/passkey.js 를 스텝 모양(express 없음, 첫 인자 db)으로 다시 짬
//  · 이미 있는 스텝 계정에 '이 폰/PC로 로그인'을 등록해 두는 로그인 편의 기능. 지문 · 얼굴 정보는 기기 밖으로 나오지 않고 서버엔 공개키만.
//  · 대리점 설정 A 방법(전부 열기)일 때만(LM.allows(db, 사람, 'passkey')). 기기를 잃어버리면 다른 방법으로 들어와 [내 정보]에서 삭제.
//  · 검증은 @simplewebauthn/server(한공구와 같은 14.0.3)가 한다. package.json 에 판 고정(12-10 사장님 승인 · 설치). 패키지가 빠지면 available() = false → 화면은 '준비 중'.
//  · 주소(rpID): 운영 = STEP_PUBLIC_BASE_URL 의 https 주소, 이 PC 시험 = http://localhost (127.0.0.1 · IP 주소는 브라우저가 막음)
//  · 도전값: 5분 · 한 번만(메모리). 기기는 한 사람 10개까지(한공구와 같음).
'use strict';

const crypto = require('crypto');

const MAX_PER_USER = 10;
const TICKET_MS = 5 * 60e3;
let lib; // undefined = 아직 안 봄, null = 없음
function webauthn() {
  if (lib === undefined) { try { lib = require('@simplewebauthn/server'); } catch { lib = null; } }
  return lib;
}
const available = () => !!webauthn();
const fail = (status, msg, extra) => { throw Object.assign(new Error(msg), { status, extra }); };

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS auth_passkeys (
    id TEXT PRIMARY KEY,                    -- 패스키 번호 (base64url)
    user_id INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
    public_key TEXT NOT NULL,               -- 공개키 (base64url)
    counter INTEGER NOT NULL DEFAULT 0,
    transports TEXT,
    rp_id TEXT NOT NULL,
    device_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    last_used_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_auth_passkeys_user ON auth_passkeys(user_id);`);
}

// 화면 주소(Origin) → { rpID, origin } · 우리 주소가 아니면 null
function rpFor(originHeader, publicBase) {
  let u; try { u = new URL(String(originHeader || '')); } catch { return null; }
  const h = u.hostname.toLowerCase();
  let pub = null; try { pub = publicBase ? new URL(publicBase) : null; } catch { pub = null; }
  if (pub && u.protocol === 'https:' && h === pub.hostname.toLowerCase()) return { rpID: h, origin: u.origin };
  if (h === 'localhost' && process.env.NODE_ENV !== 'production') return { rpID: 'localhost', origin: u.origin };
  return null;
}

const pending = new Map();
function keep(data) {
  const now = Date.now();
  for (const [k, v] of pending) if (now - v.at > TICKET_MS) pending.delete(k);
  if (pending.size > 5000) return null;
  const ticket = crypto.randomBytes(18).toString('base64url');
  pending.set(ticket, { ...data, at: now });
  return ticket;
}
function take(ticket) {
  const v = pending.get(String(ticket || ''));
  if (!v) return null;
  pending.delete(String(ticket));
  return Date.now() - v.at > TICKET_MS ? null : v;
}
const need = () => { if (!available()) fail(503, '지문 · 얼굴 로그인은 준비 중입니다'); return webauthn(); };
const noRp = () => fail(400, '이 주소에서는 지문 · 얼굴 로그인을 쓸 수 없습니다 (이 PC 시험은 http://localhost 로 열어 주세요)');

// ── 등록 (로그인한 사람) ──
async function registerOptions(db, userId, rp) {
  const W = need(); if (!rp) noRp();
  const me = db.prepare(`SELECT u.id, u.login_id, COALESCE(u.display_name, a.name, u.login_id) AS name FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.id = ? AND u.active = 1`).get(userId);
  if (!me) fail(404, '계정을 찾을 수 없습니다');
  const mine = db.prepare(`SELECT id, transports FROM auth_passkeys WHERE user_id = ? AND rp_id = ?`).all(me.id, rp.rpID);
  if (mine.length >= MAX_PER_USER) fail(400, `지문 · 얼굴 로그인 기기는 ${MAX_PER_USER}대까지 등록할 수 있습니다. 안 쓰는 기기를 먼저 지워 주세요`);
  const options = await W.generateRegistrationOptions({
    rpName: '스텝', rpID: rp.rpID, userName: me.login_id, userDisplayName: `${me.name} (스텝)`,
    userID: new TextEncoder().encode(String(me.id)), attestationType: 'none',
    excludeCredentials: mine.map((c) => ({ id: c.id, transports: c.transports ? JSON.parse(c.transports) : undefined })),
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  });
  const ticket = keep({ kind: 'reg', challenge: options.challenge, user_id: me.id, ...rp });
  if (!ticket) fail(503, '잠시 후 다시 시도해 주세요');
  return { ticket, options };
}
async function registerVerify(db, userId, { ticket, response, device_name } = {}) {
  const W = need();
  const t = take(ticket);
  if (!t || t.kind !== 'reg' || t.user_id !== userId) fail(400, '등록 시간이 지났습니다. 다시 시도해 주세요');
  let v;
  try { v = await W.verifyRegistrationResponse({ response, expectedChallenge: t.challenge, expectedOrigin: t.origin, expectedRPID: t.rpID, requireUserVerification: true }); }
  catch { fail(400, '지문 · 얼굴 등록을 확인하지 못했습니다. 다시 시도해 주세요'); }
  if (!v.verified) fail(400, '지문 · 얼굴 등록을 확인하지 못했습니다');
  const c = v.registrationInfo.credential;
  if (db.prepare(`SELECT 1 FROM auth_passkeys WHERE id = ?`).get(c.id)) fail(409, '이미 등록된 기기입니다');
  const name = String(device_name || '').trim().slice(0, 40) || '내 기기';
  db.prepare(`INSERT INTO auth_passkeys (id, user_id, public_key, counter, transports, rp_id, device_name) VALUES (?,?,?,?,?,?,?)`)
    .run(c.id, userId, Buffer.from(c.publicKey).toString('base64url'), c.counter || 0, c.transports ? JSON.stringify(c.transports) : null, t.rpID, name);
  return { ok: true, device_name: name };
}

// ── 로그인 (아이디 입력 없이) → 계정 번호 ──
async function loginOptions(rp) {
  const W = need(); if (!rp) noRp();
  const options = await W.generateAuthenticationOptions({ rpID: rp.rpID, userVerification: 'required' });
  const ticket = keep({ kind: 'login', challenge: options.challenge, ...rp });
  if (!ticket) fail(503, '잠시 후 다시 시도해 주세요');
  return { ticket, options };
}
async function loginVerify(db, { ticket, response } = {}) {
  const W = need();
  const t = take(ticket);
  if (!t || t.kind !== 'login') fail(400, '로그인 시간이 지났습니다. 다시 시도해 주세요');
  const resp = response || {};
  const pk = db.prepare(`SELECT * FROM auth_passkeys WHERE id = ? AND rp_id = ?`).get(String(resp.id || ''), t.rpID);
  if (!pk) fail(401, '등록되지 않은 지문 · 얼굴 로그인입니다. 다른 방법으로 로그인한 뒤 [내 정보]에서 다시 등록해 주세요', { unknown_passkey: true });
  let v;
  try {
    v = await W.verifyAuthenticationResponse({ response: resp, expectedChallenge: t.challenge, expectedOrigin: t.origin, expectedRPID: t.rpID, requireUserVerification: true,
      credential: { id: pk.id, publicKey: new Uint8Array(Buffer.from(pk.public_key, 'base64url')), counter: pk.counter, transports: pk.transports ? JSON.parse(pk.transports) : undefined } });
  } catch { fail(401, '지문 · 얼굴 로그인을 확인하지 못했습니다. 다시 시도해 주세요'); }
  if (!v.verified) fail(401, '지문 · 얼굴 로그인을 확인하지 못했습니다');
  db.prepare(`UPDATE auth_passkeys SET counter = ?, last_used_at = datetime('now','localtime') WHERE id = ?`).run(v.authenticationInfo.newCounter, pk.id);
  return { user_id: pk.user_id };
}

const list = (db, userId) => db.prepare(`SELECT id, device_name, created_at, last_used_at FROM auth_passkeys WHERE user_id = ? ORDER BY created_at`).all(userId);
function remove(db, userId, id) {
  if (!db.prepare(`DELETE FROM auth_passkeys WHERE id = ? AND user_id = ?`).run(String(id), userId).changes) fail(404, '등록된 기기를 찾을 수 없습니다');
  return list(db, userId);
}

module.exports = { MAX_PER_USER, available, ensure, rpFor, registerOptions, registerVerify, loginOptions, loginVerify, list, remove };
