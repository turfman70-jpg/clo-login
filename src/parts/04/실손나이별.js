/* 🏥 실손의료보험 보험나이별 보험료 (손해보험협회 실손의료보험 보험료 비교공시) — 2026-12-15 총괄 지시(사장님 "둘 다 지시해")
   - 화면: https://kpub.knia.or.kr/productDisc/lostHealth/lostHealthDisclosure.do  (같은 주소로 POST · 보험나이 1개씩 · 손보 10 + 생보 7개사 · 표준화(5세대) · 노후 · 유병력자)
   - 받는 나이: 태아 · 0 ~ 100세 (102번) · 요청 사이 쉬기(기본 8초 · MS_PRICE_GAP_MS)
   - 저장: 자료폴더/실손나이별.json  { 형식, 받은때, 기준일, 출처, 나이: { "40": [[회사, 업권, 구분, 상품, 전남, 전여, 후남, 후여, 인상남, 인상여, 변경일, 비고, 예정이율], …] }, 인상률손해율 }
     (상품 한 줄 = 협회 표의 합계 줄 · 5세대는 '기본형 + 특별약관1 + 특별약관2' 합계, 유병력자 · 간편 · 노후는 '(기본형)' 합계)
   - 보험료표.json 의 실손 종류 상품에 나이별 { 나이: { 남, 여 } } · 변경일 · 예정이율을 붙임 (40세 공시 보험료가 같거나 이름이 같은 상품) · 못 찾은 상품은 새 줄로 더함(실손공시: true)
   - 직전 3년 보험료 인상률 · 손해율 (같은 화면 '바로가기' lostHealthIncreaseRate.do · 일반 / 노후) 도 함께 받음
   - 보내는 것은 회사 · 가입유형 · 담보 · 성별 · 나이 선택값뿐 (고객 정보 없음) */
"use strict";
const fs = require("fs");
const path = require("path");

const 손보 = "https://kpub.knia.or.kr";
const 화면 = `${손보}/productDisc/lostHealth/lostHealthDisclosure.do`;
const 인상화면 = `${손보}/productDisc/lostHealth/lostHealthIncreaseRate.do`;
const 회사들 = { 손보: ["N01", "N02", "N03", "N05", "N08", "N09", "N10", "N11", "N66", "N71"], 생보: ["L01", "L03", "L04", "L05", "L42", "L71", "L74"] };
const 나이들 = ["태아", ...Array.from({ length: 101 }, (_, i) => String(i))];

/* 협회 화면에서 '전체 선택'을 누른 상태 그대로 (총괄 확인 2026-12-15) */
function 보낼값(나이) {
  const q = [["INIT_PAGE", "N"], ["P_CODE_ALL", "Y"], ["P_CODE_KNIA", "Y"], ...회사들.손보.map((c) => ["P_CODE", c]), ["P_CODE_KLIA", "Y"], ...회사들.생보.map((c) => ["P_CODE", c]),
    ["JOIN_TYPE_ALL", "Y"], ...["10", "7", "9"].map((c) => ["JOIN_TYPE", c]),
    ["MORTGAGE_ALL", "Y"], ["MORTGAGE_STANDARD", "Y"], ["MORTGAGE_SICK", "Y"], ["MORTGAGE_ELDER", "Y"],
    ...["21", "22", "23", "24", "25", "26", "27", "28", "7", "8", "9", "10", "14", "15", "16", "17"].map((c) => ["MORTGAGE", c]),
    ["GENDER_ALL", "Y"], ["GENDER", "M"], ["GENDER", "W"], ["AGE", 나이], ["summary", "A"]];
  return q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
}

