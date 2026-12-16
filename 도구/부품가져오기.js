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
  // 04 보험사 · 상품 목록 (읽기만 · 웹 스텝 · 마이설계가 불러 씀 · 2026-12-14) — 코드 + 이 PC 창고가 받은 자료
  ['04_보험사상품목록/server.js', 'parts/04/server.js'],
  ['04_보험사상품목록/상품표.js', 'parts/04/상품표.js'],
  ['04_보험사상품목록/보험료.js', 'parts/04/보험료.js'],
  ['04_보험사상품목록/읽기부품.js', 'parts/04/읽기부품.js'],
  ['04_보험사상품목록/실손나이별.js', 'parts/04/실손나이별.js'],   // 보험료.js 가 부름 (2026-12-16)
  ['04_보험사상품목록/보험다모아.js', 'parts/04/보험다모아.js'],
  ['04_보험사상품목록/보험사정보.json', 'parts/04/보험사정보.json'],
  ['../자료/04_보험사상품목록/상품표.json', 'parts/04-data/상품표.json'],
  ['../자료/04_보험사상품목록/보험료표.json', 'parts/04-data/보험료표.json'],
];
module.exports = 목록;
if (require.main === module) {
  for (const [a, b] of 목록) {
    const 새 = fs.readFileSync(path.join(창고, a)), 곳 = path.join(여기, b);
    fs.mkdirSync(path.dirname(곳), { recursive: true });
    const 같음 = fs.existsSync(곳) && Buffer.compare(fs.readFileSync(곳), 새) === 0;
    if (!같음) { fs.mkdirSync(path.dirname(곳), { recursive: true }); fs.writeFileSync(곳, 새); }
    console.log((같음 ? '같음 ' : '복사 ') + a + ' → src/' + b);
  }
}
