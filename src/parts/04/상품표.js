/* 🗂️ [공통 부품 창고 04 · 원본] 보험사 · 상품 표 (공통 · 2026-12-09 마이설계 modules/products 에서 창고로 이사 · 2026-12-09 사장님 결정: 스텝 · 마이설계 둘 다 쓰는 공통 자료, 이 한 곳이 계속 받음)
   받는 곳 (공개 공시 · 키 없음)
   - 생명보험협회 상품비교공시 엑셀 내려받기: 보장성 11종 + 저축성 4종 (판매일자 = 판매 시작)
   - 손해보험협회 상품공시 목록(disclosureList.do): 장기보장성 13종 + 실손 3종 + 장기저축성 2종 + 연금저축
   - 변액보험: 생명보험협회 변액보험 상품비교공시 6종 · 자동차보험: 손해보험협회 자동차보험 상품공시(보험사별 상품 이름) — 2026-12-09 추가
   - 읽는 부품은 보험 분석 모듈 것을 같이 씀 (modules/insurance/보험료자료.js 읽는부품)
   규칙 (867과 같음): 월 1회 · 같은 상품(협회 · 보험사 · 상품명)은 건너뜀 · 새 상품만 추가 · 목록에서 없어지면 '판매 중지?' 표시만(지우지 않음) · 요청 사이 쉬기
   id = "P" + sha1(협회|보험사|상품명) 앞 12자리 → 상품명이 그대로면 늘 같은 id
   저장: <자료폴더>/products/상품표.json { 형식, 받은때, 기준일, 새로들어온, 판매중지, 문제, 상품: [...] } */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const 부품 = require("./읽기부품.js");   // 협회 표 읽기 (마이설계 보험료자료.js 복사본)

let 자료폴더 = path.join(__dirname, "자료");
function 자료폴더정하기(f) { 자료폴더 = f; 캐시 = null; }   // 창고 server.js 가 도구.자료폴더 로 정함
const 폴더 = () => 자료폴더;
const 파일 = () => path.join(폴더(), "상품표.json");
const 생보 = "https://pub.insure.or.kr", 손보 = "https://kpub.knia.or.kr";

// 받을 곳 (종류 = 공통 종류 이름 · 세부 = 협회 분류 이름)
const 생보곳 = [
  ["024400010001", "assurance", "종신", "종신보험"], ["024400010002", "assurance", "정기", "정기보험"], ["024400010003", "assurance", "건강", "질병보험"],
  ["024400010004", "assurance", "암", "암보험"], ["024400010005", "assurance", "CI", "CI보험"], ["024400010006", "assurance", "상해", "상해보험"],
  ["024400010007", "assurance", "어린이", "어린이보험"], ["024400010008", "assurance", "실손", "실손의료보험"], ["024400010009", "assurance", "치아", "치아보험"],
  ["024400010010", "assurance", "간병", "간병/치매보험"], ["024400010011", "assurance", "기타", "기타보험"],
  ["024400020001", "saving", "연금저축", "연금저축"], ["024400020002", "saving", "연금", "연금보험"], ["024400020003", "saving", "저축", "저축보험"], ["024400020004", "saving", "교육", "교육보험"],
  // 변액보험 (2026-12-09 추가 · 생명보험협회 변액보험 상품비교공시) — 성공곳 키가 겹치지 않게 코드 앞에 V-
  ["024400010001", "assurance", "변액", "변액종신보험", true], ["024400010002", "assurance", "변액", "변액정기보험", true], ["024400010005", "assurance", "변액", "변액CI보험", true],
  ["024400020002", "saving", "변액", "변액연금보험", true], ["024400020003", "saving", "변액", "변액저축보험", true], ["024400020004", "saving", "변액", "변액교육보험", true],
].map(([코드, 길, 종류, 세부, 변액]) => ({ 협회: "생명보험협회", 코드: 변액 ? "V-" + 코드 : 코드, 공시코드: 코드, 길, 종류, 세부, 변액: !!변액 }));
const 손보곳 = [
  [1, "PB13", "운전자", "상해(운전자)보험"], [1, "PB14", "상해", "상해(기타)보험"], [1, "PB22", "암", "암보험"], [1, "PB16", "간병", "간병보험"],
  [1, "PB12", "종합", "종합보험"], [1, "PB18", "비용", "비용보험"], [1, "ELDERLY", "고령자", "고령자보험"], [1, "PB17", "기타", "기타보험"],
  [1, "PB11", "화재", "화재보험"], [1, "PB24", "어린이", "어린이보험"], [1, "PB27", "반려동물", "반려동물보험"], [1, "PB15", "건강", "질병보험"], [1, "PB25", "치아", "치아보험"],
  [3, "PB28", "실손", "실손의료보험"], [3, "PB23", "실손", "실손의료보험"], [3, "PB21", "실손", "실손의료보험"],
  [2, "PC11", "저축", "장기화재 및 종합보험(저축성)"], [2, "PC12", "저축", "장기상해보험 및 기타(저축성)"], [4, "PC99", "연금저축", "연금저축"],
].map(([탭, 코드, 종류, 세부]) => ({ 협회: "손해보험협회", 탭, 코드, 종류, 세부 }));
const 받을곳 = [...생보곳, ...손보곳];
const 종류순서 = ["종신", "정기", "건강", "암", "CI", "상해", "운전자", "어린이", "실손", "치아", "간병", "고령자", "종합", "비용", "화재", "반려동물", "자동차", "연금", "연금저축", "저축", "교육", "변액", "기타"];

