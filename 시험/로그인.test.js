// 클로 로그인 시험 — 임시 DB · 다른 포트로 따로 띄움(실제 data/clo-login.db · 스텝은 건드리지 않음)
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const 임시 = path.join(__dirname, '임시');
const PORT = 4991, URL0 = `http://localhost:${PORT}`;
const 비번 = { clo: 'T' + crypto.randomBytes(9).toString('hex') + '9!', admin: 'T' + crypto.randomBytes(9).toString('hex') + '9!' };
let p;
// 가짜 클로 프로: 쿠키로 클로 로그인 /me 를 물어 아이디를 알고, 권한표대로 나.{화면, 고치기, 들어가기} 를 줌 (사장님 답 가 2026-12-12)
const 권한표 = {};
// 가짜 웹 장부 (사장님 2026-12-15 장부 하나): ledg1 만 아는 웹 — 다른 아이디는 502(못 닿음 → 이 PC 장부)
const 웹장부 = { 비번: 'Web1234!x', 바꿈: [] };
const 가짜웹 = require('node:http').createServer((req, res) => {
  let 몸 = ''; req.on('data', (c) => (몸 += c)); req.on('end', () => {
    const b = 몸 ? JSON.parse(몸) : {}, 보내 = (c, j, h = {}) => { res.writeHead(c, { 'Content-Type': 'application/json', ...h }); res.end(JSON.stringify(j)); };
    if (req.url === '/api/auth/login') { if (b.login_id !== 'ledg1' || 웹장부.꺼짐) return 보내(502, {}); return b.password === 웹장부.비번 ? 보내(200, {}, { 'Set-Cookie': 'clo_sid=w1; Path=/' }) : 보내(401, { error: 'x' }); }
    if (req.url === '/api/auth/me') return 보내(200, { login_id: 'ledg1', name: '웹 이름', role: '클로컴퍼니관리자', must_change_pw: false, org: { 사업장: '본사', 직급: '과장' } });
    if (req.url === '/api/auth/password') { 웹장부.바꿈.push(b); 웹장부.비번 = b.next; return 보내(200, { ok: true }); }
    return 보내(200, { ok: true });
  });
});
const 가짜프로 = require('node:http').createServer(async (req, res) => {
  const me = await (await fetch(URL0 + '/api/auth/me', { headers: { cookie: req.headers.cookie || '' } })).json().catch(() => ({}));
  const 아이디 = me && (me.login_id || (me.user && me.user.login_id));
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ 나: { 아이디, 대표: false, 화면: [], 고치기: false, 들어가기: false, ...(권한표[아이디] || {}) } }));
});
const 열쇠 = crypto.randomBytes(16).toString('hex');
const 처음비번 = 비번.admin;

function 브라우저() {
  const jar = {};
  return {
    jar,
    async f(u, opt = {}) {
      const r = await fetch(URL0 + u, { redirect: 'manual', ...opt, headers: { 'Content-Type': 'application/json', ...(opt.headers || {}), Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c) || v === '') delete jar[k]; else jar[k] = v; }
      return r;
    },
    로그인(id, pw, remember) { return this.f('/api/auth/login', { method: 'POST', body: JSON.stringify({ login_id: id, password: pw, remember }) }); },
  };
}

before(async () => {
  await new Promise((ok) => 가짜프로.listen(0, '127.0.0.1', ok));
  await new Promise((ok) => 가짜웹.listen(0, '127.0.0.1', ok));
  fs.rmSync(임시, { recursive: true, force: true }); fs.mkdirSync(임시, { recursive: true });
  await 켜기('test-clo.db');
});
async function 켜기(dbName) {
  p = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, CLO_LOGIN_PORT: String(PORT), CLO_DB: path.join(임시, dbName), GA_DB: '', STEP_CLO_PASSWORD: 비번.clo, STEP_ADMIN_PASSWORD: 처음비번, STEP_TOKEN_SECRET: 열쇠, PORT: '', CLO_PRO_URL: `http://127.0.0.1:${가짜프로.address().port}`, CLO_LEDGER_URL: `http://127.0.0.1:${가짜웹.address().port}` } });
  for (let i = 0; i < 80; i++) { try { if ((await fetch(URL0 + '/api/health')).ok) return; } catch { /* 아직 */ } await new Promise((r) => setTimeout(r, 250)); }
  throw new Error('안 켜짐');
}
after(() => { 가짜프로.close(); 가짜웹.close(); try { p.kill(); } catch { /* */ } setTimeout(() => fs.rmSync(임시, { recursive: true, force: true }), 500); });

test('켜짐 · 계정은 사장님 10001 하나(clo · admin 자동 계정 없음 · 사장님 2026-12-11)', async () => {
  const h = await (await fetch(URL0 + '/api/health')).json();
  assert.strictEqual(h.ok, true);
  assert.strictEqual(h.계정, 1);
  assert.strictEqual((await 브라우저().로그인('clo', 비번.clo, false)).status, 401);
  assert.strictEqual((await 브라우저().로그인('admin', 비번.admin, false)).status, 401);
});

