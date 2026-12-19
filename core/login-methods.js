// 로그인 · 비밀번호 찾기 방식 부품 (세션 D 소유 — 2026-12-09 사장님 결정, 총괄 지시) · express 없음, 첫 인자 db
//
// 법인대리점마다 고름 (여러 개 같이 켤 수 있음). 판단은 이 부품 한 곳에서만 한다. (2026-12-09 사장님 확정 — 앞의 ①②③을 바꿈)
//   A = A 방법(전부 열기): 카카오 · 네이버 · 구글 · 지문/얼굴(패스키) · 문자 인증(포트원 본인인증 길) — 문자 비용은 그 대리점이 냄
//   B = B 방법(무료만): 카카오 · 네이버 · 구글 연결 로그인. 연결해 둔 사람은 밤에도 혼자 로그인해 새 비밀번호를 정함
//   C = C 방법(관리자가 풀어 주기): 상위 관리자 · 차상위 관리자 · 총무가 [임시 비밀번호 발급]. 첫 로그인 때 바로 바꾸게 함
//   기본값: B + C.
// 실제로 되는 일(cap): social = A 또는 B / passkey = A / sms = A / temp = C — allows(db, 사람, cap) 로 묻는다.
// 저장: agency_settings(agency_id, key='login_methods', value=JSON {A,B,C}) — 대리점 나누기 설계(docs/대리점_나누기_설계.md 4장)의 설정 표.
//   (12-09 잠깐 쓴 {social,temp,sms} 값이 있으면 B · C · A 로 읽음)
//   표가 없으면 ensure 가 같은 모양으로 만든다(시스템 관리 세션이 schema 에 옮겨 적을 것).
// 사람의 대리점: auth_users.agency_id → (FC면) 소속 조직의 맨 위 조직 org_units.agency_id → step_settings.company_agency_id → 0
//   (agency_id 칸들은 대리점 나누기 1단계에서 생김. 없으면 지금처럼 '지금 쓰는 법인대리점' 하나로 본다.)
//
// 임시 비밀번호: 화면에 한 번만 돌려주고, DB 에는 해시만(auth_users.password_hash), 기록 표에는 누가 · 누구에게 · 언제 · 언제 썼나만 남긴다.
//
// 쓰는 법
//   const LM = require('../../core/login-methods');
//   LM.ensure(db)                                  // 표 · 칸 만들기 (src/auth 가 시작할 때 부름)
//   LM.agencyOf(db, authUserIdOrRow)               // → 대리점 id (없으면 0)
//   LM.get(db, agencyId)                           // → { A, B, C }   (LM.LABELS 에 화면 이름)
//   LM.caps(db, agencyId)                          // → { social, passkey, sms, temp }  실제로 되는 일
//   LM.set(db, user, agencyId, { A, B, C })        // 본사관리자(자기 대리점) · 클로컴퍼니관리자만
//   LM.allows(db, authUserIdOrRow, 'social'|'passkey'|'sms'|'temp')  // 그 사람의 대리점에서 그 일이 되나
//   LM.anyAllows(db, method)                       // 어느 대리점이든 켜졌나 (로그인 화면 · 아이디 찾기처럼 사람을 모를 때)
//   LM.canIssueTemp(db, issuerAuthUserId, targetAuthUserId)  // → { ok, reason, how }
//   LM.issueTemp(db, issuerAuthUserId, targetAuthUserId, { ip })  // → { temp_password, login_id } (검사 + 저장 + 기록, 다른 로그인 끊음)
//   LM.tempTargets(db, issuerAuthUserId)           // 내가 임시 비밀번호를 줄 수 있는 계정 목록
//   LM.logTemp(db, { userId, issuer, how, ip })    // 임시 비밀번호 기록 한 줄 (계정 관리 · 승인에서도 같이 씀)
//   LM.markTempUsed(db, userId) / LM.markTempChanged(db, userId)  // 임시 비밀번호로 로그인함 · 새 비밀번호로 바꿈
//   LM.createAgencyAdmin(db, byAuthUserId, { agency_id, login_id, display_name, phone, role, agent_id, methods })
//                                                  // 승인 API용: 맨 위 관리자 계정 + 첫 로그인 방식 → { user_id, login_id, temp_password, methods, first_login }
'use strict';

