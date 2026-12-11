// 대리점 나누기 — 거르는 길 하나 (세션 D 소유 · 2026-12-10 · 설계 docs/대리점_나누기_설계.md 2장) · express 없음, 첫 인자 db
//  · 로그인하면 req.user.agency_id(그 사람 대리점), 클로 컴퍼니 관리자는 req.user.view_agency_id(머리 줄에서 고른 대리점)가 붙는다.
//  · 모듈은 이 부품만 부르고 스스로 대리점을 고르지 않는다. 대리점 값은 req.user 에서만 꺼낸다.
//  · 칸 이름(시스템 관리 세션 마이그레이션과 같음): 업무 표마다 agency_id (= system_agencies.id).
//    이 부품이 직접 만드는 것은 로그인 쪽만: auth_users.agency_id · auth_sessions.view_agency_id · auth_agency_view_log.
//  · 아직 마이그레이션 전(표에 agency_id 칸이 없음)이면 '대리점 하나' 모드 — 거르지 않고 지금처럼 동작한다(on(db) = false).
//
// 쓰는 법
//   const T = require('../../core/tenant');
//   T.of(user)                         // → 지금 보는 대리점 id (클로는 고른 대리점, 안 골랐으면 null)
//   T.where(db, 'c', user, 'customers') // → { sql: 'c.agency_id = ?', args:[ag] }  (칸 없는 표 · 대리점 하나 모드면 '1=1', 클로가 안 골랐으면 '0=1')
//   T.stamp(db, 'customers', row, user) // 뿌리 표 저장 때 row.agency_id = ag (칸 있을 때만)
//   T.check(db, 'customers', id, user)  // 남의 대리점 줄이면 404 (상세 · 수정 · 삭제 앞에)
//   T.agentsOf(db, ag)                 // 그 대리점 FC id 목록 (대리점 하나 모드면 null = 전체)
//   T.agencies(db)                     // 클로용 대리점 목록 + 숫자 요약(FC · 고객 · 계약 수)
//   T.setView(db, user, sessionHash, agencyId, ip) · T.logView(db, user, { method, path, ip })  // 클로 '보는 대리점' · 열람 기록
'use strict';

const CLO = '클로컴퍼니관리자';
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const err = (status, msg) => Object.assign(new Error(msg), { status });
const hasTable = (db, t) => !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?`).get(t);
const colCache = new WeakMap(); // db → Map(표 → Set(칸)) — 마이그레이션 뒤 서버를 다시 켜면 새로 읽음
function cols(db, t) {
  if (!NAME_RE.test(t)) throw new Error('tenant: 표 이름이 올바르지 않습니다');
  let m = colCache.get(db); if (!m) colCache.set(db, (m = new Map()));
  if (!m.has(t)) { const s = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)); if (s.size) m.set(t, s); else return s; }
  return m.get(t);
}
const hasAgency = (db, t) => cols(db, t).has('agency_id');
// 대리점 나누기가 켜졌나 = 조직 표에 agency_id 칸이 있음 (시스템 관리 세션 마이그레이션 뒤)
const on = (db) => hasTable(db, 'org_units') && hasAgency(db, 'org_units');

function ensure(db) {
  if (!cols(db, 'auth_users').has('agency_id')) db.exec(`ALTER TABLE auth_users ADD COLUMN agency_id INTEGER`);
  if (!cols(db, 'auth_sessions').has('view_agency_id')) db.exec(`ALTER TABLE auth_sessions ADD COLUMN view_agency_id INTEGER`);
  colCache.delete(db);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_auth_users_agency ON auth_users(agency_id);
  CREATE TABLE IF NOT EXISTS auth_agency_view_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    agency_id INTEGER NOT NULL,         -- 본 대리점
    user_id   INTEGER NOT NULL,         -- 본 사람 (클로 컴퍼니 관리자)
    login_id  TEXT,
    action    TEXT NOT NULL,            -- 고름 · 그만 봄 · 열람
    method    TEXT,
    path      TEXT,                     -- 연 주소(물음표 뒤는 안 남김)
    ip        TEXT,
    at        TEXT NOT NULL DEFAULT (datetime('now','localtime')));
  CREATE INDEX IF NOT EXISTS idx_auth_agency_view_log ON auth_agency_view_log(agency_id, id);`);
  backfill(db);
}

