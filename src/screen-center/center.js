// 화면 권한 한곳 — 창고 부품 33 (원본: 공통부품창고/부품/33_화면권한/lib/center.js)
// 사장님 2026-12-14 (클로드사용법 총괄 · 창고 총괄 경유): "창마다 볼 수 있는 권한을 지정하는 부품을 빨리" · "각자가 다 바꾸지 말고"
//   모든 프로그램(클로 프로 · 마이설계 · 스텝 · 한공구 · 국악 …)의 메뉴 하나하나에 볼 사람을 한 화면에서 지정.
//   각 프로그램은 ① 자기 메뉴 목록을 올리고 ② 한 사람이 볼 수 있는 메뉴를 묻기만 함 (center-client.js).
//   판단 규칙은 permissions.js 그대로(사업장 · 직급 위아래 · 0 숨김 / 1 자기 사업장 / 2 전체 · 상위 범위 안에서만 · 맨 위 = 10001).
//   저장 자리와 상관없게: db 와 어댑터만 받음 (지금은 클로 로그인에 붙임 · 사장님_정할거.md [대기] '화면 권한을 한곳에서 정할 자리')
//   한곳(db, { 맨위: () => ['10001'], 직원: (아이디) => {사업장, 직급, 직책, 부서, 상태} | null, 직원목록: () => [{ 아이디, 이름 }], 직급순서?, 사업장들?, 지금? })
'use strict';
const 판단만들기 = require('./permissions');
const 소문자 = (v) => String(v == null ? '' : v).trim().toLowerCase();
const 오류 = (status, message) => Object.assign(new Error(message), { status });
const 프로그램이름꼴 = /^[a-z][a-z0-9_-]{1,30}$/;

module.exports = function 화면권한한곳(db, opt = {}) {
  const 지금 = opt.지금 || (() => new Date().toISOString());
  db.exec(`CREATE TABLE IF NOT EXISTS perm_programs (program TEXT PRIMARY KEY, name TEXT, menus TEXT NOT NULL DEFAULT '[]', updated_at TEXT)`);
  const 판단들 = new Map();
  const 프로그램확인 = (p) => { p = 소문자(p); if (!프로그램이름꼴.test(p)) throw 오류(400, '프로그램 이름이 맞지 않습니다.'); return p; };
  const 메뉴 = (p) => { const r = db.prepare('SELECT menus FROM perm_programs WHERE program = ?').get(p); try { return r ? JSON.parse(r.menus) : []; } catch { return []; } };
  function 판단(p) {
    p = 프로그램확인(p);
    if (!판단들.has(p)) 판단들.set(p, 판단만들기(db, { 프로그램: p, 화면: () => 메뉴(p), 맨위: opt.맨위, 직원: opt.직원, 직급순서: opt.직급순서, 사업장들: opt.사업장들, 지금 }));
    return 판단들.get(p);
  }
  // ① 프로그램이 자기 메뉴 목록을 올림 — [{ key, label, group, scope }] (새 메뉴는 저절로 목록에 · 빠진 메뉴는 목록에서 빠짐, 준 단계는 남겨 둠)
  function 메뉴올리기(p, 이름, 목록) {
    p = 프로그램확인(p);
    if (!Array.isArray(목록)) throw 오류(400, '메뉴 목록이 없습니다.');
    const 본 = new Set(), 깨끗 = [];
    for (const m of 목록.slice(0, 500)) {
      const key = String((m && m.key) || '').trim().slice(0, 80); if (!key || 본.has(key)) continue; 본.add(key);
      깨끗.push({ key, label: String(m.label || key).slice(0, 80), group: String(m.group || '').slice(0, 40), scope: !!m.scope });
    }
    db.prepare(`INSERT INTO perm_programs (program, name, menus, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(program) DO UPDATE SET name = excluded.name, menus = excluded.menus, updated_at = excluded.updated_at`).run(p, String(이름 || p).slice(0, 40), JSON.stringify(깨끗), 지금());
    return { 프로그램: p, 메뉴수: 깨끗.length };
  }
  const 프로그램들 = () => db.prepare('SELECT program, name, menus, updated_at FROM perm_programs ORDER BY program').all()
    .map((r) => ({ 프로그램: r.program, 이름: r.name || r.program, 메뉴수: (() => { try { return JSON.parse(r.menus).length; } catch { return 0; } })(), 올린때: r.updated_at }));
  // ② 한 사람이 볼 수 있는 메뉴 (프로그램별) — 대표(맨 위)는 모두
  function 볼수있는(p, 아이디) {
    const P = 판단(p), 대표 = P.맨위인가(아이디);
    const 단계 = 대표 ? Object.fromEntries(메뉴(프로그램확인(p)).map((m) => [m.key, 2])) : P.권한(아이디).perms;
    return { 프로그램: 프로그램확인(p), 아이디: String(아이디 || ''), 대표, 화면: Object.keys(단계).filter((k) => 단계[k] > 0), 단계 };
  }
  // ③ 사장님 지정 화면용 표 — 메뉴 × 직원 (내가 고칠 수 있는 직원만 · 대표는 모두)
  function 표(p, 나) {
    const P = 판단(p), 대표 = P.맨위인가(나), 맨위들 = new Set([].concat((typeof opt.맨위 === 'function' ? opt.맨위() : opt.맨위) || []).map(소문자));
    const 사람들 = (opt.직원목록 ? opt.직원목록() : []).filter((u) => !맨위들.has(소문자(u.아이디)));
    const 직원 = 사람들.filter((u) => 대표 || P.관리할수있나(나, u.아이디)).map((u) => {
      const w = (opt.직원 && opt.직원(u.아이디)) || {};
      return { 아이디: u.아이디, 이름: u.이름 || u.아이디, 사업장: w.사업장 || null, 직급: w.직급 || null, 단계: P.권한(u.아이디).perms };
    });
    return { 프로그램: 프로그램확인(p), 메뉴: 메뉴(프로그램확인(p)), 단계이름: P.단계이름, 대표, 내단계: 대표 ? null : P.권한(나).perms, 직원 };
  }
  // 한 칸 바꾸기 — 다른 메뉴 단계는 그대로 · 내 단계까지만 · 내 아래 직원에게만 (permissions.js 주기)
  function 한칸(p, 나, 대상, key, 단계) {
    const P = 판단(p);
    if (!메뉴(프로그램확인(p)).some((m) => m.key === key)) throw 오류(400, '없는 메뉴입니다.');
    if (!P.맨위인가(나) && (Number(단계) || 0) > (P.권한(나).perms[key] || 0)) throw 오류(403, '내 권한보다 높은 권한은 지정할 수 없습니다.');
    const 지금단계 = { ...P.권한(대상).perms, [key]: Number(단계) || 0 };
    const r = P.주기(나, 대상, { perms: 지금단계 });
    return { ok: true, 단계: P.권한(대상).perms, 바뀐것: r.바뀐것 };
  }
  return { 판단, 메뉴, 메뉴올리기, 프로그램들, 볼수있는, 표, 한칸 };
};
