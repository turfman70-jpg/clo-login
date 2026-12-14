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
// 📦 창고 부품 복사본을 웹에서도 (2026-12-14 사장님 '메인 창 맨 위 줄' 지시) — 35 비밀번호 규칙 · 36 내 정보 줄
//   원본은 공통부품창고 (고칠 때 창고 원본 → 여기 복사본도 똑같이 · npm test 가 같은지 확인)
const 부품파일 = { '35/pw-rule.js': require('node:path').join(__dirname, 'src', 'auth', 'pw-rule.js'), '36/my-bar.js': require('node:path').join(__dirname, 'src', 'parts', '36-my-bar.js') };
app.get('/parts/:n/:f', (req, res) => { const f = 부품파일[req.params.n + '/' + req.params.f]; if (!f) return res.status(404).json({ error: '없는 부품' }); res.set('Cache-Control', 'no-cache'); res.type('application/javascript').sendFile(f); });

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