test('로그인 · 쿠키 이름은 clo_sid · clo_dk(스텝과 안 부딪침) · me 역할', async () => {
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 비번.admin, true)).status, 200);
  assert.ok(b.jar.clo_sid); assert.ok(b.jar.clo_dk);
  assert.ok(!b.jar.step_sid);
  const me = await (await b.f('/api/auth/me')).json();
  assert.strictEqual((me.user || me).role, '클로컴퍼니관리자');
});

test('사장님 계정 10001 · 클로컴퍼니관리자 · 비밀번호 = STEP_ADMIN_PASSWORD', async () => {
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 비번.admin, false)).status, 200);
  const me = await (await b.f('/api/auth/me')).json();
  assert.strictEqual((me.user || me).role, '클로컴퍼니관리자');
});

test('틀린 비밀번호 거절 · 잠금 없음(10번 틀려도 맞으면 들어감 · 사장님 2026-12-11)', async () => {
  for (let i = 0; i < 10; i++) assert.strictEqual((await 브라우저().로그인('10001', 'x' + 비번.admin, false)).status, 401);
  assert.strictEqual((await 브라우저().로그인('10001', 비번.admin, false)).status, 200);
});

test('직원 등록: 처음 비밀번호 = 아이디 · 바꾸기 전엔 다른 곳 못 감 · 바꾸면 씀 · 초기화는 다시 아이디로 (사장님 2026-12-11)', async () => {
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 비번.admin, false)).status, 200);
  const 만듦 = await b.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'staff9a', display_name: '테스트 ID', role: '클로컴퍼니관리자', first_pw_is_id: true, org_site: '본사', org_grade: '대리' }) });
  assert.strictEqual(만듦.status, 200, await 만듦.clone().text());
  const 계정 = await 만듦.json();
  assert.ok(!계정.temp_password);
  const s = 브라우저();
  assert.strictEqual((await s.로그인('staff9a', 'staff9a', false)).status, 200);
  const me = await (await s.f('/api/auth/me')).json();
  assert.strictEqual(me.must_change_pw, true);
  const 막힘 = await s.f('/api/auth/token', { method: 'POST', body: JSON.stringify({ aud: 'mysolve' }) });
  assert.strictEqual(막힘.status, 403);
  assert.strictEqual((await 막힘.json()).code, 'must_change_pw');
  assert.strictEqual((await s.f('/api/auth/mysolve')).status, 403);
  assert.strictEqual((await s.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'staff9a', next: 'short' }) })).status, 400);
  assert.strictEqual((await s.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'staff9a', next: 'Abcd1234!x' }) })).status, 200);
  const s2 = 브라우저();
  assert.strictEqual((await s2.로그인('staff9a', 'Abcd1234!x', false)).status, 200);
  assert.strictEqual((await (await s2.f('/api/auth/me')).json()).must_change_pw, false);
  // 클로 프로 화면 권한: 들어가기 없으면 다른 프로그램 토큰 못 받음 · 받으면 됨 (사장님 답 가 2026-12-12)
  const 토큰 = () => s2.f('/api/auth/token', { method: 'POST', body: JSON.stringify({ aud: 'mysolve' }) });
  assert.strictEqual((await 토큰()).status, 403);
  assert.strictEqual((await s2.f('/api/auth/mysolve')).status, 403);
  // 인사관리 · 데이터 · 로그인규칙: 화면 없으면 막힘 · 화면만 있으면 보기만 · 고치기까지 있으면 바꿈
  assert.strictEqual((await s2.f('/api/auth/users')).status, 403);
  assert.strictEqual((await s2.f('/api/auth/accounts')).status, 403);
  assert.strictEqual((await s2.f('/api/auth/rules', { method: 'PUT', body: '{}' })).status, 403);
  assert.strictEqual((await s2.f('/api/auth/rules')).status, 200);   // 규칙 보기는 다른 서버도 씀
  권한표.staff9a = { 화면: ['인사관리', '데이터', '로그인규칙'] };
  await new Promise((ok) => setTimeout(ok, 5100));   // 5초 기억
  assert.strictEqual((await s2.f('/api/auth/users')).status, 200);
  assert.strictEqual((await s2.f('/api/auth/accounts')).status, 200);
  assert.strictEqual((await s2.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'nope9', role: '클로컴퍼니관리자', first_pw_is_id: true }) })).status, 403);
  assert.strictEqual((await s2.f('/api/auth/rules', { method: 'PUT', body: '{}' })).status, 403);
  권한표.staff9a = { 화면: [], 들어가기: true };
  await new Promise((ok) => setTimeout(ok, 5100));
  const 받은 = await 토큰(); assert.strictEqual(받은.status, 200);
  // 토큰 확인 답에 소속(창고 36 순서: 사업장 → 대리점 → 부서) — 웹 마이설계 맨 위 줄 (마이설계총괄 2026-12-14)
  const 확인 = await (await fetch(URL0 + '/api/auth/token/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: (await 받은.json()).token, aud: 'mysolve' }) })).json();
  assert.strictEqual(확인.소속, '본사', JSON.stringify(확인));
  assert.ok('agency_name' in 확인.mysolve, JSON.stringify(확인.mysolve));
  // 사장님 계정은 강제하지 않음
  assert.strictEqual((await (await b.f('/api/auth/me')).json()).must_change_pw, false);
  // 초기화 → 다시 아이디 · 다시 바꿔야 함
  const r = await b.f(`/api/auth/users/${계정.id}/reset-password`, { method: 'POST', body: JSON.stringify({ to_id: true }) });
  assert.deepStrictEqual(await r.json(), { ok: true, first_pw: true });
  const s3 = 브라우저();
  권한표.staff9a = { 들어가기: true };
  assert.strictEqual((await s3.로그인('staff9a', 'staff9a', false)).status, 200);
  assert.strictEqual((await (await s3.f('/api/auth/me')).json()).must_change_pw, true);
  // 사업장 · 직급 4칸: 같은 PC 에서 staff-org · 고치기 · 데이터 관리 계정 목록
  let 조 = await (await fetch(URL0 + '/api/auth/staff-org?aud=mysolve')).json();
  assert.deepStrictEqual(조.find((x) => x.아이디 === 'staff9a'), { 아이디: 'staff9a', 이름: '테스트 ID', 역할: '클로컴퍼니관리자', 사용: true, 사업장: '본사', 직급: '대리', 직책: null, 부서: null });
  assert.strictEqual((await b.f(`/api/auth/users/${계정.id}`, { method: 'PUT', body: JSON.stringify({ org_grade: '과장', org_dept: '영업' }) })).status, 200);
  조 = await (await fetch(URL0 + '/api/auth/staff-org?aud=mysolve')).json();
  assert.strictEqual(조.find((x) => x.아이디 === 'staff9a').직급, '과장');
  assert.strictEqual(조.find((x) => x.아이디 === 'staff9a').사업장, '본사');
  const 계정들 = await (await b.f('/api/auth/accounts')).json();
  assert.strictEqual(계정들.계정.find((x) => x.아이디 === 'staff9a').부서, '영업');
  assert.strictEqual((await (await s3.f('/api/auth/me')).json()).org.직급, '과장');
  // 규칙 한곳: GET /api/auth/rules 에 보이고 · 꺼도 처음 로그인은 꼭 바꿈 (사장님 2026-12-17 '처음 로그인하면 비밀번호 바꾸게 해')
  assert.strictEqual((await (await b.f('/api/auth/rules')).json()).규칙.first_pw_is_id, true);
  assert.strictEqual((await b.f('/api/auth/rules', { method: 'PUT', body: JSON.stringify({ first_pw_is_id: false }) })).status, 200);
  assert.strictEqual((await s3.f('/api/auth/mysolve')).status, 403);
  assert.strictEqual((await b.f('/api/auth/rules', { method: 'PUT', body: JSON.stringify({ first_pw_is_id: true }) })).status, 200);
  assert.strictEqual((await s3.f('/api/auth/mysolve')).status, 403);
});


