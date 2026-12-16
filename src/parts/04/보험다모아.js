/* 🛒 보험다모아 (생명보험협회 · 손해보험협회가 함께 운영하는 온라인 보험슈퍼마켓 https://www.e-insmarket.or.kr) 상품 보험료 — 2026-12-15 총괄 추가 지시(사장님)
   - 나이를 넣는 화면(실손 5세대 · 유병력자 실손 · 암 · 종신 · 정기 · 해외 · 국내여행): 남 · 여 × 보험나이 0 ~ 100세 를 하나씩 받음 → 상품마다 나이별 { 나이: { 남, 여 } }
   - 나이를 넣지 않는 화면(질병 · 상해 · 운전자 · 어린이 · 화재 · 간병 · 치아 · 반려동물 · 골프 · 유학생 · 저축 · 연금): 화면이 보여 주는 대표 조건(예: 40세 남자) 그대로 한 번
   - 연금 · 연금저축: 화면이 30 · 40세 · 남 · 여만 고를 수 있어 그 넷을 받음 · 저축성은 환급률(%)
   - 자동차보험은 본인인증이 필요해 받지 않음
   - 요청 사이 쉬기 (기본 8초 · MS_PRICE_GAP_MS) · 한 번에 하나씩
   - 보내는 값: 종류 · 성별 · 그 나이에 맞춘 생년월일(오늘에서 나이만큼 뺀 날 · 실제 고객 정보 아님)
   - 저장: 자료폴더/보험다모아.json { 형식, 받은때, 기준일, 출처, 종류: { 키: { 이름, 화면, 나이형, 값종류, 상품: [...] } } } */
"use strict";
const fs = require("fs");
const path = require("path");

const 주소 = "https://www.e-insmarket.or.kr";
const 출처 = { 이름: "보험다모아 (생명보험협회 · 손해보험협회 온라인 보험슈퍼마켓)", 화면: 주소 };
const 회사코드 = ["N01", "N02", "N03", "N05", "N08", "N09", "N10", "N11", "N66", "N71", "L01", "L03", "L04", "L05", "L71", "L74"];
const 나이0to100 = Array.from({ length: 101 }, (_, i) => i);

/* 생년월일: 오늘 기준 정확히 N년 전 같은 날 → 만 N세 = 보험나이 N세 */
function 생일(나이, 오늘 = new Date(Date.now() + 9 * 3600e3)) {
  const y = 오늘.getUTCFullYear() - 나이, m = 오늘.getUTCMonth() + 1, d = Math.min(오늘.getUTCDate(), 28);
  return `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`;
}
const 실손몸 = (코드, 구분들) => (성, 나이) => [["prdtSmlClsCd", 코드], ...회사코드.map((c) => ["insrCmpyCd", c]), ...구분들.map((c) => ["joinScrtDivCd", c]),
  ["sexDiv", 성 === "남" ? "M" : "L"], ["sex", 성 === "남" ? "M" : "L"], ["age", 나이], ["startDt", 생일(나이)]];
const 성별몸 = (이름칸, 남, 여, 생일칸 = "birthday", 더 = []) => (성, 나이) => [...더, ["enterType", "A"], ["page", "1"], ["pageSize", "500"], ["sexDiv", ""],
  [이름칸, 성 === "남" ? 남 : 여], [생일칸, 생일(나이)], ["age", 나이], ["ordering", "ASC"]];
const 보장몸 = (메뉴) => () => [["menuId", 메뉴], ["prdtSmlClsCd", 메뉴], ["enterType", "A"], ["page", "1"], ["pageSize", "500"], ["rgtMgntCd", ""], ["ordering", "ASC"], ["renewalCd", ""]];

