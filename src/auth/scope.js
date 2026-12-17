// 권한 헬퍼 — 모듈 라우트에서 사용 (세션 D 소유). 사용법은 src/auth/README.md
const ROLES = Object.freeze({
  CLO: '클로컴퍼니관리자',   // 서비스 운영사 '클로 컴퍼니' 관리자 (2026-12-09 사장님) — 모든 법인대리점 · 개인 관리, 마이설계 관리자 창. 본사관리자 권한을 모두 가짐
  ADMIN: '본사관리자', // 각 법인대리점의 관리자
  HR: '정산인사담당',
  MANAGER: '조직장',
  AGENT: 'FC',
  GA: '총무',        // 대리점 안 내근직 (2026-12-09 사장님) — 자기 대리점 FC · 조직장 · 총무에게 임시 비밀번호 발급(core/login-methods). 업무 자료 범위는 없음([])
  DEV: '개발자',      // 대리점 개발자 (사장님 결정 2026-12-17) — 업무 자료 범위 없음([]) · 주고 빼기는 클로 컴퍼니 관리자 · 그 대리점 대표만 (src/auth/index.js 개발자권한)
  CUSTOMER: '고객', // 자리만 — 마이설계 회원 로그인과 연결 예정
});
const T = require('../../core/tenant'); // 대리점 나누기 — 범위는 늘 '자기 대리점 안'에서 (2026-12-10)
const STAFF_ROLES = [ROLES.CLO, ROLES.ADMIN, ROLES.HR, ROLES.MANAGER, ROLES.AGENT, ROLES.GA, ROLES.DEV];
const ALL_SCOPE_ROLES = [ROLES.CLO, ROLES.ADMIN, ROLES.HR]; // agentIds = null (전체)
// 역할 확인: 클로컴퍼니관리자는 '본사관리자'가 허용된 곳이면 모두 통과 (모듈은 계속 ROLES.ADMIN 만 적으면 됨)
const roleIn = (role, roles) => roles.includes(role) || (role === ROLES.CLO && roles.includes(ROLES.ADMIN));

/**
 * 그 사람이 볼 수 있는 FC id 목록. null = 전체.
 *  - 본사관리자·정산인사담당: null
 *  - 조직장: 자기가 manager_id 인 조직과 그 아래 모든 조직에 소속된 FC + 본인
 *  - FC: [본인]
 *  - 그 밖(고객 등): []
 */
function computeAgentIds(db, user) {
  // 클로 컴퍼니 관리자가 아직 대리점을 안 골랐으면(대리점 나누기 켜진 뒤) 업무 자료는 아무것도 안 보임 — 대리점 목록 · 요약만
  if (user.role === ROLES.CLO && T.on(db) && !T.of(user)) return [];
  if (ALL_SCOPE_ROLES.includes(user.role)) return null; // null = '자기 대리점 전체' (user.agencyAgentIds 로 대리점 안만)
  if (user.role === ROLES.AGENT) return user.agent_id ? [user.agent_id] : [];
  if (user.role === ROLES.MANAGER) {
    if (!user.agent_id) return [];
    const rows = db.prepare(`
      WITH RECURSIVE sub(id) AS (
        SELECT id FROM org_units WHERE manager_id = ?
        UNION
        SELECT o.id FROM org_units o JOIN sub ON o.parent_id = sub.id
      )
      SELECT id FROM agents WHERE org_unit_id IN (SELECT id FROM sub)
      ORDER BY id`).all(user.agent_id);
    const ids = rows.map((r) => r.id);
    if (!ids.includes(user.agent_id)) ids.unshift(user.agent_id);
    return ids;
  }
  return [];
}

/** 조직장이 맡은 조직 id (그 아래 포함). 조직 단위 집계·화면용. 관리자·정산인사는 null(전체). */
function computeOrgUnitIds(db, user) {
  if (user.role === ROLES.CLO && T.on(db) && !T.of(user)) return [];
  if (ALL_SCOPE_ROLES.includes(user.role)) return null;
  if (user.role !== ROLES.MANAGER || !user.agent_id) return [];
  return db.prepare(`
    WITH RECURSIVE sub(id) AS (
      SELECT id FROM org_units WHERE manager_id = ?
      UNION
      SELECT o.id FROM org_units o JOIN sub ON o.parent_id = sub.id
    ) SELECT id FROM sub ORDER BY id`).all(user.agent_id).map((r) => r.id);
}

// 대리점 범위 붙이기 (buildReqUser 가 부름): 지금 보는 대리점 · 그 대리점 FC · 조직 목록 — '전체(null)' 권한자도 이 안에서만
function applyTenant(db, user) {
  user.tenant = T.of(user);                       // 지금 보는 대리점 id (대리점 하나 모드 · 클로 안 고름이면 null)
  user.tenantOn = T.on(db);
  user.agencyAgentIds = user.tenantOn ? T.agentsOf(db, user.tenant) : null; // null = 거르지 않음(대리점 하나 모드)
  user.agencyUnitIds = user.tenantOn ? T.unitsOf(db, user.tenant) : null;
  return user;
}