const 칸글 = (h) => String(h).replace(/<!--[\s\S]*?-->/g, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&middot;/g, "·").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, " ").trim();
const 수 = (s) => { const t = String(s || "").replace(/[,\s원%]/g, ""); if (!t || t === "-") return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
const 가장큰표 = (html) => (String(html).match(/<table[\s\S]*?<\/table>/g) || []).sort((a, b) => b.length - a.length)[0] || "";

/* 한 나이의 응답 → 합계 줄들 (상세 담보 줄에서 예정이율만 가져옴) */
function 나이표읽기(html) {
  const 표 = 가장큰표(html), 몸 = (표.match(/<tbody[\s\S]*?<\/tbody>/g) || []).join("");
  const 줄들 = 몸.match(/<tr[\s\S]*?<\/tr>/g) || [], 결과 = [], 이율 = new Map();
  for (const tr of 줄들) {
    const 칸 = (tr.match(/<td[\s\S]*?<\/td>/g) || []).map(칸글);
    if (/colspan/i.test(tr)) {   // 합계 줄: 회사 · 업권 · (구성)상품명 · 전남 · 전여 · 후남 · 후여 · 인상남 · 인상여 · 변경일 · 비고
      if (칸.length < 10) continue;
      const m = /^(5세대)?\(([^)]*)\)\s*(.+)$/.exec(칸[2]);
      if (!m) continue;
      const 세대 = m[1] || "", 구성 = m[2].replace(/\s+/g, " ").trim(), 상품 = m[3].trim();
      // 5세대는 전체 합계 줄만, 그 밖(유병력자 · 간편 · 노후)은 기본형 줄만
      if (세대 ? 구성 !== "기본형 + 특별약관1 + 특별약관2" : 구성 !== "기본형") continue;
      결과.push([칸[0], 칸[1], 세대 ? "5세대 표준화" : "", 상품, 수(칸[3]), 수(칸[4]), 수(칸[5]), 수(칸[6]), 칸[7] === "-" ? null : 칸[7], 칸[8] === "-" ? null : 칸[8], 칸[9] || null, 칸[10] || null, null]);
    } else if (칸.length >= 12) {   // 담보 줄: 회사 · 업권 · 가입유형 · 상품명 · 선택담보 · 자기부담금 · 예정이율 …
      const 율 = 칸.find((x) => /^\d+(\.\d+)?%$/.test(x));
      if (율 && !이율.has(칸[0] + "|" + 칸[3])) 이율.set(칸[0] + "|" + 칸[3], 율);
      if (/유병력자|노후|간편/.test(칸[2]) && 결과.length) { const 끝 = 결과[결과.length - 1]; if (!끝[2] && 끝[0] === 칸[0]) 끝[2] = 칸[2]; }
    }
  }
  for (const r of 결과) { if (!r[2]) r[2] = /노후/.test(r[3]) ? "노후" : /유병력|간편/.test(r[3]) ? "유병력자 · 간편" : ""; r[12] = 이율.get(r[0] + "|" + r[3]) || [...이율].find(([k]) => k.startsWith(r[0] + "|") && 정리(k.split("|")[1]) === 정리(r[3]))?.[1] || null; }
  return 결과;
}