test('이 컴퓨터 기억 끝 없음 · 세션 없이 다시 들어감', async () => {
  const b = 브라우저();
  const r = await b.로그인('10001', 비번.admin, true);
  const dk = r.headers.getSetCookie().find((c) => c.startsWith('clo_dk='));
  const age = Number((/Max-Age=(\d+)/i.exec(dk) || [])[1] || 0) || (Date.parse((/Expires=([^;]+)/i.exec(dk) || [])[1]) - Date.now()) / 1000;
  assert.ok(age > 364 * 86400, '기억 기간 ' + age);
  delete b.jar.clo_sid;
  assert.strictEqual((await b.f('/api/auth/me')).status, 401);
  assert.strictEqual((await b.f('/api/auth/device-login', { method: 'POST' })).status, 200);
  assert.strictEqual((await b.f('/api/auth/me')).status, 200);
});

test('로그인 방식 기본 B+C · 기억 기간 제한 없음', async () => {
  const b = 브라우저();
  await b.로그인('10001', 비번.admin, false);
  const r = await b.f('/api/auth/login-methods');
  assert.strictEqual(r.status, 200);
  const d = await r.json();
  assert.strictEqual(d.methods.B, true); assert.strictEqual(d.methods.C, true); assert.strictEqual(d.methods.A, false);
  assert.strictEqual(Number(d.device_days), 36500);
});

