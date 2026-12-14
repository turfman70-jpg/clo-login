// 클로 로그인 — 클로 프로젝트 공통 로그인 서버 (2026-12-11 사장님 결정 "가로 해" · 창고 부품 07 · 담당 ● 공통 부품 창고 총괄)
// 스텝 로그인(src/auth · core/auth-token · device-keys · login-methods · passkey · mysolve-access · tenant)을 떼어 혼자 돌게 함.
// 지키는 것(사장님 결정 그대로): 로그인 방식 A/B/C(대리점이 고름, 기본 B+C) · '이 컴퓨터 기억' 365일 · 대리점 · 조직 권한.
// 쓰는 곳: 클로 입구(/api/auth/* 를 이 서버로 넘김) · 스텝 · 마이설계 · 한공구 관리자 · 국악 (토큰 aud → POST /api/auth/token/verify)
// 이 PC: http://localhost:4900 · 웹: Render (render.yaml)
'use strict';
const express = require('express');
const { open } = require('./src/db');
const auth = require('./src/auth');

const db = open();
const app = express();
app.disable('x-powered-by');
// CLO_TRUST_PROXY: 숫자(프록시 단수) 또는 'loopback' 같은 글자(세션 D: 스텝이 같은 PC에서 넘겨 줄 때)
// 이상한 값(예: 다른 칸에 넣을 글자)이 들어와도 서버가 죽지 않게: 못 쓰는 값이면 무시하고 기본값(웹 2 · PC 없음)으로 (2026-12-11)
const 기본프록시 = process.env.PORT ? 2 : 0;
const 프록시값 = String(process.env.CLO_TRUST_PROXY || '').trim();
let 믿는프록시 = 기본프록시;
if (/^\d{1,2}$/.test(프록시값)) 믿는프록시 = Number(프록시값);
else if (프록시값) {
  try { express().set('trust proxy', 프록시값); 믿는프록시 = 프록시값; }
  catch { console.error('[클로 로그인] CLO_TRUST_PROXY 값을 쓸 수 없어 무시해요(값은 기록 안 함)'); }
}
if (믿는프록시) app.set('trust proxy', 믿는프록시);
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Frame-Options', 'DENY'); next(); });

