// 이 PC 저절로 들어가기 (사장님 2026-12-15) — 브라우저가 이 PC 에서 바로 연 것만 · 넘겨준 요청 · 휴대폰 · 웹(RENDER)은 404
const test = require('node:test'); const assert = require('node:assert'); const { spawn } = require('node:child_process');
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const crypto = require('node:crypto');
const 켜기 = (port, env) => new Promise((ok, no) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pcauto-'));
  const p = spawn(process.execPath, ['server.js'], { cwd: path.join(__dirname, '..'), env: { ...process.env, CLO_LOGIN_PORT: String(port), PORT: '', GA_DB: '', CLO_DB: path.join(dir, 'l.db'), STEP_ADMIN_PASSWORD: 'A' + crypto.randomBytes(6).toString('hex') + '9!', STEP_CLO_PASSWORD: 'A' + crypto.randomBytes(6).toString('hex') + '9!', STEP_TEST_LOGIN: '', RENDER: '', RENDER_SERVICE_ID: '', ...env }, stdio: 'ignore' });
  p.on('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* 이미 없음 */ } });   // 시험 끝나면 임시 장부 지움
  const t0 = Date.now(); const 봄 = () => fetch(`http://127.0.0.1:${port}/api/auth/pc-login/on`).then(() => ok(p), () => (Date.now() - t0 > 15000 ? no(new Error('안 켜짐')) : setTimeout(봄, 200))); 봄();
});
const 브라우저 = { 'sec-fetch-mode': 'navigate' };
// fetch 는 sec-fetch-* · host 를 못 바꾸므로 http 로 직접 (브라우저처럼)
const http = require('node:http');
const 열기 = (url, headers = {}) => new Promise((ok, no) => { const q = http.get(url, { headers }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => ok({ status: r.statusCode, location: r.headers.location, cookie: (r.headers['set-cookie'] || [''])[0].split(';')[0], text: b })); }); q.on('error', no); });
test('이 PC 브라우저가 바로 열면 10001 세션 · next 로 돌아감 · 넘겨준 요청 · 다른 Host · 주소창 이동 아님 · 이 PC 밖 next 는 막음', async () => {
  const p = await 켜기(4893);
  try {
    const B = 'http://127.0.0.1:4893/api/auth/pc-login';
    let r = await 열기(B + '?next=' + encodeURIComponent('http://localhost:4800/'), 브라우저);
    assert.strictEqual(r.status, 302, r.text); assert.strictEqual(r.location, 'http://localhost:4800/');
    const 쿠키 = r.cookie; assert.match(쿠키, /^clo_sid=/);
    const me = await (await fetch('http://127.0.0.1:4893/api/auth/me', { headers: { cookie: 쿠키 } })).json(); assert.strictEqual(me.login_id, '10001');
    assert.strictEqual((await 열기(B, { ...브라우저, 'x-forwarded-for': '172.30.1.5' })).status, 404, '넘겨준 요청');
    assert.strictEqual((await 열기(B, { ...브라우저, host: '172.30.1.9:4893' })).status, 404, '휴대폰이 부른 주소');
    assert.strictEqual((await 열기(B)).status, 404, '서버끼리 부름(주소창 이동 아님)');
    r = await 열기(B + '?next=' + encodeURIComponent('https://evil.example/'), 브라우저);
    assert.strictEqual(r.status, 200, '이 PC 밖 next 로는 안 보냄');
  } finally { p.kill(); }
});
test('웹 서버(RENDER) · CLO_PC_AUTO_LOGIN=0 이면 절대 안 켜짐', async () => {
  for (const [port, env] of [[4894, { RENDER: 'true' }], [4895, { CLO_PC_AUTO_LOGIN: '0' }], [4896, { NODE_ENV: 'production' }]]) {
    const p = await 켜기(port, env);
    try {
      assert.strictEqual((await 열기(`http://127.0.0.1:${port}/api/auth/pc-login`, 브라우저)).status, 404);
      assert.strictEqual((await (await fetch(`http://127.0.0.1:${port}/api/auth/pc-login/on`)).json()).on, false);
    } finally { p.kill(); }
  }
});