/* 종류 (키 = 우리 보험료 표 종류 키 · 같은 키에 여러 화면을 합침) */
const 화면들 = [
  { 키: "실손", 구분: "실손의료보험(5세대)", 길: "/mins/search.knia", 화면: "/mins/minsInsList.knia?prdtSmlClsCd=G004", 나이: 나이0to100, 몸: 실손몸("G004", ["A", "B", "E", "F", "G", "H", "I", "J"]) },
  { 키: "실손", 구분: "유병력자 실손의료보험", 길: "/mins/search.knia", 화면: "/mins/minsInsList.knia?prdtSmlClsCd=G002", 나이: 나이0to100, 몸: 실손몸("G002", ["A", "B", "C", "D", "E", "F", "G"]) },
  { 키: "암", 구분: "암보험", 길: "/cancerIns/cancerInsList.knia", 나이: 나이0to100,
    몸: (성, 나이) => [["menuId", ""], ["prdtSmlClsCd", "D001"], ["enterType", "A"], ["page", "1"], ["pageSize", "500"], ["sexDiv", ""], ["sex", 성 === "남" ? "1" : "2"], ["birthday", 생일(나이)], ["age", 나이],
      ["renewTypeA", "C1"], ["renewTypeB", "C2"], ["indemnityTypeA", "1"], ["indemnityType", "2"], ["rgtMgntCd", ""], ["ordering", "ASC"]] },
  { 키: "종신", 구분: "종신보험", 길: "/wholeIns/wholeInsList.knia", 나이: 나이0to100, 몸: 성별몸("sexType", "M", "F", "birthday", [["sexNm", "GRNT_ENTR_AMT_"], ["renewalCd", ""]]) },
  { 키: "정기", 구분: "정기보험", 길: "/tempIns/tempInsList.knia", 나이: 나이0to100, 몸: 성별몸("sexType", "M", "F", "birthday", [["sexNm", "GRNT_ENTR_AMT_"], ["renewalCd", ""]]) },
  { 키: "여행", 구분: "해외여행자보험", 길: "/tripIns/tripInsList.knia", 나이: 나이0to100, 몸: 성별몸("sexType", "M", "F", "startDt", [["prdtSmlClsCd", "H001"]]) },
  { 키: "여행", 구분: "국내여행자보험", 길: "/tripIns/tripInsList.knia", 나이: 나이0to100, 몸: 성별몸("sexType", "M", "F", "startDt", [["prdtSmlClsCd", "H002"]]) },
  { 키: "여행", 구분: "유학생보험", 길: "/tripIns/tripInsList.knia", 몸: () => [["prdtSmlClsCd", "H003"], ["enterType", "A"], ["page", "1"], ["pageSize", "500"], ["ordering", "ASC"]] },
  { 키: "건강", 구분: "질병보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C001") },
  { 키: "상해", 구분: "상해보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C003") },
  { 키: "운전자", 구분: "운전자보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C004") },
  { 키: "어린이", 구분: "어린이/태아보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C005") },
  { 키: "화재", 구분: "화재/재물보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C008") },
  { 키: "간병", 구분: "간병/치매보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C012") },
  { 키: "치아", 구분: "치아보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C013") },
  { 키: "반려동물", 구분: "반려동물보험(강아지)", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C015") },
  { 키: "반려동물", 구분: "반려동물보험(고양이)", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("C016") },
  { 키: "골프", 구분: "골프보험", 길: "/guaranteeIns/guaranteeInsList.knia", 몸: 보장몸("D001") },
  { 키: "저축", 구분: "금리연동저축보험", 길: "/saveInsu/search.knia", 저축: true, 몸: () => [["prdtSmlClsCd", "E001"], ["enterType", "A"], ["insrMatnPerd", "10"], ["payPeriod", "10"], ["ordering", "ASC"], ["rgtMgntCd", ""]] },
  { 키: "저축", 구분: "금리확정저축보험", 길: "/saveInsu/search.knia", 저축: true, 몸: () => [["prdtSmlClsCd", "E002"], ["enterType", "A"], ["insrMatnPerd", "10"], ["ordering", "ASC"], ["rgtMgntCd", ""]] },
  { 키: "저축", 구분: "변액(유니버셜)저축보험", 길: "/saveInsu/search.knia", 저축: true, 몸: () => [["prdtSmlClsCd", "E004"], ["enterType", "A"], ["insrMatnPerd", "10"], ["payPeriod", "10"], ["ordering", "ASC"]] },
  { 키: "연금", 구분: "변액연금보험", 길: "/saveInsu/search.knia", 저축: true, 몸: () => [["prdtSmlClsCd", "E003"], ["enterType", "A"], ["insrMatnPerd", "20"], ["ordering", "ASC"]] },
  { 키: "연금", 구분: "연금보험(세제비적격)", 길: "/pensionIns/search.knia", 저축: true, 나이: [30, 40], 몸: (성, 나이) => [["prdtSmlClsCd", "B002"], ["enterType", "A"], ["sex", 성 === "남" ? "M" : "F"], ["age", 나이], ["monthPrem", "100000"], ["paydate", "10"], ["insrMatnPerd", "20"]] },
  { 키: "연금저축", 구분: "연금저축보험(세제적격)", 길: "/pensionIns/search.knia", 저축: true, 나이: [30, 40], 몸: (성, 나이) => [["prdtSmlClsCd", "B001"], ["enterType", "A"], ["sex", 성 === "남" ? "M" : "F"], ["age", 나이], ["monthPrem", "100000"], ["paydate", "10"], ["insrMatnPerd", "20"]] },
];
const 종류이름 = { 실손: "실손의료보험", 암: "암보험", 종신: "종신보험", 정기: "정기보험", 여행: "여행자보험", 건강: "질병보험", 상해: "상해보험", 운전자: "운전자보험", 어린이: "어린이/태아보험",
  화재: "화재/재물보험", 간병: "간병/치매보험", 치아: "치아보험", 반려동물: "반려동물보험", 골프: "골프보험", 저축: "저축보험", 연금: "연금보험", 연금저축: "연금저축보험" };

