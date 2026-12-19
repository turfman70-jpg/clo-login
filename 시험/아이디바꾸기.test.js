// 사번 = 로그인 아이디 함께 바꾸기 시험 (core/login-rename) — 임시 DB · 다른 포트 · 가상 계정만
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..'), 임시 = path.join(__dirname, '임시-아이디');
const PORT = 4994, U = `http://localhost:${PORT}`, DB1 = path.join(임시, 'a.db'), DB2 = path.join(임시, 'b.db');
const 사장 = 'T' + crypto.randomBytes(9).toString('hex') + '9!', 열쇠 = crypto.randomBytes(16).toString('hex'), 스텝비밀 = crypto.randomBytes(16).toString('hex'), 한비밀 = crypto.randomBytes(16).toString('hex');
// 가짜 웹 장부: 예전 아이디만 앎 (꺼짐이면 502 = 못 닿음)
const 웹 = { 꺼짐: true, 사람: {}, 온것: [] };
const 가짜웹 = require('node:http').createServer((req, res) => {
  let 몸 = ''; req.on('data', (c) => (몸 += c)); req.on('end', () => {
    const b = 몸 ? JSON.parse(몸) : {}, 보내 = (c, j, h = {}) => { res.writeHead(c, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(j)); };
    if (웹.꺼짐) return 보내(502, {});
    const 나 = /clo_sid=([^;]+)/.exec(req.headers.cookie || ''), 아이디 = 나 && decodeURIComponent(나[1]);
    if (req.url === '/api/auth/login') { 웹.온것.push(b.login_id); const x = 웹.사람[b.login_id]; return x && x.옮김 ? 보내(401, { error: x.옮김 }) : x && x.비번 === b.password ? 보내(200, {}, { 'Set-Cookie': `clo_sid=${encodeURIComponent(b.login_id)}; Path=/` }) : 보내(401, { error: 'x' }); }
    if (req.url === '/api/auth/me') { const x = 웹.사람[아이디]; return 보내(200, { login_id: 아이디, name: null, role: x.역할, must_change_pw: !!x.처음, org: {}, prev_logins: x.예전 || [] }); }
    if (req.url === '/api/auth/password') { 웹.사람[아이디].비번 = b.next; 웹.사람[아이디].처음 = false; return 보내(200, { ok: true }); }
    return 보내(200, { ok: true });
  });
});
let p;
async function 켜기(file) {
  p = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, CLO_LOGIN_PORT: String(PORT), CLO_DB: file, GA_DB: '', STEP_ADMIN_PASSWORD: 사장, STEP_TOKEN_SECRET: 열쇠, CLO_VERIFY_SECRETS: `han:${한비밀},step:${스텝비밀}`, PORT: '', CLO_PRO_URL: 'http://127.0.0.1:9', CLO_LEDGER_URL: `http://127.0.0.1:${가짜웹.address().port}` } });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(U + '/api/health')).ok) return; } catch { /* 아직 */ } await new Promise((r) => setTimeout(r, 200)); }
  throw new Error('안 켜짐');
}
const 끄기 = () => new Promise((ok) => { p.once('exit', ok); p.kill(); });
function 브라우저() {
  const jar = {};
  const f = async (u, body, method) => {
    const r = await fetch(U + u, { method: method || (body ? 'POST' : 'GET'), body: body ? JSON.stringify(body) : undefined, headers: { 'Content-Type': 'application/json', Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } });
    for (const c of r.headers.getSetCookie()) { const kv = c.split(';')[0], i = kv.indexOf('='), v = kv.slice(i + 1); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || !v) delete jar[kv.slice(0, i)]; else jar[kv.slice(0, i)] = v; }
    return { s: r.status, j: await r.json().catch(() => ({})) };
  };
  return { jar, f, 들어가기: (login_id, password, o = {}) => f('/api/auth/login', { login_id, password, ...o }) };
}
const 새비번 = 'Sihom123!x';
const 장 = 브라우저(), 대표 = 브라우저(), 개발 = 브라우저(), 관리 = 브라우저(), 일반 = 브라우저(), 남 = 브라우저(), id = {};
async function 첫로그인(b, login, 사번) { assert.equal((await b.들어가기(login, 사번)).s, 200, login); assert.equal((await b.f('/api/auth/password', { current: 사번, next: 새비번 })).s, 200); }