const pw = require('../src/auth/password');
const { ROLES } = require('../src/auth/scope');

const METHODS = ['A', 'B', 'C'];
const DEFAULTS = Object.freeze({ A: false, B: true, C: true });
const LABELS = Object.freeze({ A: 'A 방법(전부 열기)', B: 'B 방법(무료만)', C: 'C 방법(관리자가 풀어 주기)' });
const CAPS = ['social', 'passkey', 'sms', 'temp'];
// 방법 → 실제로 되는 일
const capsOf = (m) => ({ social: !!(m.A || m.B), passkey: !!m.A, sms: !!m.A, temp: !!m.C });
const LEGACY = { social: 'B', temp: 'C', sms: 'A' };
const KEY = 'login_methods';
const err = (status, message) => Object.assign(new Error(message), { status });
const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
const hasTable = (db, t) => !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t);

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS agency_settings (
    agency_id  INTEGER NOT NULL,
    key        TEXT NOT NULL,
    value      TEXT,
    updated_by TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    PRIMARY KEY (agency_id, key))`);
  // 임시 비밀번호 기록 — 비밀번호 자체는 남기지 않음
  db.exec(`CREATE TABLE IF NOT EXISTS auth_temp_pw_log (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id      INTEGER NOT NULL,              -- 받은 계정
    login_id     TEXT,
    issued_by    INTEGER,                       -- 준 계정 (없으면 시스템)
    issuer_login TEXT,
    issuer_role  TEXT,
    how          TEXT,                          -- 상위 · 차상위 · 총무 · 본사관리자 · 클로 · 새 계정 · 승인
    ip           TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
    used_at      TEXT,                          -- 그 비밀번호로 처음 로그인한 때
    changed_at   TEXT)`);                       // 새 비밀번호로 바꾼 때
  db.exec(`CREATE INDEX IF NOT EXISTS idx_auth_temp_pw_user ON auth_temp_pw_log(user_id)`);
  // 대리점 설정 바꾼 기록 (로그인 방식 · 이 컴퓨터 기억 기간)
  db.exec(`CREATE TABLE IF NOT EXISTS agency_settings_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    agency_id  INTEGER NOT NULL,
    key        TEXT NOT NULL,
    before     TEXT,
    after      TEXT,
    by_login   TEXT,
    at         TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
}
const logSetting = (db, agencyId, key, before, after, who) =>
  db.prepare(`INSERT INTO agency_settings_log (agency_id, key, before, after, by_login) VALUES (?,?,?,?,?)`).run(Number(agencyId) || 0, key, JSON.stringify(before), JSON.stringify(after), who || null);

// ---------- 이 컴퓨터 기억 기간 (2026-12-10 사장님: 기본 365일 · 대리점이 더 짧게만 · 바꾼 기록) ----------
const DEVICE_KEY = 'device_days', DEVICE_MAX = 36500;
function deviceDays(db, agencyId) {
  const r = db.prepare(`SELECT value FROM agency_settings WHERE agency_id = ? AND key = ?`).get(Number(agencyId) || 0, DEVICE_KEY);
  const n = r ? Math.floor(Number(r.value)) : NaN;
  return require('./login-rules').rememberDays(); // 규칙 한곳(core/login-rules) · 대리점이 줄이는 기능 없음
}
const deviceDaysFor = (db, u) => deviceDays(db, agencyOf(db, u));
function setDeviceDays(db, user, agencyId, days) {
  if (!canSet(db, user, agencyId)) throw err(403, '이 컴퓨터 기억 기간은 그 대리점 본사관리자나 클로 컴퍼니 관리자만 바꿉니다');
  const n = Number(days);
  if (!Number.isInteger(n) || n < 1) throw err(400, '기억 기간은 1일 이상, 날짜 수(정수)로 넣어 주세요');
  if (n > DEVICE_MAX) throw err(400, `기억 기간은 ${DEVICE_MAX}일보다 길게 할 수 없습니다`);
  const before = deviceDays(db, agencyId);
  if (before === n) return n;
  const who = userRow(db, user).login_id;
  db.prepare(`INSERT INTO agency_settings (agency_id, key, value, updated_by) VALUES (?,?,?,?)
    ON CONFLICT(agency_id, key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now','localtime')`)
    .run(Number(agencyId) || 0, DEVICE_KEY, String(n), who);
  logSetting(db, agencyId, DEVICE_KEY, before, n, who);
  return n;
}
const settingsLog = (db, agencyId, limit = 50) => db.prepare(`SELECT key, before, after, by_login, at FROM agency_settings_log WHERE agency_id = ? ORDER BY id DESC LIMIT ?`).all(Number(agencyId) || 0, limit);