const 풀기 = (s) => String(s || "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n));
const 글 = (h) => 풀기(String(h).replace(/<!--[\s\S]*?-->/g, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
const 수 = (s) => { const t = String(s || "").replace(/[,\s원%]/g, ""); if (!/^-?\d+(\.\d+)?$/.test(t)) return null; return Number(t); };

/* 결과 화면 → 상품 줄 (tr[data-prdt-cd] · 회사 = 로고 그림 이름) */
function 목록읽기(html, 저축 = false) {
  const s = String(html), 결과 = [];
  const 줄들 = s.match(/<tr[^>]*data-prdt-cd="[^"]+"[^>]*>[\s\S]*?<\/tr>/g) || [];
  for (const tr of 줄들) {
    const 코드 = /data-prdt-cd="([^"]+)"/.exec(tr)[1];
    const 회사 = 풀기((/<img[^>]*src="\/img\/company\/[^"]*"[^>]*alt="([^"]*)"/.exec(tr) || /class="tag_bizdiv[^"]*">([^<]*)</.exec(tr) || [])[1] || "").trim();
    const 상품 = 글((/<td[^>]*class="prod[^"]*"[^>]*>[\s\S]*?<p(?: class="com_product")?>([\s\S]*?)<\/p>/.exec(tr) || [])[1] || "");
    const 칸 = (tr.replace(/<div class="more_btn"[\s\S]*?<\/div>/g, "").match(/<td[^>]*>[\s\S]*?<\/td>/g) || []).map((td) => ({ 원: td, 글: 글(td) }));
    const 연령 = (칸.find((c) => /^\d+\s*~\s*\d+$/.test(c.글)) || {}).글 || null;
    const 지수 = 수((/<span class="num">\s*([\d.]+)\s*<\/span>/.exec(tr) || [])[1]);
    const 비고 = 풀기((/data-rmk ?="([^"]*)"/.exec(tr) || /class="rmk_list">\s*<li[^>]*>\s*<span>([^<]*)</.exec(tr) || [])[1] || "").replace(/<\/?br\s*\/?>/gi, " ").replace(/\s+/g, " ").trim() || null;
    const 링크 = (/data-url="([^"]+)"/.exec(tr) || [])[1] || null;
    const 보장 = [...tr.matchAll(/<span class="kind">([\s\S]*?)<\/span>\s*<span class="cost">([\s\S]*?)<\/span>/g)].slice(0, 8).map((m) => ({ 이름: 글(m[1]), 금액: 글(m[2]) }));
    let 값 = null, 이율 = null;
    if (저축) {   // 저축 · 연금: 공시이율 · … · 납입 · 환급금 · 환급률(%) — '더보기' 바로 앞 소수
      const 숫자칸 = 칸.map((c) => c.글).filter((t) => /^\d{1,3}\.\d+$/.test(t));
      값 = 수((/<span class="re_rate">([\s\S]*?)<\/span>/.exec(tr) || [])[1]) ?? (숫자칸.length ? Number(숫자칸[숫자칸.length - 1]) : null); 이율 = 숫자칸.length > 1 ? Number(숫자칸[0]) : null;
    } else 값 = 수((/<td[^>]*class="total_cost"[^>]*>([\s\S]*?)<\/td>/.exec(tr) || [])[1]);
    // 보장범위지수: 보험료 칸(total_cost) 바로 다음 칸이 숫자면 (암보험 화면 '보장범위지수' 칸) — 2026-12-15 창고 37
    let 보장범위지수 = null;
    { const k = 칸.findIndex((c) => /class="total_cost"/.test(c.원)); const 다음 = k >= 0 && 칸[k + 1] ? 칸[k + 1].글 : ""; if (/^\d+(\.\d+)?$/.test(다음)) 보장범위지수 = Number(다음); }
    if (!회사 || !상품) continue;
    const 키 = `${코드}|${상품}|${보장.map((b) => b.이름 + b.금액).join(",")}|${비고 || ""}`;
    결과.push({ 키, 코드, 회사, 상품, 값, 이율, 연령, 지수, 가격지수: 지수, 보장범위지수, 지수기준: 보장범위지수 != null ? { 성별: null, 나이: null, 글: "보험다모아 표시 보장범위지수 (상품 대표 조건)" } : null, 비고: 비고 && 비고.slice(0, 300), 링크, 보장 });
  }
  return 결과;
}
const 전체수 = (html) => { const m = /총\s*<strong>\s*([\d,]+)/.exec(String(html)); return m ? Number(m[1].replace(/,/g, "")) : null; };

/* 한 화면 받기 */
async function 화면받기(곳, 도구, 기록) {
  const { 가져오기, 쉬기, 쉬는시간 } = 도구;
  const 상품 = new Map(), 성들 = 곳.나이 ? ["남", "여"] : ["남"], 나이들 = 곳.나이 || [null];
  let 받음 = 0, 문제 = [];
  for (const 성 of 성들) for (const 나이 of 나이들) {
    await 쉬기(쉬는시간());
    try {
      const 값들 = 곳.몸(성, 나이), 몸글 = (쪽) => 값들.map(([k, v]) => `${k}=${encodeURIComponent(k === "page" ? 쪽 : v)}`).join("&");
      const 받기 = (쪽) => 가져오기(주소 + 곳.길, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: 몸글(쪽), 시간: 90000 });
      const html = await 받기(1);
      const 줄 = 목록읽기(html, 곳.저축), 전체 = 전체수(html);
      // 여러 쪽이면 다음 쪽도 (쪽 칸이 있는 화면만 · 최대 10쪽)
      for (let 쪽 = 2; 값들.some(([k]) => k === "page") && 전체 != null && 줄.length < 전체 && 쪽 <= 10; 쪽++) {
        await 쉬기(쉬는시간());
        const 더 = 목록읽기(await 받기(쪽), 곳.저축); if (!더.length) break; 줄.push(...더);
      }
      받음++;
      for (const r of 줄) {
        let p = 상품.get(r.키);
        if (!p) { p = { ...r, 구분: 곳.구분, 나이별: 곳.나이 ? {} : null }; delete p.값; delete p.키; 상품.set(r.키, p); }
        if (곳.나이) { (p.나이별[나이] = p.나이별[나이] || {})[성] = r.값; }
        else p[성] = r.값;
      }
      if (나이 == null || 나이 % 20 === 0) 기록(`보험다모아 ${곳.구분}${나이 != null ? ` ${성} ${나이}세` : ""} ${줄.length}개${전체 != null && 전체 > 줄.length ? ` (전체 ${전체}개 중)` : ""}`);
    } catch (e) { 문제.push(`${곳.구분} ${성 || ""} ${나이 ?? ""}: ${e.message}`); }
  }
  // 나이형: 대표 값(남 · 여) = 40세(없으면 가장 가까운 나이)
  for (const p of 상품.values()) if (p.나이별) {
    const 나이 = Object.keys(p.나이별).map(Number); if (!나이.length) continue;
    const n = 나이.reduce((a, b) => (Math.abs(b - 40) < Math.abs(a - 40) ? b : a));
    p.남 = p.나이별[n].남 ?? null; p.여 = p.나이별[n].여 ?? null; p.기준나이 = n;
  }
  return { 상품: [...상품.values()], 받음, 문제 };
}

async function 모두받기(도구, 기록 = () => {}, 고를 = null) {
  const 종류 = {}, 문제 = [];
  for (const 곳 of 화면들) {
    if (고를 && !고를.includes(곳.키)) continue;
    const r = await 화면받기(곳, 도구, 기록);
    문제.push(...r.문제);
    const k = 종류[곳.키] || (종류[곳.키] = { 이름: 종류이름[곳.키] || 곳.키, 화면: [], 나이형: false, 값종류: 곳.저축 ? "환급률" : "보험료", 상품: [] });
    k.화면.push({ 구분: 곳.구분, 주소: 주소 + (곳.화면 || 곳.길), 받음: r.받음, 상품수: r.상품.length });
    if (곳.나이 && 곳.나이.length > 2) k.나이형 = true;
    k.상품.push(...r.상품);
  }
  return { 형식: 1, 종류, 문제 };
}

function 파일(폴더) { return path.join(폴더, "보험다모아.json"); }
function 읽기(폴더) { try { return JSON.parse(fs.readFileSync(파일(폴더), "utf8")); } catch (e) { return null; } }
function 저장(폴더, 자료) { fs.mkdirSync(폴더, { recursive: true }); fs.writeFileSync(파일(폴더) + ".tmp", JSON.stringify(자료)); fs.renameSync(파일(폴더) + ".tmp", 파일(폴더)); }

/* 보험료 표 종류에 붙이기: 보험다모아 상품을 다모아: true 로 더함(옛 다모아 줄은 지우고 다시) · 협회 공시실 줄은 상세용으로 그대로 */
function 붙이기(보험료자료, 다모아, 받을곳 = null) {
  if (!보험료자료 || !다모아 || !다모아.종류) return 보험료자료;
  const 종류 = { ...(보험료자료.종류 || {}) };
  for (const [k, v] of Object.entries(다모아.종류)) {
    const 옛 = 종류[k] || { 이름: v.이름, 출처: [], 기준일: 다모아.기준일, 값종류: v.값종류, 상품: [] };
    const 상품 = (옛.상품 || []).filter((p) => !p.다모아).concat(v.상품.map((p) => ({
      협회: "보험다모아", 회사: p.회사, 상품: p.상품, 남: p.남 ?? null, 여: p.여 ?? null, 기준나이: p.기준나이 ?? null, 나이별: p.나이별 || null,
      조건: p.비고 || p.구분, 구분: p.구분, 갱신: null, 보장: p.보장 || [], 가입연령: p.연령, 가격지수: p.지수,
      보장범위지수: p.보장범위지수 ?? null, 지수기준: p.보장범위지수 != null ? { 성별: null, 나이: null, 글: "보험다모아 표시 보장범위지수 (상품 대표 조건)" } : null, 공시이율: p.이율, 링크: p.링크, 다모아: true })));
    const 출처들 = (옛.출처 || []).filter((x) => x.협회 !== "보험다모아").concat([{ 협회: "보험다모아", 이름: 출처.이름, 화면: (v.화면[0] || {}).주소 || 주소 }]);
    종류[k] = { ...옛, 이름: 옛.이름 || v.이름, 상품, 출처: 출처들, 다모아기준일: 다모아.기준일, 다모아나이형: !!v.나이형 };
  }
  return { ...보험료자료, 종류 };
}

module.exports = { 주소, 출처, 화면들, 종류이름, 생일, 목록읽기, 전체수, 모두받기, 붙이기, 읽기, 저장, 파일 };
