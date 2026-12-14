// 화면 권한 — 창고 부품 33 (원본: 공통부품창고/부품/33_화면권한/lib/permissions.js)
// 2026-12-11 사장님 결정(클로드사용법 총괄 경유 "그렇게 해"): 위아래 = 사업장 · 직급 · 단계 제한 없음 · 각자 자기 밑으로만 ·
//   늘 상위가 볼 수 있는 화면 안에서만 (상위에게서 빠지면 아래도 같이 빠짐) · 직원 등록(31)과 나눔 — 마이설계 · 스텝 관리자 창도 이 부품을 따로 씀
// 한공구 han/backend/src/permissions.js · routes/permissions.js 에서 판단 규칙만 떼어 옴 (2026-12-11 사장님 "한공구에 있는 걸 갖다 모듈화해서 써야지")
//   · 화면마다 단계: 0 숨김 · 1 자기 사업장 · 2 전체 ('자기 사업장' 단계가 없는 화면은 1 → 2)
//   · 자동 부여: 권한 템플릿 조건(직책 · 부서 · 근무 사업장 구분 · 최소 직급)에 맞는 첫 템플릿 (우선순위 순)
//   · 직접 지정: 대표(맨 위 · 클로 로그인 owner_id = 10001)는 누구에게나 · 그 밖은 '내 사업장 + 하위 사업장 소속이면서 나보다 직급이 낮은' 직원에게만,
//     화면마다 내 단계까지만 (내 권한보다 높은 템플릿은 못 줌)
//   · 준 사람(set_by)의 단계가 내려가면 받은 사람도 그 단계까지로 바로 내려감 (몇 단계든 · 볼 때마다 계산 — 한공구에 더한 것)
//   · 자기 사업장 = 내 근무 사업장 + 하위 사업장
// 한공구 표 이름(users · employees · sites · job_grades)은 쓰지 않는다 — 쓰는 쪽이 어댑터로 넘김:
//   화면: [{ key, label, group, scope }]          scope = '자기 사업장' 단계가 있는 화면
//   늘보임: ['dashboard']                          모두에게 열린 화면 (단계 2)
//   맨위: ['10001'] 또는 () => [...]               대표 (아래 클로맨위(로그인서버) 를 넘기면 클로 로그인 규칙 owner_id 를 따라감)
//   직원: (사람) => { 부서, 직급, 직책, 사업장, 상태 } | null     사람 = 클로 로그인 아이디 (문자열)
//   사업장들: () => [{ id, name, kind, parent_id }]   없으면 회사 하나(모두 같은 사업장)
//   직급순서: () => ['사원', '대리', ...]           낮은 것부터 · 안 넘기면 한공구 직급체계 순서(아래 한공구직급순서 · 사장님 결정 2026-12-12)
//   이어받기: { 새화면: '예전화면' }                나중에 나눈 화면은 예전 화면 단계를 따름
//   기본템플릿: [{ name, priority, cond_*, perms, note }]   처음 한 번 넣음
//   지금: () => '2026-12-11 10:00'
// 표: perm_templates · user_perms (program 칸으로 프로그램마다 나뉨 · 쓰는 쪽 DB 에 만듦)
'use strict';

const 소문자 = (v) => String(v == null ? '' : v).trim().toLowerCase();
const split = (s) => String(s || '').split(/[,·/]/).map((x) => x.trim()).filter(Boolean);
const 단계이름 = ['숨김', '자기 사업장', '전체'];
const 오류 = (status, message, 더 = {}) => Object.assign(new Error(message), { status, ...더 });
// 클로 컴퍼니 직급 순서 = 한공구 직급체계와 같은 순서 (사장님 결정 2026-12-12 "가로 해" · 원래 코드: han/backend/src/routes/hrStructure.js 직급체계 기본값)
const 한공구직급순서 = Object.freeze(['사원', '주임', '대리', '과장', '차장', '부장', '이사', '상무', '전무', '대표']);