// ---------- 대리점 ----------
const userRow = (db, u) => (u && typeof u === 'object' && 'role' in u && 'agent_id' in u ? u
  : db.prepare(`SELECT * FROM auth_users WHERE id = ?`).get(Number(u && typeof u === 'object' ? u.id : u)));

function currentAgency(db) {
  if (!hasTable(db, 'step_settings')) return 0;
  const r = db.prepare(`SELECT value FROM step_settings WHERE key = 'company_agency_id'`).get();
  const id = r ? Number(r.value) : 0;
  return Number.isInteger(id) && id > 0 ? id : 0;
}

function agencyOf(db, u) {
  const row = userRow(db, u);
  if (!row) return currentAgency(db);
  if (row.agency_id) return Number(row.agency_id);
  if (row.agent_id && cols(db, 'org_units').includes('agency_id')) {
    const a = db.prepare(`SELECT org_unit_id FROM agents WHERE id = ?`).get(row.agent_id);
    const seen = new Set();
    for (let id = a && a.org_unit_id; id && !seen.has(id);) {
      seen.add(id);
      const o = db.prepare(`SELECT id, parent_id, agency_id FROM org_units WHERE id = ?`).get(id);
      if (!o) break;
      if (o.parent_id == null) { if (o.agency_id) return Number(o.agency_id); break; }
      id = o.parent_id;
    }
  }
  return currentAgency(db);
}

// ---------- 설정 ----------
function get(db, agencyId) {
  const r = db.prepare(`SELECT value FROM agency_settings WHERE agency_id = ? AND key = ?`).get(Number(agencyId) || 0, KEY);
  let v = {};
  try { v = r && r.value ? JSON.parse(r.value) : {}; } catch { v = {}; }
  for (const [o, n] of Object.entries(LEGACY)) if (typeof v[o] === 'boolean' && typeof v[n] !== 'boolean') v[n] = v[o];
  const out = {};
  const 처음 = require('./login-rules').current().methods; // 처음 값 = 클로 프로 '로그인 규칙'
  for (const m of METHODS) out[m] = typeof v[m] === 'boolean' ? v[m] : 처음[m];
  return out;
}

function write(db, agencyId, methods, who) {
  const cur = get(db, agencyId);
  methods = { ...(methods || {}) };
  for (const [o, n] of Object.entries(LEGACY)) if (typeof methods[o] === 'boolean' && typeof methods[n] !== 'boolean') methods[n] = methods[o];
  const next = {};
  for (const m of METHODS) next[m] = methods && typeof methods[m] === 'boolean' ? methods[m] : cur[m];
  db.prepare(`INSERT INTO agency_settings (agency_id, key, value, updated_by) VALUES (?,?,?,?)
    ON CONFLICT(agency_id, key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now','localtime')`)
    .run(Number(agencyId) || 0, KEY, JSON.stringify(next), who || null);
  return next;
}

function canSet(db, user, agencyId) {
  const row = userRow(db, user);
  if (!row || !row.active) return false;
  if (row.role === ROLES.CLO) return true;
  return row.role === ROLES.ADMIN && agencyOf(db, row) === (Number(agencyId) || 0);
}

