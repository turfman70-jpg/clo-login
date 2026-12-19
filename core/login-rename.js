// 사번이 바뀌면 로그인 아이디도 함께 바꾸기 (스텝 세션 D · 사장님 2026-12-18
//   "어떤 대리점이 우리는 F가 아니라 C로 전체를 다 바꾸고 싶다 … 시스템 관리에서 개발자가 이거를 수정할 수 있게")
//
//   const RN = require('../../core/login-rename');
//   RN.ensure(db)
//   RN.plan(db, actorId, changes, { owner, 대표인가 })   → 바꿀 줄 목록 (바꾸지 않음 · 안 되는 것이 하나라도 있으면 통째로 거절)
//     opt.agency_id = 지금 보는 대리점. 10001(클로 컴퍼니 관리자)은 고른 대리점만 됨 · 안 골랐으면 안 됨 (사장님 2026-12-18 "나도 바꿀 수 있고 그 대리점 사람도 바꿀 수 있고")
//   await RN.apply(db, actorId, changes, opt)           → 한 묶음으로 바꿈 (모두 되거나 모두 안 되거나)
//     changes: [{ agent_id 또는 user_id, emp_no: 새 사번 }]
//   RN.taken(db, 아이디, userId)  → 다른 사람이 예전에 쓰던 아이디인가 (다른 사람에게 다시 주지 않음 — 예전 기억 · 웹 장부가 엉뚱한 사람으로 이어지지 않게)
//   RN.now(db, 예전아이디)        → 지금 그 사람 { id, login_id } | null
//   RN.olds(db, userId)          → 예전 아이디들 (가까운 것부터)
//   RN.follow(db, 새아이디, 예전아이디들) → 웹 장부에서 먼저 바뀐 사람의 이 PC 계정을 새 아이디로 옮김
//
// 그대로 두는 것: 계정 번호 · 비밀번호 · 이 컴퓨터 기억 · 지금 로그인 · 로그인 열쇠 · 서버 주소 · 앞에 붙은 대리점 코드('1001-').
// 처음 비밀번호(= 예전 사번)를 아직 안 바꾼 사람만 처음 비밀번호도 새 사번이 됨 (사장님 2026-12-17 "처음 비밀번호는 사번이야 … 어떤 경우라도").
'use strict';
const pw = require('../src/auth/password');

