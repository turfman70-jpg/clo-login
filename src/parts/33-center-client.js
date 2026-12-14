// 화면 권한 한곳 — 프로그램 쪽 도우미 · 창고 부품 33 (원본: 공통부품창고/부품/33_화면권한/lib/center-client.js)
//   각 프로그램은 이 파일만 씀 (복사 · 따로 만들기 금지 — 판단은 한곳에서):
//   const 권한 = require('./center-client')({ 주소: 클로 로그인 주소, 프로그램: 'mysolve', 이름: '마이설계', 비밀값: CLO_VERIFY_SECRET });
//   await 권한.메뉴올리기([{ key: 'm:addresses', label: '주소 관리', group: '설정' }, ...])   — 켤 때 · 메뉴가 바뀔 때
//   await 권한.볼수있는('kim')  → { 대표, 화면: [...], 단계: { key: 0|1|2 } }   (5초 기억 · 바꾸는 길은 { 새로: true })
//   app.use('/api/admin/m/addresses', 권한.막기('m:addresses', (req) => 로그인 아이디))   — 서버 막기
//   같은 PC 면 비밀값 없이 · 웹이면 토큰 확인과 같은 X-Clo-Secret(aud = 프로그램) — 새 비밀값 없음
'use strict';
module.exports = function 화면권한묻기(opt = {}) {
  const 주소 = () => String((typeof opt.주소 === 'function' ? opt.주소() : opt.주소) || 'http://localhost:4900').replace(/\/+$/, '');
  const f = () => opt.fetch || fetch;
  const 머리 = () => ({ 'Content-Type': 'application/json', ...(opt.비밀값 ? { 'X-Clo-Secret': opt.비밀값 } : {}) });
  const 기억 = new Map();
  async function 부르기(method, 길, body) {
    const r = await f()(주소() + '/api/auth' + 길, { method, headers: 머리(), body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || '화면 권한 서버 ' + r.status), { status: r.status });
    return j;
  }
  const 메뉴올리기 = (메뉴) => 부르기('POST', '/screens/menus', { 프로그램: opt.프로그램, 이름: opt.이름 || opt.프로그램, 메뉴 });
  async function 볼수있는(아이디, { 새로 = false } = {}) {
    const k = String(아이디 || '').toLowerCase(), h = 기억.get(k);
    if (!새로 && h && Date.now() - h.때 < (opt.기억ms || 5000)) return h.답;
    const 답 = await 부르기('GET', `/screens/of?프로그램=${encodeURIComponent(opt.프로그램)}&아이디=${encodeURIComponent(아이디 || '')}`);
    if (기억.size > 500) 기억.clear();
    기억.set(k, { 때: Date.now(), 답 });
    return 답;
  }
  const 볼수있나 = async (아이디, 키) => { const a = await 볼수있는(아이디); return a.대표 === true || (a.화면 || []).includes(키); };
  // 서버 막기 — 그 메뉴를 받은 사람만 · 한곳에 못 물으면 막음(503 · 사장님 2026-12-12 확정 문구와 같은 뜻)
  const 막기 = (키, 나, { 안내 = '이 메뉴는 사장님이 지정한 사람만 볼 수 있어요' } = {}) => async (req, res, next) => {
    const u = 나(req);
    if (!u) return res.status(401).json({ error: '로그인이 필요합니다.' });
    try { if (await 볼수있나(u, 키)) return next(); } catch (e) { return res.status(503).json({ error: '화면 권한을 확인할 수 없어 막았어요. 잠시 뒤 다시 해 주세요', code: 'perm_down' }); }
    return res.status(403).json({ error: 안내, code: 'no_screen' });
  };
  return { 메뉴올리기, 볼수있는, 볼수있나, 막기 };
};
