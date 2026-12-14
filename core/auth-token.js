// '이 사람 누구?' 짧게 사는 토큰 부품 (세션 D 소유 — 2026-12-09 총괄 · 공통부품창고 요청) · express 없음, 첫 인자 db
//
// 왜: 나중에 로그인 서버가 창고(4700)로 가면 쓰는 프로그램(마이설계 4300 · 스텝 4500 · 한공구 4000)과 주소가 달라져
//     브라우저 쿠키 하나(step_sid)를 같이 볼 수 없다. 그래서 각 프로그램이 로그인 서버에 "이 토큰 가진 사람 누구?"를 묻는다.
// 흐름 (설계 메모: src/auth/토큰설계.md)
//   1) 브라우저(로그인된 상태)가 로그인 서버에 토큰을 받음:  issue(db, { userId, sessionHash, aud:'mysolve' })  → 5분짜리 문자열
//   2) 브라우저가 그 토큰을 쓰는 프로그램에 넘김(헤더 Authorization: Bearer …)
//   3) 그 프로그램 서버가 로그인 서버에 확인:  verify(db, token, { aud:'mysolve' })  → 사람 정보 또는 null
// 지키는 것
//   - 토큰 = 내용(base64url JSON) + HMAC-SHA256 서명. 열쇠는 환경변수 STEP_TOKEN_SECRET, 없으면 data/토큰열쇠.key(처음 한 번 무작위로 만듦, 0600). 코드 · 문서에 값 없음.
//   - 짧게 삶(기본 5분, 최대 15분). aud(받을 프로그램)가 다르면 거절.
//   - 로그인 세션에 묶음: 만든 세션이 로그아웃 · 만료 · 계정 중지되면 토큰도 바로 무효(확인할 때 DB를 다시 봄).
//   - 돌려주는 사람 정보는 이름 · 역할 · 번호 · 대리점 · 마이설계 창뿐. 주민번호 · 전화 · 계좌 같은 민감 정보 없음.
//   - DB에 토큰을 저장하지 않음(서명 확인 + 세션 확인).
//
// 쓰는 법
//   const AT = require('../../core/auth-token');
//   AT.issue(db, { userId, sessionHash, aud, ttlSec })  // → { token, expires_in, aud }
//   AT.verify(db, token, { aud })                        // → { user_id, login_id, name, role, agent_id, emp_no, position, planner_code, agency_id, mysolve:{allowed,window,scope,agency_name}, org, 소속, aud, exp } | null
//   AT.AUDIENCES                                         // 받을 수 있는 프로그램 이름
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const AUDIENCES = ['step', 'mysolve', 'han', 'gugak', 'warehouse']; // 스텝 · 마이설계 · 한공구 · 국악 · 창고
const DEFAULT_TTL = 300, MAX_TTL = 900;
const KEY_FILE = path.join(__dirname, '..', 'data', '토큰열쇠.key');

let secretCache = null;
function secret() {
  if (process.env.STEP_TOKEN_SECRET) return Buffer.from(process.env.STEP_TOKEN_SECRET, 'utf8');
  if (secretCache) return secretCache;
  try { secretCache = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex'); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    const k = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(KEY_FILE, k + '\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    secretCache = Buffer.from(k, 'hex');
  }
  if (secretCache.length < 32) throw new Error('data/토큰열쇠.key 가 너무 짧습니다');
  return secretCache;
}

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const sign = (body) => b64(crypto.createHmac('sha256', secret()).update(body).digest());
const sidTag = (sessionHash) => crypto.createHash('sha256').update('sid:' + sessionHash).digest('hex').slice(0, 32); // 세션 해시를 그대로 싣지 않음