const CLO = '클로컴퍼니관리자', ADMIN = '본사관리자', DEV = '개발자';
const err = (status, message, extra) => Object.assign(new Error(message), { status, ...(extra || {}) });
const bare = (login) => String(login || '').replace(/^\d{4}-/, '');
const has = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS auth_login_renames (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, agency_id INTEGER,
    old_login TEXT NOT NULL COLLATE NOCASE, new_login TEXT NOT NULL COLLATE NOCASE,
    by_user INTEGER, by_login TEXT, at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS idx_auth_login_renames_old ON auth_login_renames (old_login);
    CREATE INDEX IF NOT EXISTS idx_auth_login_renames_user ON auth_login_renames (user_id);
    CREATE TABLE IF NOT EXISTS org_empno_managers (agency_id INTEGER, user_id INTEGER);`); // 칸 제약 없음(한 줄이 잘못돼도 조직 받기 전체가 막히지 않게) · 사번 담당자 — 원본은 스텝(ga-org), /sync/org 로만 들어옴
}
const taken = (db, login, userId) => !!db.prepare('SELECT 1 FROM auth_login_renames WHERE old_login = ? AND user_id <> ?').get(String(login), Number(userId) || 0);
function now(db, login) {
  const r = db.prepare('SELECT user_id FROM auth_login_renames WHERE old_login = ? ORDER BY id DESC LIMIT 1').get(String(login));
  return (r && db.prepare('SELECT * FROM auth_users WHERE id = ?').get(r.user_id)) || null;
}
const olds = (db, userId) => [...new Set(db.prepare('SELECT old_login FROM auth_login_renames WHERE user_id = ? ORDER BY id DESC').all(Number(userId)).map((r) => r.old_login))];

// 사번 담당자로 지정된 본사관리자인가 (사장님 2026-12-18) — 지금도 그 대리점 본사관리자일 때만. 역할이 바뀌거나 대리점을 옮기면 지정이 남아 있어도 안 됨
const 담당자인가 = (db, me) => me.role === ADMIN && !!me.agency_id && has(db, 'org_empno_managers')
  && !!db.prepare('SELECT 1 FROM org_empno_managers WHERE agency_id = ? AND user_id = ?').get(Number(me.agency_id), me.id);

// 누가 어느 대리점을 바꿀 수 있나: 그 대리점 대표 · 개발자 · 사번 담당자(본사관리자)만 (10001은 plan 에서 고른 대리점으로)
function agenciesOf(db, me, 대표인가) {
  const s = new Set();
  if ((me.role === DEV && me.agency_id) || 담당자인가(db, me)) s.add(Number(me.agency_id));
  if (대표인가(me)) {
    try { for (const a of db.prepare('SELECT id FROM system_agencies WHERE admin_user_id = ?').all(me.id)) s.add(Number(a.id)); } catch { /* 이 칸이 없는 DB(클로 로그인)면 계정의 대리점으로만 봄 */ }
    if (me.role === ADMIN && me.agency_id) s.add(Number(me.agency_id));
  }
  return s;
}

function plan(db, actorId, changes, { owner = '10001', 대표인가, agency_id }) {
  const me = db.prepare('SELECT * FROM auth_users WHERE id = ? AND active = 1').get(Number(actorId));
  const 사장 = !!me && me.role === CLO && [owner, '10001'].includes(me.login_id), 고른 = Number(agency_id) || 0;
  if (사장 && !(고른 && db.prepare('SELECT 1 FROM system_agencies WHERE id = ?').get(고른))) throw err(400, '대리점을 먼저 골라 주세요');
  const mine = 사장 ? new Set([고른]) : me && me.role !== CLO ? agenciesOf(db, me, 대표인가) : new Set();
  // 로그인 계정이 하나도 없는 FC만이면 바꿀 아이디가 없음 → 같은 대리점 본사관리자는 빈 목록을 받음(스텝이 사번만 고침). 권한은 넓히지 않음
  if (!mine.size && me && me.role === ADMIN && me.agency_id && Array.isArray(changes) && changes.length && changes.every((c) => c && c.user_id == null && c.agent_id != null
    && Number((db.prepare('SELECT agency_id FROM agents WHERE id = ?').get(Number(c.agent_id)) || {}).agency_id) === Number(me.agency_id)
    && !db.prepare('SELECT 1 FROM auth_users WHERE agent_id = ?').get(Number(c.agent_id)))) return { me, rows: [], no_account: changes.map((c) => Number(c.agent_id)) };
  if (!mine.size) throw err(403, '사번 · 아이디 바꾸기는 그 대리점 대표 · 개발자 · 사번 담당자만 할 수 있어요');
  if (!Array.isArray(changes) || !changes.length) throw err(400, '바꿀 사람이 없습니다');
  const 나대표 = 사장 || (me.role !== DEV && 대표인가(me)); // 본사관리자 · 대표의 아이디도 바꿀 수 있는 사람
  const out = [], bad = [], no = [], ids = new Set(), next = new Set();
  for (const c of changes) {
    const u = c && c.user_id != null ? db.prepare('SELECT * FROM auth_users WHERE id = ?').get(Number(c.user_id))
      : c && c.agent_id != null ? db.prepare('SELECT * FROM auth_users WHERE agent_id = ?').get(Number(c.agent_id)) : null;
    if (!u) { if (c && c.agent_id != null) no.push(Number(c.agent_id)); else bad.push({ why: '계정을 찾을 수 없어요' }); continue; } // 계정이 없는 FC = 사번만 바꾸면 됨
    const say = (why) => bad.push({ user_id: u.id, agent_id: u.agent_id ?? null, login_id: bare(u.login_id), why });
    if (u.role === CLO || u.login_id === owner || u.login_id === '10001') { bad.push({ user_id: u.id, why: '클로 컴퍼니 계정은 바꿀 수 없어요' }); continue; }
    if (!u.agency_id || !mine.has(Number(u.agency_id))) { bad.push({ why: '이 대리점 계정이 아니에요' }); continue; } // 남의 대리점 아이디는 알려 주지 않음
    if (!나대표 && (u.role === ADMIN || 대표인가(u))) { say(`${me.role === DEV ? '개발자' : '사번 담당자'}는 본사관리자 · 대표의 아이디를 바꿀 수 없어요`); continue; }
    if (ids.has(u.id)) { say('같은 사람이 두 번 들어 있어요'); continue; }
    ids.add(u.id);
    const no2 = String(c.emp_no == null ? '' : c.emp_no).trim();
    const code = /^(\d{4})-/.exec(u.login_id);
    const login = (code ? code[0] : '') + no2;
    if (!/^[A-Za-z0-9._-]{3,40}$/.test(no2) || login.length > 40 || /^\d{4}-/.test(no2)) { say('새 아이디는 영문 · 숫자 · ._- 3~40자예요'); continue; }
    if (login === u.login_id) continue; // 그대로인 사람
    if (next.has(login.toLowerCase())) { say(`새 아이디 ${no2}가 두 사람에게 들어 있어요`); continue; }
    next.add(login.toLowerCase());
    if (no2 === owner || db.prepare('SELECT 1 FROM auth_users WHERE login_id = ? AND id <> ?').get(login, u.id)) { say(`새 아이디 ${no2}는 이미 쓰고 있어요`); continue; }
    if (taken(db, login, u.id)) { say(`새 아이디 ${no2}는 다른 사람이 예전에 쓰던 것이라 다시 쓸 수 없어요`); continue; }
    out.push({ user_id: u.id, agent_id: u.agent_id ?? null, agency_id: u.agency_id, before: u.login_id, after: login, first_pw: !!u.first_pw });
  }
  if (bad.length) throw err(400, `아무도 바꾸지 않았어요. 바꿀 수 없는 사람이 ${bad.length}명 있어요: ${[...new Set(bad.map((b) => (b.login_id ? `${b.login_id} — ` : '') + b.why))].slice(0, 5).join(' / ')}`, { bad });
  return { me, rows: out, no_account: no };
}

const show = (p) => ({ changes: p.rows.map((r) => ({ user_id: r.user_id, agent_id: r.agent_id, before: bare(r.before), after: bare(r.after), before_login: r.before, after_login: r.after, first_pw: r.first_pw })),
  first_pw_count: p.rows.filter((r) => r.first_pw).length, no_account: p.no_account });

// 한 사람 아이디 옮기기: 계정 · 바뀐 기록 · 화면 권한(창고 33 은 아이디 소문자로 적혀 있음). 부르는 쪽이 묶음(SAVEPOINT)으로 감쌈
function move(db, r, by) {
  db.prepare("UPDATE auth_users SET login_id = ?, updated_at = datetime('now','localtime') WHERE id = ?").run(r.after, r.user_id);
  db.prepare('INSERT INTO auth_login_renames (user_id, agency_id, old_login, new_login, by_user, by_login) VALUES (?,?,?,?,?,?)').run(r.user_id, r.agency_id ?? null, r.before, r.after, by.id ?? null, by.login_id);
  const a = r.before.toLowerCase(), b = r.after.toLowerCase();
  for (const t of ['user_perms', 'admin_tree', 'admin_grants'].filter((x) => has(db, x))) { db.prepare(`DELETE FROM ${t} WHERE user = ?`).run(b); db.prepare(`UPDATE ${t} SET user = ? WHERE lower(user) = ?`).run(b, a); }
  if (has(db, 'admin_tree')) db.prepare('UPDATE admin_tree SET parent = ? WHERE lower(parent) = ?').run(b, a);
}

// 웹 장부에서 먼저 바뀐 사람이 새 아이디로 이 PC 에 들어올 때: 예전 아이디 계정을 새 아이디로 옮김 (계정이 하나 더 생기지 않게)
//   olds = 웹 /me 가 준 그 사람의 예전 아이디들. 비밀번호는 웹이 방금 맞다고 한 뒤에만 부름. 클로 계정 · 10001 · 대리점 코드가 다른 것은 옮기지 않음
function follow(db, login, oldList, owner = '10001') {
  if (db.prepare('SELECT 1 FROM auth_users WHERE login_id = ?').get(login)) return false;
  const code = (l) => (/^\d{4}-/.exec(String(l)) || [''])[0];
  for (const o of Array.isArray(oldList) ? oldList.slice(0, 20) : []) {
    const u = db.prepare('SELECT * FROM auth_users WHERE login_id = ?').get(String(o));
    if (!u || u.role === CLO || [owner, '10001'].includes(u.login_id) || code(u.login_id) !== code(login) || taken(db, login, u.id)) continue;
    db.exec('SAVEPOINT login_follow');
    try { move(db, { user_id: u.id, agency_id: u.agency_id, before: u.login_id, after: login }, { login_id: '웹 장부' }); db.exec('RELEASE login_follow'); return true; }
    catch (e) { db.exec('ROLLBACK TO login_follow'); db.exec('RELEASE login_follow'); throw e; }
  }
  return false;
}

async function apply(db, actorId, changes, opt) {
  // 비밀번호 잠그기는 오래 걸려 먼저 해 둠 → 바꾸는 묶음 안에서는 기다리는 일이 없음(다른 요청이 끼어들지 않음)
  const pre = plan(db, actorId, changes, opt), hash = new Map();
  const list = pre.rows.filter((r) => r.first_pw);
  for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map(async (r) => hash.set(r.user_id, await pw.hash(bare(r.after)))));
  db.exec('SAVEPOINT login_rename');
  try {
    const p = plan(db, actorId, changes, opt); // 그 사이 바뀐 것이 있을 수 있어 다시 검사
    for (const r of p.rows) {
      move(db, r, p.me);
      if (r.first_pw) {
        if (!hash.has(r.user_id)) throw err(409, '그 사이 계정이 바뀌었어요. 다시 해 주세요');
        db.prepare('UPDATE auth_users SET password_hash = ? WHERE id = ? AND first_pw = 1').run(hash.get(r.user_id), r.user_id);
      }
    }
    db.exec('RELEASE login_rename');
    return show(p);
  } catch (e) { db.exec('ROLLBACK TO login_rename'); db.exec('RELEASE login_rename'); throw e; }
}

module.exports = { ensure, taken, now, olds, bare, follow, plan: (...a) => show(plan(...a)), apply };
