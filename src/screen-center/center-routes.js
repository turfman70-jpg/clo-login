// 화면 권한 한곳 API — 창고 부품 33 (원본: 공통부품창고/부품/33_화면권한/lib/center-routes.js)
// require('./center-routes')(router, { 한곳, 나: (req) => 로그인 아이디 | null, 서버인가: (req, 프로그램) => bool, 기록? })
//   POST /screens/menus      { 프로그램, 이름, 메뉴: [{ key, label, group, scope }] }   — 프로그램 서버(서버인가) 또는 대표
//   GET  /screens/of?프로그램=&아이디=                                                  — 프로그램 서버: 그 사람이 볼 수 있는 메뉴
//   GET  /screens/my?프로그램=                                                          — 로그인한 나: 내가 볼 수 있는 메뉴
//   GET  /screens/programs                                                              — 로그인: 메뉴를 올린 프로그램들
//   GET  /screens/table?프로그램=                                                       — 로그인: 메뉴 × 내 아래 직원 표
//   PUT  /screens/grant      { 프로그램, 아이디, 메뉴, 단계 }                           — 로그인: 한 칸 바꾸기 (내 단계까지 · 내 아래만)
'use strict';
module.exports = function 붙이기(router, { 한곳, 나, 서버인가, 기록 = () => {} }) {
  const 감싸기 = (fn) => async (req, res) => { try { const out = await fn(req, res); if (!res.headersSent) res.json(out); } catch (e) { res.status(e.status || 500).json({ error: e.message || '오류가 났습니다.' }); } };
  const 누구 = (req) => { const u = 나(req); if (!u) throw Object.assign(new Error('로그인이 필요합니다.'), { status: 401 }); return u; };
  const 프 = (req) => String((req.query && (req.query.프로그램 || req.query.program)) || (req.body && (req.body.프로그램 || req.body.program)) || '');
  router.post('/screens/menus', 감싸기((req) => {
    const p = 프(req);
    if (!서버인가(req, p) && !한곳.판단(p).맨위인가(나(req))) throw Object.assign(new Error('없는 주소입니다'), { status: 404 });
    return 한곳.메뉴올리기(p, req.body.이름 || req.body.name, req.body.메뉴 || req.body.menus);
  }));
  router.get('/screens/of', 감싸기((req) => {
    const p = 프(req);
    if (!서버인가(req, p)) throw Object.assign(new Error('없는 주소입니다'), { status: 404 });
    return 한곳.볼수있는(p, String(req.query.아이디 || req.query.id || ''));
  }));
  router.get('/screens/my', 감싸기((req) => 한곳.볼수있는(프(req), 누구(req))));
  router.get('/screens/programs', 감싸기((req) => { 누구(req); return { 프로그램: 한곳.프로그램들() }; }));
  router.get('/screens/table', 감싸기((req) => 한곳.표(프(req), 누구(req))));
  router.put('/screens/grant', 감싸기((req) => {
    const u = 누구(req), b = req.body || {};
    const r = 한곳.한칸(프(req), u, String(b.아이디 || ''), String(b.메뉴 || ''), b.단계);
    기록(req, '화면 권한', `${프(req)} · ${b.아이디} · ${b.메뉴} → ${b.단계}`);
    return r;
  }));
  return router;
};