function set(db, user, agencyId, methods) {
  if (!canSet(db, user, agencyId)) throw err(403, '로그인 방식은 그 대리점 본사관리자나 클로 컴퍼니 관리자만 바꿉니다');
  const row = userRow(db, user);
  const before = get(db, agencyId);
  const after = write(db, agencyId, methods, row.login_id);
  if (METHODS.some((m) => before[m] !== after[m])) logSetting(db, agencyId, KEY, before, after, row.login_id);
  return after;
}

// cap: social · passkey · sms · temp (또는 방법 이름 A · B · C)
const has = (m, cap) => (METHODS.includes(cap) ? !!m[cap] : !!capsOf(m)[cap]);
const allows = (db, u, cap) => has(get(db, agencyOf(db, u)), cap);
const caps = (db, agencyId) => capsOf(get(db, agencyId));

function anyAllows(db, cap) {
  const ids = new Set();
  if (hasTable(db, 'system_agencies')) for (const r of db.prepare(`SELECT id FROM system_agencies`).all()) ids.add(r.id);
  if (!ids.size) ids.add(currentAgency(db)); // 대리점 표가 비었을 때만 '지금 쓰는 대리점'(대리점 나누기 뒤엔 계정마다 대리점이 있음)
  for (const r of db.prepare(`SELECT agency_id FROM agency_settings WHERE key = ?`).all(KEY)) ids.add(r.agency_id);
  return [...ids].some((id) => has(get(db, id), cap));
}

// ---------- 임시 비밀번호 ----------
// 총무가 줄 수 없는 계정: 본사관리자 · 클로컴퍼니관리자 · 정산인사담당 (더 넓은 권한으로 들어가는 길이 되지 않게)
const GA_TARGETS = [ROLES.AGENT, ROLES.MANAGER, ROLES.GA];

// 그 계정의 상위 · 차상위 관리자(agents.id): 소속 조직부터 위로 올라가며 본인이 아닌 조직장을 차례로 두 명
function upperManagers(db, target) {
  if (!target.agent_id) return [];
  const a = db.prepare(`SELECT org_unit_id FROM agents WHERE id = ?`).get(target.agent_id);
  const out = [], seen = new Set();
  for (let id = a && a.org_unit_id; id && !seen.has(id) && out.length < 2;) {
    seen.add(id);
    const o = db.prepare(`SELECT id, parent_id, manager_id FROM org_units WHERE id = ?`).get(id);
    if (!o) break;
    if (o.manager_id && o.manager_id !== target.agent_id && !out.includes(o.manager_id)) out.push(o.manager_id);
    id = o.parent_id;
  }
  return out;
}

function canIssueTemp(db, issuerId, targetId) {
  const me = userRow(db, issuerId), t = userRow(db, targetId);
  if (!me || !me.active) return { ok: false, reason: '로그인한 계정을 확인할 수 없습니다' };
  if (!t) return { ok: false, reason: '계정을 찾을 수 없습니다' };
  if (me.id === t.id) return { ok: false, reason: '본인 비밀번호는 [내 정보] › [비밀번호 변경]에서 바꿉니다' };
  if (t.role === ROLES.CLO) return me.role === ROLES.CLO ? { ok: true, how: '클로' } : { ok: false, reason: '클로 컴퍼니 관리자 계정은 클로 컴퍼니 관리자만 다룰 수 있습니다' };
  if (me.role === ROLES.CLO) return { ok: true, how: '클로' };
  const same = agencyOf(db, me) === agencyOf(db, t);
  if (!same) return { ok: false, reason: '다른 대리점 계정입니다' };
  if (me.role === ROLES.ADMIN) return { ok: true, how: '본사관리자' }; // 계정 관리 권한 — 방식 설정과 상관없이 늘 가능
  if (!allows(db, t, 'temp')) return { ok: false, reason: '이 대리점은 C 방법(관리자가 임시 비밀번호 발급)을 쓰지 않습니다' };
  if (me.role === ROLES.GA) {
    return GA_TARGETS.includes(t.role) ? { ok: true, how: '총무' } : { ok: false, reason: '총무는 FC · 조직장 · 총무 계정에만 임시 비밀번호를 줄 수 있습니다' };
  }
  if (me.role === ROLES.MANAGER && me.agent_id && (t.role === ROLES.AGENT || t.role === ROLES.MANAGER)) {
    const ups = upperManagers(db, t);
    if (ups[0] === me.agent_id) return { ok: true, how: '상위' };
    if (ups[1] === me.agent_id) return { ok: true, how: '차상위' };
  }
  return { ok: false, reason: '상위 · 차상위 관리자나 총무만 임시 비밀번호를 줄 수 있습니다' };
}