// 계정의 대리점: 비어 있으면 소속 FC의 맨 위 조직 대리점 → (그것도 없으면) 지금 쓰는 법인대리점 → 1번. 클로는 비워 둠(모든 대리점 위)
function backfill(db) {
  const rows = db.prepare(`SELECT id, role, agent_id FROM auth_users WHERE agency_id IS NULL AND role <> ?`).all(CLO);
  if (!rows.length) return 0;
  const up = db.prepare(`UPDATE auth_users SET agency_id = ? WHERE id = ?`);
  for (const r of rows) up.run(agencyOfAgent(db, r.agent_id) || defaultAgency(db), r.id);
  return rows.length;
}
function defaultAgency(db) {
  if (hasTable(db, 'step_settings')) {
    const r = db.prepare(`SELECT value FROM step_settings WHERE key = 'company_agency_id'`).get();
    if (r && Number(r.value) > 0) return Number(r.value);
  }
  return 1; // 설계 1장: 지금 있는 자료는 1번 대리점
}
// FC → 대리점: agents.agency_id 칸 → 맨 위 조직의 agency_id
function agencyOfAgent(db, agentId) {
  if (!agentId || !hasTable(db, 'agents')) return null;
  if (hasAgency(db, 'agents')) { const a = db.prepare(`SELECT agency_id FROM agents WHERE id = ?`).get(agentId); if (a && a.agency_id) return Number(a.agency_id); }
  if (!on(db)) return null;
  const a = db.prepare(`SELECT org_unit_id FROM agents WHERE id = ?`).get(agentId);
  const seen = new Set();
  for (let id = a && a.org_unit_id; id && !seen.has(id);) {
    seen.add(id);
    const o = db.prepare(`SELECT parent_id, agency_id FROM org_units WHERE id = ?`).get(id);
    if (!o) break;
    if (o.agency_id) return Number(o.agency_id);
    id = o.parent_id;
  }
  return null;
}

// 지금 보는 대리점
function of(user) {
  if (!user) return null;
  if (user.role === CLO) return user.view_agency_id ? Number(user.view_agency_id) : null;
  return user.agency_id ? Number(user.agency_id) : null;
}

function where(db, alias, user, table) {
  if (alias && !NAME_RE.test(alias)) throw new Error('tenant.where: 별칭은 이름만 허용합니다');
  if (!on(db) || (table && !hasAgency(db, table))) return { sql: '1=1', args: [] };
  const ag = of(user);
  if (!ag) return { sql: '0=1', args: [] };
  return { sql: `${alias ? alias + '.' : ''}agency_id = ?`, args: [ag] };
}

function stamp(db, table, row, user) {
  if (!hasAgency(db, table)) return row;
  const ag = of(user);
  if (!ag) throw err(400, '대리점을 먼저 골라 주세요');
  row.agency_id = ag;
  return row;
}

function check(db, table, id, user) {
  if (!on(db) || !hasAgency(db, table)) return true;
  const r = db.prepare(`SELECT agency_id FROM ${table} WHERE id = ?`).get(id);
  if (!r || Number(r.agency_id) !== of(user)) throw err(404, '대상을 찾을 수 없습니다');
  return true;
}

// 그 대리점의 FC id 목록 (null = 대리점 하나 모드, 거르지 않음)
function agentsOf(db, ag) {
  if (!on(db) || !hasTable(db, 'agents')) return null;
  if (!ag) return [];
  if (hasAgency(db, 'agents')) return db.prepare(`SELECT id FROM agents WHERE agency_id = ? ORDER BY id`).all(ag).map((r) => r.id);
  return db.prepare(`WITH RECURSIVE t(id) AS (SELECT id FROM org_units WHERE agency_id = ? AND parent_id IS NULL
      UNION SELECT o.id FROM org_units o JOIN t ON o.parent_id = t.id)
    SELECT id FROM agents WHERE org_unit_id IN (SELECT id FROM t) ORDER BY id`).all(ag).map((r) => r.id);
}
// 그 대리점의 조직 id 목록
function unitsOf(db, ag) {
  if (!on(db)) return null;
  if (!ag) return [];
  return db.prepare(`WITH RECURSIVE t(id) AS (SELECT id FROM org_units WHERE agency_id = ? AND parent_id IS NULL
      UNION SELECT o.id FROM org_units o JOIN t ON o.parent_id = t.id) SELECT id FROM t ORDER BY id`).all(ag).map((r) => r.id);
}

