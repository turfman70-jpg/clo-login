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

auth.attach(app, db);

const 사장님아이디 = require('./core/login-rules').current().owner_id; // 규칙 한곳 · 계정은 src/auth (ensureClo) 가 만듦

// Render 화면에 넣은 비밀번호를 켤 때마다 그대로 맞춤 (2026-12-11 · 사장님이 넣은 값으로 들어가게, 잠금도 풂)
//   STEP_ADMIN_PASSWORD → 사장님(10001). 값은 기록 · 화면 어디에도 안 남기고 상태만 /api/health 에.
(function 환경비밀번호맞추기() {
  const pwLib = require('./src/auth/password');
  const 맞출것 = [[사장님아이디, 'STEP_ADMIN_PASSWORD']];
  for (const [아이디, 이름] of 맞출것) {
    const raw = process.env[이름];
    if (!raw) { 환경상태[아이디] = '환경값 없음'; continue; }
    const v = raw.trim();
    const bad = pwLib.checkStrength(v);
    if (bad) { 환경상태[아이디] = `${이름} 가 규칙(8자리 이상 · 숫자 · 문자 · 특수문자)에 안 맞아 적용 안 함`; continue; }
    const r = db.prepare(`UPDATE auth_users SET password_hash = ?, failed_count = 0, locked_until = NULL, active = 1, must_change_pw = 0,
      updated_at = datetime('now','localtime') WHERE login_id = ?`).run(pwLib.hashSync(v), 아이디);
    환경상태[아이디] = r.changes ? `${이름} 적용 · 잠금 풂` : '계정 없음';
  }
  console.log('[클로 로그인] 환경 비밀번호:', 환경상태);
})();

// 로그인 확인용 시험 계정 (사장님 2026-12-11 '시험 기간에도 로그인 그대로 · 시험 계정으로 웹에서 확인'). 환경값이 다 있을 때만 만듦 · 켤 때마다 비밀번호 맞춤.
//   CLO_CHECK_ID(아이디) · TEST_CHECK_PASSWORD(비밀번호) · CLO_CHECK_ROLE(역할). 셋 중 하나라도 없으면 아무것도 안 함.
(function 시험계정() {
  const id = String(process.env.CLO_CHECK_ID || '').trim(), pwv = String(process.env.TEST_CHECK_PASSWORD || '').trim(), role = String(process.env.CLO_CHECK_ROLE || '').trim();
  if (!id || !pwv || !role) return;
  const pwLib = require('./src/auth/password');
  const bad = pwLib.checkStrength(pwv); if (bad) { 환경상태[id] = 'TEST_CHECK_PASSWORD 가 규칙에 안 맞아 시험 계정을 안 만듦'; return; }
  if (!Object.values(auth.ROLES).includes(role)) { 환경상태[id] = 'CLO_CHECK_ROLE 이 없는 역할이라 안 만듦'; return; }
  if (id === 사장님아이디) return;
  const h = pwLib.hashSync(pwv);
  const 표시이름 = '테스트 ID'; // 사장님 2026-12-11: 계정 · 직원 목록에 '테스트 ID'로
  const ex = db.prepare('SELECT id FROM auth_users WHERE login_id = ?').get(id);
  if (ex) db.prepare("UPDATE auth_users SET password_hash = ?, role = ?, display_name = ?, active = 1, updated_at = datetime('now','localtime') WHERE id = ?").run(h, role, 표시이름, ex.id);
  else db.prepare('INSERT INTO auth_users (login_id, password_hash, display_name, role, must_change_pw) VALUES (?, ?, ?, ?, 0)').run(id, h, 표시이름, role);
  환경상태[id] = '시험 계정 ' + role;
})();

app.use((req, res) => res.status(404).json({ error: '없는 주소입니다' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  res.status(err.status || 500).json({ error: err.status ? err.message : '로그인 서버 오류' });
});

const PORT = Number(process.env.PORT || process.env.CLO_LOGIN_PORT || 4900);
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
if (require.main === module) app.listen(PORT, HOST, () => console.log(`클로 로그인 http://localhost:${PORT}`));
module.exports = { app, db };
