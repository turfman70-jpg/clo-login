// 관리자 화면 권한 나눠 주기 — 창고 부품 33 (원본: 공통부품창고/부품/33_화면권한/lib/screen-grants.js · ※ 예전 방식(승인한 사람 = 상위). 2026-12-11 사장님 결정으로 permissions.js(사업장 · 직급)로 옮겨 감 — 새로 쓰지 말 것)
// 쓰는 곳은 이 파일을 복사해 머리에 "원본: 창고 33" 을 남긴다. 외부 패키지 없음 · node:sqlite(DatabaseSync) 를 받아 씀.
//
// 사장님 결정 (2026-12-11 · 클로드사용법 총괄 경유):
//   ① 사장님(10001)이 맨 위 · 모든 화면 권한
//   ② 상위 관리자는 자기가 가진 화면 중에서만 골라 하위 관리자에게 줌 (없는 화면은 못 줌)
//   ③ 화면마다 따로따로
// 사장님께 물은 것(★ 기본으로 만들어 둠 · 사장님_정할거.md): 상위 = 승인해 준 사람 · 단계 제한 없음 · 상위에서 빠지면 아래도 같이 빠짐
//
// 쓰는 법
//   const 권한부품 = require('./screen-grants');
//   const 권한 = 권한부품(db, { 프로그램: 'mysolve', 맨위: 권한부품.클로맨위('http://localhost:4900') });
//     맨위 = 클로 로그인 규칙(GET /api/auth/rules 의 owner_id · 지금 10001)을 읽음 → 사장님 아이디가 바뀌어도 따라감 (배열을 넘겨도 됨)
//   권한.상위정하기('kim', '10001')            // 관리자 신청을 승인한 사람이 상위
//   권한.화면들('kim', 전체화면키들)           // → ['m:requests', 'planner']  (맨위는 전체)
//   권한.주기('10001', 'kim', ['m:requests'], 전체화면키들)   // 그 사람의 화면을 이 목록으로 바꿈 · 줄 수 없는 화면이 있으면 오류
//   권한.하위('10001')                        // → 내 아래 사람들(몇 단계든)
//   권한.관리할수있나('10001', 'kim')         // 맨위이거나 그 사람의 위(몇 단계든)
// 사람 = 클로 로그인 아이디(문자열 · 소문자로 맞춤).
'use strict';

const 소문자 = (v) => String(v == null ? '' : v).trim().toLowerCase();

// 클로 로그인 규칙의 owner_id 를 '맨 위'로 — 처음엔 기본값(10001), 뒤에서 읽어 와 10분마다 다시 읽음 (못 읽으면 마지막 값 그대로)
function 클로맨위(로그인서버, 기본 = '10001', opt = {}) {
  let 값 = [String(기본)], 때 = 0;
  const 주소 = String(로그인서버 || 'http://localhost:4900').replace(/\/+$/, '') + '/api/auth/rules';
  const 읽기 = () => { 때 = Date.now(); const f = opt.fetch || (typeof fetch === 'function' ? fetch : null); if (!f) return;
    Promise.resolve().then(() => f(주소, { signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined })).then((r) => (r && r.ok ? r.json() : null)).then((j) => { const id = j && j.규칙 && String(j.규칙.owner_id || '').trim(); if (id) 값 = [id]; }).catch(() => {}); };
  return () => { if (Date.now() - 때 > (opt.다시읽기ms || 600000)) 읽기(); return 값; };
}

