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
const 믿는프록시 = Number(process.env.CLO_TRUST_PROXY || (process.env.PORT ? 1 : 0)); // 웹(Render)은 앞에 프록시 1단
if (믿는프록시) app.set('trust proxy', 믿는프록시);
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Frame-Options', 'DENY'); next(); });

app.get('/api/health', (req, res) => {
  const n = db.prepare('SELECT COUNT(*) AS n FROM auth_users WHERE active = 1').get().n;
  res.json({ ok: true, 이름: '클로 로그인', 계정: n });
});
app.get('/', (req, res) => res.type('text').send('클로 로그인 서버입니다. 로그인 화면은 클로 입구에서 엽니다.'));

auth.attach(app, db);

// 사장님 계정 (사장님 결정 2026-12-11 "10001 — 모든 관리자 로그인 내 아이디"): 아이디 10001 · 역할 클로컴퍼니관리자.
// 없을 때만 만듦 · 처음 비밀번호 = 본사 관리자(admin)와 같은 값(해시를 그대로 복사, 값은 어디에도 안 남김) · 사장님이 들어가서 바꿀 수 있음.
const 사장님아이디 = process.env.CLO_OWNER_ID || '10001';
(function 사장님계정() {
  if (db.prepare('SELECT 1 FROM auth_users WHERE login_id = ?').get(사장님아이디)) return;
  const admin = db.prepare("SELECT password_hash FROM auth_users WHERE login_id = 'admin' AND active = 1").get();
  if (!admin) { console.error(`[클로 로그인] admin 계정이 없어 사장님 계정 ${사장님아이디} 을 만들지 못했어요`); return; }
  db.prepare('INSERT INTO auth_users (login_id, password_hash, display_name, role, must_change_pw) VALUES (?, ?, ?, ?, 0)')
    .run(사장님아이디, admin.password_hash, '사장님', auth.ROLES.CLO);
  console.log(`[클로 로그인] 사장님 계정 ${사장님아이디} 을 만들었어요(비밀번호 = admin 과 같음)`);
})();

app.use((req, res) => res.status(404).json({ error: '없는 주소입니다' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  res.status(err.status || 500).json({ error: err.status ? err.message : '로그인 서버 오류' });
});

const PORT = Number(process.env.PORT || process.env.CLO_LOGIN_PORT || 4900);
const HOST = process.env.PORT ? '0.0.0.0' : '127.0.0.1';
if (require.main === module) app.listen(PORT, HOST, () => console.log(`클로 로그인 http://localhost:${PORT}`));
module.exports = { app, db };