before(async () => {
  fs.rmSync(임시, { recursive: true, force: true }); fs.mkdirSync(임시, { recursive: true });
  await new Promise((ok) => 가짜웹.listen(0, '127.0.0.1', ok));
  await 켜기(DB1);
  assert.equal((await 장.들어가기('10001', 사장)).s, 200);
  assert.equal((await 장.f('/api/auth/sync/org', { system_agencies: [{ id: 1, name: '가상 1' }, { id: 7, name: '가상 7' }], org_agency_codes: [{ agency_id: 1, code: '1001' }, { agency_id: 7, code: '1007' }],
    org_units: [], agents: [[71, 7], [72, 7], [11, 1]].map(([i, ag]) => ({ id: i, emp_no: 'F0000' + i, name: '가상', position: 'FC', status: '재직', agency_id: ag })) })).s, 200);
  for (const [login, ag, b] of [['F000001', 7, 대표], ['F000009', 1, 남]]) { const r = await 장.f('/api/auth/approvals/account', { login_id: login, agency_id: ag, display_name: '가상' }); assert.equal(r.s, 200); id[login] = r.j.id || r.j.user_id; await 첫로그인(b, (ag === 7 ? '1007-' : '1001-') + login, login); }
  for (const [login, role, b] of [['dev01', '개발자', 개발], ['F000002', '본사관리자', 관리], ['F000003', '총무', 일반], ['F000004', '총무', null]]) {
    const r = await 대표.f('/api/auth/users', { login_id: login, role }); assert.equal(r.s, 200, JSON.stringify(r.j)); id[login] = r.j.id;
    if (b) await 첫로그인(b, '1007-' + login, login);
  }
  for (const [k, l] of [['F000001', '1007-F000001'], ['F000009', '1001-F000009']]) { const d = new DatabaseSync(DB1, { readOnly: true }); id[k] = d.prepare('SELECT id FROM auth_users WHERE login_id = ?').get(l).id; d.close(); }
});
after(async () => { 가짜웹.close(); await 끄기(); fs.rmSync(임시, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); });
const 바꿔 = (b, changes, dry_run) => b.f('/api/auth/users/rename', { changes, dry_run });
const 아이디 = (n) => { const d = new DatabaseSync(DB1, { readOnly: true }); const r = d.prepare('SELECT login_id FROM auth_users WHERE id = ?').get(n).login_id; d.close(); return r; };

test('대표 · 개발자만, 자기 대리점만, 10001 · 클로 · 위 계정은 거부', async () => {
  const 하나 = [{ user_id: id.F000003, emp_no: 'C000003' }];
  assert.equal((await 바꿔(브라우저(), 하나)).s, 401);
  for (const b of [관리, 일반]) assert.equal((await 바꿔(b, 하나)).s, 403);
  assert.equal((await 바꿔(장, 하나)).s, 400);
  assert.equal((await 바꿔(남, 하나)).s, 400);
  const d = new DatabaseSync(DB1, { readOnly: true }); const 사장번호 = d.prepare("SELECT id FROM auth_users WHERE login_id = '10001'").get().id; d.close();
  assert.equal((await 바꿔(대표, [{ user_id: 사장번호, emp_no: 'C1' }])).s, 400);
  assert.equal((await 바꿔(개발, [{ user_id: id.F000001, emp_no: 'C000001' }])).s, 400);
  assert.equal((await 바꿔(개발, [{ user_id: id.F000002, emp_no: 'C000002' }])).s, 400);
  assert.equal((await 바꿔(대표, [{ user_id: id.F000003, emp_no: '10001' }])).s, 400);
  const 남것 = await 바꿔(대표, [{ user_id: id.F000009, emp_no: 'C9' }]);
  assert.equal(남것.s, 400); assert.ok(!JSON.stringify(남것.j).includes('F000009'));
  assert.equal(아이디(id.F000003), '1007-F000003');
});

