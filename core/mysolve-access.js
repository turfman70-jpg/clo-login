// 마이설계 사용 켜기 부품 (세션 D 소유 — 2026-12-09 총괄 지시, 마이설계총괄과 합의) · express 없음, 첫 인자 db
//
// 칸: org_units.use_mysolve (0/1) — 이름 고정(마이설계 쪽에 알림).
// 규칙 (사장님 결정):
//   - 위에서 아래로 물려 내려감. 법인대리점 전체(맨 위 조직)를 처음 여는 것은 클로 컴퍼니 관리자만.
//     그 아래는 각자: 본사관리자가 2단계(사업부·사업단)를, 그 아래는 항상 '바로 위 조직의 관리자(manager_id)'가 정함.
//     바로 위 조직에 관리자가 없으면 클로 컴퍼니 관리자가 대신. 위가 꺼져 있으면 아래는 켤 수 없음(끄기는 언제나 가능).
//   - 실제 사용 = 그 계정의 조직부터 위로 올라가며 모두 켜져 있을 때.
//   - 처음 값: 본사(총괄, 맨 위 조직)만 켬, 나머지 모두 끔. 새 조직은 꺼진 채로 생김(칸 기본값 0).
//   - 고객 앱(마이설계 회원)은 이 설정과 상관없음.
//
// 쓰는 법
//   const M = require('../../core/mysolve-access');
//   M.ensure(db)                         // 칸·기록 표가 없으면 만들고, 처음 한 번만 맨 위 조직을 켬 (src/auth 가 시작할 때 부름)
//   M.forUser(db, authUserId)            // → { allowed, window:'admin'(클로 컴퍼니 관리자만)|'fc'|null, scope:'self'|'team'|'all', role, position, emp_no, agent_id, planner_code, unit_id, chain:[{id,name,type,on}], blocked_by:{id,name}|null, reason }
//   M.effective(db, unitId)              // → { on, chain, blocked_by }  (그 조직이 실제로 쓰는 중인지)
//   M.canEdit(db, user, unitId)          // user = { role, agent_id } → { ok, reason }  (그 조직 칸을 바꿀 수 있는 사람인가)
//   M.set(db, user, unitId, on)          // 권한·위 조직 검사 후 저장 + 기록. 안 되면 예외(status 403/409)
//   M.openRoot(db, byAuthUserId, unitId) // 신청 승인 API용: 새 맨 위 조직(법인대리점 · 개인) 처음 켜기 — 클로 컴퍼니 관리자만 → { on, chain, unit_id, already }
//   M.listFor(db, user)                // 화면용: 모든 조직 + on · effective · parent_on · can_edit · reason
//   M.teamFor(db, authUserId)            // 조직장 FC 창: 산하 FC 목록(마이설계 사용이 켜진 FC만, 사번 · 이름 · 소속만)
'use strict';

const ADMIN = '본사관리자';
const CLO = '클로컴퍼니관리자'; // 서비스 운영사 '클로 컴퍼니'의 관리자 (2026-12-09 사장님 결정)
// 마이설계 창 (2026-12-09 사장님 정리):
//   - 마이설계 '관리자 창'(admin)은 운영사 '클로 컴퍼니'의 클로 컴퍼니 관리자만. 모든 법인대리점 · 개인을 관리.
//   - 법인대리점 본사관리자 = 하위 조직을 다 보는 FC 창 / 조직장 = 산하 FC를 보는 FC 창 / FC = 본인 FC 창 / 정산인사담당 = 창 없음.
const WINDOW = { 클로컴퍼니관리자: 'admin', 본사관리자: 'fc', FC: 'fc', 조직장: 'fc', 정산인사담당: null };
// 보는 범위: self = 본인 고객만 / team = 산하 FC(teamFor) / all = 대리점 전체 FC(teamFor)
const SCOPE = { 클로컴퍼니관리자: 'all', 본사관리자: 'all', FC: 'self', 조직장: 'team', 정산인사담당: null };
// 운영사 계정 = 클로컴퍼니관리자 역할. 조직 켜짐과 상관없이 늘 관리자 창을 쓴다.
const isOperator = (user) => !!user && user.role === CLO;
const scopeLib = require('../src/auth/scope'); // 기존 범위 부품(computeOrgUnitIds · orgScope 와 같은 계산)

const err = (status, message) => Object.assign(new Error(message), { status });