test('토큰 발급 → 확인(같은 PC) → 로그아웃하면 무효', async () => {
  const b = 브라우저();
  await b.로그인('10001', 비번.admin, false);
  const t = await (await b.f('/api/auth/token', { method: 'POST', body: JSON.stringify({ aud: 'han' }) })).json();
  assert.ok(t.token);
  const v = await fetch(URL0 + '/api/auth/token/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t.token, aud: 'han' }) });
  assert.strictEqual(v.status, 200);
  assert.strictEqual((await v.json()).login_id, '10001');
  await b.f('/api/auth/logout', { method: 'POST' });
  const v2 = await fetch(URL0 + '/api/auth/token/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: t.token, aud: 'han' }) });
  assert.strictEqual(v2.status, 401);
});

test('스텝에서 가져오기(스텝 DB 는 읽기만) — 있을 때만', { skip: !fs.existsSync(path.join(ROOT, '..', '스텝시스템', 'data', 'ga.db')) }, () => {
  const { DatabaseSync } = require('node:sqlite');
  const 원본 = path.join(ROOT, '..', '스텝시스템', 'data', 'ga.db');
  const 전 = fs.statSync(원본).mtimeMs;
  const out = require('node:child_process').spawnSync(process.execPath, ['가져오기.js', 원본], { cwd: ROOT, env: { ...process.env, CLO_DB: path.join(임시, 'test-import.db'), GA_DB: '' }, encoding: 'utf8' });
  assert.strictEqual(out.status, 0, out.stderr);
  const db = new DatabaseSync(path.join(임시, 'test-import.db'), { readOnly: true });
  const src = new DatabaseSync(원본, { readOnly: true });
  for (const t of ['auth_users', 'org_units', 'agents']) assert.strictEqual(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, src.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, t);
  db.close(); src.close();
  assert.strictEqual(fs.statSync(원본).mtimeMs, 전, '스텝 DB 안 바뀜');
});

test('비밀번호 규칙: 8자리 이상 · 숫자 · 문자 · 특수문자 모두 (사장님 2026-12-11)', async () => {
  const b = 브라우저();
  await b.로그인('10001', 비번.admin, false);
  for (const 약한것 of ['abcd1234', 'abcd!@#$', '1234!@#$', 'Ab1!']) {
    const r = await b.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 비번.admin, next: 약한것 }) });
    assert.strictEqual(r.status, 400, 약한것);
    assert.match((await r.json()).error, /특수문자/);
  }
  const 새것 = 'Good' + crypto.randomBytes(4).toString('hex') + '#7';
  assert.strictEqual((await b.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 비번.admin, next: 새것 }) })).status, 200);
  비번.admin = 새것;
});

test('서버가 다시 켜지고 DB가 처음으로 돌아가도 이 컴퓨터 기억으로 바로 들어감 (사장님 2026-12-11)', async () => {
  const b2 = 브라우저();
  // 지금 비밀번호로 기억 켜고 로그인
  let r = await b2.로그인('10001', 비번.admin, true);
  if (r.status !== 200) r = await b2.로그인('10001', 처음비번, true);
  assert.strictEqual(r.status, 200);
  assert.ok(b2.jar.clo_dk && b2.jar.clo_dk.startsWith('v2.'));
  p.kill(); await new Promise((res) => setTimeout(res, 600));
  await 켜기('새-빈-DB.db'); // 무료 Render 가 깨어난 것과 같음
  assert.strictEqual((await b2.f('/api/auth/me')).status, 401);
  assert.strictEqual((await b2.f('/api/auth/device-login', { method: 'POST' })).status, 200);
  const me = await (await b2.f('/api/auth/me')).json();
  assert.strictEqual((me.user || me).login_id, '10001');
  const 가짜 = 브라우저(); 가짜.jar.clo_dk = b2.jar.clo_dk.slice(0, -3) + 'AAA';
  assert.strictEqual((await 가짜.f('/api/auth/device-login', { method: 'POST' })).status, 401);
});

