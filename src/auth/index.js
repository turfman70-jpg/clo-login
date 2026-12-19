// 로그인·세션·계정 관리 (세션 D 소유). server.js 에서 auth.attach(app, db) 로 연결한다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const pw = require('./password');
const scope = require('./scope');
const { AsyncLocalStorage } = require('node:async_hooks');
const 지금요청 = new AsyncLocalStorage(); // 로그인 기록에 기기 정보를 남기려고
const { ROLES } = scope;
const mysolve = require('../../core/mysolve-access'); // 조직 단위 '마이설계 사용' (org_units.use_mysolve)
const LM = require('../../core/login-methods');       // 대리점별 로그인 · 비밀번호 찾기 방식 · 임시 비밀번호 (판단은 여기 한 곳)
const AT = require('../../core/auth-token');          // '이 사람 누구?' 짧게 사는 토큰 (창고 이사 대비)
const T = require('../../core/tenant');             // 대리점 나누기 — 거르는 길 하나 (2026-12-10)
const DK = require('../../core/device-keys');         // '이 컴퓨터 기억' (한공구 adminDevices · buyerDevices 를 다시 짬)
const RN = require('../../core/login-rename');        // 사번 = 아이디 함께 바꾸기 (2026-12-18)

const COOKIE = process.env.CLO_COOKIE || 'clo_sid'; // 클로 로그인: 스텝(step_sid)과 같은 PC에서 부딪치지 않게 이름을 바꿈
// 사장님 결정 2026-12-11 "니네가 만든 규정은 다 삭제": 실패 잠금 · IP 거부 · 자동 로그아웃 시간 · 강제 변경 없음.
// 남긴 것은 사장님이 정하신 4가지뿐: 아이디 10001 · 비밀번호 8자리 이상 숫자 · 문자 · 특수문자 · 이 컴퓨터 기억 끝 없음 · 로그인 방식 A/B/C.
const SESSION_DAYS = 36500;    // 기한 없음(브라우저가 날짜를 요구해 100년으로 둠)
const LOGIN_ROLES = scope.STAFF_ROLES; // 고객 역할은 아직 로그인 불가(마이설계 회원 로그인과 연결 예정)

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const err = (status, message) => Object.assign(new Error(message), { status });
const awrap = (fn) => async (req, res) => {
  try {
    const out = await fn(req, res);
    if (out !== undefined && !res.headersSent) res.json(out);
  } catch (e) {
    const status = e.status || (/constraint|NOT NULL|CHECK/i.test(e.message) ? 400 : 500);
    if (status === 500) console.error('[auth]', e);
    res.status(status).json({ error: e.message, ...(e.extra || {}) }); // extra: 화면이 알아야 할 표시(예: unknown_passkey)
  }
};

function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (k) { try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = part.slice(i + 1).trim(); } }
  }
  return out;
}

function setCookie(res, value, maxAgeSec) {
  const parts = [`${COOKIE}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSec}`];
  if (process.env.STEP_COOKIE_SECURE === '1') parts.push('Secure'); // https 로 운영할 때 켜기
  res.append('Set-Cookie', parts.join('; '));
}

// ---------- 초기 관리자 ----------
function dbFile(db) {
  try { const loc = typeof db.location === 'function' && db.location(); if (loc) return loc; } catch { /* 이전 Node */ }
  const ROOT = path.join(__dirname, '..', '..');
  return process.env.GA_DB ? path.resolve(ROOT, process.env.GA_DB) : path.join(ROOT, 'data', 'ga.db');
}

// 첫 계정 만들기 (본사관리자 admin · 클로컴퍼니관리자 clo 공통). 비밀번호는 환경변수, 없으면 무작위로 data/ 파일에 — 코드·문서에 넣지 않음
function ensureFirst(db, { role, login, display, envName, fileName, label }) {
  const n = db.prepare(`SELECT COUNT(*) AS n FROM auth_users WHERE role = ? AND active = 1`).get(role).n;
  if (n > 0) return;
  const exists = db.prepare(`SELECT id FROM auth_users WHERE login_id = ?`).get(login);
  const fromEnv = process.env[envName];
  if (fromEnv) {
    const bad = pw.checkStrength(fromEnv);
    if (bad) { console.error(`[auth] ${envName} 가 규칙에 맞지 않습니다: ${bad}. ${label} 계정을 만들지 않았습니다.`); return; }
  }
  const password = fromEnv || pw.randomPassword();
  const hash = pw.hashSync(password);
  if (exists) {
    db.prepare(`UPDATE auth_users SET password_hash=?, role=?, active=1, must_change_pw=?, failed_count=0, locked_until=NULL,
      updated_at=datetime('now','localtime') WHERE id=?`).run(hash, role, fromEnv ? 0 : 1, exists.id);
  } else {
    db.prepare(`INSERT INTO auth_users (login_id, password_hash, display_name, role, must_change_pw) VALUES (?, ?, ?, ?, ?)`)
      .run(login, hash, display, role, fromEnv ? 0 : 1);
  }
  if (fromEnv) { console.log(`[auth] ${label} 계정 ${login} 을 만들었습니다 (비밀번호: 환경변수 ${envName}).`); return; }
  const file = dbFile(db);
  const base = path.basename(file, path.extname(file));
  const out = path.join(path.dirname(file), base === 'ga' ? `${fileName}.txt` : `${fileName}(${base}).txt`);
  fs.writeFileSync(out, [
    `스텝 ${label} 첫 계정`,
    `DB: ${path.basename(file)}`,
    `ID: ${login}`,
    `비밀번호: ${password}`,
    '',
    '로그인한 뒤 오른쪽 위 [내 정보] › [비밀번호 변경]에서 바로 바꾸고, 이 파일은 지우세요.',
    '',
  ].join('\r\n'), { encoding: 'utf8', mode: 0o600 });
  console.log(`[auth] ${label} 계정 ${login} 을 만들었습니다. 처음 비밀번호는 ${out} 에 있습니다. 로그인 후 바꾸고 파일을 지우세요.`);
}
// 서비스 운영사 '클로 컴퍼니' 관리자 (2026-12-09 사장님) — 마이설계 관리자 창 · 모든 법인대리점 관리
// 사장님 결정 2026-12-11: 사장님 관리자 아이디는 10001 하나. 세션이 만든 clo · admin 자동 계정은 없앰. 비밀번호 = 환경변수 STEP_ADMIN_PASSWORD(Render 화면)
const LG = require('../ledger');   // 🗂 로그인 장부 하나 — 이 PC 는 웹 장부를 따라감 (사장님 2026-12-15)
const LR = require('../../core/login-rules'); // 로그인 규칙 한곳 (사장님 아이디 · 비밀번호 · 기억 · 방식)
const ensureClo = (db) => ensureFirst(db, { role: ROLES.CLO, login: LR.current().owner_id, display: '사장님', envName: 'STEP_ADMIN_PASSWORD', fileName: '초기사장님', label: '사장님(클로 컴퍼니 관리자)' });
function removeSessionMadeAccounts(db) {
  const ids = db.prepare("SELECT id FROM auth_users WHERE login_id IN ('clo', 'admin')").all().map((r) => r.id);
  for (const id of ids) {
    for (const t of ['auth_sessions', 'auth_devices', 'auth_social', 'auth_passkeys']) { try { db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(id); } catch { /* 표 없음 */ } }
    db.prepare('DELETE FROM auth_users WHERE id = ?').run(id);
  }
  if (ids.length) console.log(`[auth] 세션이 만든 계정 clo · admin ${ids.length}개를 지웠습니다 (사장님 2026-12-11)`);
}