function ensure(db) {
  const cols = db.prepare(`PRAGMA table_info(org_units)`).all();
  if (!cols.length) return false; // 조직 표가 아직 없음
  if (!cols.some((c) => c.name === 'use_mysolve')) db.exec(`ALTER TABLE org_units ADD COLUMN use_mysolve INTEGER NOT NULL DEFAULT 0`);
  db.exec(`CREATE TABLE IF NOT EXISTS auth_settings (key TEXT PRIMARY KEY, value TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
  // 바꾼 기록: 누가 · 언제 · 어느 조직을 켰나/껐나
  db.exec(`CREATE TABLE IF NOT EXISTS auth_mysolve_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, unit_id INTEGER NOT NULL, on_off INTEGER NOT NULL,
    user_id INTEGER, login_id TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
  // 처음 값은 한 번만: 맨 위 조직(parent_id 없음)만 켬 — 나중에 schema.sql 에 칸이 들어가도 같은 결과
  if (!db.prepare(`SELECT 1 FROM auth_settings WHERE key = 'mysolve_init'`).get()) {
    const roots = db.prepare(`SELECT id FROM org_units WHERE parent_id IS NULL`).all();
    if (roots.length) {
      db.prepare(`UPDATE org_units SET use_mysolve = 0`).run();
      for (const r of roots) db.prepare(`UPDATE org_units SET use_mysolve = 1 WHERE id = ?`).run(r.id);
      db.prepare(`INSERT INTO auth_settings (key, value) VALUES ('mysolve_init', ?)`).run(`root:${roots.map((r) => r.id).join(',')}`);
    }
  }
  return true;
}

const unitMap = (db) => new Map(db.prepare(`SELECT id, name, type, level, parent_id, manager_id, use_mysolve FROM org_units`).all().map((u) => [u.id, u]));

// 그 조직부터 맨 위까지 (자기 자신 먼저)
function chainOf(map, unitId) {
  const out = [], seen = new Set();
  for (let u = map.get(unitId); u && !seen.has(u.id); u = map.get(u.parent_id)) { seen.add(u.id); out.push(u); }
  return out;
}

function effective(db, unitId, map = unitMap(db)) {
  const chain = chainOf(map, unitId);
  if (!chain.length) return { on: false, chain: [], blocked_by: null };
  const off = chain.slice().reverse().find((u) => !u.use_mysolve); // 가장 위에서 꺼진 곳
  return {
    on: !off,
    chain: chain.map((u) => ({ id: u.id, name: u.name, type: u.type, on: !!u.use_mysolve })),
    blocked_by: off ? { id: off.id, name: off.name, type: off.type } : null,
  };
}

// 소속 조직이 없는 계정(본사관리자 · 내근 등)은 본사(맨 위 조직)에 속한 것으로 본다
const rootId = (map) => { for (const u of map.values()) if (u.parent_id == null) return u.id; return null; };

function agencyFor(db, userId) {
  let id = null, name = null;
  try { id = require('./login-methods').agencyOf(db, userId); } catch { /* */ }
  const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (id && has('system_agencies')) { const r = db.prepare('SELECT name FROM system_agencies WHERE id = ?').get(id); name = (r && r.name) || null; }
  if (!name && has('step_settings')) { const r = db.prepare("SELECT value FROM step_settings WHERE key = 'company_name'").get(); name = (r && r.value) || null; }
  return { id: id || null, name };
}

function forUser(db, userId) {
  const u = db.prepare(`SELECT u.id, u.role, u.active, u.agent_id, a.org_unit_id, a.status AS agent_status, a.emp_no, a.position, a.planner_code, a.name AS agent_name
    FROM auth_users u LEFT JOIN agents a ON a.id = u.agent_id WHERE u.id = ?`).get(userId);
  if (!u) return { allowed: false, window: null, role: null, unit_id: null, chain: [], blocked_by: null, reason: '계정이 없습니다' };
  const has = (o) => Object.prototype.hasOwnProperty.call(o, u.role);
  const op = isOperator(u);
  const window = op ? 'admin' : has(WINDOW) ? WINDOW[u.role] : null;
  // role = 스텝 역할, position = 직급(FC · 팀장 · 지점장 …), emp_no = FC 번호(F000001), planner_code = 마이설계 설계사 코드(P01 …, agents.planner_code)
  // agent_name = FC 이름(agents.name), agency_id · agency_name = 소속 법인대리점(system_agencies, 없으면 step_settings.company_name) — 2026-12-09 마이설계 요청
  const ag = agencyFor(db, u.id);
  const base = { role: u.role, position: u.position || null, emp_no: u.emp_no || null, agent_id: u.agent_id ?? null, agent_name: u.agent_name || null, agency_id: ag.id, agency_name: ag.name, planner_code: u.planner_code || null,
    window, scope: op ? 'all' : has(SCOPE) ? SCOPE[u.role] : null };
  if (!u.active || u.agent_status === '해촉' || u.agent_status === '퇴사') return { ...base, allowed: false, unit_id: null, chain: [], blocked_by: null, reason: '사용할 수 없는 계정입니다' };
  if (!window) return { ...base, allowed: false, unit_id: null, chain: [], blocked_by: null, reason: '이 역할은 마이설계 창이 없습니다' };
  const map = unitMap(db);
  const unitId = u.org_unit_id || rootId(map);
  const e = effective(db, unitId, map);
  if (op) return { ...base, allowed: true, unit_id: unitId, chain: e.chain, blocked_by: null, reason: '클로 컴퍼니 관리자 — 관리자 창' };
  return { ...base, allowed: e.on, unit_id: unitId, chain: e.chain, blocked_by: e.blocked_by,
    reason: e.on ? '마이설계 사용 중' : e.blocked_by ? `${e.blocked_by.name}에서 마이설계 사용이 꺼져 있습니다` : '소속 조직이 없습니다' };
}

// 바꿀 수 있는 사람 (2026-12-09 사장님 결정):
//   맨 위 조직(= 그 법인대리점을 처음 여는 것) = 클로 컴퍼니 관리자만
//   2단계(맨 위 바로 아래) = 그 법인 본사관리자 또는 맨 위 조직 관리자
//   그 아래 = 바로 위 조직의 관리자
//   바로 위 조직에 관리자가 없으면 = 클로 컴퍼니 관리자가 대신
function canEdit(db, user, unitId, map = unitMap(db)) {
  const unit = map.get(Number(unitId));
  if (!unit) return { ok: false, reason: '없는 조직입니다' };
  if (Array.isArray(user.agencyUnitIds) && !user.agencyUnitIds.includes(unit.id)) return { ok: false, reason: '없는 조직입니다' }; // 대리점 나누기: 남의 대리점 조직 (클로는 고른 대리점만)
  const parent = map.get(unit.parent_id);
  const isClo = user.role === CLO;
  if (!parent) return isClo ? { ok: true } : { ok: false, reason: '맨 위 조직(법인대리점 전체)은 클로 컴퍼니 관리자만 켜고 끕니다' };
  if (user.role === ADMIN && parent.parent_id == null) return { ok: true };
  if (user.agent_id && parent.manager_id === user.agent_id) return { ok: true };
  if (!parent.manager_id) return isClo ? { ok: true } : { ok: false, reason: `바로 위 조직(${parent.name})에 관리자가 없어 클로 컴퍼니 관리자가 대신 켜고 끕니다` };
  return { ok: false, reason: `바로 위 조직(${parent.name})의 관리자만 바꿉니다` };
}

function set(db, user, unitId, on) {
  const map = unitMap(db);
  const unit = map.get(Number(unitId));
  if (!unit || (Array.isArray(user.agencyUnitIds) && !user.agencyUnitIds.includes(unit.id))) throw err(404, '없는 조직입니다');
  const c = canEdit(db, user, unit.id, map);
  if (!c.ok) throw err(403, c.reason);
  on = on ? 1 : 0;
  if (on && unit.parent_id != null) {
    const p = effective(db, unit.parent_id, map);
    if (!p.on) throw err(409, `위 조직(${p.blocked_by.name})이 꺼져 있어 켤 수 없습니다`);
  }
  if (unit.use_mysolve !== on) {
    db.prepare(`UPDATE org_units SET use_mysolve = ? WHERE id = ?`).run(on, unit.id);
    db.prepare(`INSERT INTO auth_mysolve_log (unit_id, on_off, user_id, login_id) VALUES (?,?,?,?)`).run(unit.id, on, user.id ?? null, user.login_id ?? null);
  }
  return effective(db, unit.id);
}

// 새 맨 위 조직(법인대리점 · 개인 설계사) 처음 켜기 — 신청 승인 API가 부른다 (2026-12-09 총괄 요청)
//   by = 승인한 계정의 auth_users.id (또는 req.user). 역할은 DB에서 다시 읽어 클로컴퍼니관리자일 때만.
//   맨 위 조직(parent_id 없음)만 받는다. 이미 켜져 있으면 그대로 { already: true }. 기록은 auth_mysolve_log.
function openRoot(db, by, unitId) {
  const byId = typeof by === 'object' && by ? by.id : by;
  const u = db.prepare(`SELECT id, login_id, role, active FROM auth_users WHERE id = ?`).get(Number(byId));
  if (!u || !u.active || !isOperator(u)) throw err(403, '새 법인대리점 · 개인의 마이설계 첫 켜기는 클로 컴퍼니 관리자만 합니다');
  const map = unitMap(db);
  const unit = map.get(Number(unitId));
  if (!unit) throw err(404, '없는 조직입니다');
  if (unit.parent_id != null) throw err(400, `${unit.name}은(는) 맨 위 조직이 아닙니다 — 아래 조직은 위 조직 관리자가 켭니다`);
  if (unit.use_mysolve) return { ...effective(db, unit.id, map), unit_id: unit.id, already: true };
  db.prepare(`UPDATE org_units SET use_mysolve = 1 WHERE id = ?`).run(unit.id);
  db.prepare(`INSERT INTO auth_mysolve_log (unit_id, on_off, user_id, login_id) VALUES (?,?,?,?)`).run(unit.id, 1, u.id, u.login_id);
  return { ...effective(db, unit.id), unit_id: unit.id, already: false };
}

function listFor(db, user) {
  const map = unitMap(db);
  const mine = Array.isArray(user.agencyUnitIds) ? new Set(user.agencyUnitIds) : null; // 대리점 나누기: 자기 대리점 조직만 (core/tenant)
  return [...map.values()].filter((u) => !mine || mine.has(u.id)).sort((a, b) => a.level - b.level || a.id - b.id).map((u) => {
    const e = effective(db, u.id, map);
    const p = u.parent_id != null ? effective(db, u.parent_id, map) : { on: true, blocked_by: null };
    const c = canEdit(db, user, u.id, map);
    return {
      id: u.id, name: u.name, type: u.type, level: u.level, parent_id: u.parent_id,
      on: !!u.use_mysolve, effective: e.on, parent_on: p.on, can_edit: c.ok,
      reason: !c.ok ? c.reason : (!p.on && !u.use_mysolve ? `위 조직(${p.blocked_by.name})이 꺼져 있어 켤 수 없습니다` : null),
      blocked_by: e.blocked_by,
    };
  });
}

// 조직장 FC 창의 산하 FC 목록. 범위 = 내가 조직장인 조직과 그 아래(scope.computeOrgUnitIds, orgScope 와 같은 계산).
// 마이설계 사용이 실제로 켜진 FC만, 해촉 · 퇴사 · 내근직 · 본인은 뺌. 주민번호 · 연락처 · 계좌 같은 민감 정보는 내주지 않음(사번 · 이름 · 소속만).
function teamFor(db, userId) {
  const me = forUser(db, userId);
  if (!me.allowed) throw err(403, me.reason);
  if (me.scope === 'self') return { scope: 'self', fcs: [] };
  if (me.scope !== 'team' && me.scope !== 'all') throw err(403, '이 역할은 산하 FC 목록이 없습니다');
  const u = db.prepare(`SELECT id, role, agent_id, agency_id FROM auth_users WHERE id = ?`).get(userId);
  scopeLib.applyTenant(db, u); // 대리점 안만 (클로는 고른 대리점이 없으면 빈 목록)
  const unitIds = scopeLib.computeOrgUnitIds(db, u); // null = 전체(관리자)
  const sc = scopeLib.orgScope({ user: { orgUnitIds: unitIds, agencyUnitIds: u.agencyUnitIds } }, 'a.org_unit_id');
  const rows = db.prepare(`SELECT a.id, a.emp_no, a.name, a.position, a.planner_code, a.org_unit_id, o.name AS org_name
      FROM agents a LEFT JOIN org_units o ON o.id = a.org_unit_id
     WHERE ${sc.sql} AND a.status IN ('재직','휴직') AND a.position <> '내근직' AND a.id IS NOT ?
     ORDER BY o.level, o.name, a.name`).all(...sc.args, u.agent_id ?? null);
  const map = unitMap(db);
  const fcs = rows.filter((a) => a.org_unit_id && effective(db, a.org_unit_id, map).on)
    .map((a) => ({ agent_id: a.id, emp_no: a.emp_no, name: a.name, position: a.position, org_unit_id: a.org_unit_id, org_name: a.org_name, planner_code: a.planner_code || null }));
  return { scope: me.scope, fcs };
}

module.exports = { ensure, forUser, effective, canEdit, set, openRoot, listFor, teamFor, isOperator, WINDOW, SCOPE, CLO };