test('로그인 규칙 한곳: 읽기는 누구나 · 고치기는 클로컴퍼니관리자만 · 고친 값이 바로 적용 (사장님 2026-12-11)', async () => {
  const 손님 = 브라우저();
  const g = await (await 손님.f('/api/auth/rules')).json();
  assert.strictEqual(g.규칙.owner_id, '10001');
  assert.strictEqual(g.안내, '8자리 이상 · 숫자 · 문자 · 특수문자');
  assert.strictEqual(g.규칙.remember_unlimited, true);
  assert.deepStrictEqual(g.규칙.methods, { A: false, B: true, C: true });
  assert.ok(g.다른규칙.length >= 5 && g.다른규칙.every((x) => x.이름 && x.값 && x.위치));
  assert.strictEqual((await 손님.f('/api/auth/rules', { method: 'PUT', body: JSON.stringify({ pw_min: 10 }) })).status, 401);
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 처음비번, false)).status, 200);
  const p = await (await b.f('/api/auth/rules', { method: 'PUT', body: JSON.stringify({ pw_min: 12 }) })).json();
  assert.strictEqual(p.안내, '12자리 이상 · 숫자 · 문자 · 특수문자');
  const r = await b.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 처음비번, next: 'Ab1!xyzw9' }) });
  assert.strictEqual(r.status, 400); // 9자리 → 12자리 규칙에 걸림
  assert.ok(p.기록.length >= 1);
  assert.strictEqual((await b.f('/api/auth/rules', { method: 'PUT', body: JSON.stringify({ pw_min: 8 }) })).status, 200);
});

test('누가 넘겨준 요청(X-Forwarded-For)은 같은 PC로 안 믿음 — 토큰 확인 404 (2026-12-11)', async () => {
  const r = await fetch(URL0 + '/api/auth/token/verify', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' }, body: JSON.stringify({ token: 'x', aud: 'step' }) });
  assert.strictEqual(r.status, 404);
  const r2 = await fetch(URL0 + '/api/auth/sync/org', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '203.0.113.9' }, body: '{}' });
  assert.strictEqual(r2.status, 404);
});

test('데이터 관리 읽기: 로그인 기록 · 계정 목록 — 클로컴퍼니관리자만 · 비밀번호 · 해시 안 나감 (사장님 2026-12-11)', async () => {
  assert.strictEqual((await fetch(URL0 + '/api/auth/logins')).status, 401);
  assert.strictEqual((await fetch(URL0 + '/api/auth/accounts')).status, 401);
  const b = 브라우저();
  await b.f('/api/auth/login', { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537' }, body: JSON.stringify({ login_id: '10001', password: 'Wrong123!x' }) });
  const ok = await b.f('/api/auth/login', { method: 'POST', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) Safari/604' }, body: JSON.stringify({ login_id: '10001', password: 처음비번 }) });
  assert.strictEqual(ok.status, 200);
  const 기록 = await (await b.f('/api/auth/logins?limit=2')).json();
  assert.strictEqual(기록.기록.length, 2);
  const [최근, 그전] = 기록.기록;
  assert.ok(최근.id > 그전.id, '최근 순서');
  assert.strictEqual(최근.성공, true); assert.strictEqual(최근.아이디, '10001'); assert.strictEqual(최근.기기, 'iPhone/iPad · Safari');
  assert.strictEqual(그전.성공, false); assert.strictEqual(그전.까닭, '비밀번호 틀림'); assert.strictEqual(그전.기기, 'Windows · Chrome');
  assert.ok(기록.다음before);
  const 다음 = await (await b.f(`/api/auth/logins?limit=2&before=${기록.다음before}`)).json();
  assert.ok(다음.기록.every((r) => r.id < 기록.다음before));
  const 계정 = await b.f('/api/auth/accounts'); const 글 = await 계정.text();
  assert.strictEqual(계정.status, 200);
  assert.ok(!/password|hash|token|비밀번호/i.test(글), '비밀번호 · 해시 · 토큰 없음');
  const 사장님 = JSON.parse(글).계정.find((a) => a.아이디 === '10001');
  assert.strictEqual(사장님.역할, '클로컴퍼니관리자'); assert.strictEqual(사장님.상태, '사용 중'); assert.ok(사장님.마지막로그인);
});


test('내 정보: 본인 이름 고치기 PUT /me — 로그인한 사람만 · 빈 이름 · 30자 넘으면 거절 (창고 36 · 2026-12-14 사장님)', async () => {
  assert.strictEqual((await 브라우저().f('/api/auth/me', { method: 'PUT', body: JSON.stringify({ name: '아무개' }) })).status, 401);
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 처음비번, false)).status, 200);
  assert.strictEqual((await b.f('/api/auth/me', { method: 'PUT', body: JSON.stringify({ name: '  ' }) })).status, 400);
  assert.strictEqual((await b.f('/api/auth/me', { method: 'PUT', body: JSON.stringify({ name: '가'.repeat(31) }) })).status, 400);
  const r = await b.f('/api/auth/me', { method: 'PUT', body: JSON.stringify({ name: '클로컴퍼니관리자' }) });
  assert.strictEqual(r.status, 200, await r.text());
  const me = await (await b.f('/api/auth/me')).json();
  assert.strictEqual(me.name, '클로컴퍼니관리자'); assert.strictEqual(me.login_id, '10001');
});