module.exports = function 화면권한판단(db, opt = {}) {
  const 프로그램 = String(opt.프로그램 || 'default');
  const 화면목록 = () => (typeof opt.화면 === 'function' ? opt.화면() : opt.화면 || []);
  const 늘보임 = new Set(opt.늘보임 || []);
  const 맨위목록 = typeof opt.맨위 === 'function' ? opt.맨위 : () => opt.맨위 || ['10001'];
  const 직원 = opt.직원 || (() => null);
  const 사업장들 = opt.사업장들 || null;
  const 직급순서 = opt.직급순서 || (() => 한공구직급순서);
  const 이어받기 = opt.이어받기 || {};
  const 지금 = opt.지금 || (() => new Date().toISOString());

  db.exec(`CREATE TABLE IF NOT EXISTS perm_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, program TEXT NOT NULL, name TEXT NOT NULL, priority INTEGER NOT NULL DEFAULT 50,
    cond_duties TEXT, cond_departments TEXT, cond_site_kinds TEXT, cond_min_grade TEXT, perms TEXT NOT NULL, note TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS user_perms (
    program TEXT NOT NULL, user TEXT NOT NULL, template_id INTEGER, perms TEXT, set_by TEXT, set_at TEXT, note TEXT, PRIMARY KEY (program, user));
  CREATE TABLE IF NOT EXISTS perm_flags (program TEXT NOT NULL, key TEXT NOT NULL, at TEXT, PRIMARY KEY (program, key));`);

  const 키들 = () => 화면목록().map((s) => s.key);
  const 범위있음 = (k) => !!(화면목록().find((s) => s.key === k) || {}).scope;
  const 단계맞춤 = (k, v) => { v = Math.max(0, Math.min(2, Number(v) || 0)); return v === 1 && !범위있음(k) ? 2 : v; };
  const 맞춤 = (p) => Object.fromEntries(키들().map((k) => [k, 단계맞춤(k, (p || {})[k] !== undefined ? (p || {})[k] : (p || {})[이어받기[k]])]));
  const 모두 = (lvl) => Object.fromEntries(키들().map((k) => [k, 단계맞춤(k, lvl)]));
  const 맨위인가 = (u) => { const x = 소문자(u); return !!x && [].concat(맨위목록() || []).map(소문자).includes(x); };

  (function 처음() {
    if (!opt.기본템플릿 || db.prepare('SELECT 1 FROM perm_flags WHERE program = ? AND key = ?').get(프로그램, 'templates_v1')) return;
    for (const t of opt.기본템플릿) 템플릿넣기(t);
    db.prepare('INSERT INTO perm_flags (program, key, at) VALUES (?, ?, ?)').run(프로그램, 'templates_v1', 지금());
  })();

  // ── 사업장 · 직급 ──
  function 사업장목록() { return 사업장들 ? 사업장들() || [] : []; }
  function 사업장찾기(이름) { if (!사업장들) return { id: '_회사', name: '회사', kind: null, parent_id: null }; return 이름 ? 사업장목록().find((s) => s.name === 이름 || String(s.id) === String(이름)) || null : null; }
  function 아래사업장(id) {
    if (id == null) return [];
    if (!사업장들) return ['_회사'];
    const kids = {};
    for (const r of 사업장목록()) (kids[r.parent_id == null ? '' : r.parent_id] = kids[r.parent_id == null ? '' : r.parent_id] || []).push(r.id);
    const out = [], stack = [id], seen = new Set();
    while (stack.length) { const x = stack.pop(); if (seen.has(x)) continue; seen.add(x); out.push(x); stack.push(...(kids[x] || [])); }
    return out;
  }
  function 직급높이() { const m = {}; (직급순서() || []).forEach((g, i) => { m[g] = i + 1; }); return m; }

  // ── 템플릿 ──
  function 템플릿들() { return db.prepare('SELECT * FROM perm_templates WHERE program = ? ORDER BY priority, id').all(프로그램).map((t) => ({ ...t, perms: 맞춤(JSON.parse(t.perms || '{}')) })); }
  function 템플릿값(b) {
    const name = String(b.name || '').trim().slice(0, 40); if (!name) throw 오류(400, '템플릿 이름을 입력해 주세요.');
    const v = { name, priority: Math.max(1, Math.min(999, Number(b.priority) || 50)), note: b.note ? String(b.note).slice(0, 200) : null, perms: JSON.stringify(맞춤(b.perms)) };
    for (const k of ['cond_duties', 'cond_departments', 'cond_site_kinds', 'cond_min_grade']) v[k] = split(b[k]).join(',') || null;
    if (v.cond_min_grade && !직급높이()[v.cond_min_grade]) throw 오류(400, `직급체계에 없는 직급입니다: ${v.cond_min_grade}`);
    return v;
  }
  function 템플릿넣기(b) { const v = 템플릿값(b); return Number(db.prepare('INSERT INTO perm_templates (program, name, priority, cond_duties, cond_departments, cond_site_kinds, cond_min_grade, perms, note, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(프로그램, v.name, v.priority, v.cond_duties, v.cond_departments, v.cond_site_kinds, v.cond_min_grade, v.perms, v.note, 지금()).lastInsertRowid); }
  function 템플릿고치기(id, b) { const v = 템플릿값(b); const r = db.prepare('UPDATE perm_templates SET name=?, priority=?, cond_duties=?, cond_departments=?, cond_site_kinds=?, cond_min_grade=?, perms=?, note=?, updated_at=? WHERE id=? AND program=?').run(v.name, v.priority, v.cond_duties, v.cond_departments, v.cond_site_kinds, v.cond_min_grade, v.perms, v.note, 지금(), Number(id), 프로그램); if (!r.changes) throw 오류(404, '템플릿을 찾을 수 없습니다.'); }
  function 템플릿지우기(id) { db.prepare('DELETE FROM perm_templates WHERE id = ? AND program = ?').run(Number(id), 프로그램); db.prepare('UPDATE user_perms SET template_id = NULL WHERE template_id = ? AND program = ?').run(Number(id), 프로그램); }
  function 맞나(t, e, site, L) {
    if (!e) return !t.cond_duties && !t.cond_departments && !t.cond_site_kinds && !t.cond_min_grade;
    if (t.cond_duties && !split(t.cond_duties).includes(e.직책 || '')) return false;
    if (t.cond_departments && !split(t.cond_departments).includes(e.부서 || '')) return false;
    if (t.cond_site_kinds && !(site && split(t.cond_site_kinds).includes(site.kind))) return false;
    if (t.cond_min_grade && !(L[e.직급] && L[t.cond_min_grade] && L[e.직급] >= L[t.cond_min_grade])) return false;
    return true;
  }

  // ── 이 사람의 권한: { perms, source: 대표 관리자 · 직접 지정 · 템플릿 지정 · 자동 · 해당 템플릿 없음, template, site } ──
  function 권한(사람, 깊이 = 0) {
    const u = 소문자(사람);
    if (!u) return { perms: 모두(0), source: '없음' };
    if (맨위인가(u)) return { perms: 모두(2), source: '대표 관리자', template: null, master: true };
    const e = 직원(u), site = e ? 사업장찾기(e.사업장) : null, L = 직급높이(), ts = 템플릿들();
    if (e && e.상태 === '퇴사') return { perms: 모두(0), source: '퇴사', template: null, employee: e };
    const o = db.prepare('SELECT * FROM user_perms WHERE program = ? AND user = ?').get(프로그램, u);
    let perms, source, template = null;
    if (o && o.perms) { perms = 맞춤(JSON.parse(o.perms)); source = '직접 지정'; }
    else if (o && o.template_id && ts.find((t) => t.id === o.template_id)) { template = ts.find((t) => t.id === o.template_id); perms = template.perms; source = '템플릿 지정'; }
    else { template = ts.find((t) => 맞나(t, e, site, L)) || null; perms = template ? template.perms : 모두(0); source = template ? '자동' : '해당 템플릿 없음'; }
    // 늘 상위(준 사람)가 볼 수 있는 화면 안에서만 — 준 사람이 대표가 아니면 그 사람의 지금 단계까지로 깎음 (몇 단계든)
    if (o && o.set_by && (o.perms || o.template_id) && !맨위인가(o.set_by) && 깊이 < 50) {
      const 위 = 권한(o.set_by, 깊이 + 1).perms;
      perms = Object.fromEntries(Object.entries(perms).map(([k, v]) => [k, Math.min(v, 위[k] || 0)]));
    }
    return { perms, source, template: template ? { id: template.id, name: template.name } : null, set_by: o ? o.set_by : null, set_at: o ? o.set_at : null, employee: e || null, site: site || null };
  }
  const 단계 = (사람, key) => (늘보임.has(key) ? 2 : 권한(사람).perms[key] || 0);
  const 화면들 = (사람) => [...늘보임, ...Object.entries(권한(사람).perms).filter(([, v]) => v > 0).map(([k]) => k)];
  // 화면(들) 범위로 볼 수 있는 사업장 id: null = 전체 · [] = 없음
  function 볼사업장(사람, keys) {
    const r = 권한(사람);
    const lv = Math.max(0, ...[].concat(keys).map((k) => (늘보임.has(k) ? 2 : r.perms[k] || 0)));
    if (lv >= 2) return null;
    if (lv <= 0) return [];
    return r.site ? 아래사업장(r.site.id) : [];
  }

  // ── 하위 직원 (2026-10-20 한공구 사장님 규칙): 대표만 전체 · 그 밖은 '내 사업장 + 하위 사업장' 소속이면서 '나보다 직급이 낮은' 직원만 ──
  function 관리범위(사람) {
    if (맨위인가(사람)) return { all: true };
    const e = 직원(소문자(사람));
    if (!e || e.상태 === '퇴사') return { all: false, sites: [], level: 0, site: null };
    const site = 사업장찾기(e.사업장);
    return { all: false, sites: site ? 아래사업장(site.id) : [], level: 직급높이()[e.직급] || 0, site: site ? site.id : null };
  }
  function 하위인가(ms, 사업장, 직급) {
    if (ms.all) return true;
    const s = 사업장찾기(사업장);
    return !!(s && ms.sites.includes(s.id) && (직급높이()[직급] || 0) < ms.level);
  }
  // 새로 넣거나 고친 값이 내 하위 범위 안인지 (근무 사업장 · 직급) — 등록 화면이 씀
  function 범위밖(사람, v) {
    const ms = 관리범위(사람);
    if (ms.all) return null;
    const s = 사업장찾기(v.사업장);
    if (!s || !ms.sites.includes(s.id)) return '근무 사업장은 내 사업장이나 그 아래 사업장만 고를 수 있습니다.';
    if ((직급높이()[v.직급] || 0) >= ms.level) return '나보다 낮은 직급만 정할 수 있습니다.';
    return null;
  }
  function 관리할수있나(나, 대상) {
    나 = 소문자(나); 대상 = 소문자(대상);
    if (!나 || !대상) return false;
    if (나 === 대상) return false;
    if (맨위인가(대상)) return false;
    const ms = 관리범위(나);
    if (ms.all) return true;
    const e = 직원(대상);
    return !!e && 하위인가(ms, e.사업장, e.직급);
  }

  // ── 직원별 지정: { template_id } 또는 { perms } · { reset: true } = 자동으로 — 화면마다 내 단계까지만 ──
  function 주기(나, 대상, b = {}, 누가 = 나) {
    대상 = 소문자(대상);
    if (맨위인가(대상)) throw 오류(400, '대표 관리자는 항상 전체 권한입니다.');
    if (!관리할수있나(나, 대상)) throw 오류(403, '이 직원의 권한을 바꿀 수 없습니다 (내 사업장 · 하위 사업장 소속이면서 나보다 직급이 낮은 직원만).');
    const ms = 관리범위(나), mine = 권한(나).perms, old = 권한(대상);
    let perms = null, template_id = null;
    if (!b.reset) {
      if (b.template_id) {
        const t = 템플릿들().find((x) => x.id === Number(b.template_id));
        if (!t) throw 오류(400, '템플릿을 찾을 수 없습니다.');
        if (!ms.all && 키들().some((k) => t.perms[k] > (mine[k] || 0))) throw 오류(403, '내 권한보다 높은 권한이 들어 있는 템플릿은 지정할 수 없습니다.');
        template_id = t.id;
      } else {
        const p = 맞춤(b.perms);
        if (!ms.all) for (const k of 키들()) p[k] = Math.min(p[k], mine[k] || 0);
        perms = JSON.stringify(p);
      }
    }
    if (b.reset) db.prepare('DELETE FROM user_perms WHERE program = ? AND user = ?').run(프로그램, 대상);
    else db.prepare(`INSERT INTO user_perms (program, user, template_id, perms, set_by, set_at, note) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(program, user) DO UPDATE SET template_id = excluded.template_id, perms = excluded.perms, set_by = excluded.set_by, set_at = excluded.set_at, note = excluded.note`)
      .run(프로그램, 대상, template_id, perms, String(누가 || 나), 지금(), b.note ? String(b.note).slice(0, 200) : null);
    const now = 권한(대상);
    const 바뀐것 = 키들().filter((k) => old.perms[k] !== now.perms[k]).map((k) => `${(화면목록().find((s) => s.key === k) || {}).label || k} ${단계이름[old.perms[k]]}→${단계이름[now.perms[k]]}`);
    return { now, 바뀐것 };
  }
  // 사람을 빼면(퇴사 · 삭제) 직접 지정을 지움
  function 빼기(대상) { db.prepare('DELETE FROM user_perms WHERE program = ? AND user = ?').run(프로그램, 소문자(대상)); }

  // ── 서버 지키기: [['/api/admin/payroll', ['hr_pay']], …] — 그 화면 단계가 하나도 없으면 403. 나(req) = 클로 로그인 아이디 ──
  function 지키기(목록, { 나, 쓰기만 = [], 안내 = '이 화면에 대한 접속 권한이 없습니다. 상위 관리자에게 권한을 요청해 주세요.' } = {}) {
    return (req, res, next) => {
      const u = 나 ? 나(req) : null;
      if (!u || 맨위인가(u)) return next();
      const url = String(req.originalUrl || req.url || '').split('?')[0];
      const hit = 목록.find(([p]) => url.startsWith(p)) || (req.method !== 'GET' && 쓰기만.find(([p]) => url.startsWith(p)));
      if (!hit || hit[1].some((k) => 단계(u, k) > 0)) return next();
      res.status(403).json({ error: 안내, code: 'no_screen' });
    };
  }

  // 직원 어댑터를 지금 다시 읽음 (나눠 주기 · 승인처럼 바꾸는 길에서 await — 바뀐 사업장 · 직급이 바로 먹게 · 지금은 시험 중이라 즉시 반영)
  const 새로읽기 = async () => { if (직원 && typeof 직원.읽기 === 'function') await 직원.읽기(); };
  // 키 하나 지키기 (예: 클로 프로 '들어가기' '고치기' — 키 이름은 쓰는 쪽이 정해 넘김) · 맨 위(10001)는 늘 통과 · 없으면 { status: 403, code: 'no_screen' }
  const 있나 = (사람, 키) => 맨위인가(사람) || 화면들(사람).includes(String(키));
  const 키막기 = (사람, 키) => (있나(사람, 키) ? null : { status: 403, code: 'no_screen', 키: String(키) });
  return { 있나, 키막기, 새로읽기, 단계이름, 키들, 맞춤, 모두, 맨위인가, 템플릿들, 템플릿넣기, 템플릿고치기, 템플릿지우기, 권한, 단계, 화면들, 볼사업장, 관리범위, 하위인가, 범위밖, 관리할수있나, 주기, 빼기, 지키기, 아래사업장, 사업장찾기, 직급높이 };
};
module.exports.split = split;
module.exports.한공구직급순서 = 한공구직급순서;
// 다른 서버가 받아 온 나 = { 대표, 화면: [...] } 로 같은 판단 (클로 로그인이 클로 프로 /api/목록 으로 받은 것 등) · 대표는 늘 통과
module.exports.나키막기 = (나, 키) => (나 && (나.대표 === true || (Array.isArray(나.화면) && 나.화면.includes(String(키))) || 나[키] === true) ? null : { status: 403, code: 'no_screen', 키: String(키) });
// 클로 로그인 규칙의 owner_id 를 '맨 위'로 — 처음엔 기본값(10001), 뒤에서 읽어 와 10분마다 다시 읽음 (못 읽으면 마지막 값 그대로)
module.exports.클로맨위 = require('./screen-grants').클로맨위;
// 직원 어댑터 — 클로 로그인 GET /api/auth/staff-org (사업장 · 직급 · 직책 · 부서) 를 읽어 둠 (5초마다 · 바꾸는 길은 판단.새로읽기() · 못 읽으면 마지막 값)
//   같은 PC 면 그냥 · 웹이면 토큰 확인과 같은 X-Clo-Secret(aud) — 새 비밀값 없음.  직원: P.클로직원(로그인서버, { aud: 'mysolve', 비밀값 })
module.exports.클로직원 = function 클로직원(로그인서버, opt = {}) {
  let 표 = new Map(), 때 = 0;
  const 주소 = () => String((typeof 로그인서버 === 'function' ? 로그인서버() : 로그인서버) || 'http://localhost:4900').replace(/\/+$/, '');
  const 읽기 = () => { 때 = Date.now(); const f = opt.fetch || (typeof fetch === 'function' ? fetch : null); if (!f) return Promise.resolve();
    return Promise.resolve().then(() => f(주소() + '/api/auth/staff-org?aud=' + encodeURIComponent(opt.aud || ''), { headers: opt.비밀값 ? { 'X-Clo-Secret': opt.비밀값 } : {}, signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined }))
      .then((r) => (r && r.ok ? r.json() : null)).then((l) => { if (Array.isArray(l)) 표 = new Map(l.map((x) => [소문자(x.아이디), { 사업장: x.사업장, 직급: x.직급, 직책: x.직책, 부서: x.부서, 상태: x.사용 === false ? '퇴사' : '재직' }])); }).catch(() => {}); };
  const 직원 = (아이디) => { if (Date.now() - 때 > (opt.다시읽기ms || 5000)) 읽기(); return 표.get(소문자(아이디)) || null; };   // 5초마다 뒤에서 다시 · 바꾸는 길은 판단.새로읽기()로 바로
  직원.읽기 = 읽기;   // 켤 때 await 직원.읽기() 로 먼저 채워 둘 수 있음
  return 직원;
};
