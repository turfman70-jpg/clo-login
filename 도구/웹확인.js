// 웹 로그인 끊김 확인 (사장님 2026-12-11: 바뀔 때마다 시험 계정으로 웹에서 직접 확인 → 통과해야 "됐다")
// 쓰는 법 (값은 화면 · 기록에 안 남김 — 환경값으로만):
//   CHECK_ID=<직원 등록으로 만든 시험 아이디> CHECK_PW=<비밀번호> node 도구/웹확인.js 로그인      ← 로그인 + 이 컴퓨터 기억 → 쿠키를 data/웹확인-쿠키.json 에 저장
//   (서버 다시 켜기: Render 다시 배포 등)
//   node 도구/웹확인.js 다시                                                   ← 저장한 쿠키만으로 다시 들어가지는지 + 넘어가기 확인
// 주소: CHECK_ENTRANCE (기본 https://clo-entrance.onrender.com)
'use strict';
const fs = require('fs');
const path = require('path');
const BASE = (process.env.CHECK_ENTRANCE || 'https://clo-entrance.onrender.com').replace(/\/+$/, '');
const 쿠키파일 = path.join(__dirname, '..', 'data', '웹확인-쿠키.json');
const 넘어갈곳 = (process.env.CHECK_GO || 'my-admin,my-planner,step,step-fc,gugak,han-admin').split(',');

const jar = fs.existsSync(쿠키파일) ? JSON.parse(fs.readFileSync(쿠키파일, 'utf8')) : {};
async function f(u, opt = {}) {
  for (let i = 0; i < 12; i++) { // 잠든 서버가 깰 때까지 (502 · 503 · 연결 실패면 5초 뒤 다시)
    let r;
    try {
      r = await fetch(BASE + u, { redirect: 'manual', ...opt, headers: { 'Content-Type': 'application/json', ...(opt.headers || {}), Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, signal: AbortSignal.timeout(30000) });
    } catch { r = null; }
    if (r && ![502, 503, 504].includes(r.status)) {
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(';'); const k = kv.slice(0, kv.indexOf('=')), v = kv.slice(kv.indexOf('=') + 1); if (/Max-Age=0|1970/i.test(c) || !v) delete jar[k]; else jar[k] = v; }
      return r;
    }
    await new Promise((res) => setTimeout(res, 5000));
  }
  throw new Error('서버가 깨지 않아요: ' + u);
}
const 저장 = () => { fs.mkdirSync(path.dirname(쿠키파일), { recursive: true }); fs.writeFileSync(쿠키파일, JSON.stringify(jar), { mode: 0o600 }); };
const 결과 = [];
const 확인 = (이름, ok, 덧) => { 결과.push((ok ? '통과 ' : '실패 ') + 이름 + (덧 ? ' (' + 덧 + ')' : '')); };

async function 넘어가기() {
  for (const id of 넘어갈곳) {
    const r = await f('/go/' + encodeURIComponent(id));
    const loc = r.headers.get('location') || '';
    확인('넘어가기 ' + id, r.status === 302 && !loc.startsWith('/?again'), loc.includes('#clo_token=') ? '토큰 붙음' : loc ? '그냥 열기(받는 쪽 준비 전)' : 'status ' + r.status);
  }
}

(async () => {
  const 할일 = process.argv[2];
  if (할일 === '로그인') {
    if (!process.env.CHECK_ID || !process.env.CHECK_PW) throw new Error('CHECK_ID · CHECK_PW 환경값이 필요해요');
    for (const k of Object.keys(jar)) delete jar[k];
    const r = await f('/api/auth/login', { method: 'POST', body: JSON.stringify({ login_id: process.env.CHECK_ID, password: process.env.CHECK_PW, remember: true }) });
    확인('로그인', r.status === 200, 'status ' + r.status);
    확인('이 컴퓨터 기억 쿠키', !!(jar.clo_dk && jar.clo_dk.startsWith('v2.')));
    확인('목록', (await f('/api/목록')).status === 200);
    await 넘어가기();
    저장();
  } else if (할일 === '다시') {
    delete jar.clo_sid; // 브라우저를 닫았다 연 것과 같음 · 서버가 다시 켜졌으면 세션은 어차피 없음
    const 먼저 = await f('/api/목록');
    if (먼저.status === 401) 확인('이 컴퓨터 기억으로 다시 들어감', (await f('/api/auth/device-login', { method: 'POST' })).status === 200);
    else 확인('세션 그대로', 먼저.status === 200);
    확인('목록', (await f('/api/목록')).status === 200);
    await 넘어가기();
    저장();
  } else { console.log('node 도구/웹확인.js 로그인 | 다시'); return; }
  console.log(결과.join('\n'));
  process.exitCode = 결과.some((x) => x.startsWith('실패')) ? 1 : 0;
})().catch((e) => { console.error('확인 중 멈춤:', e.message); process.exitCode = 2; });