// 예전 DB의 auth_users 역할 검사(CHECK)가 schema.sql 과 다르면(클로컴퍼니관리자 · 총무 등 새 역할) 표를 같은 모양으로 다시 만든다 (자료 · 연결은 그대로)
// 12-09 잠깐 쓴 옛 이름 '클로관리자'가 있으면 새 이름으로 바꿔 옮긴다 (CHECK · 계정 역할 모두)
const OLD_CLO = '클로관리자';
function migrateRoleCheck(db) {
  const t = db.prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'auth_users'`).get();
  // 원하는 역할 검사 = schema.sql 의 것 (역할이 늘면 schema.sql 한 곳만 고치면 됨)
  const RX = /CHECK\s*\(\s*role\s+IN\s*\([^)]*\)\s*\)/i;
  const want = (fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8').match(RX) || [])[0];
  const have = t && (t.sql.match(RX) || [])[0];
  if (!t || !want || !have || have.replace(/\s+/g, '') === want.replace(/\s+/g, '')) return;
  const newSql = t.sql.replace(/CREATE TABLE\s+("?auth_users"?)/i, 'CREATE TABLE auth_users_new').replace(RX, want);
  const cols = db.prepare(`PRAGMA table_info(auth_users)`).all().map((c) => c.name);
  const sel = cols.map((c) => (c === 'role' ? `CASE WHEN role = '${OLD_CLO}' THEN '${ROLES.CLO}' ELSE role END` : `"${c}"`)).join(', ');
  if (!newSql.includes(`'${ROLES.CLO}'`) || !newSql.includes('auth_users_new')) { console.error('[auth] auth_users 역할 칸을 바꾸지 못했습니다 (표 모양이 예상과 다름)'); return; }
  // auth_users 를 보는 트리거(대리점 나누기 trg_agency_* 등)는 잠시 뺐다가 같은 글로 다시 만든다 — 안 그러면 DROP TABLE 이 실패
  const trg = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'trigger' AND sql LIKE '%auth_users%'").all();
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    for (const x of trg) db.exec('DROP TRIGGER IF EXISTS "' + x.name.replace(/"/g, '') + '"');
    db.exec(newSql);
    db.exec(`INSERT INTO auth_users_new (${cols.map((c) => `"${c}"`).join(', ')}) SELECT ${sel} FROM auth_users`);
    db.exec('DROP TABLE auth_users');
    db.exec('ALTER TABLE auth_users_new RENAME TO auth_users');
    db.exec('CREATE INDEX IF NOT EXISTS idx_auth_users_agent ON auth_users(agent_id)');
    if (cols.includes('agency_id')) db.exec('CREATE INDEX IF NOT EXISTS idx_auth_users_agency ON auth_users(agency_id)');
    for (const x of trg) db.exec(x.sql);
    db.exec('COMMIT');
    console.log('[auth] 계정 표의 역할 칸을 새 역할에 맞췄습니다');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } console.error('[auth] 역할 칸 바꾸기 실패:', e.message); }
  finally { db.exec('PRAGMA foreign_keys = ON'); }
}

// ---------- 사용자 정보 ----------
function loadUser(db, userId) {
  return db.prepare(`
    SELECT u.id, u.login_id, u.display_name, u.role, u.agent_id, u.agency_id, u.active, u.must_change_pw, u.first_pw, u.last_login_at, u.org_site, u.org_grade, u.org_duty, u.org_dept,
           a.name AS agent_name, a.position AS agent_position, a.status AS agent_status,
           a.org_unit_id, o.name AS org_name
      FROM auth_users u
      LEFT JOIN agents a ON a.id = u.agent_id
      LEFT JOIN org_units o ON o.id = a.org_unit_id
     WHERE u.id = ?`).get(userId);
}

// view = 세션의 view_agency_id (클로 컴퍼니 관리자가 고른 대리점)
function buildReqUser(db, u, view) {
  const user = { id: u.id, login_id: u.login_id, role: u.role, agent_id: u.agent_id ?? null, agency_id: u.agency_id ?? null, view_agency_id: u.role === scope.ROLES.CLO && view ? Number(view) : null };
  user.name = u.display_name || u.agent_name || u.login_id;
  scope.applyTenant(db, user);
  user.agentIds = scope.computeAgentIds(db, user);
  user.orgUnitIds = scope.computeOrgUnitIds(db, user);
  return user;
}

function publicMe(db, u, reqUser) {
  return {
    id: u.id, login_id: u.login_id, name: reqUser.name, role: u.role,
    agent_id: u.agent_id ?? null, agent_name: u.agent_name || null, agent_position: u.agent_position || null,
    org_unit_id: u.org_unit_id ?? null, org_name: u.org_name || null,
    agentIds: reqUser.agentIds, orgUnitIds: reqUser.orgUnitIds,
    agency_id: reqUser.agency_id, view_agency_id: reqUser.view_agency_id, tenant: reqUser.tenant, tenant_on: reqUser.tenantOn,
    must_change_pw: !!u.first_pw && LR.current().first_pw_is_id && u.login_id !== LR.current().owner_id, last_login_at: u.last_login_at,
    org: { 사업장: u.org_site || null, 직급: u.org_grade || null, 직책: u.org_duty || null, 부서: u.org_dept || null },   // 직원 등록 처음 비밀번호(= 아이디) 상태만 바꾸기 전엔 못 씀 (2026-12-11 사장님) · 다른 계정은 강제하지 않음
    mysolve: (() => { const m = mysolve.forUser(db, u.id); return { allowed: m.allowed, window: m.window, scope: m.scope, position: m.position, emp_no: m.emp_no, planner_code: m.planner_code, agent_name: m.agent_name, agency_id: m.agency_id, agency_name: m.agency_name }; })(),
  };
}

// ---------- 연결 ----------
function attach(app, db) {
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // 예전 DB에 새 칸 추가
  if (!db.prepare(`PRAGMA table_info(auth_users)`).all().some((c) => c.name === 'phone')) db.exec(`ALTER TABLE auth_users ADD COLUMN phone TEXT`);
  // 처음 비밀번호 = 아이디 (직원 등록 · 창고 31 · 2026-12-11 사장님): 1 이면 새 비밀번호로 바꾸기 전엔 /me · /password · /logout 말고는 못 씀
  if (!db.prepare(`PRAGMA table_info(auth_users)`).all().some((c) => c.name === 'first_pw')) db.exec(`ALTER TABLE auth_users ADD COLUMN first_pw INTEGER NOT NULL DEFAULT 0`);
  // 직원 등록(창고 31) · 화면 권한(33) 판단용 4칸만 — 사업장 · 직급 · 직책 · 부서 (생년월일 · 주소 · 연락처 같은 개인정보는 넣지 않음 · 2026-12-11)
  for (const c of ['org_site', 'org_grade', 'org_duty', 'org_dept']) if (!db.prepare(`PRAGMA table_info(auth_users)`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE auth_users ADD COLUMN ${c} TEXT`);
  if (!db.prepare(`PRAGMA table_info(auth_sessions)`).all().some((c) => c.name === 'login_how')) db.exec(`ALTER TABLE auth_sessions ADD COLUMN login_how TEXT`);
  DK.ensure(db); // 이 컴퓨터 기억(auth_devices)
  RN.ensure(db); // 사번 = 아이디 함께 바꾸기 기록 (core/login-rename · 사장님 2026-12-18)
  // 대리점 코드 4자리(세션 D · 사장님 2026-12-16) — 스텝 /sync/org 가 보내 줌 · 대리점 계정 아이디 = '코드-사번'
  db.exec(`CREATE TABLE IF NOT EXISTS org_agency_codes (agency_id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE)`);
  // 대표로 지정된 계정 칸 — 스텝이 보내 주는데 새 DB 표에는 칸이 없어 버려졌음 → 10001(1001 대리점 대표)을 대표로 못 알아봄 (2026-12-18)
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'system_agencies'").get() && !db.prepare('PRAGMA table_info(system_agencies)').all().some((c) => c.name === 'admin_user_id')) db.exec('ALTER TABLE system_agencies ADD COLUMN admin_user_id INTEGER');
  T.ensure(db);  // auth_users.agency_id · auth_sessions.view_agency_id · 클로 열람 기록 (비어 있는 계정 대리점 채우기)
  // 새 DB: db.js 의 대리점 칸 작업(agency-migrate)이 auth_users 가 생기기 전에 돌아 계정 트리거가 빠짐 → 여기서 한 번 더 (모자란 것만)
  if (T.on(db) && !db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = 'trg_agency_auth_users'").get()) {
    try { require('../agency-migrate').migrate(db); } catch (e) { console.error('[auth] 계정 대리점 트리거 만들기 실패:', e.message); }
    T.backfill(db);
  }
  LM.ensure(db); // 대리점별 로그인 방식(agency_settings) · 임시 비밀번호 기록(auth_temp_pw_log)
  db.prepare(`DELETE FROM auth_sessions WHERE expires_at <= datetime('now','localtime')`).run();
  migrateRoleCheck(db);
  LR.ensure(db);
  removeSessionMadeAccounts(db);
  // 떼어 낸 설치('클로 컴퍼니도 보지 말라')에는 클로 컴퍼니 관리자 계정을 만들지 않고, 혹시 있으면 중지 · 로그인 끊기
  const SPLIT = T.isSplit(db);
  if (SPLIT) {
    const n = db.prepare(`UPDATE auth_users SET active = 0 WHERE role = ? AND active = 1`).run(ROLES.CLO).changes;
    db.prepare(`DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM auth_users WHERE role = ?)`).run(ROLES.CLO);
    if (n) console.log(`[auth] 떼어 낸 설치: 클로 컴퍼니 관리자 계정 ${n}개 중지`);
  } else ensureClo(db);
  mysolve.ensure(db); // org_units.use_mysolve 칸 · 처음 값(본사만 켬)

  // 로그인 기록에 기기(브라우저) 정보도 남김 — 클로 프로 '데이터 관리' (사장님 2026-12-11)
  if (!db.prepare('PRAGMA table_info(auth_login_log)').all().some((c) => c.name === 'user_agent')) db.exec('ALTER TABLE auth_login_log ADD COLUMN user_agent TEXT');
  const log = (login_id, user_id, ok, reason, ip) => {
    const ua = String((지금요청.getStore() || { headers: {} }).headers['user-agent'] || '').slice(0, 300) || null;
    db.prepare(`INSERT INTO auth_login_log (login_id, user_id, ok, reason, ip, user_agent) VALUES (?,?,?,?,?,?)`).run(String(login_id || '').slice(0, 80), user_id ?? null, ok ? 1 : 0, reason || null, ip || null, ua);
  };

  function newSession(req, res, userId, how) {
    const token = crypto.randomBytes(32).toString('base64url');
    db.prepare(`INSERT INTO auth_sessions (token_hash, user_id, expires_at, ip, user_agent, login_how)
      VALUES (?, ?, datetime('now','localtime', ?), ?, ?, ?)`)
      .run(sha256(token), userId, `+${SESSION_DAYS} days`, req.ip || null, String(req.get('user-agent') || '').slice(0, 200), how || null);
    setCookie(res, token, SESSION_DAYS * 86400);
  }

  // 모든 요청: 쿠키가 있으면 req.user 채우기 (없으면 그대로 통과 — 막는 건 requireLogin)
  function authenticate(req, res, next) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (!token) {
      // 쿠키가 없으면 'Authorization: Bearer <토큰(aud=step)>' 도 받음 — 다른 주소의 화면 · 프로그램이 스텝을 부를 때 (core/auth-token, 세션에 묶임)
      const who = AT.bearer(req) ? AT.fromRequest(db, req, { aud: 'step' }) : null;
      const bu = who && loadUser(db, who.user_id);
      if (bu && LOGIN_ROLES.includes(bu.role) && !(SPLIT && bu.role === ROLES.CLO)) { req.user = buildReqUser(db, bu); req.viaToken = true; }
      return next();
    }
    const th = sha256(token);
    const s = db.prepare(`
      SELECT s.user_id, s.view_agency_id,
             (s.last_seen_at <= datetime('now','localtime','-5 minutes')) AS stale
        FROM auth_sessions s JOIN auth_users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND u.active = 1`).get(th);
    if (!s) return next();
    const u = loadUser(db, s.user_id);
    if (!u || !LOGIN_ROLES.includes(u.role) || (SPLIT && u.role === ROLES.CLO)) return next();
    if (s.stale) { // 마지막 사용 시각만 기록 (5분에 한 번) · 쿠키 다시 심음
      db.prepare(`UPDATE auth_sessions SET last_seen_at = datetime('now','localtime'), expires_at = datetime('now','localtime', ?) WHERE token_hash = ?`)
        .run(`+${SESSION_DAYS} days`, th);
      setCookie(res, token, SESSION_DAYS * 86400);
    }
    req.user = buildReqUser(db, u, s.view_agency_id);
    req.sessionHash = th;
    if (req.user.tenant && u.role === ROLES.CLO && !req.originalUrl.startsWith('/api/auth/')) T.logView(db, req.user, { method: req.method, path: req.originalUrl, ip: req.ip }); // 클로 열람 기록
    next();
  }

  function requireLogin(req, res, next) {
    if (!req.user) return res.status(401).json({ error: '로그인이 필요합니다' });
    next();
  }

  // 계정 상태 검사 (비밀번호 로그인 · 소셜 로그인 공통). 막히면 { code, message }
  function loginBlock(row) {
    if (!row.active) return { code: 'inactive', message: '사용이 중지된 계정입니다. 관리자에게 문의하세요' };
    if (!LOGIN_ROLES.includes(row.role) || (SPLIT && row.role === ROLES.CLO)) return { code: 'role', message: '이 계정은 스텝에 로그인할 수 없습니다' };
    if ((row.role === ROLES.AGENT || row.role === ROLES.MANAGER) && !row.agent_id) return { code: 'no_agent', message: '연결된 FC 정보가 없는 계정입니다. 관리자에게 문의하세요' };
    if (row.agent_status === '해촉' || row.agent_status === '퇴사') return { code: 'dismissed', message: '해촉·퇴사 처리된 FC 계정입니다' };
    return null;
  }
  // 로그인 마무리: 실패 횟수 초기화 · 마지막 로그인 · 기록 · 세션 쿠키
  function finishLogin(req, res, row, reason) {
    db.prepare(`UPDATE auth_users SET failed_count = 0, locked_until = NULL, last_login_at = datetime('now','localtime') WHERE id = ?`).run(row.id);
    log(row.login_id, row.id, true, reason, req.ip || '');
    if (!reason && row.must_change_pw) LM.markTempUsed(db, row.id); // 아이디 · 비밀번호로 들어왔고 임시 비밀번호 상태 → 임시 비밀번호를 씀
    newSession(req, res, row.id, reason);
    const u = loadUser(db, row.id);
    return withLoginExtras(publicMe(db, u, buildReqUser(db, u)), u, reason, true);
  }
  // /me · 로그인 응답에 더 붙이는 것: 대리점 로그인 방식, 임시 비밀번호를 줄 수 있나, 지금 비밀번호 없이 바꿀 수 있나(소셜로 막 들어옴)
  function withLoginExtras(me, u, how, fresh) {
    me.agency_id = LM.agencyOf(db, u.id);
    me.login_methods = LM.get(db, me.agency_id);          // { A, B, C }
    me.login_caps = LM.capsOf(me.login_methods);          // { social, passkey, sms, temp }
    me.can_issue_temp = [ROLES.CLO, ROLES.ADMIN, ROLES.GA, ROLES.MANAGER].includes(u.role);
    me.prev_logins = RN.olds(db, u.id);   // 예전 아이디들 (이 PC 가 웹 장부를 따라갈 때 같은 사람인지 앎 · 2026-12-18)
    me.rep = 대표인가(u);   // 대리점 대표 (개발자 역할 주고 빼기 · 2026-12-17)
    me.pw_without_current = !!(how && String(how).startsWith('social:') && fresh && me.login_caps.social);
    return me;
  }
  // 이 세션이 소셜로 들어온 것인가 (시간 제한 없음 · 사장님 2026-12-11 세션이 만든 규정 삭제)
  function socialFresh(req) {
    if (!req.sessionHash) return false;
    const s = db.prepare(`SELECT login_how FROM auth_sessions WHERE token_hash = ?`).get(req.sessionHash);
    return s && s.login_how && String(s.login_how).startsWith('social:') ? s.login_how : null;
  }

  const r = express.Router();

  // ---------- 대리점 코드 4자리 (세션 D 설계 스텝 docs/대리점코드_로그인.md · 사장님 2026-12-16) ----------
  const 코드모양 = /^\d{4}$/;
  const 대리점코드 = (agencyId) => (agencyId ? (db.prepare('SELECT code FROM org_agency_codes WHERE agency_id = ?').get(Number(agencyId)) || {}).code || null : null);
  const 코드대리점 = (code) => (코드모양.test(String(code || '')) ? (db.prepare('SELECT agency_id FROM org_agency_codes WHERE code = ?').get(String(code)) || {}).agency_id || null : null);
  // 새 대리점 계정 아이디 앞에 '코드-' (코드가 있을 때만 · 이미 붙어 있으면 그대로)
  const 코드붙이기 = (login, agencyId) => { const c = 대리점코드(agencyId), l = String(login || ''); return c && !l.startsWith(c + '-') ? c + '-' + l : l; };
  // 대리점 주소에서 연 로그인: '코드-아이디' 먼저 · 없으면 아이디 그대로인 계정 중 그 대리점 사람만 · 둘 다 이 PC에 없으면 '코드-아이디'(웹 장부에 물어봄)
  function 대리점로그인아이디(code, id) {
    const ag = 코드대리점(code);
    if (!ag) return { 막음: true };
    const 붙인 = code + '-' + id;
    if (db.prepare('SELECT 1 FROM auth_users WHERE login_id = ?').get(붙인)) return { login_id: 붙인 };
    const 그대로 = db.prepare('SELECT agency_id FROM auth_users WHERE login_id = ?').get(id);
    if (그대로) return Number(그대로.agency_id) === Number(ag) ? { login_id: id } : { 막음: true };
    if (!RN.now(db, 붙인)) { const 바뀐 = RN.now(db, id); if (바뀐) return Number(바뀐.agency_id) === Number(ag) ? { login_id: id } : { 막음: true }; }
    return { login_id: 붙인 };
  }
  r.get('/agency-name', awrap((req) => {
    const ag = 코드대리점(req.query.code);
    const row = ag && db.prepare('SELECT * FROM system_agencies WHERE id = ?').get(ag);
    if (!row || ['해지', 'closed', 'inactive'].includes(String(row.status || ''))) throw err(404, '없는 대리점 코드입니다');
    return { name: row.name };
  }));

  r.post('/login', awrap(async (req, res) => {
    const ip = req.ip || '';
    let login_id = String((req.body || {}).login_id || '').trim();
    const password = String((req.body || {}).password || '');
    if (!login_id || !password) throw err(400, '아이디와 비밀번호를 입력하세요');
    const agency_code = String((req.body || {}).agency_code || '').trim();
    if (agency_code) {   // 대리점 주소에서 연 로그인 (없으면 지금과 똑같음 · 10001 그대로)
      const 찾음 = 대리점로그인아이디(agency_code, login_id);
      if (찾음.막음) { await pw.verify(password, pw.DUMMY); log(agency_code + '-' + login_id, null, false, 'no_user', ip); throw err(401, '아이디 또는 비밀번호가 맞지 않습니다'); }
      login_id = 찾음.login_id;
    }

    // 🗂 장부 하나 (사장님 2026-12-15): 이 PC 는 웹 장부에 먼저 물음 → 맞으면 이 PC 계정을 웹과 같게 · 웹이 틀리다면 안 들어감 · 웹에 못 닿으면 이 PC 장부
    // 사번이 바뀐 사람이 예전 아이디로 들어오면: 비밀번호까지 맞을 때만 새 아이디를 알려 줌 (예전 아이디로 새 계정이 생기지 않게 여기서 끝냄 · 2026-12-18)
    if (!db.prepare('SELECT 1 FROM auth_users WHERE login_id = ?').get(login_id)) {
      const 바뀐 = RN.now(db, login_id);
      if (바뀐) {
        const 맞음 = (await pw.verify(password, 바뀐.password_hash)) || (바뀐.first_pw && password === RN.bare(login_id));
        log(login_id, 바뀐.id, false, 'renamed', ip);
        throw err(401, 맞음 && 바뀐.active ? `아이디가 ${RN.bare(바뀐.login_id)}(으)로 바뀌었어요. 새 아이디로 로그인해 주세요${바뀐.first_pw ? '. 처음 비밀번호도 새 아이디와 같아요' : ''}` : '아이디 또는 비밀번호가 맞지 않습니다');
      }
    }
    const 웹 = LG.켜짐() ? await 장부확인(login_id, password) : null;
    if (웹 && !웹.ok) { log(login_id, null, false, 'ledger_' + 웹.status, ip); throw err(웹.status === 403 ? 403 : 401, (웹.status === 403 || /로 바뀌었어요/.test(웹.error || '')) && 웹.error ? 웹.error : '아이디 또는 비밀번호가 맞지 않습니다'); }
    if (웹 && 웹.ok && 웹.me) await 장부맞추기(login_id, password, 웹.me);
    const row = db.prepare(`SELECT u.*, (u.locked_until > datetime('now','localtime')) AS locked, a.status AS agent_status
      FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.login_id = ?`).get(login_id);
    if (!row) {
      await pw.verify(password, pw.DUMMY);
      log(login_id, null, false, 'no_user', ip);
      throw err(401, '아이디 또는 비밀번호가 맞지 않습니다');
    }
    const ok = await pw.verify(password, row.password_hash);
    if (!ok) {
      log(login_id, row.id, false, 'bad_password', ip);
      throw err(401, '아이디 또는 비밀번호가 맞지 않습니다');
    }
    // 비밀번호는 맞음 — 계정 상태 확인
    const block = loginBlock(row);
    if (block) { log(login_id, row.id, false, block.code, ip); throw err(403, block.message); }
    const me = finishLogin(req, res, row, null);
    if ((req.body || {}).remember) rememberDevice(req, res, row.id);
    return me;
  }));

  // 이 PC 에서 아이디가 바뀐 사람: 웹 장부가 새 아이디를 아직 모르면 예전 아이디로 물음 (2026-12-18 · core/login-rename)
  //   처음 비밀번호인 사람은 이 PC 처음 비밀번호(새 사번)가 기준이라 이 PC 장부로 봄(null)
  async function 장부확인(login_id, password) {
    const 웹 = await LG.확인(login_id, password).catch(() => null);
    if (!웹 || 웹.ok || 웹.status !== 401) return 웹;
    const 나 = db.prepare('SELECT id, first_pw FROM auth_users WHERE login_id = ?').get(login_id);
    const 예전 = 나 ? RN.olds(db, 나.id)[0] : null;
    if (!예전 || 예전 === login_id) return 웹;
    if (나.first_pw && password === RN.bare(login_id)) return null;
    const 웹2 = await LG.확인(예전, password).catch(() => null);
    return 웹2 && 웹2.ok && 웹2.me && 웹2.me.must_change_pw ? 웹 : 웹2;   // 웹에 남은 처음 비밀번호(예전 사번)로는 안 들어감
  }
  async function 장부바꾸기(나, current, next) {
    const 웹 = await LG.바꾸기(나.login_id, current, next).catch(() => null);
    if (!웹 || 웹.ok || 웹.status !== 401) return 웹;
    const 예전 = RN.olds(db, 나.id)[0];
    if (!예전 || 예전 === 나.login_id) return 웹;
    const 처음 = db.prepare('SELECT first_pw FROM auth_users WHERE id = ?').get(나.id).first_pw;
    return LG.바꾸기(예전, 처음 ? RN.bare(예전) : current, next).catch(() => null);
  }

  // 웹 장부에서 받은 사람으로 이 PC 계정을 맞춤 (비밀번호는 방금 웹이 맞다고 한 값 그대로 · 새로 만들지 않음)
  async function 장부맞추기(login_id, password, me) {
    const hash = await pw.hash(password), o = me.org || {};
    RN.follow(db, login_id, me.prev_logins, LR.current().owner_id);   // 웹에서 먼저 아이디가 바뀐 사람 → 이 PC 예전 계정을 그대로 이어 씀
    const cur = db.prepare('SELECT id FROM auth_users WHERE login_id = ?').get(login_id);
    const 칸 = [me.role, me.name || null, me.must_change_pw ? 1 : 0, o.사업장 || null, o.직급 || null, o.직책 || null, o.부서 || null];
    if (cur) db.prepare(`UPDATE auth_users SET password_hash = ?, role = ?, display_name = COALESCE(?, display_name), first_pw = ?, org_site = ?, org_grade = ?, org_duty = ?, org_dept = ?,
      active = 1, failed_count = 0, locked_until = NULL, updated_at = datetime('now','localtime') WHERE id = ?`).run(hash, ...칸, cur.id);
    else if (![ROLES.FC, '조직장'].includes(me.role)) db.prepare(`INSERT INTO auth_users (password_hash, role, display_name, first_pw, org_site, org_grade, org_duty, org_dept, login_id) VALUES (?,?,?,?,?,?,?,?,?)`).run(hash, ...칸, login_id);
  }

  // ---------- 이 컴퓨터 기억 (core/device-keys) ----------
  function rememberDevice(req, res, userId) {
    const old = DK.readCookie(req.headers.cookie);
    if (old) DK.revokeToken(db, old, '새로 기억');
    const k = DK.issue(db, userId, req.get('user-agent'));
    res.cookie(DK.COOKIE, k.token, { ...DK.cookieOpts(req.secure), maxAge: k.days * 864e5 });
    return k;
  }
  const dropDevice = (req, res) => res.clearCookie(DK.COOKIE, DK.cookieOpts(req.secure));
  // 로그인 화면이 열릴 때: 기억한 컴퓨터면 바로 들어감
  // ---------- 로그인 규칙 (클로 프로 '로그인 규칙' 칸 · 사장님 2026-12-11) ----------
  r.get('/rules', awrap((req) => ({ 규칙: LR.current(), 안내: LR.ruleText(), 처음값: LR.DEFAULTS, 다른규칙: LR.다른규칙(), 기록: req.user && req.user.role === ROLES.CLO ? LR.log(db) : undefined })));
  r.put('/rules', requireLogin, awrap((req) => {
    if (req.user.role !== ROLES.CLO) throw err(403, '로그인 규칙은 클로 컴퍼니 관리자만 바꿉니다');
    const 규칙 = LR.save(db, req.body || {}, req.user.login_id);
    log(req.user.login_id, req.user.id, true, 'rules_change', req.ip);
    return { 규칙, 안내: LR.ruleText(), 기록: LR.log(db) };
  }));

  r.post('/device-login', awrap((req, res) => {
    const token = DK.readCookie(req.headers.cookie);
    if (!token) throw err(401, '기억한 로그인 정보가 없습니다');
    let d;
    try { d = DK.use(db, token, loginBlock); } catch (e) { if (e.status === 401 || !String(e.message).includes('잠')) dropDevice(req, res); log(null, null, false, 'device_fail', req.ip); throw e; }
    res.cookie(DK.COOKIE, token, { ...DK.cookieOpts(req.secure), maxAge: d.days * 864e5 }); // 쿠키 기간도 연장
    return finishLogin(req, res, d.row, 'device');
  }));
  r.get('/devices', requireLogin, awrap((req) => ({ days: DK.daysFor(db, req.user.id), devices: DK.list(db, req.user.id, DK.readCookie(req.headers.cookie)) })));
  r.post('/devices', requireLogin, awrap((req, res) => { const k = rememberDevice(req, res, req.user.id); log(req.user.login_id, req.user.id, true, 'device_remember', req.ip); return { ok: true, days: k.days, devices: DK.list(db, req.user.id) }; }));
  r.delete('/devices/:id', requireLogin, awrap((req) => { DK.revokeOne(db, req.user.id, req.params.id); return { devices: DK.list(db, req.user.id) }; }));
  r.delete('/devices', requireLogin, awrap((req, res) => { DK.revokeAll(db, req.user.id); dropDevice(req, res); return { devices: [] }; }));

  // 시험용 바로 들어가기 (2026-12-08 사장님 요청) — 서버를 STEP_TEST_LOGIN=1 로 켰고, 이 PC(127.0.0.1)에서 연 화면일 때만.
  // 비밀번호 없이 들어가므로 실제 운영 · 다른 PC 접속에서는 절대 켜지 않는다. 들어간 기록은 로그인 기록에 'test_login' 으로 남긴다.
  // 같은 PC = 소켓이 127.0.0.1 이고, 누가 대신 넘겨준 요청이 아닐 때만 (X-Forwarded-For · Forwarded 가 붙으면 바깥 손님을 넘긴 것 · 2026-12-11)
  const isLocal = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !req.headers['x-forwarded-for'] && !req.headers.forwarded;
  const testOn = (req) => process.env.STEP_TEST_LOGIN === '1' && isLocal(req);
  // 이 PC 저절로 들어가기 (사장님 2026-12-15 "내 컴퓨터에서 되는 모든 로그인은 자동으로" · 마이설계총괄 경유 · clopro-rules)
  //   GET /api/auth/pc-login?next=<이 PC 주소> → 10001 로 진짜 세션(쿠키 clo_sid · localhost 는 포트끼리 쿠키를 같이 씀) → next 로 돌아감
  //   켜지는 때: 웹 서버(Render)가 아님 · CLO_PC_AUTO_LOGIN 이 '0' 이 아님 · 브라우저가 이 PC 에서 4900 에 바로 연 것
  //     (소켓 127.0.0.1/::1 · 넘겨준 표시(X-Forwarded-For · Forwarded · X-Real-IP) 없음 · Host 가 localhost/127.0.0.1 · 브라우저 주소창 이동(sec-fetch-mode: navigate))
  //   휴대폰(172.30.x.x) · 웹 · 다른 서버가 대신 부른 요청은 404 — 지금처럼 로그인. 들어간 기록은 로그인 기록에 'pc_auto'
  const pc켜짐 = () => !process.env.RENDER && !process.env.RENDER_SERVICE_ID && process.env.NODE_ENV !== 'production' && process.env.STEP_COOKIE_SECURE !== '1' && process.env.CLO_PC_AUTO_LOGIN !== '0';   // 웹(게이트웨이: RENDER · NODE_ENV=production · 보안 쿠키)은 셋 중 하나만 있어도 꺼짐
  const 이PC주소 = (v) => { try { const u = new URL(String(v)); return (u.protocol === 'http:' || u.protocol === 'https:') && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname); } catch { return false; } };
  const pc바로 = (req) => pc켜짐() && isLocal(req) && !req.headers['x-real-ip']
    && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host || '')) && req.headers['sec-fetch-mode'] === 'navigate';
  r.get('/pc-login', awrap((req, res) => {
    if (!pc바로(req)) throw err(404, '없는 주소입니다');
    const next = 이PC주소(req.query.next) ? String(req.query.next) : null;
    if (!req.user) {
      const row = db.prepare(`SELECT * FROM auth_users WHERE login_id = '10001' AND active = 1`).get();
      if (!row) throw err(404, '10001 계정이 없어요');
      finishLogin(req, res, row, 'pc_auto');
    }
    if (next) { res.redirect(302, next); return undefined; }
    return { ok: true, login_id: req.user ? req.user.login_id : '10001' };
  }));
  r.get('/pc-login/on', awrap(() => ({ on: pc켜짐() })));   // 화면이 '이 PC 저절로'를 써 볼지 (판단은 /pc-login 이 다시 함)
  r.get('/test-mode', awrap((req) => {
    if (!testOn(req)) return { on: false };
    const users = db.prepare(`SELECT u.login_id, u.role, COALESCE(u.display_name, a.name, u.login_id) AS name
      FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id
      WHERE u.active = 1 AND u.role IN (${LOGIN_ROLES.map(() => '?').join(',')}) ORDER BY u.id LIMIT 8`).all(...LOGIN_ROLES);
    return { on: true, users };
  }));
  r.post('/test-login', awrap((req, res) => {
    if (!testOn(req)) throw err(404, '없는 주소입니다');
    const login_id = String((req.body || {}).login_id || '').trim();
    const row = db.prepare(`SELECT * FROM auth_users WHERE login_id = ? AND active = 1`).get(login_id);
    if (!row || !LOGIN_ROLES.includes(row.role) || (SPLIT && row.role === ROLES.CLO)) throw err(400, '들어갈 수 없는 계정입니다');
    db.prepare(`UPDATE auth_users SET last_login_at = datetime('now','localtime') WHERE id = ?`).run(row.id);
    log(login_id, row.id, true, 'test_login', req.ip || '');
    newSession(req, res, row.id, 'test_login');
    const u = loadUser(db, row.id);
    return publicMe(db, u, buildReqUser(db, u));
  }));

  // 시험 모드(이 PC)에서는 첫 비밀번호 바꾸기 창을 띄우지 않는다 — 운영에서는 그대로
  r.get('/me', requireLogin, awrap((req) => {
    const u = loadUser(db, req.user.id);
    const how = socialFresh(req);
    const me = withLoginExtras(publicMe(db, u, req.user), u, how, !!how);
    if (testOn(req)) me.must_change_pw = false;
    return me;
  }));

  // 본인 이름 고치기 { name } — 메인 창 맨 위 줄 '내 정보' 창(창고 36 내 정보 줄 · 한공구 MyInfoModal 에서 뗌 · 2026-12-14 사장님)
  //   아이디(사번) · 역할 · 사업장 · 직급은 본인이 못 고침(직원 등록에서) · 처음 비밀번호 상태면 먼저 비밀번호부터
  r.put('/me', requireLogin, awrap((req) => {
    const name = String((req.body || {}).name ?? '').trim();
    if (!name) throw err(400, '이름을 넣어 주세요');
    if (name.length > 30) throw err(400, '이름은 30자까지예요');
    const f = db.prepare('SELECT first_pw, login_id FROM auth_users WHERE id = ?').get(req.user.id);
    if (f && f.first_pw && f.login_id !== LR.current().owner_id) throw err(403, '처음 비밀번호를 새 비밀번호로 바꾼 뒤에 쓸 수 있어요');
    db.prepare(`UPDATE auth_users SET display_name = ?, updated_at = datetime('now','localtime') WHERE id = ?`).run(name, req.user.id);
    log(req.user.login_id, req.user.id, true, 'name_change', req.ip || '');
    return { ok: true, name };
  }));

  // 아이디·비밀번호 찾기(휴대폰 본인인증) · 소셜 로그인 — 같은 시험 모드 판단(testOn)을 모의 인증에도 쓴다
  const ctx = { db, r, testOn, log, err, awrap, requireLogin, pw, ROLES, LOGIN_ROLES, loginBlock, finishLogin, parseCookies, LM };
  require('./recovery')(ctx);
  require('./social')(ctx);
  require('./passkey')(ctx);   // 지문 · 얼굴 로그인 (core/passkey, A 방법)

  // ---------- 마이설계 사용 (조직 단위 켜기) ----------
  // 마이설계 서버가 묻는 주소: 로그인한 계정이 마이설계를 쓸 수 있나 + 어느 창(admin·fc)
  // (같은 PC 의 마이설계 서버는 브라우저가 보낸 step_sid 쿠키를 그대로 붙여 이 주소를 부르면 된다)
  r.get('/mysolve', requireLogin, awrap((req) => mysolve.forUser(db, req.user.id)));
  // 조직 관리 화면용: 조직마다 켜짐 · 실제 사용 · 내가 바꿀 수 있나
  // 조직장 FC 창: 산하 FC 목록(사번 · 이름 · 소속, 마이설계 사용이 켜진 FC만) — 그 FC 고객 보기는 마이설계 쪽에서 agent_id 로
  r.get('/mysolve/team', requireLogin, awrap((req) => mysolve.teamFor(db, req.user.id)));
  r.get('/mysolve/units', requireLogin, awrap((req) => mysolve.listFor(db, req.user)));
  r.put('/mysolve/units/:id', requireLogin, awrap((req) => mysolve.set(db, req.user, req.params.id, !!(req.body || {}).on)));
  r.get('/mysolve/log', requireLogin, scope.requireRole(ROLES.ADMIN), awrap(() => db.prepare(`SELECT l.*, o.name AS unit_name FROM auth_mysolve_log l LEFT JOIN org_units o ON o.id = l.unit_id ORDER BY l.id DESC LIMIT 300`).all()));

  // ---------- '이 사람 누구?' 짧게 사는 토큰 (core/auth-token, 설계: src/auth/토큰설계.md) ----------
  // 발급: 로그인한 브라우저가 { aud:'mysolve' } 로 받음. 확인: 쓰는 프로그램 서버가 묻는 주소 — 지금은 이 PC(127.0.0.1)에서만.
  // 바깥 공개 주소 · CORS 는 사장님 · 창고 설정 확인 뒤에 연다.
  r.post('/token', requireLogin, awrap((req) => AT.issue(db, { userId: req.user.id, sessionHash: req.sessionHash, aud: String((req.body || {}).aud || ''), ttlSec: (req.body || {}).ttl })));
  // 클로 로그인(2026-12-11): 같은 PC가 아니면 '서버끼리 비밀값'으로만 — 환경변수 CLO_VERIFY_SECRETS="han:값,gugak:값,mysolve:값"
  //   받는 프로그램이 머리 X-Clo-Secret 에 자기 값을 넣고, aud 가 그 프로그램 이름과 같아야 함(값마다 aud 하나, 16자 이상).
  const 서버비밀 = (req, aud) => {
    const got = String(req.get('x-clo-secret') || '');
    if (!got || !aud) return false;
    return String(process.env.CLO_VERIFY_SECRETS || '').split(',').map((s) => s.trim()).filter(Boolean).some((e) => {
      const i = e.indexOf(':'); if (i < 1) return false;
      const a = e.slice(0, i), v = Buffer.from(e.slice(i + 1)), g = Buffer.from(got);
      return a === aud && v.length >= 16 && v.length === g.length && crypto.timingSafeEqual(v, g);
    });
  };
  // 직원 사업장 · 직급 · 직책 · 부서 (화면 권한 창고 33 이 '누가 누구 아래인가'를 판단) — 토큰 확인과 같은 길: 같은 PC 또는 X-Clo-Secret(aud) · 새 비밀값 없음
  //   GET /api/auth/staff-org?aud=mysolve → [{ 아이디, 이름, 역할, 사용, 사업장, 직급, 직책, 부서 }] (4칸 중 하나라도 있는 계정만 · 개인정보 없음)
  r.get('/staff-org', awrap((req) => {
    if (!isLocal(req) && !서버비밀(req, String(req.query.aud || ''))) throw err(404, '없는 주소입니다');
    return db.prepare(`SELECT login_id, display_name, role, active, org_site, org_grade, org_duty, org_dept FROM auth_users WHERE COALESCE(org_site, org_grade, org_duty, org_dept) IS NOT NULL ORDER BY login_id`).all()
      .map((r) => ({ 아이디: r.login_id, 이름: r.display_name || null, 역할: r.role, 사용: !!r.active, 사업장: r.org_site, 직급: r.org_grade, 직책: r.org_duty, 부서: r.org_dept }));
  }));
  // 🔑 화면 권한 한곳 (창고 33 center · 사장님 2026-12-14) — 모든 프로그램의 메뉴 × 직원을 여기 한 곳에서 (저장 자리는 사장님_정할거 [대기] · 옮기기 쉽게 src/screen-center 로 나눔)
  //   프로그램 서버: 같은 PC 또는 X-Clo-Secret(aud = 프로그램) — 토큰 확인과 같은 길 · 새 비밀값 없음 · 직원 = auth_users 4칸(사업장 · 직급 · 직책 · 부서)
  const 화면한곳 = require('../screen-center/center')(db, {
    맨위: () => [LR.current().owner_id],
    직원: (아이디) => { const u = db.prepare('SELECT active, org_site, org_grade, org_duty, org_dept FROM auth_users WHERE lower(login_id) = lower(?)').get(String(아이디 || '')); return u ? { 사업장: u.org_site, 직급: u.org_grade, 직책: u.org_duty, 부서: u.org_dept, 상태: u.active ? '재직' : '퇴사' } : null; },
    직원목록: () => db.prepare('SELECT login_id, display_name FROM auth_users WHERE active = 1 AND role = ? ORDER BY login_id').all(ROLES.CLO).map((u) => ({ 아이디: u.login_id, 이름: u.display_name || u.login_id })),
    지금: () => new Date().toISOString(),
  });
  require('../screen-center/center-routes')(r, { 한곳: 화면한곳, 나: (req) => (req.user ? req.user.login_id : null), 서버인가: (req, p) => isLocal(req) || !!서버비밀(req, String(p || '')) });
  r.post('/token/verify', awrap((req) => {
    if (!isLocal(req) && !서버비밀(req, String((req.body || {}).aud || ''))) throw err(404, '없는 주소입니다');
    const b = req.body || {};
    const who = AT.verify(db, b.token || String(req.get('authorization') || '').replace(/^Bearer\s+/i, ''), { aud: b.aud ? String(b.aud) : undefined });
    if (!who) throw err(401, '토큰이 없거나 만료되었습니다');
    return who;
  }));

  // 스텝 → 조직 · FC 받기 (세션 D · 2026-12-11, 스텝 src/auth/clo-mode.js 의 syncOnce 가 바뀔 때만 보냄)
  // 같은 PC면 그냥, 아니면 X-Clo-Secret(aud=step). 로그인에 필요한 칸만 받고, 나머지 칸(생년월일 · 주소 · 계좌 등)은 비움.
  // use_mysolve(마이설계 사용)는 클로 로그인이 원본이라 그대로 둠.
  const SYNC_OK = {
    org_agency_codes: ['agency_id', 'code'],   // 대리점 코드 4자리 (세션 D · 2026-12-16 · 스텝 4a7a87b 부터 보냄)
    org_units: ['id', 'code', 'name', 'level', 'type', 'parent_id', 'manager_id', 'status', 'agency_id'],
    agents: ['id', 'emp_no', 'name', 'phone', 'org_unit_id', 'position', 'status', 'planner_code', 'agency_id'],
    system_agencies: ['id', 'name', 'kind', 'root_unit_id', 'agent_id', 'admin_user_id'],
    org_empno_managers: ['agency_id', 'user_id'], // 사번 담당자 (사장님 2026-12-18 · core/login-rename 이 봄)
  };
  const SYNC_SETTINGS = ['company_agency_id', 'company_name', 'split_from'];

  // 스텝 대리점 승인 → 맨 위 관리자 계정 (세션 D · 2026-12-11, 세션 E 요청). 클로 컴퍼니 관리자 로그인(clo_sid)으로만.
  // 몸통 { login_id, role?(본사관리자|조직장), agent_id?, agency_id, display_name?, phone?(휴대폰), methods?, open_unit_id? }
  // 대리점은 '지금 보는 대리점'이 아니라 몸통의 agency_id. open_unit_id 가 있으면 그 맨 위 조직의 마이설계 첫 켜기도 같이.
  // 조직 · FC 는 먼저 /sync/org 로 와 있어야 함. 돌려줌 { id, login_id, role, agent_id, agency_id, temp_password(한 번만), methods, mysolve }
  r.post('/approvals/account', requireLogin, awrap((req) => {
    const b = req.body || {};
    const agencyId = Number(b.agency_id) || 0;
    if (!agencyId) throw err(400, '대리점 번호(agency_id)가 필요합니다');
    if (T.on(db) && !db.prepare('SELECT 1 FROM system_agencies WHERE id = ?').get(agencyId)) throw err(400, '클로 로그인에 아직 없는 대리점입니다 — 조직을 먼저 보내 주세요');
    const made = LM.createAgencyAdmin(db, req.user.id, { ...b, login_id: 코드붙이기(b.login_id, agencyId), agency_id: agencyId, ip: req.ip });   // 대리점 코드 있으면 '코드-아이디'
    let ms = null;
    if (b.open_unit_id != null && b.open_unit_id !== '') {
      try { ms = mysolve.openRoot(db, req.user.id, Number(b.open_unit_id)); }
      catch (e) { ms = { on: false, error: e.message }; }
    }
    const u = db.prepare('SELECT id, login_id, role, agent_id, agency_id FROM auth_users WHERE id = ?').get(made.user_id);
    return { ...u, temp_password: made.temp_password, methods: made.methods, first_login: made.first_login, mysolve: ms };
  }));

  r.post('/sync/org', awrap((req) => {
    if (!isLocal(req) && !서버비밀(req, 'step')) throw err(404, '없는 주소입니다');
    const b = req.body || {};
    const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
    const cols = (t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
    const counts = {};
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('BEGIN');
    try {
      const keepMysolve = has('org_units') && cols('org_units').has('use_mysolve')
        ? new Map(db.prepare('SELECT id, use_mysolve FROM org_units').all().map((x) => [x.id, x.use_mysolve])) : null;
      for (const [t, ok] of Object.entries(SYNC_OK)) {
        if (!Array.isArray(b[t]) || !has(t)) continue;
        const c = cols(t), use = ok.filter((x) => c.has(x));
        db.exec(`DELETE FROM ${t}`);
        const ins = db.prepare(`INSERT INTO ${t} (${use.map((x) => `"${x}"`).join(',')}) VALUES (${use.map(() => '?').join(',')})`);
        for (const row of b[t]) ins.run(...use.map((x) => (row[x] === undefined ? null : row[x])));
        counts[t] = b[t].length;
      }
      if (keepMysolve && Array.isArray(b.org_units)) {
        const up = db.prepare('UPDATE org_units SET use_mysolve = ? WHERE id = ?');
        for (const [id, v] of keepMysolve) up.run(v ?? 0, id);
      }
      if (Array.isArray(b.step_settings) && has('step_settings')) {
        const up = db.prepare(`INSERT INTO step_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
        const del = db.prepare('DELETE FROM step_settings WHERE key = ?');
        const got = new Map(b.step_settings.filter((x) => x && SYNC_SETTINGS.includes(x.key)).map((x) => [x.key, x.value]));
        for (const k of SYNC_SETTINGS) { if (got.has(k)) up.run(k, String(got.get(k))); else del.run(k); }
      }
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw err(400, '조직 받기 실패: ' + e.message); }
    finally { db.exec('PRAGMA foreign_keys = ON'); }
    return { ok: true, counts };
  }));

  r.post('/logout', awrap((req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) db.prepare(`DELETE FROM auth_sessions WHERE token_hash = ?`).run(sha256(token));
    setCookie(res, '', 0);
    const dk = DK.readCookie(req.headers.cookie); // 로그아웃 = 이 컴퓨터 기억도 끊음 (한공구와 같음)
    if (dk) { DK.revokeToken(db, dk, '로그아웃'); res.clearCookie(DK.COOKIE, DK.cookieOpts(req.secure)); }
    return { ok: true };
  }));



  // 본인 비밀번호 변경: { current, next } — 성공하면 다른 기기의 세션은 모두 끊는다
  // 대리점이 ① 소셜 로그인을 켰고 이 세션이 소셜로 막(15분 안) 들어왔으면 current 없이도 됨 = 비밀번호를 잊은 사람이 혼자 새로 정하는 길
  r.post('/password', requireLogin, awrap(async (req) => {
    const { current, next } = req.body || {};
    const row = db.prepare(`SELECT password_hash FROM auth_users WHERE id = ?`).get(req.user.id);
    const viaSocial = !current && socialFresh(req) && LM.allows(db, req.user.id, 'social');
    if (!viaSocial) {
      if (!(await pw.verify(String(current || ''), row.password_hash))) throw err(400, '지금 비밀번호가 맞지 않습니다');
      if (String(next) === String(current)) throw err(400, '지금과 다른 비밀번호를 정하세요');
    }
    const bad = pw.checkStrength(next);
    if (bad) throw err(400, bad);
    // 사번(처음 비밀번호)과 같은 비밀번호는 안 받음 (사장님 2026-12-17 "처음 로그인하면 비밀번호 바꾸게 해")
    if (String(next) === String(req.user.login_id).replace(/^\d{4}-/, '') || String(next) === String(req.user.login_id)) throw err(400, '사번(아이디)과 다른 비밀번호를 정하세요');
    // 🗂 장부 하나: 이 PC 에서 바꾸면 웹 장부에서 먼저 바꿈 (사장님 2026-12-15) · 웹에 못 닿으면 이 PC 만 바뀌고, 다음에 웹에 닿는 로그인 때 웹 값으로 다시 맞춰짐
    if (LG.켜짐() && !viaSocial) {
      const w = await 장부바꾸기(req.user, String(current || ''), String(next));
      if (w && !w.ok) throw err(400, w.error || '지금 비밀번호가 맞지 않습니다');
    }
    db.prepare(`UPDATE auth_users SET password_hash = ?, must_change_pw = 0, first_pw = 0, failed_count = 0, locked_until = NULL, pw_changed_at = datetime('now','localtime'),
      updated_at = datetime('now','localtime') WHERE id = ?`).run(await pw.hash(next), req.user.id);
    db.prepare(`DELETE FROM auth_sessions WHERE user_id = ? AND token_hash <> ?`).run(req.user.id, req.sessionHash);
    if (viaSocial) db.prepare(`UPDATE auth_sessions SET login_how = 'social_pw_set' WHERE token_hash = ?`).run(req.sessionHash); // 한 번만
    LM.markTempChanged(db, req.user.id);
    log(req.user.login_id, req.user.id, true, viaSocial ? 'pw_set_after_social' : 'pw_change', req.ip || '');
    return { ok: true };
  }));

  // ---------- 대리점별 로그인 · 비밀번호 찾기 방식 (core/login-methods) ----------
  // ?agency_id= 는 클로 컴퍼니 관리자만 (없으면 내 대리점)
  const pickAgency = (req) => (req.user.role === ROLES.CLO && req.query.agency_id != null && req.query.agency_id !== ''
    ? Number(req.query.agency_id) : LM.agencyOf(db, req.user.id));
  r.get('/login-methods', requireLogin, awrap((req) => {
    const ag = pickAgency(req);
    const m = LM.get(db, ag);
    return { agency_id: ag, methods: m, caps: LM.capsOf(m), labels: LM.LABELS, defaults: LM.DEFAULTS, can_edit: LM.canSet(db, req.user.id, ag),
      device_days: LM.deviceDays(db, ag), device_max: LM.DEVICE_MAX, log: LM.canSet(db, req.user.id, ag) ? LM.settingsLog(db, ag, 20) : [] };
  }));
  r.put('/login-methods', requireLogin, awrap((req) => {
    const ag = pickAgency(req);
    const b = req.body || {};
    const m = {};
    for (const k of LM.METHODS) if (b[k] !== undefined) m[k] = !!b[k];
    const before = LM.get(db, ag);
    const after = LM.set(db, req.user.id, ag, m);
    log(req.user.login_id, req.user.id, true, `login_methods:${ag}:${LM.METHODS.filter((k) => before[k] !== after[k]).map((k) => `${k}=${after[k] ? 1 : 0}`).join(',') || '그대로'}`, req.ip || '');
    return { agency_id: ag, methods: after, caps: LM.capsOf(after), labels: LM.LABELS, defaults: LM.DEFAULTS, can_edit: true,
      device_days: LM.deviceDays(db, ag), device_max: LM.DEVICE_MAX, log: LM.settingsLog(db, ag, 20) };
  }));

  // ---------- 임시 비밀번호 발급 (상위 · 차상위 관리자 · 총무 · 본사관리자 · 클로) ----------
  // 비밀번호는 이 응답에서 한 번만 보이고, DB 에는 해시만 · 기록 표에는 누가 · 누구에게 · 언제만 남는다
  r.get('/temp-password/targets', requireLogin, awrap((req) => LM.tempTargets(db, req.user.id)));
  r.post('/temp-password/:id', requireLogin, awrap((req) => LM.issueTemp(db, req.user.id, Number(req.params.id), { ip: req.ip })));
  r.get('/temp-password/log', requireLogin, scope.requireRole(ROLES.ADMIN), awrap((req) => {
    const rows = db.prepare(`SELECT id, user_id, login_id, issuer_login, issuer_role, how, created_at, used_at, changed_at FROM auth_temp_pw_log ORDER BY id DESC LIMIT 300`).all();
    if (req.user.role === ROLES.CLO) return rows;
    const ag = LM.agencyOf(db, req.user.id);
    return rows.filter((x) => LM.agencyOf(db, x.user_id) === ag); // 자기 대리점 것만
  }));

  // ---------- 계정 관리 (본사관리자) ----------
  const admin = [requireLogin, scope.requireRole(ROLES.ADMIN)];
  // ---------- 개발자 역할 (사장님 결정 2026-12-17 '대리점 개발자') ----------
  // 대표 = 클로 프로 [스텝에 개설] · 스텝 승인으로 만든 맨 위 관리자 계정(createAgencyAdmin → 임시 비밀번호 기록 how='승인') 또는 system_agencies.admin_user_id
  const 대표인가 = (u) => {
    if (!u || !u.id) return false;
    if (db.prepare("SELECT 1 FROM auth_temp_pw_log WHERE user_id = ? AND how = '승인'").get(u.id)) return true;
    try { return !!db.prepare('SELECT 1 FROM system_agencies WHERE admin_user_id = ?').get(u.id); } catch { return false; }
  };
  // '개발자'를 주거나 빼는 것: 클로 컴퍼니 관리자, 또는 같은 대리점 대표만 — 그 밖은 403
  function 개발자권한(req, 대상대리점) {
    if (req.user.role === ROLES.CLO) return;
    const 내대리점 = db.prepare('SELECT agency_id FROM auth_users WHERE id = ?').get(req.user.id)?.agency_id;
    if (대표인가(req.user) && 내대리점 && Number(내대리점) === Number(대상대리점)) return;
    throw err(403, "'개발자' 역할은 클로 컴퍼니 관리자나 그 대리점 대표만 주고 뺄 수 있어요");
  }
  const USER_SQL = `SELECT u.id, u.login_id, u.display_name, u.role, u.agent_id, u.active, u.must_change_pw, u.phone,
      (SELECT GROUP_CONCAT(provider) FROM auth_social s WHERE s.user_id = u.id) AS socials,
      u.last_login_at, u.created_at, (u.locked_until > datetime('now','localtime')) AS locked,
      a.name AS agent_name, a.emp_no, a.position AS agent_position, o.name AS org_name
    FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id LEFT JOIN org_units o ON o.id = a.org_unit_id`;

  function checkUserInput(b, { creating }) {
    if (b.role !== undefined && !LOGIN_ROLES.includes(b.role)) throw err(400, `역할은 ${LOGIN_ROLES.join('·')} 중 하나입니다`);
    if (creating) {
      if (!/^[A-Za-z0-9._-]{3,40}$/.test(String(b.login_id || ''))) throw err(400, '아이디는 영문·숫자·._- 3~40자입니다');
      if (!b.role) throw err(400, '역할을 고르세요');
    }
    if (b.agent_id != null && b.agent_id !== '') {
      if (!db.prepare(`SELECT id FROM agents WHERE id = ?`).get(b.agent_id)) throw err(400, '없는 FC입니다');
    }
    normPhone(b.phone);
  }
  // 비밀번호 찾기용 휴대폰: 숫자만 저장, 비우면 null
  function normPhone(v) {
    const d = String(v || '').replace(/\D/g, '');
    if (d && !/^01\d{8,9}$/.test(d)) throw err(400, '휴대폰 번호를 정확히 입력해 주세요 (예: 010-1234-5678)');
    return d || null;
  }
  const needsAgent = (role) => role === ROLES.AGENT || role === ROLES.MANAGER;
  const activeOf = (role, exceptId) => db.prepare(`SELECT COUNT(*) AS n FROM auth_users WHERE role = ? AND active = 1 AND id <> ?`).get(role, exceptId).n;
  // 마지막 본사관리자 = 그 대리점 안에서 (대리점마다 한 명은 남아야 함)
  const activeAdmins = (exceptId) => db.prepare(`SELECT COUNT(*) AS n FROM auth_users WHERE role = ? AND active = 1 AND id <> ?
    AND COALESCE(agency_id, -1) = COALESCE((SELECT agency_id FROM auth_users WHERE id = ?), -1)`).get(ROLES.ADMIN, exceptId, exceptId).n;
  // 클로컴퍼니관리자 계정은 클로컴퍼니관리자만 만들고 · 바꾸고 · 비밀번호를 다시 주고 · 잠금을 풉니다 (본사관리자는 못 함)
  const guardClo = (req, ...roles) => {
    if (SPLIT && roles.includes(ROLES.CLO)) throw err(403, '따로 설치한 대리점에는 클로 컴퍼니 관리자 계정을 두지 않습니다');
    if (req.user.role !== ROLES.CLO && roles.includes(ROLES.CLO)) throw err(403, '클로 컴퍼니 관리자 계정은 클로 컴퍼니 관리자만 다룰 수 있습니다');
  };
  const roleOf = (id) => (db.prepare(`SELECT role FROM auth_users WHERE id = ?`).get(Number(id)) || {}).role;
  // 대리점 나누기(core/tenant): 계정 관리는 지금 보는 대리점 안만. 클로가 대리점을 안 골랐으면 클로 계정만. 대리점 하나 모드면 모두(지금처럼)
  const userScope = (req) => {
    if (!req.user.tenantOn) return { sql: '1=1', args: [] };
    if (req.user.tenant) return req.user.role === ROLES.CLO ? { sql: '(u.agency_id = ? OR u.role = ?)', args: [req.user.tenant, ROLES.CLO] } : { sql: 'u.agency_id = ?', args: [req.user.tenant] };
    return req.user.role === ROLES.CLO ? { sql: 'u.agency_id IS NULL AND u.role = ?', args: [ROLES.CLO] } : { sql: '0=1', args: [] };
  };
  const assertUserInScope = (req, id) => {
    const sc = userScope(req);
    if (!db.prepare(`SELECT 1 FROM auth_users u WHERE u.id = ? AND ${sc.sql}`).get(Number(id), ...sc.args)) throw err(404, '계정을 찾을 수 없습니다');
  };
  const assertAgentInScope = (req, agentId) => {
    if (agentId == null || !req.user.tenantOn) return;
    if (!(req.user.agencyAgentIds || []).includes(Number(agentId))) throw err(400, '없는 FC입니다');
  };

  // 사번 = 아이디 함께 바꾸기 (사장님 2026-12-18 · 그 대리점 대표 · 개발자 · 사번 담당자, 그리고 10001은 고른 대리점만 · core/login-rename)
  //   { changes: [{ agent_id | user_id, emp_no }], agency_id?(10001이 고른 대리점), dry_run? } → { changes: [{ user_id, agent_id, before, after, first_pw }], first_pw_count, no_account }
  //   스텝이 사번과 묶어서 부름. 쿠키를 못 싣는 웹 스텝은 X-Clo-Secret(aud=step) + by_user_id
  r.post('/users/rename', awrap(async (req) => {
    const b = req.body || {};
    const by = req.user ? req.user.id : b.by_user_id && 서버비밀(req, 'step') ? Number(b.by_user_id) : null;
    if (!by) throw err(401, '로그인이 필요합니다');
    const opt = { owner: LR.current().owner_id, 대표인가, agency_id: b.agency_id };
    if (b.dry_run) return RN.plan(db, by, b.changes, opt);
    const out = await RN.apply(db, by, b.changes, opt);
    const 나 = db.prepare('SELECT login_id FROM auth_users WHERE id = ?').get(by);
    log(나.login_id, by, true, `login_rename:${out.changes.length}`, req.ip || '');
    return out;
  }));

  r.get('/users', ...admin, awrap((req) => { const sc = userScope(req); return db.prepare(`${USER_SQL} WHERE ${sc.sql} ORDER BY u.active DESC, u.role, u.login_id`).all(...sc.args); }));

  // { login_id, role, agent_id?, display_name?, password? } — password 를 비우면 임시 비밀번호를 만들어 한 번만 돌려준다
  r.post('/users', ...admin, awrap(async (req) => {
    const b = req.body || {};
    checkUserInput(b, { creating: true });
    guardClo(req, b.role);
    const agent_id = b.agent_id === '' || b.agent_id == null ? null : Number(b.agent_id);
    if (needsAgent(b.role) && !agent_id) throw err(400, '조직장·FC 계정은 FC를 연결해야 합니다');
    assertAgentInScope(req, agent_id);
    // 새 계정의 대리점 = 지금 보는 대리점 (클로 계정은 비움 = 모든 대리점 위)
    const agency_id = b.role === ROLES.CLO ? null : req.user.tenantOn ? req.user.tenant : T.agencyOfAgent(db, agent_id) || LM.agencyOf(db, req.user.id) || null;
    if (req.user.tenantOn && b.role !== ROLES.CLO && !agency_id) throw err(400, '대리점을 먼저 골라 주세요');
    if (agent_id && db.prepare(`SELECT id FROM auth_users WHERE agent_id = ?`).get(agent_id)) throw err(400, '이 FC에게는 이미 계정이 있습니다');
    const 사번 = String(b.login_id);
    if (b.role !== ROLES.CLO && agency_id) b.login_id = 코드붙이기(b.login_id, agency_id);   // 대리점 계정 = '코드-사번' (코드 있을 때만 · 클로 계정은 그대로)
    if (db.prepare(`SELECT id FROM auth_users WHERE login_id = ?`).get(b.login_id)) throw err(400, '이미 있는 아이디입니다');
    if (RN.taken(db, b.login_id)) throw err(400, '다른 사람이 예전에 쓰던 아이디라 다시 쓸 수 없어요');
    // 직원 등록(창고 31 · 2026-12-11 사장님): first_pw_is_id → 처음 비밀번호 = 아이디 · 첫 로그인 직후 바꿔야만 씀
    const 처음아이디 = 사번 !== LR.current().owner_id;   // 처음 비밀번호 = 사번 · 어떤 경우라도 (사장님 결정 2026-12-17) · 사장님 아이디만 빼고
    let temp = null, password = 처음아이디 ? 사번 : b.password;   // 처음 비밀번호 = 화면에 보이는 사번(코드 앞붙임 전)
    if (처음아이디) { /* 아이디 그대로 · 바꾸기 전엔 못 씀 */ } else if (password) { const bad = pw.checkStrength(password); if (bad) throw err(400, bad); } else { temp = password = pw.randomPassword(10); }
    if (b.role === ROLES.DEV) 개발자권한(req, agency_id);
    const o = 조직칸(b, {});
    const rr = db.prepare(`INSERT INTO auth_users (login_id, password_hash, display_name, role, agent_id, phone, must_change_pw, agency_id, first_pw, org_site, org_grade, org_duty, org_dept) VALUES (?,?,?,?,?,?,1,?,?,?,?,?,?)`)
      .run(String(b.login_id), await pw.hash(password), b.display_name || null, b.role, agent_id, normPhone(b.phone), agency_id, 처음아이디 ? 1 : 0, o.org_site, o.org_grade, o.org_duty, o.org_dept);
    const row = db.prepare(`${USER_SQL} WHERE u.id = ?`).get(rr.lastInsertRowid);
    if (temp) LM.logTemp(db, { userId: row.id, issuer: req.user.id, how: '새 계정', ip: req.ip });
    return temp ? { ...row, temp_password: temp } : row;
  }));

  // 직원 등록(창고 31)이 넘기는 4칸 { org_site, org_grade, org_duty, org_dept } — 안 넘긴 칸은 그대로
  const 조직칸 = (b, cur) => Object.fromEntries(['org_site', 'org_grade', 'org_duty', 'org_dept'].map((k) => [k, b[k] === undefined ? (cur[k] ?? null) : (String(b[k] || '').trim().slice(0, 60) || null)]));
  // { role?, agent_id?, display_name?, active?, org_site?, org_grade?, org_duty?, org_dept? }
  r.put('/users/:id', ...admin, awrap((req) => {
    const id = Number(req.params.id);
    const cur = db.prepare(`SELECT * FROM auth_users WHERE id = ?`).get(id);
    if (!cur) throw err(404, '계정을 찾을 수 없습니다');
    assertUserInScope(req, id);
    const b = req.body || {};
    checkUserInput(b, { creating: false });
    guardClo(req, cur.role, b.role);
    const next = {
      role: b.role ?? cur.role,
      agent_id: b.agent_id === undefined ? cur.agent_id : (b.agent_id === '' || b.agent_id == null ? null : Number(b.agent_id)),
      display_name: b.display_name === undefined ? cur.display_name : (b.display_name || null),
      active: b.active === undefined ? cur.active : (b.active ? 1 : 0),
      phone: b.phone === undefined ? cur.phone : normPhone(b.phone),
    };
    if ((next.role === ROLES.DEV) !== (cur.role === ROLES.DEV)) 개발자권한(req, cur.agency_id);   // 개발자 주기 · 빼기
    if (needsAgent(next.role) && !next.agent_id) throw err(400, '조직장·FC 계정은 FC를 연결해야 합니다');
    if (next.agent_id !== cur.agent_id) assertAgentInScope(req, next.agent_id);
    if (next.agent_id && db.prepare(`SELECT id FROM auth_users WHERE agent_id = ? AND id <> ?`).get(next.agent_id, id)) throw err(400, '이 FC에게는 이미 계정이 있습니다');
    if (cur.role === ROLES.ADMIN && cur.active && (next.role !== ROLES.ADMIN || !next.active) && activeAdmins(id) === 0)
      throw err(400, '마지막 본사관리자 계정은 역할을 바꾸거나 중지할 수 없습니다');
    if (cur.role === ROLES.CLO && cur.active && (next.role !== ROLES.CLO || !next.active) && activeOf(ROLES.CLO, id) === 0)
      throw err(400, '마지막 클로 컴퍼니 관리자 계정은 역할을 바꾸거나 중지할 수 없습니다');
    const o = 조직칸(b, cur);
    db.prepare(`UPDATE auth_users SET role=?, agent_id=?, display_name=?, active=?, phone=?, org_site=?, org_grade=?, org_duty=?, org_dept=?, updated_at=datetime('now','localtime') WHERE id=?`)
      .run(next.role, next.agent_id, next.display_name, next.active, next.phone, o.org_site, o.org_grade, o.org_duty, o.org_dept, id);
    // 역할·연결·사용 여부가 바뀌면 기존 로그인은 끊는다
    if (next.role !== cur.role || next.agent_id !== cur.agent_id || next.active !== cur.active)
      db.prepare(`DELETE FROM auth_sessions WHERE user_id = ?`).run(id);
    return db.prepare(`${USER_SQL} WHERE u.id = ?`).get(id);
  }));

  // 임시 비밀번호 발급 (한 번만 보여 줌) + 잠금 해제 + 기존 로그인 끊기
  r.post('/users/:id/reset-password', ...admin, awrap(async (req) => {
    const id = Number(req.params.id);
    if (!db.prepare(`SELECT id FROM auth_users WHERE id = ?`).get(id)) throw err(404, '계정을 찾을 수 없습니다');
    assertUserInScope(req, id);
    guardClo(req, roleOf(id));
    // { to_id: true } = 처음 비밀번호(아이디)로 되돌림 · 첫 로그인 때 다시 바꿈 (직원 등록 · 한공구처럼)
    const 그아이디 = db.prepare(`SELECT login_id FROM auth_users WHERE id = ?`).get(id).login_id;
    if ((req.body || {}).to_id && 그아이디 === LR.current().owner_id) throw err(400, '사장님 계정은 처음 비밀번호(아이디)로 되돌리지 않습니다');
    const 아이디로 = 그아이디 !== LR.current().owner_id;   // 초기화도 사번으로 (사장님 결정 2026-12-17 "어떤 경우라도") · 사장님 계정만 예전대로
    const temp = 아이디로 ? 그아이디.replace(/^\d{4}-/, '') : pw.randomPassword(10);
    db.prepare(`UPDATE auth_users SET password_hash=?, must_change_pw=1, first_pw=?, failed_count=0, locked_until=NULL, updated_at=datetime('now','localtime') WHERE id=?`)
      .run(await pw.hash(temp), 아이디로 ? 1 : 0, id);
    db.prepare(`DELETE FROM auth_sessions WHERE user_id = ?`).run(id);
    LM.logTemp(db, { userId: id, issuer: req.user.id, how: req.user.role === ROLES.CLO ? '클로' : '본사관리자', ip: req.ip });
    return 아이디로 ? { ok: true, first_pw: true } : { ok: true, temp_password: temp };
  }));

  r.post('/users/:id/unlock', ...admin, awrap((req) => {
    assertUserInScope(req, req.params.id);
    guardClo(req, roleOf(req.params.id));
    db.prepare(`UPDATE auth_users SET failed_count=0, locked_until=NULL WHERE id=?`).run(Number(req.params.id));
    return { ok: true };
  }));

  r.get('/login-log', ...admin, awrap((req) => {
    const sc = userScope(req);
    if (sc.sql === '1=1') return db.prepare(`SELECT * FROM auth_login_log ORDER BY id DESC LIMIT 300`).all();
    return db.prepare(`SELECT l.* FROM auth_login_log l JOIN auth_users u ON u.id = l.user_id WHERE ${sc.sql} ORDER BY l.id DESC LIMIT 300`).all(...sc.args);
  }));

  // 계정 화면에서 FC 고를 때 쓰는 최소 목록 (조직 모듈 권한과 무관하게 관리자만)
  r.get('/agents', ...admin, awrap((req) => {
    const sc = scope.agentScope(req, 'a.id');
    return db.prepare(`SELECT a.id, a.name, a.emp_no, a.position, a.status, o.name AS org_name
    FROM agents a LEFT JOIN org_units o ON o.id = a.org_unit_id WHERE ${sc.sql} ORDER BY a.name`).all(...sc.args);
  }));

  // ---------- 대리점 나누기: 클로 컴퍼니 관리자 '보는 대리점' (core/tenant) ----------
  r.get('/agencies', requireLogin, scope.requireRole(ROLES.CLO), awrap((req) => ({ on: T.on(db), view_agency_id: req.user.view_agency_id, agencies: T.agencies(db) })));
  r.put('/view-agency', requireLogin, scope.requireRole(ROLES.CLO), awrap((req) => {
    if (req.user.role !== ROLES.CLO) throw err(403, '클로 컴퍼니 관리자만 대리점을 골라 봅니다');
    const v = T.setView(db, req.user, req.sessionHash, (req.body || {}).agency_id ?? null, req.ip);
    return { view_agency_id: v };
  }));
  // 클로가 우리 대리점 자료를 본 기록 — 그 대리점 본사관리자(클로는 고른 대리점)
  r.get('/agency-view-log', ...admin, awrap((req) => {
    const ag = req.user.tenant || (!req.user.tenantOn ? LM.agencyOf(db, req.user.id) : null);
    if (!ag) throw err(400, '대리점을 먼저 골라 주세요');
    return T.viewLog(db, ag);
  }));

  app.use('/api', authenticate);   // 모든 /api 요청에 req.user 채우기
  // 처음 비밀번호(= 아이디) 상태면 새 비밀번호로 바꾸기 전엔 다른 곳으로 못 감 (2026-12-11 사장님 · 직원 등록 창고 31) — 다른 프로그램 토큰 · 마이설계 확인도 막힘
  const 바꾸기전열림 = new Set(['/auth/me', '/auth/password', '/auth/logout', '/auth/rules', '/health']);
  app.use('/api', (req, res, next) => {
    if (!req.user || 바꾸기전열림.has(req.path)) return next();
    const f = db.prepare('SELECT first_pw, login_id FROM auth_users WHERE id = ?').get(req.user.id);
    if (f && f.first_pw && f.login_id !== LR.current().owner_id) return res.status(403).json({ error: '처음 비밀번호를 새 비밀번호로 바꾼 뒤에 쓸 수 있어요', code: 'must_change_pw' });
    next();
  });
  app.use('/api', require('../clo-pro-guard')(db, ROLES));   // 클로컴퍼니관리자(사장님 말고)는 클로 프로 화면 권한대로 (사장님 답 가 2026-12-12)
  app.use('/api/auth', (req, res, next) => 지금요청.run(req, next));
  require('../data-api')(app, db, ROLES); // GET /api/auth/logins · /api/auth/accounts (클로컴퍼니관리자만)
  app.use('/api/auth', r);         // 로그인·로그아웃은 로그인 없이 통과, 나머지는 각 라우트가 검사
  app.use('/api', requireLogin);   // 이 아래에 붙는 /api/* 는 전부 로그인 필요(401)
  return { authenticate, requireLogin };
}

module.exports = { attach, ...scope };