const 환경상태 = {}; // 아래 환경비밀번호맞추기 결과(값 없이 상태만)
app.get('/api/health', (req, res) => {
  const n = db.prepare('SELECT COUNT(*) AS n FROM auth_users WHERE active = 1').get().n;
  res.json({ ok: true, 이름: '클로 로그인', 계정: n, 비밀번호: 환경상태 });
});
app.get('/', (req, res) => res.type('text').send('클로 로그인 서버입니다. 로그인 화면은 클로 입구에서 엽니다.'));
// 📦 창고 부품을 모든 프로그램이 한 곳에서 불러 씀 (사장님 2026-12-14 "부속화시켜서 나머지들이 그걸 갖다 쓰게") — 32 관리자 틀 · 35 비밀번호 규칙 · 36 내 정보 줄
//   웹: https://clo.hangonggoo.com/api/auth/parts/<번호>/<파일> (클로 프로가 /api/auth/… 를 넘겨줌) · 이 PC: http://localhost:4900/api/auth/parts/…
//   원본은 공통부품창고 — 창고를 고치면 도구/부품가져오기.js 로 여기 복사(npm test 가 같은지 확인) → 올리면 모든 프로그램에 같이 반영
const 부품곳 = require('node:path').join(__dirname, 'src', 'parts');
const 부품파일 = {
  '32/admin-frame.js': ['32-admin-frame.js', 'application/javascript'], '32/admin-frame.css': ['32-admin-frame.css', 'text/css'],
  '35/pw-rule.js': ['../auth/pw-rule.js', 'application/javascript'], '36/my-bar.js': ['36-my-bar.js', 'application/javascript'],
  '33/screen-center.js': ['33-screen-center.js', 'application/javascript'], '33/center-client.js': ['33-center-client.js', 'application/javascript'],   // 33 화면 권한 한곳 (center-client.js 는 각 프로그램 서버가 받아 씀)
};
app.get('/api/auth/parts/:n/:f', (req, res) => {
  const f = 부품파일[req.params.n + '/' + req.params.f]; if (!f) return res.status(404).json({ error: '없는 부품' });
  res.set('Cache-Control', 'no-cache'); res.set('Access-Control-Allow-Origin', '*'); res.set('Cross-Origin-Resource-Policy', 'cross-origin');
  res.type(f[1]).sendFile(require('node:path').join(부품곳, f[0]));
});
// 📦 창고 04 보험사 · 상품 목록을 웹에서도 (스텝 · 마이설계 웹이 CLAW_PARTS_URL = https://clo.hangonggoo.com/api/auth/warehouse 로 읽음 · 2026-12-14)
//   원본은 이 PC 창고(4700) — 창고가 새로 받으면 도구/부품가져오기.js 로 코드 · 자료를 복사해 올림. 웹에서는 읽기만(받기 · 다시 받기 없음)
{
  const express = require('express'), 창고 = express();
  창고.use((req, res, next) => { if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') return res.status(403).json({ error: '웹에서는 읽기만 돼요 (받기는 이 PC 창고에서)' }); next(); });
  const 예전 = process.env.CLAW_PRODUCTS_AUTO; process.env.CLAW_PRODUCTS_AUTO = '0';
  try { require('./src/parts/04/server.js').mount(창고, { express, 자료폴더: require('node:path').join(__dirname, 'src', 'parts', '04-data'), 공개CORS(res) { res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); } }); }
  catch (e) { console.error('[클로 로그인] 창고 04 못 붙임:', e.message); }
  if (예전 === undefined) delete process.env.CLAW_PRODUCTS_AUTO; else process.env.CLAW_PRODUCTS_AUTO = 예전;
  app.use('/api/auth/warehouse', 창고);
}
// 🙋 다른 주소(ms-adm · st-adm …)에서 이름표를 누르면 오는 '내 정보' 화면 — 클로 쿠키가 있는 이 주소에서 고치고 [돌아가기] (창고 36)
// 🔑 화면 권한 한곳 — 사장님 지정 화면 (프로그램 고르기 → 메뉴 × 직원 · 창고 33 · 사장님 2026-12-14)
app.get('/api/auth/screens-page', (req, res) => { res.set('Cache-Control', 'no-store'); res.type('html').sendFile(require('node:path').join(부품곳, '33-screen-center.html')); });
app.get('/api/auth/my-page', (req, res) => { res.set('Cache-Control', 'no-store'); res.type('html').sendFile(require('node:path').join(부품곳, 'my-page.html')); });

auth.attach(app, db);

const 사장님아이디 = require('./core/login-rules').current().owner_id; // 규칙 한곳 · 계정은 src/auth (ensureClo) 가 만듦

// 사장님 비밀번호 = 화면에서 바꾼 값을 그대로 유지 (사장님 2026-12-12 "가로 해" · 합친 서버는 디스크라 남음)
//   STEP_ADMIN_PASSWORD 는 사장님(10001) 계정이 아직 없을 때 처음 만들 때만 씀 (src/auth ensureClo) — 서버가 다시 켜져도 덮어쓰지 않는다.
//   /api/health 에는 값 없이 상태만.
(function 환경비밀번호상태() {
  const 있음 = db.prepare('SELECT 1 FROM auth_users WHERE login_id = ?').get(사장님아이디);
  환경상태[사장님아이디] = !process.env.STEP_ADMIN_PASSWORD ? '환경값 없음' : 있음 ? '계정 있음 · 화면에서 정한 비밀번호 유지(환경값은 처음 만들 때만)' : '계정 없음';
  console.log('[클로 로그인] 사장님 비밀번호:', 환경상태);
})();

// (Render 칸으로 시험 계정을 만들던 길은 지움 · 사장님 2026-12-11 "직원은 직원 등록으로, 고객은 회원 가입으로")

app.use((req, res) => res.status(404).json({ error: '없는 주소입니다' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  res.status(err.status || 500).json({ error: err.status ? err.message : '로그인 서버 오류' });
});

const PORT = Number(process.env.PORT || process.env.CLO_LOGIN_PORT || 4900);
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
if (require.main === module) app.listen(PORT, HOST, () => console.log(`클로 로그인 http://localhost:${PORT}`));
module.exports = { app, db };
