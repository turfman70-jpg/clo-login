// 원본: 공통부품창고 35 비밀번호 규칙 — 복사해 쓸 때 이 줄을 남기고, 고칠 때는 창고 원본을 고친 뒤 복사본도 똑같이.
// 모든 프로그램 공통 비밀번호 규칙 (사장님 결정 2026-12-11 "8자리 이상 + 숫자 · 문자 · 특수문자 모두")
//   · '문자' = 영문 · 한글 모두 인정 (사장님 2026-12-12 "영어나 한글로 뭘 쳐도 비밀번호가 인식한다는 거지")
//   · 띄어쓰기는 특수문자로 치지 않음 (사장님 2026-12-12 "띄어쓰기는 안 씁니다. 가.")
// 브라우저: <script src=".../p/35/pw-rule.js"></script> → 비밀번호규칙.검사(값) → null(통과) 또는 안내 글 · 비밀번호규칙.안내 (칸 옆에 보일 글)
// Node:     const 비밀번호규칙 = require('./pw-rule'); 비밀번호규칙.검사(값)
// 기준을 바꾸려면 검사(값, { 최소, 숫자, 문자, 특수 }) — 클로 로그인 규칙(GET /api/auth/rules 의 pw_min · pw_digit · pw_letter · pw_special)을 그대로 넘기면 됨
(function (root) {
  'use strict';
  var 기본 = { 최소: 8, 숫자: true, 문자: true, 특수: true };
  var 숫자 = /[0-9]/;
  var 문자 = /[A-Za-z\u3131-\u318E\uAC00-\uD7A3]/;            // 영문 + 한글(자모 · 완성형)
  var 특수 = /[^0-9A-Za-z\u3131-\u318E\uAC00-\uD7A3\s]/;     // 숫자 · 문자 · 띄어쓰기가 아닌 것
  function 맞춤(o) {
    o = o || {};
    return {
      최소: Number(o.최소 != null ? o.최소 : o.pw_min != null ? o.pw_min : 기본.최소) || 기본.최소,
      숫자: (o.숫자 != null ? o.숫자 : o.pw_digit != null ? o.pw_digit : 기본.숫자) !== false,
      문자: (o.문자 != null ? o.문자 : o.pw_letter != null ? o.pw_letter : 기본.문자) !== false,
      특수: (o.특수 != null ? o.특수 : o.pw_special != null ? o.pw_special : 기본.특수) !== false,
    };
  }
  function 안내글(o) {
    var r = 맞춤(o), 칸 = [r.최소 + '자리 이상'];
    if (r.숫자) 칸.push('숫자'); if (r.문자) 칸.push('문자'); if (r.특수) 칸.push('특수문자');
    return 칸.join(' · ');
  }
  function 검사(값, o) {
    var r = 맞춤(o), s = String(값 == null ? '' : 값);
    var 빠짐 = (s.length < r.최소) || (r.숫자 && !숫자.test(s)) || (r.문자 && !문자.test(s)) || (r.특수 && !특수.test(s));
    if (s.length > 200) return '비밀번호가 너무 깁니다';
    return 빠짐 ? '비밀번호는 ' + 안내글(r) + '를 모두 넣어 주세요' : null;
  }
  var 부품 = { 검사: 검사, 안내글: 안내글, 안내: 안내글(), 기본: 기본 };
  if (typeof module !== 'undefined' && module.exports) module.exports = 부품;
  else root.비밀번호규칙 = 부품;
})(typeof window !== 'undefined' ? window : this);