test('하나라도 안 되면 아무도 안 바뀜 · 미리 보기는 바꾸지 않음', async () => {
  const r = await 바꿔(대표, [{ user_id: id.F000003, emp_no: 'C000003' }, { user_id: id.F000004, emp_no: 'F000002' }]);
  assert.equal(r.s, 400); assert.match(r.j.error, /아무도 바꾸지 않았어요/);
  assert.equal((await 바꿔(대표, [{ user_id: id.F000003, emp_no: 'C1' + 'x' }, { user_id: id.F000004, emp_no: 'c1X' }])).s, 400);
  const 봄 = await 바꿔(대표, [{ user_id: id.F000003, emp_no: 'C000003' }, { user_id: id.F000004, emp_no: 'C000004' }], true);
  assert.equal(봄.s, 200); assert.equal(봄.j.first_pw_count, 1);
  assert.equal(아이디(id.F000003), '1007-F000003'); assert.equal(아이디(id.F000004), '1007-F000004');
});

const 기억 = 브라우저();
test('개발자가 한 번에 바꿈 → 로그인 중 · 이 컴퓨터 기억 · 비밀번호 그대로, 처음 비밀번호인 사람만 새 사번', async () => {
  assert.equal((await 기억.들어가기('1007-F000003', 새비번, { remember: true })).s, 200);
  const r = await 바꿔(개발, [{ user_id: id.F000003, emp_no: 'C000003' }, { user_id: id.F000004, emp_no: 'C000004' }]);
  assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.changes.map((c) => [c.before, c.after, c.first_pw]), [['F000003', 'C000003', false], ['F000004', 'C000004', true]]);
  assert.equal((await 일반.f('/api/auth/me')).j.login_id, '1007-C000003');
  assert.equal((await 브라우저().들어가기('1007-C000003', 새비번)).s, 200);
  assert.equal((await 브라우저().들어가기('C000003', 새비번, { agency_code: '1007' })).s, 200);
  assert.equal((await 브라우저().들어가기('1007-C000004', 'F000004')).s, 401);
  assert.equal((await 브라우저().들어가기('1007-C000004', 'C000004')).j.must_change_pw, true);
  const 예전 = await 브라우저().들어가기('1007-F000003', 새비번); assert.equal(예전.s, 401); assert.match(예전.j.error, /C000003/);
  const 틀림 = await 브라우저().들어가기('1007-F000003', 'x'); assert.equal(틀림.s, 401); assert.ok(!틀림.j.error.includes('C000003'));
  assert.equal((await 대표.f('/api/auth/users', { login_id: 'F000003', role: '총무' })).s, 400); // 예전 아이디는 다른 사람에게 안 줌
});

test('서버를 껐다 켜도 로그인 · 기억 유지 (기억 줄이 DB에 없어도)', async () => {
  await 끄기();
  const d = new DatabaseSync(DB1); d.exec('DELETE FROM auth_devices'); d.close();
  await 켜기(DB1);
  assert.equal((await 일반.f('/api/auth/me')).j.login_id, '1007-C000003');
  delete 기억.jar.clo_sid;
  const r = await 기억.f('/api/auth/device-login', {}); assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal((await 기억.f('/api/auth/me')).j.login_id, '1007-C000003');
});

