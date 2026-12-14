// 36 내 정보 줄 — 메인 창 맨 위 줄 (사장님 지시 2026-12-14)
//   오른쪽 위: '이름 · 사번 ✎' · 소속(지점 · 본부 · 본사) · [로그아웃]  ← 누르면 '내 정보' 창(이름 · 비밀번호 · 찾기용 휴대폰 · 자동 로그인 기기)
//   원본 모양: 한공구 관리자 왼쪽 위(lb-user ✎) + MyInfoModal(han/admin/90_틀/04_메신저_기기_내정보.jsx). 계정 원본 = 클로 로그인 · 저장 없음.
//   부품은 한 곳(창고)에만 — 각 프로그램은 불러 쓰기만 (사장님 2026-12-14 "각자가 다 그렇게 바꾸지 말고")
//
// 불러 쓰기 (script 한 줄 · 고치면 모든 프로그램에 바로):
//   웹    <script src="https://clo.hangonggoo.com/api/auth/parts/36/my-bar.js"></script>
//   이 PC <script src="http://localhost:4900/api/auth/parts/36/my-bar.js"></script>   (창고 원본 http://localhost:4700/p/36/my-bar.js 와 같은 파일)
//   비밀번호 규칙(35)은 이 파일이 스스로 불러옴.
//
//   내정보줄.붙이기(자리, {
//     나: { 이름, 사번, 소속 } 또는 보기: '/api/my-info',   // 프로그램이 이미 아는 로그인한 사람 (없으면 클로 로그인 /me 를 직접 읽음 — 클로 프로처럼 같은 주소일 때)
//     나가기: () => {},                                       // [로그아웃] 을 누르면 (없으면 단추 없음)
//   })
//   · 클로 로그인과 같은 주소(클로 프로 · 클로 로그인)면 '내 정보' 창이 그 자리에서 열림.
//   · 다른 주소(ms-adm · st-adm …)면 클로 프로의 '내 정보' 화면으로 갔다가 [돌아가기]로 원래 화면에 돌아옴 (다른 주소는 클로 쿠키를 못 씀).
//   · 클로 로그인을 안 쓰는 곳(한공구 자체 계정)은 길: { 보기, 이름, 비밀번호, 휴대폰, 기기, 모두끊기: { 주소, 방법 } } · 몸: { 이름(name, email), 비밀번호(지금, 새) } · 머리() · 이름뒤(답, name, email) 로 그 프로그램 길을 넘김.
//     이메일: true → 이름 아래 이메일 칸(한공구처럼 이름 · 이메일 함께 저장) · 휴대폰 답은 { agent_phone, phone } 또는 { employee_phone, recovery_phone } 둘 다 읽음.
(function (전체) {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const 내주소 = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  const 기본길 = { 보기: '/api/auth/me', 이름: '/api/auth/me', 비밀번호: '/api/auth/password', 휴대폰: '/api/auth/my-phone', 기기: '/api/auth/devices' };

  // ---- 화면 없이 시험할 수 있는 것 ----
  // 클로 로그인 /me 답 · 프로그램 my-info 답 · { 이름, 사번, 소속 } 어느 모양이든 한 모양으로
  function 고르기(x) {
    if (!x) return null;
    const u = x.user || x, o = u.org || u.조직 || {}, m = u.mysolve || {};
    const 아이디 = u.login_id || u.아이디 || u.phone || null;
    const 사번 = u.사번 || u.emp_no || 아이디;   // 사번 칸이 따로 있으면(스텝 emp_no F000001 · E000001) 그것 먼저 (스텝 총괄 2026-12-14)
    const 이름 = u.이름 || u.name || u.display_name || null;
    const 소속 = u.소속 || o.사업장 || m.agency_name || o.부서 || null;
    return 사번 || 이름 ? { 이름, 사번, 아이디: 아이디 || 사번, 소속, 원본: u } : null;
  }
  function 이름표글(나) { const n = 고르기(나); if (!n) return ''; return [n.이름 || n.사번, n.사번].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · '); }
  function 표줄(나) {
    const n = 고르기(나) || {}, u = n.원본 || {}, o = u.org || u.조직 || {}, m = u.mysolve || {};
    return [['사번', n.사번], ['아이디', n.아이디 !== n.사번 ? n.아이디 : null], ['소속', n.소속], ['역할', u.role || u.역할], ['부서', o.부서], ['직급', o.직급 || m.position || u.직급], ['직책', o.직책], ['FC 번호', m.emp_no || u.FC번호]].filter((r, i, a) => r[1] && !(r[0] === '부서' && r[1] === n.소속));
  }
  // 클로 로그인 '내 정보' 화면 주소 — 웹은 클로 프로(clo.hangonggoo.com) · 이 PC 는 클로 로그인(4900)
  function 클로앞(지금 = (typeof location !== 'undefined' ? location : null)) {
    if (내주소) { try { const u = new URL(내주소); if (/\/api\/auth\/parts\//.test(u.pathname)) return u.origin; } catch (e) { /* */ } }
    const h = 지금 ? 지금.hostname : '';
    if (지금 && /^http:\/\/(localhost|127\.0\.0\.1):(4800|4900)$/.test(지금.origin)) return 지금.origin;   // 이 PC 클로 프로(4800)도 /api/auth 를 넘겨주니 그 자리에서 (clopro-rules 2026-12-14)
    return /(^|\.)hangonggoo\.com$/.test(h) ? 'https://clo.hangonggoo.com' : 'http://localhost:4900';
  }
  function 같은곳(지금 = (typeof location !== 'undefined' ? location : null)) { return !!지금 && 클로앞(지금) === 지금.origin; }
  function 길(설정, k) { const g = 설정 && 설정.길; return (g && g[k]) || 기본길[k]; }

  // ---- 모양 ----
  const 모양 = `
.p36-bar{display:inline-flex;align-items:center;gap:8px;flex-wrap:wrap;line-height:1.3;font-size:13.5px}
.p36-me{background:none;border:0;padding:0;margin:0;color:inherit;font:inherit;font-weight:700;cursor:pointer;min-height:0}
.p36-me:hover{text-decoration:underline;text-underline-offset:3px}
.p36-ed{font-size:12px;opacity:.8;margin-left:3px}
.p36-so{opacity:.8}
.p36-out{border:1px solid currentColor;background:none;color:inherit;border-radius:6px;padding:3px 9px;font:inherit;font-size:12.5px;cursor:pointer;opacity:.85;min-height:0}
.p36-bg{position:fixed;inset:0;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;z-index:9999;padding:10px}
.p36-box{background:#fff;color:#222;border-radius:12px;width:560px;max-width:96vw;max-height:92vh;overflow:auto;padding:18px 20px;font-size:14px;box-shadow:0 10px 40px rgba(0,0,0,.25);box-sizing:border-box}
.p36-hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}.p36-hd b{font-size:18px}
.p36-sec{font-weight:700;font-size:14.5px;margin:16px 0 8px;padding-top:12px;border-top:1px solid #e5e0d8}.p36-sec small{font-weight:400;font-size:12.5px;color:#777;margin-left:6px}
.p36-tb{width:100%;border-collapse:collapse}.p36-tb th{text-align:left;width:34%;font-weight:600;color:#555;padding:5px 4px}.p36-tb td{padding:5px 4px}
.p36-f{display:block;margin:6px 0}.p36-f span{display:block;font-size:12.5px;color:#555;margin-bottom:3px}
.p36-f input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #ccc;border-radius:6px;font-size:15px}
.p36-hint{font-size:12px;color:#777;margin-top:2px}.p36-r{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}
.p36-b{border:0;border-radius:7px;padding:8px 14px;font-size:14px;cursor:pointer;background:#2f5d50;color:#fff}.p36-b.g{background:#e9e4db;color:#333}.p36-b.r{background:#b4472f}
.p36-msg{font-size:13px;margin-top:6px;min-height:1em}.p36-msg.ok{color:#1f6b3a}.p36-msg.no{color:#b4472f}
.p36-dv{width:100%;border-collapse:collapse;font-size:13px}.p36-dv th{background:#f4efe6;text-align:left;padding:5px 6px}.p36-dv td{padding:5px 6px;border-bottom:1px solid #eee}
@media (max-width:480px){.p36-box{padding:14px}}`;
  function 모양넣기() {
    if (typeof document === 'undefined' || document.querySelector('style[data-mb]')) return;
    const s = document.createElement('style'); s.dataset.mb = '1'; s.textContent = 모양; document.head.appendChild(s);
    if (!전체.비밀번호규칙 && 내주소) { const j = document.createElement('script'); j.src = 내주소.replace(/36\/my-bar\.js(\?.*)?$/, '35/pw-rule.js'); document.head.appendChild(j); }   // 창고 35 (같은 곳에서)
  }

  async function 부르기(설정, k, opt = {}, 뒤 = '') {
    const 머리 = (설정.머리 && 설정.머리()) || {};
    const r = await fetch(길(설정, k) + 뒤, { credentials: 'include', ...opt, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...머리 } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j && j.error) || ('잘 안 됐어요 (' + r.status + ')')); e.status = r.status; throw e; }
    return j;
  }
  async function 읽기(설정 = {}) {
    if (설정.나) return 고르기(설정.나);
    try { return 고르기(await 부르기({ ...설정, 길: { ...(설정.길 || {}), 보기: 설정.보기 || 길(설정, '보기') } }, '보기')); } catch (e) { return null; }
  }

  // ---- 내 정보 창 (클로 로그인과 같은 주소이거나, 길을 넘긴 프로그램) ----
  function 창(나, 설정 = {}) {
    모양넣기();
    const n = 고르기(나) || {};
    const 규칙 = 전체.비밀번호규칙, 안내 = (규칙 && 규칙.안내) || '8자리 이상 · 숫자 · 문자 · 특수문자';
    const 몸 = 설정.몸 || {};
    const bg = document.createElement('div'); bg.className = 'p36-bg';
    bg.innerHTML = `<div class="p36-box" role="dialog" aria-label="내 정보">
  <div class="p36-hd"><b>내 정보</b><button type="button" class="p36-b g" data-k="닫기">${설정.돌아갈곳 ? '돌아가기' : '닫기'}</button></div>
  <table class="p36-tb"><tbody>${표줄(나).map((r) => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
  <label class="p36-f"><span>이름</span><input type="text" maxlength="30" data-k="이름칸" value="${esc(n.이름 || '')}" autocomplete="name"></label>
  ${설정.이메일 ? `<label class="p36-f"><span>이메일</span><input type="email" maxlength="100" data-k="메일칸" value="${esc(n.원본 && n.원본.email || '')}" autocomplete="email" placeholder="example@email.com"></label>` : ''}
  <div class="p36-r"><button type="button" class="p36-b" data-k="이름저장">${설정.이메일 ? '정보 저장' : '이름 저장'}</button></div><div class="p36-msg" data-k="이름말"></div>
  <div class="p36-sec">비밀번호 바꾸기</div>
  <form data-k="비번폼" autocomplete="on">
    <input type="text" name="username" autocomplete="username" value="${esc(n.아이디 || n.사번 || '')}" hidden>
    <label class="p36-f"><span>지금 비밀번호</span><input type="password" data-k="지금" autocomplete="current-password"></label>
    <label class="p36-f"><span>새 비밀번호</span><input type="password" data-k="새" autocomplete="new-password"><div class="p36-hint">${esc(안내)}</div></label>
    <label class="p36-f"><span>새 비밀번호 확인</span><input type="password" data-k="다시" autocomplete="new-password"></label>
    <div class="p36-r"><button type="submit" class="p36-b">비밀번호 바꾸기</button></div><div class="p36-msg" data-k="비번말"></div>
  </form>
  ${설정.휴대폰 === false ? '' : `<div class="p36-sec">비밀번호 찾기용 휴대폰<small>잊었을 때 이 번호로 본인인증</small></div>
  <div data-k="폰지금" class="p36-hint"></div>
  <label class="p36-f"><span>휴대폰 번호</span><input type="tel" inputmode="tel" data-k="폰" placeholder="010-1234-5678"></label>
  <label class="p36-f"><span>지금 비밀번호 (확인용)</span><input type="password" data-k="폰비번" autocomplete="current-password"></label>
  <div class="p36-r"><button type="button" class="p36-b g" data-k="폰저장">휴대폰 등록</button></div><div class="p36-msg" data-k="폰말"></div>`}
  ${설정.기기 === false ? '' : '<div class="p36-sec">자동 로그인한 기기</div><div data-k="기기"></div>'}
</div>`;
    const $ = (k) => bg.querySelector(`[data-k="${k}"]`);
    const 말 = (k, 글, 좋음) => { const m = $(k); m.textContent = 글; m.className = 'p36-msg ' + (좋음 ? 'ok' : 'no'); };
    const 닫기 = () => { if (설정.돌아갈곳) { location.href = 설정.돌아갈곳; return; } bg.remove(); document.removeEventListener('keydown', 키); };
    const 키 = (e) => { if (e.key === 'Escape') 닫기(); };
    document.addEventListener('keydown', 키);
    bg.addEventListener('click', (e) => { if (e.target === bg && !설정.돌아갈곳) 닫기(); });
    $('닫기').onclick = 닫기;
    $('이름저장').onclick = async () => {
      const name = $('이름칸').value.trim();
      if (!name) return 말('이름말', '이름을 넣어 주세요');
      try { const email = $('메일칸') ? $('메일칸').value.trim() : undefined;
      const 답 = await 부르기(설정, '이름', { method: 'PUT', body: JSON.stringify(몸.이름 ? 몸.이름(name, email) : (email === undefined ? { name } : { name, email })) }); if (설정.이름뒤) 설정.이름뒤(답, name, email); n.원본.name = name; n.원본.이름 = name; if (email !== undefined) n.원본.email = email; 말('이름말', '저장했어요', true); if (설정._다시) 설정._다시(n.원본); }
      catch (e) { 말('이름말', e.message); }
    };
    $('비번폼').onsubmit = async (e) => {
      e.preventDefault();
      const 지금 = $('지금').value, 새 = $('새').value, 다시 = $('다시').value;
      if (!지금 || !새) return 말('비번말', '지금 비밀번호와 새 비밀번호를 넣어 주세요');
      if (새 !== 다시) return 말('비번말', '새 비밀번호 확인이 같지 않아요');
      const 틀림 = 전체.비밀번호규칙 && 전체.비밀번호규칙.검사 ? 전체.비밀번호규칙.검사(새) : null;
      if (틀림) return 말('비번말', 틀림);
      try { await 부르기(설정, '비밀번호', { method: 'POST', body: JSON.stringify(몸.비밀번호 ? 몸.비밀번호(지금, 새) : { current: 지금, next: 새 }) }); $('지금').value = $('새').value = $('다시').value = ''; 말('비번말', '바꿨어요 · 다른 기기는 다시 로그인해야 해요', true); if ($('기기')) 기기그리기(); }
      catch (er) { 말('비번말', er.message); }
    };
    async function 폰그리기() {
      try { const p0 = await 부르기(설정, '휴대폰'), p = { agent_phone: p0.agent_phone || p0.employee_phone, phone: p0.phone || p0.recovery_phone }; $('폰지금').innerHTML = p.agent_phone ? `인사 자료 휴대폰 <b>${esc(p.agent_phone)}</b> (먼저 씀)${p.phone ? ' · 등록 <b>' + esc(p.phone) + '</b>' : ''}` : p.phone ? `등록 <b>${esc(p.phone)}</b>` : '등록된 번호가 없어요 — 등록해 두세요'; }
      catch (e) { $('폰지금').textContent = ''; }
    }
    if ($('폰저장')) $('폰저장').onclick = async () => {
      try { const r = await 부르기(설정, '휴대폰', { method: 'PUT', body: JSON.stringify({ phone: $('폰').value, password: $('폰비번').value }) }); $('폰').value = $('폰비번').value = ''; 말('폰말', (r.phone || r.recovery_phone) ? '등록했어요' : '지웠어요', true); 폰그리기(); }
      catch (e) { 말('폰말', e.message); }
    };
    async function 기기그리기() {
      const 칸 = $('기기');
      try {
        const d = await 부르기(설정, '기기'), 목록 = d.devices || d.list || [];
        칸.innerHTML = (목록.length ? `<table class="p36-dv"><thead><tr><th>기기</th><th>켠 때</th><th>마지막 사용</th><th></th></tr></thead><tbody>${목록.map((x) => `<tr><td><b>${esc(x.name || '기기')}</b>${x.this_device ? '<div style="font-size:11.5px;color:#1f6b3a;font-weight:800">지금 이 기기</div>' : ''}</td><td>${esc(String(x.created_at || '-').slice(0, 16))}</td><td>${esc(String(x.last_used_at || '-').slice(0, 16))}</td><td style="text-align:right"><button type="button" class="p36-b g" data-끊기="${esc(x.id)}">끊기</button></td></tr>`).join('')}</tbody></table>`
          : '<div class="p36-hint">자동 로그인(이 컴퓨터 기억)을 켠 기기가 없어요.</div>') +
          `<div class="p36-r"><span class="p36-hint" style="flex:1">비밀번호를 바꾸면 다른 기기는 다시 로그인해야 해요.</span>${목록.length ? '<button type="button" class="p36-b r" data-k="모두끊기">모두 끊기</button>' : ''}</div>`;
        칸.querySelectorAll('[data-끊기]').forEach((b) => { b.onclick = async () => { if (!confirm('이 기기의 자동 로그인을 끊을까요?')) return; try { await 부르기(설정, '기기', { method: 'DELETE' }, '/' + encodeURIComponent(b.dataset.끊기)); 기기그리기(); } catch (e) { alert(e.message); } }; });
        const 모두 = 칸.querySelector('[data-k="모두끊기"]');
        if (모두) 모두.onclick = async () => { if (!confirm('자동 로그인한 기기를 모두 끊을까요?\n\n이 기기도 끊겨서 다음에 다시 로그인해야 해요.')) return; try { const m = 설정.길 && 설정.길.모두끊기; if (m) await 부르기({ ...설정, 길: { ...설정.길, 기기: m.주소 } }, '기기', { method: m.방법 || 'POST' }); else await 부르기(설정, '기기', { method: 'DELETE' }); 기기그리기(); } catch (e) { alert(e.message); } };
      } catch (e) { 칸.innerHTML = `<div class="p36-hint">${esc(e.message)}</div>`; }
    }
    document.body.appendChild(bg);
    if ($('폰저장')) 폰그리기();
    if ($('기기')) 기기그리기();
    return { 닫기 };
  }

  // ---- 맨 위 줄: 이름 · 사번 ✎ · 소속 · [로그아웃] ----
  async function 붙이기(자리, 설정 = {}) {
    if (!자리) return null;
    모양넣기();
    const 그리기 = (x) => {
      const n = 고르기(x);
      자리.innerHTML = `<span class="p36-bar">${n ? `<button type="button" class="p36-me" title="내 정보 보기 · 고치기">${esc(이름표글(x))}<span class="p36-ed">✎</span></button>${n.소속 ? `<span class="p36-so">${esc(n.소속)}</span>` : ''}` : ''}${설정.나가기 ? '<button type="button" class="p36-out">로그아웃</button>' : ''}</span>`;
      const b = 자리.querySelector('.p36-me');
      if (b) b.onclick = () => {
        if (설정.길 || 같은곳()) return 창(x, { ...설정, _다시: (y) => { 설정.나 = y; 그리기(y); } });
        location.href = 클로앞() + '/api/auth/my-page?back=' + encodeURIComponent(location.href);   // 다른 주소 → 클로 프로 '내 정보' 화면 → [돌아가기]
      };
      const o = 자리.querySelector('.p36-out'); if (o) o.onclick = () => 설정.나가기();
    };
    const 나 = await 읽기(설정);
    그리기(나 && 나.원본);
    return 나;
  }

  const 밖 = { 붙이기, 창, 읽기, 고르기, 이름표글, 표줄, 클로앞, 같은곳 };
  if (typeof module !== 'undefined' && module.exports) module.exports = 밖;
  else 전체.내정보줄 = 밖;
})(typeof window !== 'undefined' ? window : globalThis);