/* 직전 3년 인상률 · 손해율 (회사 · 담보마다) — 회사 칸은 rowspan 이라 이어 씀 */
function 인상표읽기(html) {
  const 표 = (String(html).match(/<table[\s\S]*?<\/table>/g) || [])[1] || "";
  const 머리 = ((표.match(/<thead[\s\S]*?<\/thead>/) || [""])[0].match(/<th[\s\S]*?<\/th>/g) || []).map(칸글).map((x) => x.replace(/\s*(asc|desc)\s*/g, "").trim());
  const 해 = 머리.filter((x) => /^\d{4}년$/.test(x)).map((x) => x.slice(0, 4));   // 인상률 3년 + 손해율 3년
  const 줄들 = ((표.match(/<tbody[\s\S]*?<\/tbody>/g) || []).join("").match(/<tr[\s\S]*?<\/tr>/g)) || [];
  const 결과 = []; let 회사 = "", 남은 = 0, 특이 = "";
  for (const tr of 줄들) {
    const tds = tr.match(/<td[\s\S]*?<\/td>/g) || [];
    let 칸 = tds.map(칸글);
    if (남은 <= 0 && 칸.length) { 회사 = 칸[0]; const rs = /rowspan="?(\d+)/i.exec(tds[0]); 남은 = rs ? Number(rs[1]) : 1; 칸 = 칸.slice(1); if (칸.length > 7) 특이 = 칸[칸.length - 1]; else 특이 = ""; }
    남은--;
    const 숫자칸 = 칸.slice(1, 7).map(수);
    if (!칸[0] || 숫자칸.every((x) => x == null)) continue;
    const 담보 = 칸[0].replace(/\*.*$/, "").replace(/\(3대비급여.*$/, "").trim();
    결과.push({ 회사, 담보, 인상률: Object.fromEntries(해.slice(0, 3).map((y, i) => [y, 숫자칸[i]])), 손해율: Object.fromEntries(해.slice(3, 6).map((y, i) => [y, 숫자칸[3 + i]])), 특이: 특이 || null });
  }
  return 결과;
}

/* 이름 맞추기: 띄어쓰기 · (무) · 무배당 · 갱신형 · 괄호 기호를 뺌 */
const 정리 = (s) => String(s || "").replace(/\(무\)|무배당|갱신형|\s|[(),·._\-\[\]]/g, "").toLowerCase();
const 회사정리 = (s) => String(s || "").replace(/^NH/, "").replace(/\s/g, "");

/* 저장한 나이별 자료 → 실손 종류 상품 목록에 붙임 (옛 실손공시 줄은 지우고 다시 만듦) */
function 붙이기(실손, 나이자료) {
  if (!실손 || !나이자료 || !나이자료.나이) return 실손;
  const 묶음 = new Map();   // 회사|상품 → { 줄, 나이별 }
  for (const [나이, 줄들] of Object.entries(나이자료.나이)) {
    for (const r of 줄들) {
      const k = 회사정리(r[0]) + "|" + 정리(r[3]);
      let x = 묶음.get(k); if (!x) { x = { 줄: r, 나이별: {} }; 묶음.set(k, x); }
      if (r[6] != null || r[7] != null) x.나이별[나이] = { 남: r[6], 여: r[7] };
      if (나이 === "40" || !x.줄40) { if (나이 === "40") x.줄40 = r; }
    }
  }
  const 상품 = (실손.상품 || []).filter((p) => !p.실손공시).map((p) => { const { 나이별, 변경일, 예정이율, ...q } = p; return q; });
  const 쓴 = new Set();
  for (const p of 상품) {
    const 기준 = String(p.기준나이 || 40);
    let 찾음 = null;
    for (const [k, x] of 묶음) {
      if (쓴.has(k)) continue;
      const v = x.나이별[기준];
      const 같은값 = v && p.남 != null && p.여 != null && v.남 === p.남 && v.여 === p.여;
      const 가 = 정리(p.상품), 나 = 정리(x.줄[3]);
      const 같은이름 = 회사정리(p.회사).includes(회사정리(x.줄[0]).slice(0, 2)) && (가 === 나 || (나.length > 8 && 가.includes(나)) || (가.length > 8 && 나.includes(가)));
      if (같은값 || 같은이름) { 찾음 = [k, x]; if (같은이름) break; }
    }
    if (!찾음) continue;
    쓴.add(찾음[0]);
    const r = 찾음[1].줄40 || 찾음[1].줄;
    p.나이별 = 찾음[1].나이별; p.변경일 = r[10] || null; p.예정이율 = r[12] || null;
  }
  for (const [k, x] of 묶음) {   // 지금 표에 없는 상품 → 새 줄
    if (쓴.has(k)) continue;
    const r = x.줄40 || x.줄, v = x.나이별["40"] || null;
    상품.push({ 협회: r[1] === "생보" ? "생명보험협회" : "손해보험협회", 회사: r[0], 상품: r[3], 남: v ? v.남 : null, 여: v ? v.여 : null, 기준나이: v ? 40 : null,
      조건: "실손 보험료 비교공시 (보험나이별)", 구분: r[2] || null, 갱신: null, 보장: [], 나이별: x.나이별, 변경일: r[10] || null, 예정이율: r[12] || null, 실손공시: true, 들어온날: 나이자료.기준일 });
  }
  const 출처 = (실손.출처 || []).filter((x) => x.협회 !== "손해보험협회 실손 보험료 비교공시");
  출처.push({ 협회: "손해보험협회 실손 보험료 비교공시", 이름: "손해보험협회 실손의료보험 보험료 비교공시 (보험나이별 · 손보 · 생보)", 화면 });
  return { ...실손, 상품, 출처, 나이별받은때: 나이자료.받은때, 나이별기준일: 나이자료.기준일, 인상률손해율: 나이자료.인상률손해율 || null };
}

/* 받기 — 가져오기(주소, 옵션) · 쉬기(ms) · 쉬는시간() 은 보험료.js 것을 받아 씀 */
async function 모두받기(도구, 기록 = () => {}) {
  const { 가져오기, 쉬기, 쉬는시간 } = 도구;
  const 나이 = {}, 문제 = [];
  let 처음 = true;
  for (const n of 나이들) {
    if (!처음) await 쉬기(쉬는시간()); 처음 = false;
    try {
      const html = await 가져오기(화면, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: 보낼값(n), 시간: 120000 });
      const 줄 = 나이표읽기(html);
      if (줄.length) 나이[n] = 줄;
      if (n === "태아" || Number(n) % 10 === 0) 기록(`실손 나이별 ${n}${n === "태아" ? "" : "세"} ${줄.length}개 상품`);
    } catch (e) { 문제.push(`${n}: ${e.message}`); 기록(`실손 나이별 ${n} 받지 못함: ${e.message}`); }
  }
  const 인상률손해율 = { 화면: 인상화면, 설명: "직전 3년 보험료 인상률(직전연도말 대비) · 직전 3년 손해율(경과손해율 = 발생손해액 ÷ 경과보험료)" };
  for (const [키, 노후] of [["일반", ""], ["노후", "Y"]]) {
    await 쉬기(쉬는시간());
    try {
      const html = await 가져오기(인상화면, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `IS_ELDER=${노후}&COMPANY_ALL=1&P_CODE=${encodeURIComponent([...회사들.손보, ...회사들.생보].join(","))}&TYPE=Y`, 시간: 120000 });
      인상률손해율[키] = 인상표읽기(html);
    } catch (e) { 문제.push(`인상률 · 손해율(${키}): ${e.message}`); }
  }
  return { 형식: 1, 나이, 인상률손해율, 문제 };
}

function 파일(폴더) { return path.join(폴더, "실손나이별.json"); }
function 읽기(폴더) { try { return JSON.parse(fs.readFileSync(파일(폴더), "utf8")); } catch (e) { return null; } }
function 저장(폴더, 자료) {
  fs.mkdirSync(폴더, { recursive: true });
  fs.writeFileSync(파일(폴더) + ".tmp", JSON.stringify(자료));
  fs.renameSync(파일(폴더) + ".tmp", 파일(폴더));
}

module.exports = { 화면, 인상화면, 나이들, 보낼값, 나이표읽기, 인상표읽기, 붙이기, 모두받기, 읽기, 저장, 파일, _시험: { 정리, 회사정리 } };