test('웹 장부가 예전 아이디만 알아도 들어감 · 비밀번호 바꾸기도 이어짐', async () => {
  Object.assign(웹, { 꺼짐: false, 사람: { '1007-F000003': { 비번: 새비번, 역할: '총무' }, '1007-F000004': { 비번: 'F000004', 역할: '총무', 처음: true } } });
  const b = 브라우저();
  assert.equal((await b.들어가기('1007-C000003', 새비번)).s, 200);
  assert.deepEqual(웹.온것.slice(-2), ['1007-C000003', '1007-F000003']);
  assert.equal((await 브라우저().들어가기('1007-C000003', '틀림1234!')).s, 401);
  assert.equal((await b.f('/api/auth/password', { current: 새비번, next: 'Bakkum123!x' })).s, 200);
  assert.equal(웹.사람['1007-F000003'].비번, 'Bakkum123!x');
  const c = 브라우저();
  assert.equal((await 브라우저().들어가기('1007-C000004', 'F000004')).s, 401);
  assert.equal((await c.들어가기('1007-C000004', 'C000004')).s, 200);
  assert.equal((await c.f('/api/auth/password', { current: 'C000004', next: 'Cheoeum123!' })).s, 200);
  assert.equal(웹.사람['1007-F000004'].비번, 'Cheoeum123!');
  assert.equal((await 브라우저().들어가기('1007-C000004', 'Cheoeum123!')).s, 200);
  웹.꺼짐 = true;
});

test('다시 원래대로 되돌릴 수 있음', async () => {
  assert.equal((await 바꿔(대표, [{ user_id: id.F000003, emp_no: 'F000003' }, { user_id: id.F000001, emp_no: 'C000001' }])).s, 200);
  assert.equal(아이디(id.F000003), '1007-F000003');
  assert.equal((await 대표.f('/api/auth/me')).j.login_id, '1007-C000001');
});

test('로그인 계정이 없는 FC만이면 같은 대리점 본사관리자는 빈 목록 · 계정이 섞이면 403', async () => {
  const r = await 바꿔(관리, [{ agent_id: 71, emp_no: 'C000071' }]);
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.deepEqual([r.j.changes, r.j.no_account], [[], [71]]);
  assert.equal((await 바꿔(관리, [{ agent_id: 11, emp_no: 'C000011' }])).s, 403); // 남의 대리점
  assert.equal((await 바꿔(관리, [{ agent_id: 999, emp_no: 'C000099' }])).s, 403);
  const 총무 = 브라우저(); assert.equal((await 총무.들어가기('1007-F000003', 'Bakkum123!x')).s, 200);
  assert.equal((await 바꿔(총무, [{ agent_id: 71, emp_no: 'C000071' }])).s, 403);
  const 새 = await 대표.f('/api/auth/users', { login_id: 'F000072', role: 'FC', agent_id: 72 }); assert.equal(새.s, 200, JSON.stringify(새.j));
  assert.equal((await 바꿔(관리, [{ agent_id: 71, emp_no: 'C000071' }, { agent_id: 72, emp_no: 'C000072' }])).s, 403);
  assert.equal((await 바꿔(관리, [{ agent_id: 72, emp_no: 'C000072' }])).s, 403);
});