const deny = (res, status, error) => res.status(status).json({ error });

/** 미들웨어: 지정한 역할만 통과. router.post('/x', requireRole('본사관리자','정산인사담당'), wrap(...)) */
function requireRole(...roles) {
  roles = roles.flat();
  return (req, res, next) => {
    if (!req.user) return deny(res, 401, '로그인이 필요합니다');
    if (!roleIn(req.user.role, roles)) return deny(res, 403, '권한이 없습니다');
    next();
  };
}

/** 라우트 안에서 쓰는 검사: assertRole(req, '본사관리자') — 아니면 403 예외(wrap 이 JSON 으로 돌려줌) */
function assertRole(req, ...roles) {
  roles = roles.flat();
  if (!req.user) throw Object.assign(new Error('로그인이 필요합니다'), { status: 401 });
  if (!roleIn(req.user.role, roles)) throw Object.assign(new Error('권한이 없습니다'), { status: 403 });
}

/**
 * SQL 조각: agentScope(req, 'c.agent_id') → { sql: 'c.agent_id IN (?,?)', args: [3,7] }
 *  - 전체(관리자·정산인사): { sql: '1=1', args: [] }
 *  - 볼 수 있는 사람이 없음: { sql: '0=1', args: [] }
 * 담당 없는(agent_id NULL) 행은 전체 권한자만 본다.
 * 대리점 나누기 뒤(2026-12-10): 전체 권한자도 자기 대리점 안만.
 *  - 표 별칭을 주면 agentScope(req, 'c.agent_id', 'c') → 'c.agency_id = ?' (담당 없는 줄도 그 대리점 것은 보임 — 표에 agency_id 칸이 있어야 함)
 *  - 별칭이 없으면 'c.agent_id IN (그 대리점 FC들)' — 담당 없는 줄은 안 보임(남의 대리점 것이 새지 않게)
 * 사용: where.push(s.sql); args.push(...s.args);
 */
function agentScope(req, expr, alias) {
  if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(expr)) throw new Error('agentScope: 컬럼식은 이름만 허용합니다');
  if (alias != null && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(alias)) throw new Error('agentScope: 별칭은 이름만 허용합니다');
  const ids = req.user ? req.user.agentIds : [];
  if (ids === null) return tenantAll(req, expr, alias);
  if (!ids || !ids.length) return { sql: '0=1', args: [] };
  return { sql: `${expr} IN (${ids.map(() => '?').join(',')})`, args: ids.slice() };
}

/** 같은 방식의 조직 범위: orgScope(req, 'a.org_unit_id') */
function orgScope(req, expr) {
  if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(expr)) throw new Error('orgScope: 컬럼식은 이름만 허용합니다');
  const ids = req.user ? req.user.orgUnitIds : [];
  if (ids === null) return inList(expr, req.user.agencyUnitIds);
  if (!ids || !ids.length) return { sql: '0=1', args: [] };
  return { sql: `${expr} IN (${ids.map(() => '?').join(',')})`, args: ids.slice() };
}

// '전체' 권한자의 대리점 안 조각
const inList = (expr, list) => (list == null ? { sql: '1=1', args: [] } : !list.length ? { sql: '0=1', args: [] } : { sql: `${expr} IN (${list.map(() => '?').join(',')})`, args: list.slice() });
function tenantAll(req, expr, alias) {
  const u = req.user;
  if (!u.tenantOn) return { sql: '1=1', args: [] };
  if (alias) return u.tenant ? { sql: `${alias}.agency_id = ?`, args: [u.tenant] } : { sql: '0=1', args: [] };
  return inList(expr, u.agencyAgentIds);
}

/** 이 FC 자료를 볼 수 있나? canSeeAgent(req, row.agent_id). id 가 비어 있으면 전체 권한자만 true */
function canSeeAgent(req, agentId) {
  if (!req.user) return false;
  const ids = req.user.agentIds;
  if (ids === null) { // 전체 권한자: 대리점 안의 FC만 (대리점 하나 모드면 모두)
    const inAg = req.user.agencyAgentIds;
    if (inAg == null) return true;
    return agentId != null && agentId !== '' && inAg.includes(Number(agentId));
  }
  if (agentId == null || agentId === '') return false;
  return ids.includes(Number(agentId));
}

/** 단건 조회 뒤 검사: assertAgent(req, row.agent_id) — 못 보면 404(존재 여부도 숨김) */
function assertAgent(req, agentId) {
  if (!canSeeAgent(req, agentId)) throw Object.assign(new Error('대상을 찾을 수 없습니다'), { status: 404 });
}

const isAllScope = (req) => !!req.user && req.user.agentIds === null;

module.exports = {
  ROLES, STAFF_ROLES, roleIn, computeAgentIds, computeOrgUnitIds, applyTenant,
  requireRole, assertRole, agentScope, orgScope, canSeeAgent, assertAgent, isAllScope,
};