const 한국 = () => new Date(Date.now() + 9 * 3600e3);
const 오늘 = () => 한국().toISOString().slice(0, 10);
const 지금 = () => 한국().toISOString().slice(0, 19).replace("T", " ");
const 정리 = (s) => String(s || "").replace(/\s+/g, " ").trim();
const 날짜 = (s) => { const m = /(\d{4})[-.\/]?(\d{2})[-.\/]?(\d{2})/.exec(String(s || "")); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
const 키 = (협회, 보험사, 상품명) => `${협회}|${정리(보험사)}|${정리(상품명)}`;
const 아이디 = (k) => "P" + crypto.createHash("sha1").update(k).digest("hex").slice(0, 12);

// 한 곳 받기 → [{ 협회, 보험사, 상품명, 종류, 세부, 채널, 판매시작, 코드, 공시화면, 보험사주소 }]
async function 한곳(곳) {
  if (곳.자동차) return 자동차한곳(곳);
  if (곳.협회 === "생명보험협회") {
    const 앞 = `${생보}/compareDis/${곳.변액 ? "variableInsrn/" : ""}prodCompare`;
    const 주소 = 곳.길 === "saving" ? `${앞}/saving/excelDownload.do` : `${앞}/assurance/excelDownloadNew.do`;
    const html = await 부품.가져오기(주소, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `search_columnArea=simple&search_prodGroup=${곳.공시코드}`, 시간: 120000 });
    const 줄 = 곳.길 === "saving" ? 부품.생보저축성(html) : 부품.생보보장성(html);
    const 화면 = `${앞}/${곳.길}/${곳.길 === "saving" ? "list" : "listNew"}.do?search_prodGroup=${곳.공시코드}`;
    return 줄.map((p) => ({ 협회: 곳.협회, 보험사: 정리(p.회사), 상품명: 정리(p.상품), 종류: 곳.종류, 세부: 곳.세부, 채널: p.채널 || null, 판매시작: 날짜(p.판매일), 코드: 곳.코드, 공시화면: 화면, 보험사주소: null }));
  }
  const 글 = await 부품.가져오기(`${손보}/popup/disclosureList.do`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
    body: `tabType=${곳.탭}&tptyCode=${곳.코드}&refreshYn=&detailYn=&pCode=&channel=&prdNm=&payNm=&payReason=`, 시간: 120000 });
  const 화면 = `${손보}/popup/disclosurePopup.do?tabType=${곳.탭}&tptyCode=${곳.코드}`;
  return 부품.손보목록(글).map((x) => ({ 협회: 곳.협회, 보험사: 정리(x.P_CODE_NM), 상품명: 정리(x.TP_NAME), 종류: 곳.종류, 세부: 곳.세부, 채널: x.TP_NEW_CHANNEL || x.TP_CHANNEL || null,
    판매시작: null, 코드: x.TP_CODE || 곳.코드, 공시화면: 화면, 보험사주소: /^https?:\/\//.test(String(x.TP_URL || "")) ? String(x.TP_URL) : null }));
}

/* 자동차보험 (2026-12-09 추가) — 손해보험협회 자동차보험 상품공시(carProductType.do)는 보험사를 골라야 그 회사 자동차보험 상품(개인용 · 업무용 · 영업용 · 이륜 등)이 나옴
   ① 첫 화면에서 보험사 목록(pCode) 읽기 → ② 보험사마다 한 번씩(요청 사이 쉬기) 상품 이름(<caption>상품명 (담보종목병, 특별약관명, 비고)</caption>) 읽기 */
const 자동차화면 = `${손보}/carInsuranceDisc/product/carProductType.do`;
async function 자동차보험사목록() {
  const html = await 부품.가져오기(자동차화면, { 시간: 60000 });
  const 칸 = (/<select[^>]*name="pCode"[^>]*>([\s\S]*?)<\/select>/.exec(html) || [])[1] || "";
  return [...칸.matchAll(/<option[^>]*value="([A-Z0-9]+)"[^>]*>([^<]+)</g)].map((m) => ({ 협회: "손해보험협회", 자동차: true, 코드: "CAR-" + m[1], pCode: m[1], 보험사: 정리(m[2]), 종류: "자동차", 세부: "자동차보험" }));
}
async function 자동차한곳(곳) {
  const html = await 부품.가져오기(자동차화면, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `pCode=${곳.pCode}`, 시간: 60000 });
  const 이름들 = [...new Set([...html.matchAll(/<caption>((?:(?!<\/?caption)[\s\S])*?)\s*\(담보종목병, 특별약관명, 비고\)\s*<\/caption>/g)].map((m) => 정리(부품.칸글(m[1]))).filter(Boolean))];
  return 이름들.map((이름) => ({ 협회: 곳.협회, 보험사: 곳.보험사, 상품명: 이름, 종류: "자동차", 세부: /이륜/.test(이름) ? "이륜자동차보험" : /영업용/.test(이름) ? "영업용자동차보험" : /업무용/.test(이름) ? "업무용자동차보험" : /개인용/.test(이름) ? "개인용자동차보험" : "자동차보험",
    채널: /다이렉트|TM|직판|CM/.test(이름) ? "다이렉트(TM · CM)" : null, 판매시작: null, 코드: 곳.코드, 공시화면: 자동차화면, 보험사주소: null }));
}

/* 막이: 표의 다른 칸이 밀려 들어온 줄은 상품으로 넣지 않음 (2026-12-09 · 변액저축 표의 유지기간 "3년" 줄이 보험사로 들어갔던 일)
   보험사 = 숫자만 · "숫자+년/개월/세/%/원" · 금액 모양 · 한 글자 / 상품명 = 금액("50,000,000 원") · 숫자만 → 이상한 줄 */
function 이상한줄(p) {
  const 사 = 정리(p.보험사), 명 = 정리(p.상품명);
  return !사 || !명 || 사.length < 2 || /^[\d,.\s]+(년|개월|세|%|원|만원)?$/.test(사) || /^[\d,.\s]+(원|만원|%)?$/.test(명);
}

// 합치기: 같은 키는 건너뜀(종류만 더함) · 새 키만 추가 · 이번에 받기에 성공한 곳(협회 · 코드)에서 안 보이면 '판매 중지?'
function 합치기(옛 = [], 새줄 = [], 날 = 오늘(), 성공곳 = null) {
  const 새 = new Map();
  for (const p of 새줄) {
    if (!p.보험사 || !p.상품명 || 이상한줄(p)) continue;
    const k = 키(p.협회, p.보험사, p.상품명), x = 새.get(k);
    if (x) { if (!x.종류들.includes(p.종류)) x.종류들.push(p.종류); if (!x.판매시작 && p.판매시작) x.판매시작 = p.판매시작; continue; }
    새.set(k, { ...p, 종류들: [p.종류] });
  }
  const 결과 = [], 옛키 = new Set();
  let 새로 = 0;
  for (const p of 옛) {
    const k = 키(p.협회, p.보험사, p.상품명); 옛키.add(k);
    const n = 새.get(k);
    if (n) {   // 그대로 있음 → 옛 자료 유지 · 마지막본날만 새로 · 다시 나타나면 표시 뗌 · 종류 더함
      const { 판매중지, 판매중지날, ...q } = p;
      결과.push({ ...q, 종류들: [...new Set([...(p.종류들 || [p.종류]), ...n.종류들])], 마지막본날: 날 });
    } else if (!p.판매중지 && (!성공곳 || (p.받은곳 || []).some((c) => 성공곳.has(c)))) 결과.push({ ...p, 판매중지: true, 판매중지날: 날 });
    else 결과.push(p);
  }
  for (const [k, n] of 새) {
    if (옛키.has(k)) continue;
    결과.push({ id: 아이디(k), 협회: n.협회, 보험사: n.보험사, 상품명: n.상품명, 종류: n.종류, 종류들: n.종류들, 세부: n.세부, 채널: n.채널, 판매시작: n.판매시작,
      처음본날: 날, 마지막본날: 날, 판매중지: false, 판매중지날: null, 받은곳: [],
      공시화면: n.공시화면, 보험사주소: n.보험사주소 });
    새로++;
  }
  // 받은곳(어느 공시 목록에서 봤는지)도 갱신 — 판매 중지? 판단에 씀
  const 곳들 = new Map();
  for (const x of 새줄) { const k = 키(x.협회, x.보험사, x.상품명); if (!곳들.has(k)) 곳들.set(k, new Set()); 곳들.get(k).add(`${x.협회}:${곳코드(x)}`); }
  for (const p of 결과) { const s = 곳들.get(키(p.협회, p.보험사, p.상품명)); if (s) p.받은곳 = [...new Set([...(p.받은곳 || []), ...s])]; if (p.판매중지 == null) p.판매중지 = false; }
  return { 상품: 결과, 새로, 중지: 결과.filter((p) => p.판매중지).length };
}
const 곳코드 = (x) => x.곳코드 || x.코드;

const 쉬는시간 = () => { const n = Number(process.env.MS_PRICE_GAP_MS); return Number.isFinite(n) && n >= 0 ? n : 8000; };
const 쉬기 = (ms) => new Promise((r) => setTimeout(r, ms));
// 받기 기록: 창고 자료폴더/받기기록.jsonl (한 줄 = 한 번 · 최근 500줄) — 마이설계 877 은 이 기록을 /api/m/products/log 로 읽음
const 받기기록 = { 남기기(x) { try { const f = path.join(폴더(), "받기기록.jsonl"); fs.mkdirSync(폴더(), { recursive: true });
  fs.appendFileSync(f, JSON.stringify({ 때: 지금(), 번호: 867, ...x }) + "\n"); const 줄 = fs.readFileSync(f, "utf8").split("\n").filter(Boolean);
  if (줄.length > 500) fs.writeFileSync(f, 줄.slice(-500).join("\n") + "\n"); } catch (e) {} },
  읽기(n = 50) { try { return fs.readFileSync(path.join(폴더(), "받기기록.jsonl"), "utf8").split("\n").filter(Boolean).slice(-n).map((l) => JSON.parse(l)).reverse(); } catch (e) { return []; } } };

let 받는중 = null, 진행 = null;
async function 모두받기(기록 = () => {}, 방법 = "다시 받기") {
  if (받는중) return 받는중;
  받는중 = (async () => {
    const 이전 = 읽기(), 줄 = [], 문제 = [], 성공곳 = new Set(), 날 = 오늘();
    const 곳들 = [...받을곳];
    try { 곳들.push(...(await 자동차보험사목록())); await 쉬기(쉬는시간()); }   // 자동차보험: 보험사 목록부터 (실패하면 자동차만 빠짐)
    catch (e) { 문제.push(`손해보험협회 자동차보험 보험사 목록: ${e.message}`); }
    진행 = { 시작: 지금(), 끝낸곳: 0, 전체: 곳들.length };
    for (let i = 0; i < 곳들.length; i++) {
      const 곳 = 곳들[i];
      if (i) await 쉬기(쉬는시간());
      try {
        const r = await 한곳(곳);
        r.forEach((x) => (x.곳코드 = 곳.코드));
        줄.push(...r); 성공곳.add(`${곳.협회}:${곳.코드}`); 기록(`${곳.협회} ${곳.세부} ${r.length}줄`);
      } catch (e) { 문제.push(`${곳.협회} ${곳.세부}: ${e.message}`); 기록(`${곳.협회} ${곳.세부} 받지 못함: ${e.message}`); }
      진행.끝낸곳 = i + 1;
    }
    if (!줄.length) {
      받기기록.남기기({ 번호: 867, 자료: "보험사 · 상품 표", 성공: false, 출처: "생명보험협회 · 손해보험협회", 방법, 오류: 문제[0] || "받지 못함" });
      throw new Error("협회 상품 목록을 하나도 받지 못했습니다. (" + (문제[0] || "") + ")");   // 지난 파일은 그대로
    }
    const 합 = 합치기((이전 && 이전.상품) || [], 줄, 날, 성공곳);
    const 자료 = { 형식: 1, 받은때: 지금(), 기준일: 날, 새로들어온: 합.새로, 판매중지: 합.중지, 문제, 상품: 합.상품 };
    fs.mkdirSync(폴더(), { recursive: true });
    fs.writeFileSync(파일() + ".tmp", JSON.stringify(자료));
    fs.renameSync(파일() + ".tmp", 파일());
    캐시 = null;
    받기기록.남기기({ 번호: 867, 자료: "보험사 · 상품 표", 건수: 합.새로, 성공: true, 출처: `생명보험협회 · 손해보험협회 (전체 ${합.상품.length}개 중 새 상품 수)`, 방법, ...(문제.length ? { 오류: "못 받은 곳: " + 문제.length + "곳" } : {}) });
    return 자료;
  })();
  try { return await 받는중; } finally { 받는중 = null; 진행 = null; }
}

let 캐시 = null;
function 읽기() {
  try {
    const st = fs.statSync(파일());
    if (캐시 && 캐시.때 === st.mtimeMs) return 캐시.자료;
    const 자료 = JSON.parse(fs.readFileSync(파일(), "utf8"));
    캐시 = { 때: st.mtimeMs, 자료 };
    return 자료;
  } catch (e) { return null; }
}
// 밖으로 내보내는 칸 (받은곳 같은 속 칸은 뺌)
const 내보내기 = (p) => ({ id: p.id, 협회: p.협회, 보험사: p.보험사, 상품명: p.상품명, 종류: p.종류, 종류들: p.종류들 || [p.종류], 세부: p.세부 || null, 채널: p.채널 || null,
  판매시작: p.판매시작 || null, 처음본날: p.처음본날 || null, 마지막본날: p.마지막본날 || null, 판매중지: !!p.판매중지, 판매중지날: p.판매중지날 || null, 공시화면: p.공시화면 || null, 보험사주소: p.보험사주소 || null });

function 요약(자료 = 읽기()) {
  const 상품 = (자료 && 자료.상품) || [];
  const 종류 = 종류순서.map((k) => ({ 종류: k, 상품수: 상품.filter((p) => (p.종류들 || [p.종류]).includes(k)).length })).filter((x) => x.상품수);
  return { 있음: !!자료, 받은때: 자료 ? 자료.받은때 : null, 기준일: 자료 ? 자료.기준일 : null, 전체: 상품.length, 판매중: 상품.filter((p) => !p.판매중지).length,
    새로들어온: 자료 ? 자료.새로들어온 || 0 : 0, 판매중지: 상품.filter((p) => p.판매중지).length, 보험사수: new Set(상품.map((p) => p.보험사)).size, 종류, 문제: (자료 && 자료.문제) || [],
    받는중: !!받는중, 진행, 출처: "생명보험협회 상품비교공시 · 손해보험협회 상품공시 (공개 자료)" };
}

module.exports = { 받을곳, 종류순서, 모두받기, 읽기, 요약, 내보내기, 받는중: () => !!받는중, 파일, 자료폴더정하기, 기록: (n) => 받기기록.읽기(n), _시험: { 합치기, 아이디, 키, 날짜, 이상한줄, 자동차보험사목록, 자동차한곳 } };