test('웹 장부에서 먼저 바뀐 사람: 이 PC 계정이 하나 더 안 생기고 그대로 이어짐 (창고 총괄이 찾음)', async () => {
  const 수 = () => { const d = new DatabaseSync(DB1, { readOnly: true }); const n = d.prepare('SELECT COUNT(*) n FROM auth_users').get().n; d.close(); return n; };
  const 전 = 수();
  Object.assign(웹, { 꺼짐: false, 사람: { '1007-D000002': { 비번: 새비번, 역할: '본사관리자', 예전: ['1007-F000002'] }, '1007-F000002': { 옮김: '아이디가 D000002(으)로 바뀌었어요. 새 아이디로 로그인해 주세요' },
    '1007-X000001': { 비번: 새비번, 역할: '총무', 예전: ['10001', '1001-F000009'] } } });
  const 옛 = await 브라우저().들어가기('1007-F000002', 새비번); assert.equal(옛.s, 401); assert.match(옛.j.error, /D000002/);
  const b = 브라우저(), r = await b.들어가기('1007-D000002', 새비번);
  assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(r.j.id, id.F000002); assert.equal(r.j.agency_id, 7); assert.deepEqual(r.j.prev_logins, ['1007-F000002']);
  assert.equal(수(), 전); assert.equal(아이디(id.F000002), '1007-D000002');
  assert.equal((await 관리.f('/api/auth/me')).j.login_id, '1007-D000002'); // 들어와 있던 로그인도 그대로
  await 브라우저().들어가기('1007-X000001', 새비번); // 10001 · 다른 대리점 계정은 옮기지 않음
  assert.equal(아이디(id.F000009), '1001-F000009');
  const d = new DatabaseSync(DB1, { readOnly: true }); assert.ok(d.prepare("SELECT 1 FROM auth_users WHERE login_id = '10001'").get()); d.close();
  웹.꺼짐 = true;
});