test('화면 권한 한곳: 프로그램 메뉴 올리기 · 메뉴 × 직원 표 · 한 칸 · 볼 수 있는 메뉴 · 사장님 지정 화면 (창고 33 · 사장님 2026-12-14)', async () => {
  const J = { 'Content-Type': 'application/json' };
  assert.strictEqual((await fetch(URL0 + '/api/auth/screens/menus', { method: 'POST', headers: J, body: JSON.stringify({ 프로그램: 'mysolve', 이름: '마이설계', 메뉴: [{ key: 'm:addresses', label: '주소 관리', group: '설정' }] }) })).status, 200);
  assert.strictEqual((await fetch(URL0 + '/api/auth/screens/menus', { method: 'POST', headers: { ...J, 'X-Forwarded-For': '1.2.3.4' }, body: JSON.stringify({ 프로그램: 'mysolve', 메뉴: [] }) })).status, 404, '밖에서는 비밀값 없이 못 올림');
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 처음비번, false)).status, 200);
  assert.strictEqual((await b.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'scr33a', display_name: '화면 시험', role: '클로컴퍼니관리자', first_pw_is_id: true, org_site: '본사', org_grade: '사원' }) })).status, 200);
  const 표 = await (await b.f('/api/auth/screens/table?프로그램=mysolve')).json();
  assert.ok(표.대표 && 표.메뉴.length === 1 && 표.직원.some((u) => u.아이디 === 'scr33a' && u.직급 === '사원'), JSON.stringify(표));
  const of = async () => (await (await fetch(URL0 + '/api/auth/screens/of?프로그램=mysolve&아이디=scr33a')).json()).화면;
  assert.deepStrictEqual(await of(), []);
  assert.strictEqual((await b.f('/api/auth/screens/grant', { method: 'PUT', body: JSON.stringify({ 프로그램: 'mysolve', 아이디: 'scr33a', 메뉴: 'm:addresses', 단계: 2 }) })).status, 200);
  assert.deepStrictEqual(await of(), ['m:addresses']);
  assert.deepStrictEqual((await (await b.f('/api/auth/screens/my?프로그램=mysolve')).json()).화면, ['m:addresses']);   // 대표는 모두
  assert.deepStrictEqual((await (await b.f('/api/auth/screens/programs')).json()).프로그램.map((p) => p.프로그램), ['mysolve']);
  assert.strictEqual((await fetch(URL0 + '/api/auth/screens/table?프로그램=mysolve')).status, 401);
  const pg = await fetch(URL0 + '/api/auth/screens-page'); assert.strictEqual(pg.status, 200); assert.match(await pg.text(), /parts\/33\/screen-center\.js/);
  for (const u of ['/api/auth/parts/33/screen-center.js', '/api/auth/parts/33/center-client.js']) assert.strictEqual((await fetch(URL0 + u)).status, 200, u);
});

test('장부 하나: 이 PC 로그인은 웹 장부를 따라감 · 바꾸기는 웹에서 먼저 · 다시 켜도 유지 (사장님 2026-12-15 "가로 해")', async () => {
  const a = 브라우저();
  assert.strictEqual((await a.로그인('ledg1', 'Wrong123!x', false)).status, 401, '웹이 틀리다 하면 안 들어감');
  assert.strictEqual((await a.로그인('ledg1', 웹장부.비번, false)).status, 200, '웹이 맞다 하면 이 PC 에 계정이 없어도 들어감');
  const me = await (await a.f('/api/auth/me')).json();
  assert.strictEqual(me.name, '웹 이름'); assert.strictEqual(me.org.사업장, '본사');
  const r = await a.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 웹장부.비번, next: 'New9876!y' }) });
  assert.strictEqual(r.status, 200, await r.text());
  assert.deepStrictEqual(웹장부.바꿈.at(-1), { current: 'Web1234!x', next: 'New9876!y' }, '웹 장부에서 바꿈');
  assert.strictEqual((await 브라우저().로그인('ledg1', 'New9876!y', false)).status, 200);
  assert.strictEqual((await 브라우저().로그인('ledg1', 'Web1234!x', false)).status, 401);
  // 웹에서 바꾼 비밀번호(이 PC 는 모름)로도 바로 들어감 · 이 PC 예전 값은 안 됨
  웹장부.비번 = 'Webonly1!z';
  assert.strictEqual((await 브라우저().로그인('ledg1', 'New9876!y', false)).status, 401);
  assert.strictEqual((await 브라우저().로그인('ledg1', 'Webonly1!z', false)).status, 200);
  // 웹에 못 닿으면 이 PC 장부(마지막으로 맞춘 값)로 — 서버를 껐다 켜도 유지
  웹장부.꺼짐 = true;
  p.kill(); await new Promise((res) => setTimeout(res, 600));
  await 켜기('새-빈-DB.db');
  assert.strictEqual((await 브라우저().로그인('ledg1', 'Webonly1!z', false)).status, 200, '웹이 꺼져도 마지막 값으로');
  웹장부.꺼짐 = false;
});

