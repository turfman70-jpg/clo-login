'use strict';
// 🗂 로그인 장부 하나 (사장님 2026-12-15 "가로 해" · 클로드사용법 총괄 경유 — "로그인 때문에 너무 힘드시다")
//   웹 클로 로그인(https://clo.hangonggoo.com) 장부 하나만 기준. 이 PC 4900 은 그 장부를 그대로 따라감:
//   · 이 PC 로그인 → 웹에 같은 아이디 · 비밀번호로 물어봄 → 맞으면 이 PC 계정을 웹과 같게 맞춤(비밀번호 · 이름 · 역할 · 사업장 등 4칸) → 이 PC 세션
//     웹이 '틀림'이라 하면 이 PC 예전 비밀번호로도 안 들어감 · 웹에 닿지 않으면(인터넷 끊김) 이 PC 장부로 들어감
//   · 이 PC 비밀번호 바꾸기 → 웹 장부에서 바꾼 뒤 이 PC 도 같게 (웹에 닿지 않으면 이 PC 만 바뀌고, 다음에 웹에 닿는 로그인 때 웹 값으로 다시 맞춰짐)
//   · 물어볼 때만 웹 세션을 열고 바로 로그아웃 (웹에 남는 것 없음 · 새 비밀값 · 로그인 열쇠 · 서버 주소 그대로)
//   켜는 곳: 이 PC 만. 웹(NODE_ENV=production)은 자기가 장부라 꺼짐. CLO_LEDGER_URL=off 로 끔(시험) · 다른 주소로 바꿀 수 있음
const 주소 = () => {
  const v = process.env.CLO_LEDGER_URL;
  if (v === 'off' || v === '0') return '';
  if (v) return v.replace(/\/+$/, '');
  return process.env.NODE_ENV === 'production' ? '' : 'https://clo.hangonggoo.com';
};
const 쿠키뽑기 = (r) => (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map((c) => c.split(';')[0]).filter((c) => /^clo_sid=./.test(c)).join('; ');
async function 부르기(길, { method = 'GET', body, cookie } = {}) {
  return fetch(주소() + 길, { method, redirect: 'manual', headers: { 'Content-Type': 'application/json', accept: 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) });
}
// 웹 세션을 잠깐 열어 fn(cookie) 를 하고 닫음 → { ok, status, error, 값 } · 웹에 닿지 않으면 null
async function 잠깐(login_id, password, fn) {
  let r;
  try { r = await 부르기('/api/auth/login', { method: 'POST', body: { login_id, password } }); } catch { return null; }
  if (r.status >= 500) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, status: r.status, error: j.error };
  const cookie = 쿠키뽑기(r);
  try {
    const 값 = fn ? await fn(cookie) : null;
    const me = await (await 부르기('/api/auth/me', { cookie })).json().catch(() => null);
    return { ok: true, status: 200, me, 값 };
  } finally { try { await 부르기('/api/auth/logout', { method: 'POST', body: {}, cookie }); } catch { /* */ } }
}
module.exports = {
  켜짐: () => !!주소(),
  주소,
  // 로그인 확인 → { ok:true, me } | { ok:false, status, error } | null(웹에 닿지 않음)
  확인: (login_id, password) => (주소() ? 잠깐(login_id, password) : Promise.resolve(null)),
  // 비밀번호 바꾸기 → { ok:true } | { ok:false, status, error } | null(웹에 닿지 않음)
  async 바꾸기(login_id, current, next) {
    if (!주소()) return null;
    const a = await 잠깐(login_id, current, async (cookie) => {
      const r = await 부르기('/api/auth/password', { method: 'POST', body: { current, next }, cookie });
      return { ok: r.ok, status: r.status, error: (await r.json().catch(() => ({}))).error };
    });
    if (!a) return null;
    if (!a.ok) return a;
    return a.값;
  },
};