module.exports = function 화면권한(db, opt = {}) {
  const 프로그램 = String(opt.프로그램 || 'default');
  const 맨위목록 = typeof opt.맨위 === 'function' ? opt.맨위 : (() => opt.맨위 || ['10001']);
  const 지금 = opt.지금 || (() => new Date().toISOString());
  db.exec(`CREATE TABLE IF NOT EXISTS admin_tree (program TEXT NOT NULL, user TEXT NOT NULL, parent TEXT, at TEXT NOT NULL, PRIMARY KEY (program, user));
    CREATE TABLE IF NOT EXISTS admin_grants (program TEXT NOT NULL, user TEXT NOT NULL, screen TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY (program, user, screen));`);

  const 맨위인가 = (u) => { const x = 소문자(u); return !!x && [].concat(맨위목록() || []).map(소문자).includes(x); };
  const 상위 = (u) => (db.prepare('SELECT parent FROM admin_tree WHERE program = ? AND user = ?').get(프로그램, 소문자(u)) || {}).parent || null;
  function 상위정하기(u, parent) {
    u = 소문자(u); parent = parent == null ? null : 소문자(parent);
    if (!u || 맨위인가(u)) return;
    for (let p = parent, n = 0; p && n < 1000; p = 상위(p), n++) if (p === u) throw Object.assign(new Error('자기 아래 사람을 상위로 정할 수 없습니다'), { status: 400 });
    db.prepare('INSERT INTO admin_tree (program, user, parent, at) VALUES (?, ?, ?, ?) ON CONFLICT(program, user) DO UPDATE SET parent = excluded.parent, at = excluded.at').run(프로그램, u, parent, 지금());
  }
  // 바로 아래 · 몇 단계든 아래
  const 바로아래 = (u) => db.prepare('SELECT user FROM admin_tree WHERE program = ? AND parent = ? ORDER BY user').all(프로그램, 소문자(u)).map((r) => r.user);
  function 하위(u) {
    if (맨위인가(u)) return db.prepare('SELECT user FROM admin_tree WHERE program = ? ORDER BY user').all(프로그램).map((r) => r.user).filter((x) => !맨위인가(x));
    const 나온 = [], 볼 = [...바로아래(u)];
    while (볼.length && 나온.length < 10000) { const x = 볼.shift(); if (나온.includes(x)) continue; 나온.push(x); 볼.push(...바로아래(x)); }
    return 나온;
  }
  function 관리할수있나(by, u) {
    by = 소문자(by); u = 소문자(u);
    if (!by || !u || by === u || 맨위인가(u)) return false;
    if (맨위인가(by)) return true;
    for (let p = 상위(u), n = 0; p && n < 1000; p = 상위(p), n++) if (p === by) return true;
    return false;
  }
  // 가진 화면 (전체 = 지금 있는 화면 키들 · 없어진 화면은 저절로 빠짐)
  function 화면들(u, 전체) {
    const 모두 = [...new Set((전체 || []).map(String))];
    if (맨위인가(u)) return 모두;
    const 가진 = db.prepare('SELECT screen FROM admin_grants WHERE program = ? AND user = ?').all(프로그램, 소문자(u)).map((r) => r.screen);
    return 전체 ? 가진.filter((k) => 모두.includes(k)) : 가진;
  }
  const 있나 = (u, 키, 전체) => 화면들(u, 전체).includes(String(키));
  // 아래로 같이 빠짐: 위 사람이 안 가진 화면은 아래에서도 지움 (몇 단계든)
  function 아래정리(u) {
    const 위것 = new Set(화면들(u));
    for (const c of 바로아래(u)) {
      const 뺄 = 화면들(c).filter((k) => !맨위인가(u) && !위것.has(k));
      for (const k of 뺄) db.prepare('DELETE FROM admin_grants WHERE program = ? AND user = ? AND screen = ?').run(프로그램, c, k);
      아래정리(c);
    }
  }
  // 그 사람의 화면을 '목록'으로 바꿈 — by 는 맨위이거나 그 사람의 위 · 목록은 by 가 가진 화면 안에서만
  function 주기(by, u, 목록, 전체) {
    by = 소문자(by); u = 소문자(u);
    if (!관리할수있나(by, u)) throw Object.assign(new Error('내 아래 관리자에게만 화면을 줄 수 있습니다'), { status: 403 });
    const 모두 = 전체 ? new Set(전체.map(String)) : null;
    const 줄것 = [...new Set((목록 || []).map(String))].filter((k) => !모두 || 모두.has(k));
    const 내것 = new Set(화면들(by, 전체));
    const 못줌 = 줄것.filter((k) => !내것.has(k));
    if (못줌.length) throw Object.assign(new Error('내가 가진 화면만 줄 수 있습니다: ' + 못줌.join(', ')), { status: 403, 못줌 });
    const 지금것 = 화면들(u);
    // by 가 줄 수 없는(가지지 않은) 화면은 by 가 건드리지 않음 — 다른 위 사람이 준 것이 아니라도 by 한도 밖이면 그대로 둠
    for (const k of 지금것) if (!줄것.includes(k) && (맨위인가(by) || 내것.has(k))) db.prepare('DELETE FROM admin_grants WHERE program = ? AND user = ? AND screen = ?').run(프로그램, u, k);
    for (const k of 줄것) db.prepare('INSERT INTO admin_grants (program, user, screen, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(program, user, screen) DO NOTHING').run(프로그램, u, k, by, 지금());
    if (!상위(u) && !맨위인가(by)) 상위정하기(u, by);
    아래정리(u);
    return 화면들(u, 전체);
  }
  // 사람을 빼면(끄기 · 거절) 그 사람 화면을 모두 지우고, 아래 사람들은 그 사람의 위로 올림
  function 빼기(u) {
    u = 소문자(u); const p = 상위(u);
    db.prepare('DELETE FROM admin_grants WHERE program = ? AND user = ?').run(프로그램, u);
    for (const c of 바로아래(u)) { db.prepare('UPDATE admin_tree SET parent = ? WHERE program = ? AND user = ?').run(p, 프로그램, c); 아래정리(p || c); }
    db.prepare('DELETE FROM admin_tree WHERE program = ? AND user = ?').run(프로그램, u);
  }
  return { 맨위인가, 상위, 상위정하기, 바로아래, 하위, 관리할수있나, 화면들, 있나, 주기, 빼기 };
};
module.exports.클로맨위 = 클로맨위;