test('화면에서 바꾼 비밀번호는 서버가 다시 켜져도 유지 — 환경값으로 덮어쓰지 않음 (사장님 2026-12-12 "가로 해")', async () => {
  const 새비번 = 'N' + crypto.randomBytes(8).toString('hex') + '7#';
  const b = 브라우저();
  assert.strictEqual((await b.로그인('10001', 처음비번, false)).status, 200);
  const r = await b.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 처음비번, next: 새비번 }) });
  assert.strictEqual(r.status, 200, await r.text());
  // 지금 DB 그대로 다시 켜기 (같은 파일) — 위 시험이 새-빈-DB 로 켜 두었으니 그 파일을 씀
  p.kill(); await new Promise((res) => setTimeout(res, 600));
  await 켜기('새-빈-DB.db');
  assert.strictEqual((await 브라우저().로그인('10001', 새비번, false)).status, 200, '바꾼 비밀번호로 들어감');
  assert.strictEqual((await 브라우저().로그인('10001', 처음비번, false)).status, 401, '환경값(처음 비밀번호)으로는 안 들어감');
  const h = await (await fetch(URL0 + '/api/health')).json();
  assert.match(h.비밀번호['10001'], /유지/);
});

test('창고 부품을 한 곳에서: /api/auth/parts/32 · 35 · 36 · 내 정보 화면 /api/auth/my-page · 창고 원본과 같음 (사장님 2026-12-14)', async () => {
  for (const u of ['/api/auth/parts/32/admin-frame.js', '/api/auth/parts/32/admin-frame.css', '/api/auth/parts/35/pw-rule.js', '/api/auth/parts/36/my-bar.js']) {
    const r = await fetch(URL0 + u); assert.strictEqual(r.status, 200, u); assert.match(r.headers.get('content-type'), /javascript|css/);
  }
  assert.strictEqual((await fetch(URL0 + '/api/auth/parts/36/..%2F..%2Fserver.js')).status, 404);
  assert.strictEqual((await fetch(URL0 + '/api/auth/parts/1/x.js')).status, 404);
  const pg = await fetch(URL0 + '/api/auth/my-page?back=' + encodeURIComponent('https://ms-adm.hangonggoo.com/'));
  assert.strictEqual(pg.status, 200); assert.match(await pg.text(), /parts\/36\/my-bar\.js/);
  const 창고 = path.join(ROOT, '..', '공통부품창고', '부품');
  if (fs.existsSync(창고)) for (const [a, b] of require('../도구/부품가져오기.js'))
    assert.ok(Buffer.compare(fs.readFileSync(path.join(ROOT, 'src', b)), fs.readFileSync(path.join(창고, a))) === 0, a + ' 창고 원본과 다름 — node 도구/부품가져오기.js');
});

test('창고 04 보험사 · 상품 목록을 웹에서도 읽기만: /api/auth/warehouse/api/m/products · companies · 받기는 막음 (2026-12-14)', async () => {
  const c = await fetch(URL0 + '/api/auth/warehouse/api/m/products/companies'); assert.strictEqual(c.status, 200);
  const 목록 = await c.json(); assert.ok(Array.isArray(목록) && 목록.length > 0); assert.ok('설계사로그인' in 목록[0]);
  const p = await (await fetch(URL0 + '/api/auth/warehouse/api/m/products?개수=1')).json(); assert.ok(p.전체 > 0);
  assert.strictEqual((await fetch(URL0 + '/api/auth/warehouse/api/m/premiums/prices')).status, 200);
  assert.strictEqual((await fetch(URL0 + '/api/auth/warehouse/api/m/products/refresh', { method: 'POST' })).status, 403);
});

