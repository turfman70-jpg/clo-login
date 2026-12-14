// 화면 권한 한곳 — 사장님 지정 화면 · 창고 부품 33 (원본: 공통부품창고/부품/33_화면권한/web/screen-center.js)
// 프로그램 고르기 → 메뉴 × 직원 표 · 칸을 바꾸면 바로 저장 (사장님 2026-12-14 "창마다 볼 수 있는 권한을 지정하는 부품")
// 쓰는 법: <script src="<클로 로그인>/api/auth/parts/33/screen-center.js"></script> → 화면권한한곳화면(자리, { api: '/api/auth' })
//   api = lib/center-routes.js 를 붙인 주소 (클로 로그인 쿠키). 내 단계보다 높은 칸 · 내 아래가 아닌 직원은 못 고름.
(function (전역) {
  'use strict';
  const 글 = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  async function 화면권한한곳화면(자리, 설정 = {}) {
    const 기본 = String(설정.api || '/api/auth').replace(/\/+$/, '');
    const 부르기 = async (길, { method = 'GET', body } = {}) => {
      const r = await fetch(기본 + 길, { method, credentials: 'include', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || '처리하지 못했습니다.');
      return j;
    };
    let 목록;
    try { 목록 = (await 부르기('/screens/programs')).프로그램; } catch (e) { 자리.innerHTML = `<div class="card">${글(e.message)}</div>`; return; }
    if (!목록.length) { 자리.innerHTML = '<div class="card">아직 메뉴를 올린 프로그램이 없어요.</div>'; return; }
    let 고른 = 설정.프로그램 && 목록.some((p) => p.프로그램 === 설정.프로그램) ? 설정.프로그램 : 목록[0].프로그램;
    자리.innerHTML = `<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><b>화면 권한</b>
      <select data-프로그램>${목록.map((p) => `<option value="${글(p.프로그램)}" ${p.프로그램 === 고른 ? 'selected' : ''}>${글(p.이름)} (${p.메뉴수})</option>`).join('')}</select>
      <span data-알림 style="margin-left:auto"></span></div><div data-표 style="overflow:auto;margin-top:10px"></div></div>`;
    const 알림 = (t) => (자리.querySelector('[data-알림]').textContent = t);
    async function 그리기() {
      const 표자리 = 자리.querySelector('[data-표]');
      let t; try { t = await 부르기('/screens/table?프로그램=' + encodeURIComponent(고른)); } catch (e) { 표자리.textContent = e.message; return; }
      if (!t.직원.length) { 표자리.textContent = '권한을 줄 수 있는 직원이 없어요.'; return; }
      const 묶음 = {};
      for (const m of t.메뉴) (묶음[m.group || '기타'] = 묶음[m.group || '기타'] || []).push(m);
      const 칸 = (m, u) => `<td><select data-칸 data-아이디="${글(u.아이디)}" data-메뉴="${글(m.key)}">${[0, 1, 2].filter((n) => n !== 1 || m.scope).map((n) => {
        const 막힘 = !t.대표 && n > ((t.내단계 || {})[m.key] || 0);
        return `<option value="${n}" ${(u.단계[m.key] || 0) === n ? 'selected' : ''} ${막힘 ? 'disabled' : ''}>${글(t.단계이름[n])}</option>`; }).join('')}</select></td>`;
      표자리.innerHTML = `<table><thead><tr><th>메뉴</th>${t.직원.map((u) => `<th>${글(u.이름)}<br><small>${글([u.사업장, u.직급].filter(Boolean).join(' · '))}</small></th>`).join('')}</tr></thead><tbody>
        ${Object.entries(묶음).map(([g, l]) => `<tr><th colspan="${t.직원.length + 1}" style="text-align:left">${글(g)}</th></tr>` + l.map((m) => `<tr><td>${글(m.label)}</td>${t.직원.map((u) => 칸(m, u)).join('')}</tr>`).join('')).join('')}</tbody></table>`;
      표자리.querySelectorAll('[data-칸]').forEach((s) => (s.onchange = async () => {
        try { await 부르기('/screens/grant', { method: 'PUT', body: { 프로그램: 고른, 아이디: s.dataset.아이디, 메뉴: s.dataset.메뉴, 단계: Number(s.value) } }); 알림('저장했어요'); }
        catch (e) { 알림(e.message); 그리기(); }
      }));
    }
    자리.querySelector('[data-프로그램]').onchange = (e) => { 고른 = e.target.value; 알림(''); 그리기(); };
    그리기();
  }
  전역.화면권한한곳화면 = 화면권한한곳화면;
})(typeof window !== 'undefined' ? window : globalThis);