function logTemp(db, { userId, issuer, how, ip }) {
  const t = db.prepare(`SELECT login_id FROM auth_users WHERE id = ?`).get(userId);
  const by = issuer ? userRow(db, issuer) : null;
  db.prepare(`INSERT INTO auth_temp_pw_log (user_id, login_id, issued_by, issuer_login, issuer_role, how, ip) VALUES (?,?,?,?,?,?,?)`)
    .run(userId, t ? t.login_id : null, by ? by.id : null, by ? by.login_id : null, by ? by.role : null, how || null, ip ? String(ip).slice(0, 60) : null);
}

// 처음 비밀번호 = 사번 (사장님 결정 2026-12-17 "처음 비밀번호는 사번이야. 아이디로 적용시켜. 어떤 경우라도 저렇게 어렵게 만들지 마.") — 대리점 코드 앞붙임('1001-')은 떼고
const 사번Of = (login) => String(login || '').replace(/^\d{4}-/, '');
function issueTemp(db, issuerId, targetId, { ip } = {}) {
  const c = canIssueTemp(db, issuerId, targetId);
  if (!c.ok) throw err(403, c.reason);
  const t = userRow(db, targetId);
  const temp = 사번Of(t.login_id);   // 무작위 임시 비밀번호 안 씀 (사장님 2026-12-17)
  if (cols(db, 'auth_users').includes('first_pw')) db.prepare(`UPDATE auth_users SET first_pw = 1 WHERE id = ?`).run(t.id);
  db.prepare(`UPDATE auth_users SET password_hash = ?, must_change_pw = 1, failed_count = 0, locked_until = NULL, updated_at = datetime('now','localtime') WHERE id = ?`)
    .run(pw.hashSync(temp), t.id);
  db.prepare(`DELETE FROM auth_sessions WHERE user_id = ?`).run(t.id);
  logTemp(db, { userId: t.id, issuer: issuerId, how: c.how, ip });
  return { login_id: t.login_id, temp_password: temp, how: c.how };
}

function tempTargets(db, issuerId) {
  const all = db.prepare(`SELECT u.*, COALESCE(u.display_name, a.name, u.login_id) AS name, a.emp_no, a.position, o.name AS org_name,
      (u.locked_until > datetime('now','localtime')) AS locked
    FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id LEFT JOIN org_units o ON o.id = a.org_unit_id
    WHERE u.active = 1 ORDER BY o.name, name`).all();
  return all.map((u) => ({ u, c: canIssueTemp(db, issuerId, u) })).filter((x) => x.c.ok)
    .map(({ u, c }) => ({ id: u.id, login_id: u.login_id, name: u.name, role: u.role, emp_no: u.emp_no || null, position: u.position || null,
      org_name: u.org_name || null, locked: !!u.locked, must_change_pw: !!u.must_change_pw, how: c.how }));
}

function markTempUsed(db, userId) {
  db.prepare(`UPDATE auth_temp_pw_log SET used_at = datetime('now','localtime')
    WHERE id = (SELECT id FROM auth_temp_pw_log WHERE user_id = ? AND used_at IS NULL AND changed_at IS NULL ORDER BY id DESC LIMIT 1)`).run(userId);
}
function markTempChanged(db, userId) {
  db.prepare(`UPDATE auth_temp_pw_log SET changed_at = datetime('now','localtime')
    WHERE id = (SELECT id FROM auth_temp_pw_log WHERE user_id = ? AND changed_at IS NULL ORDER BY id DESC LIMIT 1)`).run(userId);
}