test('대리점 코드 4자리: 조직 받기에 코드 표 · 새 대리점 계정 = 코드-사번 · 대리점 주소 로그인 · 대리점 이름 (세션 D · 사장님 2026-12-16)', async () => {
  p.kill();
  for (let i = 0; i < 40; i++) { try { await fetch(URL0 + '/api/health'); } catch { break; } await new Promise((res) => setTimeout(res, 250)); }   // 앞 서버가 다 꺼질 때까지
  await 켜기('대리점코드.db');   // 앞 시험이 10001 비밀번호를 바꿔 두어 새 DB 로
  const b = 브라우저();
  const 첫 = await b.로그인('10001', 처음비번, false);   // 새 DB = 환경값(처음 비밀번호)
  assert.strictEqual(첫.status, 200, await 첫.clone().text());
  const 받기 = await b.f('/api/auth/sync/org', { method: 'POST', body: JSON.stringify({
    system_agencies: [{ id: 1, name: '1번 대리점' }, { id: 7, name: '시험 본부' }],
    org_agency_codes: [{ agency_id: 1, code: '1001' }, { agency_id: 7, code: '1007' }],
  }) });
  assert.strictEqual(받기.status, 200, await 받기.clone().text());
  assert.strictEqual((await 받기.json()).counts.org_agency_codes, 2);
  // 이름
  assert.deepStrictEqual(await (await b.f('/api/auth/agency-name?code=1007')).json(), { name: '시험 본부' });
  assert.strictEqual((await b.f('/api/auth/agency-name?code=9999')).status, 404);
  assert.strictEqual((await b.f('/api/auth/agency-name?code=abc')).status, 404);
  // 승인 계정: 코드가 앞에 붙음
  const 만듦 = await b.f('/api/auth/approvals/account', { method: 'POST', body: JSON.stringify({ login_id: 'F000008', agency_id: 7, display_name: '시험 대표' }) });
  assert.strictEqual(만듦.status, 200, await 만듦.clone().text());
  const 계정 = await 만듦.json();
  assert.strictEqual(계정.login_id, '1007-F000008');
  assert.strictEqual(계정.temp_password, 'F000008');   // 처음 비밀번호 = 사번 (사장님 결정 2026-12-17)
  const 직원 = await b.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'staff77', role: '클로컴퍼니관리자', password: 'Abcd1234!x' }) });
  assert.strictEqual(직원.status, 200, await 직원.clone().text());
  const s77 = 브라우저();
  assert.strictEqual((await s77.로그인('staff77', 'staff77', false)).status, 200);   // 비밀번호를 줘도 처음은 사번
  assert.strictEqual((await s77.f('/api/auth/users')).status, 403);   // 바꾸기 전엔 다른 곳 못 감 (사장님 2026-12-17)
  assert.strictEqual((await s77.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'staff77', next: 'staff77' }) })).status, 400);
  assert.strictEqual((await s77.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'staff77', next: 'Qwer1234!z' }) })).status, 200);
  // 대리점 주소 로그인: 사번만 + 코드
  const 로그인 = (id, pw, code) => 브라우저().f('/api/auth/login', { method: 'POST', body: JSON.stringify({ login_id: id, password: pw, agency_code: code }) });
  assert.strictEqual((await 로그인('F000008', 계정.temp_password, '1007')).status, 200);
  assert.strictEqual((await 로그인('F000008', 계정.temp_password, '1001')).status, 401);   // 다른 대리점 주소
  assert.strictEqual((await 로그인('F000008', 계정.temp_password)).status, 401);          // 코드 없는 화면에서 사번만은 안 됨
  assert.strictEqual((await 로그인('1007-F000008', 계정.temp_password)).status, 200);     // 코드 없는 화면은 전체 아이디로
  // 개발자 역할 (사장님 결정 2026-12-17): 대표 · 클로만 주고 뺌
  const 대표 = 브라우저();
  assert.strictEqual((await 대표.로그인('1007-F000008', 'F000008', false)).status, 200);
  assert.strictEqual((await 대표.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'F000008', next: 'Rep12345!a' }) })).status, 200);
  assert.strictEqual((await (await 대표.f('/api/auth/me')).json()).rep, true);
  const 개 = await 대표.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'dev01', role: '개발자' }) });
  assert.strictEqual(개.status, 200, await 개.clone().text());
  const 개발자 = await 개.json();
  assert.strictEqual(개발자.login_id, '1007-dev01');
  const 관 = await 대표.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'adm02', role: '본사관리자' }) });
  assert.strictEqual(관.status, 200, await 관.clone().text());
  const 일반 = 브라우저();
  assert.strictEqual((await 일반.f('/api/auth/login', { method: 'POST', body: JSON.stringify({ login_id: 'adm02', password: 'adm02', agency_code: '1007' }) })).status, 200);
  assert.strictEqual((await 일반.f('/api/auth/password', { method: 'POST', body: JSON.stringify({ current: 'adm02', next: 'Adm12345!a' }) })).status, 200);
  assert.strictEqual((await (await 일반.f('/api/auth/me')).json()).rep, false);
  assert.strictEqual((await 일반.f('/api/auth/users', { method: 'POST', body: JSON.stringify({ login_id: 'dev02', role: '개발자' }) })).status, 403);
  assert.strictEqual((await 일반.f('/api/auth/users/' + 개발자.id, { method: 'PUT', body: JSON.stringify({ role: '총무' }) })).status, 403);   // 빼기도 막힘
  assert.strictEqual((await 대표.f('/api/auth/users/' + 개발자.id, { method: 'PUT', body: JSON.stringify({ role: '총무' }) })).status, 200);
  // 사장님 10001: 코드 없는 화면은 그대로 · 대리점 주소에서는 대리점 사람이 아니라 막힘
  assert.strictEqual((await 로그인('10001', 처음비번)).status, 200);
  assert.strictEqual((await 로그인('10001', 처음비번, '1007')).status, 401);
});
