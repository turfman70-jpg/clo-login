'use strict';
// 클로 프로 화면 권한 지키기 (사장님 답 가 · 2026-12-12 "클로 로그인 · 다른 프로그램도 클로 프로 화면 권한을 보게")
//   클로 프로에서 등록한 직원은 역할이 클로컴퍼니관리자 — 클로 로그인을 바로 불러도 클로 프로에서 받은 화면만 되게.
//   대상: 역할 클로컴퍼니관리자 + 사장님(owner_id) 아님. 그 밖의 역할은 원래 검사 그대로.
//   묻는 길: 그 사람 쿠키 그대로 클로 프로 GET /api/목록 → 나.{화면, 고치기, 들어가기, 대표} (새 비밀값 없음 · 5초 기억)
//   지키는 길: users → 인사관리(+ 바꾸기는 고치기) · rules 바꾸기 → 로그인규칙 + 고치기 · logins · accounts → 데이터
//              다른 프로그램 들어가기(토큰 받기 /token · 마이설계 /mysolve) → 들어가기
//   클로 프로에 못 물으면 막음(503). 클로 프로 주소: CLO_PRO_URL → STEP_PUBLIC_BASE_URL(합친 서버 = 클로 프로 주소) → 같은 PC http://127.0.0.1:4800
const LR = require('../core/login-rules');

function 길메뉴(경로, method) {
  const 고침 = method !== 'GET' && method !== 'HEAD';
  if (/^\/auth\/(logins|accounts)(\/|$)/.test(경로)) return { 메뉴: '데이터', 고침: false };
  if (/^\/auth\/rules(\/|$)/.test(경로)) return 고침 ? { 메뉴: '로그인규칙', 고침: true } : null;
  if (/^\/auth\/users(\/|$)/.test(경로)) return { 메뉴: '인사관리', 고침 };
  if (/^\/auth\/token\/?$/.test(경로) && method === 'POST') return { 들어가기: true };
  if (/^\/auth\/mysolve(\/|$)/.test(경로)) return { 들어가기: true };
  return null;
}

module.exports = function 클로프로지키기(db, ROLES, opt = {}) {
  const 주소 = () => String(opt.주소 || process.env.CLO_PRO_URL || process.env.STEP_PUBLIC_BASE_URL || 'http://127.0.0.1:4800').replace(/\/+$/, '');
  const 기억 = new Map();   // 쿠키 → { 때, 나 }
  async function 묻기(req) {
    const 쿠키 = String(req.headers.cookie || '');
    const k = 쿠키 + '|' + req.user.id, h = 기억.get(k);
    if (h && Date.now() - h.때 < 5000) return h.나;
    const f = opt.fetch || fetch;
    const r = await f(주소() + '/api/목록', { headers: { cookie: 쿠키, accept: 'application/json' }, signal: AbortSignal.timeout(4000) });
    if (!r.ok) throw new Error('클로 프로 ' + r.status);
    const j = await r.json(), 나 = (j && j.나) || {};
    if (String(나.아이디 || '').toLowerCase() !== String(req.user.login_id || '').toLowerCase()) throw new Error('다른 사람');
    if (기억.size > 500) 기억.clear();
    기억.set(k, { 때: Date.now(), 나 });
    return 나;
  }
  // 판단은 창고 33 나키막기와 같음 (대표는 늘 통과 · 화면 키 또는 나[키] === true)
  const 나키막기 = (나, 키) => (나 && (나.대표 === true || (Array.isArray(나.화면) && 나.화면.includes(String(키))) || 나[키] === true) ? null : { status: 403, code: 'no_screen', 키: String(키) });
  return async (req, res, next) => {
    try {
      if (!req.user || req.user.role !== ROLES.CLO || req.user.login_id === LR.current().owner_id) return next();
      const 길 = 길메뉴(req.path, req.method);
      if (!길) return next();
      let 나;
      try { 나 = await 묻기(req); } catch (e) { return res.status(503).json({ error: '클로 프로 화면 권한을 확인할 수 없어 막았어요. 잠시 뒤 다시 해 주세요', code: 'clo_pro_down' }); }
      if (길.들어가기) return !나키막기(나, '들어가기') ? next() : res.status(403).json({ error: '다른 프로그램 들어가기는 사장님이 지정한 사람만 할 수 있어요', code: 'no_entry' });
      if (나키막기(나, 길.메뉴)) return res.status(403).json({ error: '이 메뉴는 사장님이 지정한 사람만 볼 수 있어요', code: 'no_screen' });
      if (길.고침 && 나키막기(나, '고치기')) return res.status(403).json({ error: '고치기 · 새로 만들기는 사장님이 지정한 사람만 할 수 있어요', code: 'no_edit' });
      next();
    } catch (e) { next(e); }
  };
};
module.exports.길메뉴 = 길메뉴;