// ---------- 승인 때 맨 위 관리자 계정 ----------
// by = 승인한 계정(클로컴퍼니관리자, DB에서 역할 다시 확인). role: 법인 = 본사관리자(기본) / 개인 = 조직장(agent_id 필수 — 맨 위 조직의 조직장인 본인 FC)
// 첫 로그인 = 임시 비밀번호(화면에 한 번만). methods 를 주면 그 대리점 로그인 방식도 같이 정함(안 주면 기본값 그대로).
function createAgencyAdmin(db, by, o = {}) {
  const me = userRow(db, by);
  if (!me || !me.active || me.role !== ROLES.CLO) throw err(403, '대리점 관리자 계정은 클로 컴퍼니 관리자만 만듭니다');
  const role = o.role || ROLES.ADMIN;
  if (role !== ROLES.ADMIN && role !== ROLES.MANAGER) throw err(400, '맨 위 관리자 역할은 본사관리자(법인) 또는 조직장(개인)입니다');
  const login = String(o.login_id || '');
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(login)) throw err(400, '아이디는 영문 · 숫자 · ._- 3~40자입니다');
  if (db.prepare(`SELECT id FROM auth_users WHERE login_id = ?`).get(login) || require('./login-rename').taken(db, login)) throw err(409, '이미 있는 아이디입니다');
  const agentId = o.agent_id == null || o.agent_id === '' ? null : Number(o.agent_id);
  if (role === ROLES.MANAGER && !agentId) throw err(400, '개인 설계사 관리자 계정은 FC를 연결해야 합니다');
  if (agentId && !db.prepare(`SELECT id FROM agents WHERE id = ?`).get(agentId)) throw err(400, '없는 FC입니다');
  if (agentId && db.prepare(`SELECT id FROM auth_users WHERE agent_id = ?`).get(agentId)) throw err(409, '이 FC에게는 이미 계정이 있습니다');
  const phone = String(o.phone || '').replace(/\D/g, '') || null;
  if (phone && !/^01\d{8,9}$/.test(phone)) throw err(400, '휴대폰 번호를 정확히 입력해 주세요 (예: 010-1234-5678)');
  const agencyId = Number(o.agency_id) || 0;
  const temp = 사번Of(login);   // 처음 비밀번호 = 사번 (사장님 2026-12-17 · 무작위 안 씀)
  const hasAgencyCol = cols(db, 'auth_users').includes('agency_id');
  let id;
  db.exec('SAVEPOINT lm_admin');
  try {
    const r = db.prepare(`INSERT INTO auth_users (login_id, password_hash, display_name, role, agent_id, phone, must_change_pw) VALUES (?,?,?,?,?,?,1)`)
      .run(login, pw.hashSync(temp), o.display_name || null, role, agentId, phone);
    id = Number(r.lastInsertRowid);
    if (hasAgencyCol && agencyId) db.prepare(`UPDATE auth_users SET agency_id = ? WHERE id = ?`).run(agencyId, id);
    if (cols(db, 'auth_users').includes('first_pw')) db.prepare(`UPDATE auth_users SET first_pw = 1 WHERE id = ?`).run(id);
    logTemp(db, { userId: id, issuer: me.id, how: '승인', ip: o.ip });
    const methods = o.methods ? write(db, agencyId, o.methods, me.login_id) : get(db, agencyId);
    db.exec('RELEASE lm_admin');
    return { user_id: id, login_id: login, role, agency_id: agencyId, temp_password: temp, methods, first_login: 'temp_password' };
  } catch (e) { db.exec('ROLLBACK TO lm_admin'); db.exec('RELEASE lm_admin'); throw e; }
}

module.exports = {
  METHODS, DEFAULTS, LABELS, CAPS, capsOf, caps, DEVICE_MAX, deviceDays, deviceDaysFor, setDeviceDays, settingsLog, ensure, agencyOf, currentAgency, get, set, canSet, allows, anyAllows,
  canIssueTemp, issueTemp, tempTargets, logTemp, markTempUsed, markTempChanged, createAgencyAdmin,
};
