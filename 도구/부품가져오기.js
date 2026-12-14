// 창고 부품(원본)을 클로 로그인으로 복사 — 클로 로그인이 모든 프로그램에 /api/auth/parts/… 로 내줌 (사장님 2026-12-14 "부속화시켜서 나머지들이 갖다 쓰게")
//   쓰는 법: 클로로그인 폴더에서  node 도구/부품가져오기.js  → npm test → 커밋 · 올리기 (합친 서버 자동 올리기가 웹에 반영)
'use strict';
const fs = require('fs');
const path = require('path');
const 창고 = path.join(__dirname, '..', '..', '공통부품창고', '부품');
const 여기 = path.join(__dirname, '..', 'src');
const 목록 = [
  ['32_관리자화면틀/web/admin-frame.js', 'parts/32-admin-frame.js'],
  ['32_관리자화면틀/web/admin-frame.css', 'parts/32-admin-frame.css'],
  ['35_비밀번호규칙/web/pw-rule.js', 'auth/pw-rule.js'],
  ['36_내정보줄/web/my-bar.js', 'parts/36-my-bar.js'],
  // 화면 권한 한곳 (창고 33 · 사장님 2026-12-14 "창마다 볼 수 있는 권한을 지정하는 부품") — 판단 · API · 사장님 지정 화면
  ['33_화면권한/lib/permissions.js', 'screen-center/permissions.js'],
  ['33_화면권한/lib/screen-grants.js', 'screen-center/screen-grants.js'],
  ['33_화면권한/lib/center.js', 'screen-center/center.js'],
  ['33_화면권한/lib/center-routes.js', 'screen-center/center-routes.js'],
  ['33_화면권한/lib/center-client.js', 'parts/33-center-client.js'],
  ['33_화면권한/web/screen-center.js', 'parts/33-screen-center.js'],
  ['33_화면권한/web/screen-center.html', 'parts/33-screen-center.html'],
];
module.exports = 목록;
if (require.main === module) {
  for (const [a, b] of 목록) {
    const 새 = fs.readFileSync(path.join(창고, a)), 곳 = path.join(여기, b);
    const 같음 = fs.existsSync(곳) && Buffer.compare(fs.readFileSync(곳), 새) === 0;
    if (!같음) { fs.mkdirSync(path.dirname(곳), { recursive: true }); fs.writeFileSync(곳, 새); }
    console.log((같음 ? '같음 ' : '복사 ') + a + ' → src/' + b);
  }
}