test('웹 길: 쿠키 없이 서버끼리 비밀값(step) + 누가 하는지 · 판단은 같음', async () => {
  const 웹길 = async (secret, by_user_id, changes) => { const r = await fetch(U + '/api/auth/users/rename', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9', ...(secret ? { 'X-Clo-Secret': secret } : {}) }, body: JSON.stringify({ by_user_id, changes }) }); return { s: r.status, j: await r.json().catch(() => ({})) }; };
  const 하나 = [{ user_id: id.F000003, emp_no: '2000003' }];
  assert.equal((await 웹길('', id.F000001, 하나)).s, 401);
  assert.equal((await 웹길(한비밀, id.F000001, 하나)).s, 401);      // 다른 프로그램 비밀값
  assert.equal((await 웹길(스텝비밀, id.F000002, 하나)).s, 403);    // 대표가 아닌 본사관리자
  assert.equal((await 웹길(스텝비밀, id.F000009, 하나)).s, 400);    // 남의 대리점 대표
  const r = await 웹길(스텝비밀, id.F000001, 하나); assert.equal(r.s, 200, JSON.stringify(r.j));
  assert.equal(아이디(id.F000003), '1007-2000003');
});

test('10001: 고른 대리점만 되고, 안 골랐거나 다른 대리점 · 10001 자신은 안 됨 · 누가 바꿨는지 남음', async () => {
  const d = new DatabaseSync(DB1, { readOnly: true }); const n = d.prepare("SELECT id FROM auth_users WHERE login_id = '10001'").get().id;
  const 장바꿔 = (agency_id, changes) => 장.f('/api/auth/users/rename', { changes, agency_id }), 하나 = [{ user_id: id.F000003, emp_no: '2000004' }];
  const 보냄 = await 장.f('/api/auth/sync/org', { system_agencies: [{ id: 1, name: '가상 1' }, { id: 7, name: '가상 7', admin_user_id: n }], org_agency_codes: [{ agency_id: 1, code: '1001' }, { agency_id: 7, code: '1007' }] });
  assert.equal(보냄.s, 200);
  for (const ag of [undefined, null, 0, 'x', 99]) { const x = await 장바꿔(ag, 하나); assert.equal(x.s, 400); assert.match(x.j.error, /먼저 골라/); } // 대표로 지정돼 있어도 골라야 함
  assert.equal((await 장바꿔(1, 하나)).s, 400);                                  // 고른 대리점 사람이 아님
  for (const ag of [1, 7]) assert.equal((await 장바꿔(ag, [{ user_id: n, emp_no: '20001' }])).s, 400);   // 10001 아이디는 안 바뀜
  assert.equal((await 장바꿔(7, [...하나, { user_id: id.F000009, emp_no: '2000009' }])).s, 400); assert.equal(아이디(id.F000003), '1007-2000003'); // 섞이면 통째로 안 됨
  const r = await 장바꿔(7, [...하나, { user_id: id.F000002, emp_no: '2000002' }]); assert.equal(r.s, 200, JSON.stringify(r.j)); // 본사관리자도 됨
  assert.equal(아이디(id.F000003), '1007-2000004'); assert.equal(아이디(n), '10001');
  assert.deepEqual({ ...d.prepare('SELECT agency_id, old_login, new_login, by_user, by_login FROM auth_login_renames WHERE user_id = ? ORDER BY id DESC LIMIT 1').get(id.F000003) }, { agency_id: 7, old_login: '1007-2000003', new_login: '1007-2000004', by_user: n, by_login: '10001' });
  d.close();
  assert.equal((await 장바꿔(1, [{ user_id: id.F000009, emp_no: 'F000019' }])).s, 200); // 다른 대리점도 고르면 됨
  assert.equal((await 장바꿔(1, [{ user_id: id.F000009, emp_no: 'F000009' }])).s, 200); // 되돌리기
  assert.equal((await 대표.f('/api/auth/users/rename', { changes: [{ user_id: id.F000009, emp_no: '2000009' }], agency_id: 1 })).s, 400); // 대표가 남의 대리점을 적어 보내도 안 됨
});

test('사번 담당자로 지정된 본사관리자: 되고, 본사관리자 · 대표 · 남의 대리점은 안 되고, 빼거나 역할이 바뀌면 403', async () => {
  const 지정 = async (rows) => assert.equal((await 장.f('/api/auth/sync/org', { org_empno_managers: rows })).s, 200);
  const 새 = await 대표.f('/api/auth/users', { login_id: 'M000001', role: '본사관리자' }); assert.equal(새.s, 200, JSON.stringify(새.j));
  const 담당 = 브라우저(); await 첫로그인(담당, '1007-M000001', 'M000001');
  const 하나 = (n) => [{ user_id: id.F000003, emp_no: n }];
  assert.equal((await 바꿔(담당, 하나('3000001'))).s, 403);
  await 지정([{ agency_id: 1, user_id: 새.j.id }]); assert.equal((await 바꿔(담당, 하나('3000001'))).s, 403); // 다른 대리점 줄로는 안 됨
  await 지정([{ agency_id: 7, user_id: 새.j.id }, { agency_id: 7, user_id: 새.j.id }, { agency_id: 7, user_id: id.F000003 }]); // 겹친 줄이 와도 조직 받기는 됨
  const r = await 바꿔(담당, 하나('3000001')); assert.equal(r.s, 200, JSON.stringify(r.j)); assert.equal(아이디(id.F000003), '1007-3000001');
  for (const u of [id.F000001, id.F000002, 새.j.id]) { const x = await 바꿔(담당, [{ user_id: u, emp_no: '3000009' }]); assert.equal(x.s, 400); assert.match(x.j.error, /사번 담당자는/); }
  const 남것 = await 바꿔(담당, [{ user_id: id.F000009, emp_no: '3000009' }]); assert.equal(남것.s, 400); assert.ok(!JSON.stringify(남것.j).includes('F000009'));
  const 총무 = 브라우저(); assert.equal((await 총무.들어가기('1007-3000001', 'Bakkum123!x')).s, 200);
  assert.equal((await 바꿔(총무, 하나('3000002'))).s, 403); // 줄이 있어도 본사관리자가 아니면 안 됨
  const 역할 = (v) => { const d = new DatabaseSync(DB1); d.prepare('UPDATE auth_users SET role = ? WHERE id = ?').run(v, 새.j.id); d.close(); };
  역할('총무'); assert.equal((await 바꿔(담당, 하나('3000002'))).s, 403); 역할('본사관리자');
  await 지정([]); assert.equal((await 바꿔(담당, 하나('3000002'))).s, 403); // 지정을 빼면 바로 안 됨
  assert.equal(아이디(id.F000003), '1007-3000001');
});
