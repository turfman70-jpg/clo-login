// 36 내 정보 줄 — 메인 창 맨 위 줄: 프로그램 이름 · 로그인한 사람 이름 + 사번 · 누르면 '내 정보' 창 (사장님 지시 2026-12-14)
//   원본 모양: 한공구 관리자(adm.hangonggoo.com) 왼쪽 위 로고 상자(lb-brand · lb-user ✎) + MyInfoModal(admin/90_틀/04_메신저_기기_내정보.jsx)
//   계정 원본 = 클로 로그인 (이 부품은 아무것도 저장하지 않음). 바깥 패키지 없음 · 파일 하나(모양도 스스로 넣음).
//
// 쓰는 법:
//   <script src="…/p/35/pw-rule.js"></script>     ← 비밀번호 규칙(창고 35)을 먼저 (없으면 서버 검사만)
//   <script src="…/p/36/my-bar.js"></script>
//   내정보줄.붙이기(자리, {
//     프로그램: '마이설계 관리자',   // 맨 위 프로그램 이름 (없으면 이름 · 사번만)
//     주소: '',                     // 클로 로그인 API 앞부분. '' = 같은 곳 /api/auth/… · 'https://clo-login.onrender.com' 처럼 · 또는 길마다 { 보기, 이름, 비밀번호, 휴대폰, 기기 }
//     나가기: () => {},             // 있으면 창 아래 [로그아웃] (프로그램이 로그아웃을 함)
//     고친뒤: (나) => {},           // 이름을 고친 뒤
//     없을때: '',                   // 로그인 안 했을 때 자리에 쓸 글
//   })  → Promise<나 | null>
//   내정보줄.창(나, 설정) → '내 정보' 창만 열기 · 내정보줄.읽기(설정) → 나 (클로 로그인 /me 답)
//   이름표 글: '이름 · 사번 ✎' (사번 = 클로 로그인 아이디 · 예 10001)
(function (전체) {
  'use strict';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const 기본길 = { 보기: '/api/auth/me', 이름: '/api/auth/me', 비밀번호: '/api/auth/password', 휴대폰: '/api/auth/my-phone', 기기: '/api/auth/devices' };
  function 길(설정, k) {
    const a = (설정 && 설정.주소) || '';
    if (a && typeof a === 'object') return a[k] || 기본길[k];
    return String(a).replace(/\/+$/, '') + 기본길[k];
  }
  // 이름표 글 · 창 표 줄 — 화면 없이도 시험할 수 있게 따로 둠
  function 이름표글(나) { const 사번 = 나 && (나.login_id || 나.아이디); const 이름 = 나 && (나.name || 나.이름); return [이름 || 사번, 사번].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' · '); }
  function 표줄(나) {
    const o = (나 && 나.org) || {}, m = (나 && 나.mysolve) || {};
    return [['사번(아이디)', 나 && 나.login_id], ['역할', 나 && 나.role], ['사업장', o.사업장], ['부서', o.부서], ['직급', o.직급 || m.position], ['직책', o.직책], ['소속', m.agency_name], ['FC 번호', m.emp_no]].filter((r) => r[1]);
  }
  function 시간(v) { return v ? String(v).replace('T', ' ').slice(0, 16) : '-'; }

  const 모양 = `
.mb-bar{display:flex;flex-direction:column;gap:2px;line-height:1.35}
.mb-prog{font-weight:800;font-size:16px}
.mb-me{background:none;border:0;padding:0;margin:0;color:inherit;font:inherit;font-size:13px;cursor:pointer;text-align:left;min-height:0;opacity:.92}
.mb-me:hover{opacity:1;text-decoration:underline;text-underline-offset:3px}
.mb-me .mb-ed{font-size:12px;opacity:.85;margin-left:3px}
.mb-bg{position:fixed;inset:0;background:rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;z-index:9999;padding:10px}
.mb-box{background:#fff;color:#222;border-radius:12px;width:560px;max-width:96vw;max-height:92vh;overflow:auto;padding:18px 20px;font-size:14px;box-shadow:0 10px 40px rgba(0,0,0,.25)}
.mb-hd{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}
.mb-hd b{font-size:18px}
.mb-sec{font-weight:700;font-size:14.5px;margin:16px 0 8px;padding-top:12px;border-top:1px solid #e5e0d8}
.mb-sec small{font-weight:400;font-size:12.5px;color:#777;margin-left:6px}
.mb-tb{width:100%;border-collapse:collapse}.mb-tb th{text-align:left;width:34%;font-weight:600;color:#555;padding:5px 4px}.mb-tb td{padding:5px 4px}
.mb-f{display:block;margin:6px 0}.mb-f span{display:block;font-size:12.5px;color:#555;margin-bottom:3px}
.mb-f input{width:100%;box-sizing:border-box;padding:8px 10px;border:1px solid #ccc;border-radius:6px;font-size:15px}
.mb-hint{font-size:12px;color:#777;margin-top:2px}
.mb-r{display:flex;justify-content:flex-end;gap:6px;margin-top:6px}
.mb-b{border:0;border-radius:7px;padding:8px 14px;font-size:14px;cursor:pointer;background:#2f5d50;color:#fff}
.mb-b.g{background:#e9e4db;color:#333}.mb-b.r{background:#b4472f}
.mb-msg{font-size:13px;margin-top:6px;min-height:1em}.mb-msg.ok{color:#1f6b3a}.mb-msg.no{color:#b4472f}
.mb-dv{width:100%;border-collapse:collapse;font-size:13px}.mb-dv th{background:#f4efe6;text-align:left;padding:5px 6px}.mb-dv td{padding:5px 6px;border-bottom:1px solid #eee}
@media (max-width:480px){.mb-box{padding:14px}}`;
  function 모양넣기() {
    if (typeof document === 'undefined' || document.querySelector('style[data-mb]')) return;
    const s = document.createElement('style'); s.dataset.mb = '1'; s.textContent = 모양; document.head.appendChild(s);
  }

  async function 부르기(설정, k, opt = {}, 뒤 = '') {
    const r = await fetch(길(설정, k) + 뒤, { credentials: 'include', ...opt, headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(opt.headers || {}) } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error((j && j.error) || ('잘 안 됐어요 (' + r.status + ')')); e.status = r.status; throw e; }
    return j;
  }
  async function 읽기(설정) { try { const j = await 부르기(설정, '보기'); return (j && (j.user || j)) || null; } catch (e) { return null; } }

  function 창(나, 설정 = {}) {
    모양넣기();
    const 규칙 = 전체.비밀번호규칙;
    const 안내 = (규칙 && 규칙.안내) || '8자리 이상 · 숫자 · 문자 · 특수문자';
    const bg = document.createElement('div'); bg.className = 'mb-bg';
    bg.innerHTML = `<div class="mb-box" role="dialog" aria-label="내 정보">
  <div class="mb-hd"><b>내 정보</b><button type="button" class="mb-b g" data-k="닫기">닫기</button></div>
  <table class="mb-tb"><tbody>${표줄(나).map((r) => `<tr><th>${esc(r[0])}</th><td>${esc(r[1])}</td></tr>`).join('')}</tbody></table>
  <label class="mb-f"><span>이름</span><input type="text" maxlength="30" data-k="이름칸" value="${esc(나.name || '')}" autocomplete="name"></label>
  <div class="mb-r"><button type="button" class="mb-b" data-k="이름저장">이름 저장</button></div><div class="mb-msg" data-k="이름말"></div>
  <div class="mb-sec">비밀번호 바꾸기</div>
  <form data-k="비번폼" autocomplete="on">
    <input type="text" name="username" autocomplete="username" value="${esc(나.login_id || '')}" hidden>
    <label class="mb-f"><span>지금 비밀번호</span><input type="password" data-k="지금" autocomplete="current-password"></label>
    <label class="mb-f"><span>새 비밀번호</span><input type="password" data-k="새" autocomplete="new-password"><div class="mb-hint">${esc(안내)}</div></label>
    <label class="mb-f"><span>새 비밀번호 확인</span><input type="password" data-k="다시" autocomplete="new-password"></label>
    <div class="mb-r"><button type="submit" class="mb-b">비밀번호 바꾸기</button></div><div class="mb-msg" data-k="비번말"></div>
  </form>
  <div class="mb-sec">비밀번호 찾기용 휴대폰<small>잊었을 때 이 번호로 본인인증</small></div>
  <div data-k="폰지금" class="mb-hint"></div>
  <label class="mb-f"><span>휴대폰 번호</span><input type="tel" inputmode="tel" data-k="폰" placeholder="010-1234-5678"></label>
  <label class="mb-f"><span>지금 비밀번호 (확인용)</span><input type="password" data-k="폰비번" autocomplete="current-password"></label>
  <div class="mb-r"><button type="button" class="mb-b g" data-k="폰저장">휴대폰 등록</button></div><div class="mb-msg" data-k="폰말"></div>
  <div class="mb-sec">자동 로그인한 기기</div><div data-k="기기"></div>
  ${설정.나가기 ? '<div class="mb-r" style="margin-top:14px"><button type="button" class="mb-b g" data-k="나가기">로그아웃</button></div>' : ''}
</div>`;
    const $ = (k) => bg.querySelector(`[data-k="${k}"]`);
    const 말 = (k, 글, 좋음) => { const m = $(k); m.textContent = 글; m.className = 'mb-msg ' + (좋음 ? 'ok' : 'no'); };
    const 닫기 = () => { bg.remove(); document.removeEventListener('keydown', 키); };
    const 키 = (e) => { if (e.key === 'Escape') 닫기(); };
    document.addEventListener('keydown', 키);
    bg.addEventListener('click', (e) => { if (e.target === bg) 닫기(); });
    $('닫기').onclick = 닫기;
    if (설정.나가기) $('나가기').onclick = () => { 닫기(); 설정.나가기(); };

    $('이름저장').onclick = async () => {
      const name = $('이름칸').value.trim();
      if (!name) return 말('이름말', '이름을 넣어 주세요');
      try { await 부르기(설정, '이름', { method: 'PUT', body: JSON.stringify({ name }) }); 나.name = name; 말('이름말', '저장했어요', true); if (설정.고친뒤) 설정.고친뒤(나); if (설정._다시) 설정._다시(나); }
      catch (e) { 말('이름말', e.message); }
    };
    $('비번폼').onsubmit = async (e) => {
      e.preventDefault();
      const 지금 = $('지금').value, 새 = $('새').value, 다시 = $('다시').value;
      if (!지금 || !새) return 말('비번말', '지금 비밀번호와 새 비밀번호를 넣어 주세요');
      if (새 !== 다시) return 말('비번말', '새 비밀번호 확인이 같지 않아요');
      const 틀림 = 규칙 && 규칙.검사 ? 규칙.검사(새) : null;
      if (틀림) return 말('비번말', 틀림);
      try { await 부르기(설정, '비밀번호', { method: 'POST', body: JSON.stringify({ current: 지금, next: 새 }) }); $('지금').value = $('새').value = $('다시').value = ''; 말('비번말', '바꿨어요 · 다른 기기는 다시 로그인해야 해요', true); 기기그리기(); }
      catch (er) { 말('비번말', er.message); }
    };
    async function 폰그리기() {
      try { const p = await 부르기(설정, '휴대폰'); $('폰지금').innerHTML = p.agent_phone ? `인사 자료 휴대폰 <b>${esc(p.agent_phone)}</b> (먼저 씀)${p.phone ? ' · 등록 <b>' + esc(p.phone) + '</b>' : ''}` : p.phone ? `등록 <b>${esc(p.phone)}</b>` : '등록된 번호가 없어요 — 등록해 두세요'; }
      catch (e) { $('폰지금').textContent = ''; }
    }
    $('폰저장').onclick = async () => {
      try { const r = await 부르기(설정, '휴대폰', { method: 'PUT', body: JSON.stringify({ phone: $('폰').value, password: $('폰비번').value }) }); $('폰').value = $('폰비번').value = ''; 말('폰말', r.phone ? '등록했어요' : '지웠어요', true); 폰그리기(); }
      catch (e) { 말('폰말', e.message); }
    };
    async function 기기그리기() {
      const 칸 = $('기기');
      try {
        const d = await 부르기(설정, '기기'), 목록 = d.devices || d.list || [];
        칸.innerHTML = (목록.length ? `<table class="mb-dv"><thead><tr><th>기기</th><th>켠 때</th><th>마지막 사용</th><th></th></tr></thead><tbody>${목록.map((x) => `<tr><td><b>${esc(x.name || '기기')}</b>${x.this_device ? '<div style="font-size:11.5px;color:#1f6b3a;font-weight:800">지금 이 기기</div>' : ''}</td><td>${esc(시간(x.created_at))}</td><td>${esc(시간(x.last_used_at))}</td><td style="text-align:right"><button type="button" class="mb-b g" data-끊기="${esc(x.id)}">끊기</button></td></tr>`).join('')}</tbody></table>`
          : '<div class="mb-hint">자동 로그인(이 컴퓨터 기억)을 켠 기기가 없어요.</div>') +
          `<div class="mb-r"><span class="mb-hint" style="flex:1">비밀번호를 바꾸면 다른 기기는 다시 로그인해야 해요.</span>${목록.length ? '<button type="button" class="mb-b r" data-k="모두끊기">모두 끊기</button>' : ''}</div>`;
        칸.querySelectorAll('[data-끊기]').forEach((b) => { b.onclick = async () => { if (!confirm('이 기기의 자동 로그인을 끊을까요?')) return; try { await 부르기(설정, '기기', { method: 'DELETE' }, '/' + encodeURIComponent(b.dataset.끊기)); 기기그리기(); } catch (e) { alert(e.message); } }; });
        const 모두 = 칸.querySelector('[data-k="모두끊기"]');
        if (모두) 모두.onclick = async () => { if (!confirm('자동 로그인한 기기를 모두 끊을까요?\n\n이 기기도 끊겨서 다음에 다시 로그인해야 해요.')) return; try { await 부르기(설정, '기기', { method: 'DELETE' }); 기기그리기(); } catch (e) { alert(e.message); } };
      } catch (e) { 칸.innerHTML = `<div class="mb-hint">${esc(e.message)}</div>`; }
    }
    document.body.appendChild(bg);
    폰그리기(); 기기그리기();
    return { 닫기 };
  }

  async function 붙이기(자리, 설정 = {}) {
    if (!자리) return null;
    모양넣기();
    const 나 = await 읽기(설정);
    const 그리기 = (x) => {
      자리.innerHTML = `<div class="mb-bar">${설정.프로그램 ? `<div class="mb-prog">${esc(설정.프로그램)}</div>` : ''}${x ? `<button type="button" class="mb-me" title="내 정보 보기 · 고치기">${esc(이름표글(x))}<span class="mb-ed">✎</span></button>` : (설정.없을때 ? `<div class="mb-me" style="cursor:default">${esc(설정.없을때)}</div>` : '')}</div>`;
      const b = 자리.querySelector('button.mb-me'); if (b) b.onclick = () => 창(x, { ...설정, _다시: 그리기 });
    };
    그리기(나);
    return 나;
  }

  const 밖 = { 붙이기, 창, 읽기, 이름표글, 표줄, 길 };
  if (typeof module !== 'undefined' && module.exports) module.exports = 밖;
  else 전체.내정보줄 = 밖;
})(typeof window !== 'undefined' ? window : globalThis);