// 클로용 대리점 목록 + 숫자 요약 (개인정보 없음)
function agencies(db) {
  if (!hasTable(db, 'system_agencies')) return [];
  const count = (t, ag) => (hasTable(db, t) && hasAgency(db, t) ? db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE agency_id = ?`).get(ag).n : null);
  const sc = cols(db, 'system_agencies');
  return db.prepare(`SELECT id, name${sc.has('kind') ? ', kind' : ''}${sc.has('status') ? ', status' : ''} FROM system_agencies ORDER BY id`).all()
    .map((a) => ({ ...a, fc: (agentsOf(db, a.id) || []).length, customers: count('customers', a.id), contracts: count('contracts', a.id) }));
}

const logRow = (db, user, agencyId, action, o = {}) => db.prepare(`INSERT INTO auth_agency_view_log (agency_id, user_id, login_id, action, method, path, ip) VALUES (?,?,?,?,?,?,?)`)
  .run(agencyId, user.id, user.login_id || null, action, o.method || null, o.path ? String(o.path).split('?')[0].slice(0, 200) : null, o.ip || null);

// 클로 '보는 대리점' 고르기 (null = 그만 봄) — 세션에 저장
function setView(db, user, sessionHash, agencyId, ip) {
  if (!user || user.role !== CLO) throw err(403, '클로 컴퍼니 관리자만 대리점을 골라 봅니다');
  if (!sessionHash) throw err(400, '로그인 세션에서만 고를 수 있습니다');
  const prev = user.view_agency_id ? Number(user.view_agency_id) : null;
  let next = null;
  if (agencyId != null && agencyId !== '') {
    next = Number(agencyId);
    if (!hasTable(db, 'system_agencies') || !db.prepare(`SELECT 1 FROM system_agencies WHERE id = ?`).get(next)) throw err(404, '없는 대리점입니다');
  }
  db.prepare(`UPDATE auth_sessions SET view_agency_id = ? WHERE token_hash = ?`).run(next, sessionHash);
  if (prev && prev !== next) logRow(db, user, prev, '그만 봄', { ip });
  if (next && prev !== next) logRow(db, user, next, '고름', { ip });
  return next;
}

// 클로가 고른 대리점 자료를 연 기록 — 같은 주소는 1분에 한 번만
function logView(db, user, { method, path, ip } = {}) {
  const ag = user && user.role === CLO ? of(user) : null;
  if (!ag) return false;
  const p = String(path || '').split('?')[0].slice(0, 200);
  if (db.prepare(`SELECT 1 FROM auth_agency_view_log WHERE user_id = ? AND agency_id = ? AND path = ? AND at > datetime('now','localtime','-1 minutes')`).get(user.id, ag, p)) return false;
  logRow(db, user, ag, '열람', { method, path: p, ip });
  return true;
}
const viewLog = (db, agencyId, limit = 200) => db.prepare(`SELECT login_id, action, method, path, at FROM auth_agency_view_log WHERE agency_id = ? ORDER BY id DESC LIMIT ?`).all(agencyId, limit);

// 떼어 낸(따로 설치) 대리점인가 — tools/split-agency 가 step_settings.split_from 을 넣음. '클로 컴퍼니도 보지 말라' 설치라 클로 계정을 두지 않음 (2026-12-10)
function isSplit(db) {
  if (!hasTable(db, 'step_settings')) return false;
  const r = db.prepare("SELECT value FROM step_settings WHERE key = 'split_from'").get();
  return !!(r && String(r.value || '').trim());
}

module.exports = { CLO, isSplit, ensure, on, of, where, stamp, check, agentsOf, unitsOf, agencyOfAgent, agencies, setView, logView, viewLog, backfill, hasAgency };