function issue(db, { userId, sessionHash, aud, ttlSec } = {}) {
  if (!AUDIENCES.includes(aud)) throw Object.assign(new Error('받을 프로그램(aud)이 올바르지 않습니다'), { status: 400 });
  if (!userId || !sessionHash) throw Object.assign(new Error('로그인한 세션에서만 토큰을 만듭니다'), { status: 401 });
  const ttl = Math.min(Math.max(Number(ttlSec) || DEFAULT_TTL, 30), MAX_TTL);
  const now = Math.floor(Date.now() / 1000);
  const body = b64(JSON.stringify({ v: 1, uid: Number(userId), sid: sidTag(sessionHash), aud, iat: now, exp: now + ttl, jti: crypto.randomBytes(8).toString('hex') }));
  return { token: `${body}.${sign(body)}`, expires_in: ttl, aud };
}

function verify(db, token, { aud } = {}) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(sign(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) return null;
  let p;
  try { p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!p || p.v !== 1 || (aud && p.aud !== aud) || !(p.exp > Math.floor(Date.now() / 1000))) return null;
  // 세션이 아직 살아 있나 (로그아웃 · 만료 · 계정 중지면 무효)
  const sessions = db.prepare(`SELECT s.token_hash FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id
    WHERE s.user_id = ? AND s.expires_at > datetime('now','localtime') AND u.active = 1`).all(p.uid);
  if (!sessions.some((s) => sidTag(s.token_hash) === p.sid)) return null;
  const u = db.prepare(`SELECT u.id, u.login_id, u.role, u.agent_id, COALESCE(u.display_name, a.name, u.login_id) AS name, a.emp_no, a.position, a.planner_code, a.status AS agent_status, u.org_site, u.org_grade, u.org_duty, u.org_dept
    FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.id = ?`).get(p.uid);
  if (!u || u.agent_status === '해촉' || u.agent_status === '퇴사') return null;
  let mysolve = null, agencyId = null;
  try { const m = require('./mysolve-access').forUser(db, u.id); mysolve = { allowed: m.allowed, window: m.window, scope: m.scope, agency_name: m.agency_name || null }; } catch { /* 조직 표 없음 */ }
  try { agencyId = require('./login-methods').agencyOf(db, u.id); } catch { /* */ }
  return { user_id: u.id, login_id: u.login_id, name: u.name, role: u.role, agent_id: u.agent_id ?? null, emp_no: u.emp_no || null,
    position: u.position || null, planner_code: u.planner_code || null, agency_id: agencyId, mysolve,
    org: { 사업장: u.org_site || null, 직급: u.org_grade || null, 직책: u.org_duty || null, 부서: u.org_dept || null },   // 직원 등록(창고 31) · 화면 권한(33) 판단용 4칸만
    // 소속 = 창고 36 내 정보 줄과 같은 순서: 사업장 → 대리점 이름 → 부서 → 비움 (마이설계총괄 2026-12-14 · 웹은 이 답만 받음)
    소속: u.org_site || (mysolve && mysolve.agency_name) || u.org_dept || null,
    aud: p.aud, exp: p.exp };
}

// 한공구 middleware/auth.js(requireAuth: Authorization: Bearer <JWT>) 자리 — 헤더에서 토큰을 꺼내 확인. express 없이 req 모양만 씀
//   쓰는 프로그램: const who = AT.fromRequest(db, req, { aud: 'han' }); if (!who) → 401
function bearer(req) {
  const h = String((req && req.headers && req.headers.authorization) || '');
  return /^Bearer\s+/i.test(h) ? h.replace(/^Bearer\s+/i, '').trim() : '';
}
const fromRequest = (db, req, { aud } = {}) => { const t = bearer(req); return t ? verify(db, t, { aud }) : null; };

// 이 컴퓨터 기억 쿠키 서명용 (같은 열쇠 STEP_TOKEN_SECRET · 용도 이름을 섞어 토큰과 안 겹침)
const macFor = (purpose, body) => sign(purpose + ':' + body);
module.exports = { issue, verify, bearer, fromRequest, macFor, AUDIENCES, DEFAULT_TTL, MAX_TTL };
