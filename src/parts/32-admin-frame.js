// 32 클로 관리자 틀 — 기능 없는 틀만 (사장님 지시 2026-12-11). 바깥 패키지 없음.
// 같은 폴더의 admin-frame.css 를 스스로 불러옴(이미 있으면 그대로).
//
// 쓰는 법:
//   <script src="…/admin-frame.js"></script>
//   const 틀 = 관리자틀.만들기(붙일곳, {
//     제목: '클로 프로',                             // 위쪽 줄 · 휴대폰 줄 이름 (왼쪽 위에는 로고가 없을 때만 글자로)
//     로고: '/logo.svg' 또는 '<svg…>',               // 왼쪽 위 = 로고만 (사장님 2026-12-14) · 부제는 더 안 씀
//     내정보: { 나 | 보기, 나가기 },                 // 오른쪽 위 = 창고 36 '이름 · 사번 ✎ · 소속 · [로그아웃]' (같은 곳의 36 을 저절로 불러옴)
//     메뉴: [{ id, 이름, 묶음? }],                   // 묶음이 바뀌면 그 이름을 작은 글씨로 위에 띄움
//     고르면: (id) => {},                            // 메뉴를 누르면 (휴대폰 서랍은 저절로 닫힘)
//     아래: '<a href="#">로그아웃</a>',               // 메뉴바 맨 아래 (html)
//     오른쪽위: '',                                  // PC 위쪽 줄 오른쪽 칸 (html)
//     위쪽줄: true,                                  // PC 위쪽 줄(화면 이름) 보이기
//   });
//   틀.본문 → 오른쪽 내용 칸 · 틀.고름(id) → 메뉴 불 · 화면 이름 바꿈 · 틀.닫기() → 휴대폰 서랍 닫기
//   관리자틀.카드({ 제목, 한줄, 자세히 }) → 카드 요소 ('> 자세히' 누르면 팝업)
//   관리자틀.팝업(html, [{ 글, pri, 할일 }]) → 팝업 (할일이 false 를 돌려주면 안 닫음)
(function () {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const 내주소 = document.currentScript && document.currentScript.src;
  function 모양넣기() {
    if (document.querySelector('link[data-af], style[data-af]')) return;
    for (const l of document.querySelectorAll('link[rel=stylesheet]')) if (/admin-frame\.css/.test(l.href)) return;
    if (!내주소) return;
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.dataset.af = '1'; l.href = 내주소.replace(/admin-frame\.js(\?.*)?$/, 'admin-frame.css');
    document.head.appendChild(l);
  }

  // 왼쪽 위 = 로고만 (사장님 2026-12-14 "메인 창 왼쪽 메뉴에 그 로고는 그냥 로고만") — 로고: 그림 주소 또는 html(svg) · 없으면 제목 글자를 로고 자리에 (부제 · '사장님' 같은 글은 안 넣음)
  function 로고(o) {
    const l = o.로고;
    if (l && /^(https?:|\/|\.|data:image)/.test(String(l).trim()) && !/^\s*</.test(l)) return '<img class="af-logo-img" src="' + esc(l) + '" alt="' + esc(o.제목) + '">';
    if (l) return l;
    return '<div class="af-t">' + esc(o.제목) + '</div>';
  }
  // 오른쪽 위 = 창고 36 내 정보 줄 (이름 · 사번 ✎ · 소속 · [로그아웃]) — o.내정보 = { 나 | 보기, 나가기, 길 … } 를 주면 저절로 붙임 (사장님 2026-12-14)
  function 내정보붙이기(app, 설정) {
    const 자리들 = [app.querySelector('.af-right'), app.querySelector('.af-bar-me')].filter(Boolean);
    const 가자 = async () => { let 한번 = 설정; for (const z of 자리들) { const 칸 = document.createElement('span'); 칸.className = 'af-me'; z.appendChild(칸); const r = await window.내정보줄.붙이기(칸, 한번); if (r && !한번.나) 한번 = { ...설정, 나: r.원본 }; } };
    if (window.내정보줄) return 가자();
    const j = document.createElement('script'); j.src = (내주소 || '').replace(/32\/admin-frame\.js(\?.*)?$/, '36/my-bar.js'); j.onload = 가자; document.head.appendChild(j);
  }

  function 만들기(붙일곳, o = {}) {
    모양넣기();
    const 메뉴 = o.메뉴 || [];
    let 묶음 = null;
    const 단추들 = 메뉴.map((m) => {
      let h = '';
      if (m.묶음 && m.묶음 !== 묶음) { 묶음 = m.묶음; h += '<div class="af-grp">' + esc(m.묶음) + '</div>'; }
      return h + '<button type="button" class="af-btn" data-id="' + esc(m.id) + '">' + esc(m.이름) + '</button>';
    }).join('');
    const app = document.createElement('div'); app.className = 'af-app';
    app.innerHTML =
      '<div class="af-bar"><button type="button" class="af-menu" aria-label="메뉴 열기">☰ 메뉴</button><div class="af-now">' + esc(o.제목) + '</div>' + (o.내정보 ? '<div class="af-bar-me"></div>' : '') + '</div>' +
      '<div class="af-dim"></div>' +
      '<nav class="af-side" aria-label="메뉴"><div class="af-brand af-logo">' + 로고(o) + '</div>' +
      단추들 + (o.아래 ? '<div class="af-foot">' + o.아래 + '</div>' : '') + '</nav>' +
      '<main class="af-main">' + (o.위쪽줄 === false ? '' : '<header class="af-top"><h1 class="af-title">' + esc(o.제목) + '</h1><div class="af-right">' + (o.오른쪽위 || '') + '</div></header>') +
      '<div class="af-in"></div></main>';
    붙일곳.appendChild(app);
    if (o.내정보) 내정보붙이기(app, o.내정보);
    const 열림 = (on) => app.classList.toggle('af-open', on);
    app.querySelector('.af-menu').onclick = () => 열림(!app.classList.contains('af-open'));
    app.querySelector('.af-dim').onclick = () => 열림(false);
    app.querySelector('.af-side').addEventListener('click', (e) => {
      const b = e.target.closest('.af-btn'); if (!b) return;
      열림(false);
      if (o.고르면) o.고르면(b.dataset.id);
    });
    function 고름(id) {
      let 이름 = o.제목;
      for (const b of app.querySelectorAll('.af-btn')) { const on = b.dataset.id === id; b.classList.toggle('on', on); if (on) 이름 = b.textContent; }
      app.querySelector('.af-now').textContent = 이름;
      const t = app.querySelector('.af-title'); if (t) t.textContent = 이름;
    }
    return { 본문: app.querySelector('.af-in'), 고름, 닫기: () => 열림(false), 틀: app };
  }

  function 팝업(html, 단추 = []) {
    모양넣기();
    const bg = document.createElement('div'); bg.className = 'af-pop-bg';
    bg.innerHTML = '<div class="af-pop" role="dialog" aria-modal="true">' + html + '<div class="af-pop-foot"></div></div>';
    const foot = bg.querySelector('.af-pop-foot');
    for (const d of [...단추, { 글: '닫기' }]) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = d.글; if (d.pri) b.className = 'af-pri';
      b.onclick = async () => { if (d.할일) { b.disabled = true; const r = await Promise.resolve(d.할일(bg)).catch(() => false); b.disabled = false; if (r === false) return; } bg.remove(); };
      foot.appendChild(b);
    }
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    return bg;
  }

  function 카드(c = {}) {
    const d = document.createElement('div'); d.className = 'af-card';
    d.innerHTML = '<b>' + esc(c.제목) + '</b>' + (c.한줄 ? '<div class="af-one">' + esc(c.한줄) + '</div>' : '') + (c.자세히 ? '<button type="button" class="af-more">&gt; 자세히</button>' : '');
    if (c.자세히) d.querySelector('.af-more').onclick = () => 팝업(c.자세히);
    return d;
  }

  window.관리자틀 = { 만들기, 팝업, 카드, esc };
})();
