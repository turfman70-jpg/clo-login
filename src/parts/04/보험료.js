/* 💰 [공통 부품 창고 04 · 원본] 보험료 표 받기 — 2026-12-10 사장님 지시로 마이설계 서버/modules/insurance/보험료자료.js 에서 창고로 이사
   (읽기 부품 생보보장성 · 생보저축성 · 손보목록 도 이 파일이 원본 → 읽기부품.js 는 여기서 꺼내 씀)
   마이설계 쪽 보험료자료.js 는 '창고로 이사함' 표시 + 창고가 꺼졌을 때 안 사본 읽기용으로 남음 */
/* 💰 보험료 표 자료 (서버 · 공통) — 생명보험협회 · 손해보험협회 상품비교공시를 받아 한 파일로 저장
   2026-12-05 사장님 결정: 앱 안에 협회 공시 보험료 표를 보여 줌 (출처 · 기준일 표시, '추천' · '유리' 같은 말 쓰지 않음)
   - 생명보험협회(pub.insure.or.kr): 공식 [엑셀다운로드] 주소(excelDownloadNew.do · saving/excelDownload.do)를 그대로 받음 (엑셀 = HTML 표)
   - 손해보험협회(kpub.knia.or.kr): [엑셀다운로드]가 화면 표를 그대로 엑셀로 바꾸는 방식이라, 그 표가 받는 자료(disclosureList.do)를 받음
   - 받은 자료에는 고객 정보가 없음. 보내는 것도 종류 코드뿐.
   - 저장: <자료폴더>/insurance/보험료표.json  { 형식, 받은때, 기준일, 종류: { 암: { 이름, 출처:[…], 기준, 상품:[…] } } }
   - 같은 파일을 고객 앱 · 설계사 화면 · 관리자 창이 같이 읽음 → 다시 받으면 세 곳이 모두 바뀜
   2026-12-08 사장님 결정: 공개 자료라 저절로 받기 유지 · 월 1회 · 새 상품명만 추가(같은 이름은 건너뜀) · 없어진 상품은 '판매 중지?' 표시만 · 요청 사이 쉬기 */
const fs = require("fs");
const path = require("path");

let 폴더 = path.join(__dirname, "자료"), 파일 = path.join(폴더, "보험료표.json");
function 자료폴더정하기(f) { 폴더 = f; 파일 = path.join(f, "보험료표.json"); 캐시 = null; }   // 창고 server.js 가 도구.자료폴더 로 정함
const 생보 = "https://pub.insure.or.kr", 손보 = "https://kpub.knia.or.kr";
const 머리 = { "User-Agent": "Mozilla/5.0" };   // 머리글은 영문만 됨 · 고객 정보 없음

// 종류마다 받을 곳 (자동차는 점검 · 만기 도우미로 가므로 뺌)
const 받을곳 = {
  암: { 이름: "암보험", 생보: { 길: "assurance", 코드: "024400010004" }, 손보: [{ 탭: 1, 코드: "PB22" }] },
  건강: { 이름: "건강보험(질병)", 생보: { 길: "assurance", 코드: "024400010003" }, 손보: [{ 탭: 1, 코드: "PB15" }] },
  간병: { 이름: "간병 · 치매보험", 생보: { 길: "assurance", 코드: "024400010010" }, 손보: [{ 탭: 1, 코드: "PB16" }] },
  실손: { 이름: "실손의료보험", 생보: { 길: "assurance", 코드: "024400010008" }, 손보: [{ 탭: 3, 코드: "PB28" }, { 탭: 3, 코드: "PB23" }, { 탭: 3, 코드: "PB21" }] },
  종신: { 이름: "종신보험", 생보: { 길: "assurance", 코드: "024400010001" } },
  연금: { 이름: "연금보험", 생보: { 길: "saving", 코드: "024400020002" } },
  정기: { 이름: "정기보험", 생보: { 길: "assurance", 코드: "024400010002" } },
  화재: { 이름: "화재보험", 손보: [{ 탭: 1, 코드: "PB11" }] },
  운전자: { 이름: "운전자보험", 손보: [{ 탭: 1, 코드: "PB13" }] },
  // 2026-12-15 총괄 지시(사장님): 손보 장기보장성 팝업(disclosurePopup.do?tabType=1)의 나머지 종류 전부 + 장기저축성(tabType=2) · 연금저축(tabType=4) — 이름은 협회 화면 이름
  종합: { 이름: "종합보험", 손보: [{ 탭: 1, 코드: "PB12" }] },
  어린이: { 이름: "어린이보험", 손보: [{ 탭: 1, 코드: "PB24" }] },
  치아: { 이름: "치아보험", 손보: [{ 탭: 1, 코드: "PB25" }] },
  상해: { 이름: "상해보험", 손보: [{ 탭: 1, 코드: "PB14" }] },
  비용: { 이름: "비용보험", 손보: [{ 탭: 1, 코드: "PB18" }] },
  반려동물: { 이름: "반려동물보험", 손보: [{ 탭: 1, 코드: "PB27" }] },
  고령자: { 이름: "고령자보험", 손보: [{ 탭: 1, 코드: "ELDERLY" }] },
  기타: { 이름: "기타보험", 손보: [{ 탭: 1, 코드: "PB17" }] },
  손보저축: { 이름: "장기저축성보험(손보)", 손보: [{ 탭: 2, 코드: "PC11", 저축: true }, { 탭: 2, 코드: "PC12", 저축: true }] },
  연금저축: { 이름: "연금저축보험(손보)", 손보: [{ 탭: 4, 코드: "PC99", 저축: true }] },
};
const 환급률종류 = new Set(["연금", "손보저축", "연금저축"]);
const 종류순서 = Object.keys(받을곳);

/* ── 작은 도구 ── */
const 엔티티 = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", middot: "·", hellip: "…" };
const 풀기 = (s) => String(s || "").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&([a-z]+);/gi, (m, n) => 엔티티[n.toLowerCase()] ?? m);
const 칸글 = (h) => 풀기(String(h).replace(/<!--[\s\S]*?-->/g, "").replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const 원 = (s) => { const m = /^(-?[\d,]+)\s*원$/.exec(String(s || "").trim()); return m ? Number(m[1].replace(/,/g, "")) : null; };
const 숫자 = (v) => { if (v == null || v === "" || v === "-") return null; const n = Number(String(v).replace(/[,\s원%]/g, "")); return isFinite(n) ? n : null; };
const 자르기 = (s, n) => { s = String(s || "").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
function 기준나이(글) {   // 공시 문구에서 보험료 기준 나이 (예: "ㆍ40세, 100세만기 20년납 기준" · "보험가격지수 기준 : 남/여 40세")
  const t = String(글 || ""), 나 = "(?<!\\d)(\\d{1,2})세(?!\\s*만기)";
  const 차례 = [new RegExp(`보험료[^:：.]{0,14}기준\\s*[:：][^가-힣]{0,3}[^.]{0,90}?${나}`), new RegExp(`^\\s*[ㆍ·]?\\s*(?:남자?|여자?|남\\s*\\/\\s*여)?\\s*${나}\\s*[,(]`),
    new RegExp(`가격지수\\s*기준\\s*[:：][^.]{0,90}?${나}`), new RegExp(`(?:남\\s*\\/\\s*여|남자|여자)\\s*${나}`)];
  for (const r of 차례) { const m = r.exec(t); if (m) return Number(m[1]); }
  return null;
}
function 기준조건(글) {   // "40세, 100세만기 20년납 기준" 같은 첫 줄
  const m = /(\d{1,2}세\s*,[^ㆍ\n\r]{0,60}?기준)/.exec(String(글 || ""));
  return m ? m[1].replace(/\s+/g, " ").trim() : null;
}
async function 가져오기(주소, 옵션 = {}) {
  const 끊기 = new AbortController(), t = setTimeout(() => 끊기.abort(), 옵션.시간 || 60000);
  try {
    const r = await fetch(주소, { ...옵션, headers: { ...머리, ...(옵션.headers || {}) }, signal: 끊기.signal });
    if (!r.ok) throw new Error(`${주소} → ${r.status}`);
    return await r.text();
  } finally { clearTimeout(t); }
}

/* ── 생명보험협회 엑셀(HTML 표) 읽기 ── */
function 표줄들(html) {
  const b = html.slice(Math.max(0, html.search(/<table/i)));
  return b.split(/<tr[^>]*>/i).slice(1).map((r) => r.split(/<t[dh][^>]*>/i).slice(1).map(칸글));
}
function 생보보장성(html) {
  const 줄 = 표줄들(html), 상품 = [];
  let 지금 = null;
  // 보장범위지수 칸 이름 (머리 '가입금액 · 남자 · 여자 · 확정이율 · … · 남자 · 여자(보험가격지수) · [암진단 · 암입원 …] · 남자(부가보험료지수) …') — 2026-12-15 창고 37 보험상품비교가 씀
  const 머리 = 줄.find((c) => c[0] === "가입금액") || [];
  const 여자들 = 머리.map((x, k) => (x === "여자" ? k : -1)).filter((k) => k >= 0);
  const 범위이름 = [];
  if (여자들.length >= 2) for (let k = 여자들[1] + 1; k < 머리.length && 머리[k] !== "남자"; k++) 범위이름.push(머리[k]);
  const 퍼 = (x) => { const t = String(x || "").replace(/[%\s,]/g, ""); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
  for (const c of 줄) {
    if (c.length >= 15 && !/^(보험회사명|구분|가입금액)$/.test(c[0])) {   // 상품 첫 줄: 회사 · 상품 · 구분 · 급부 · … · 남 · 여 · … · 판매채널 · 판매일자 · 특이사항 · 대표번호
      const i = c.findIndex((x, k) => k >= 2 && 원(x) != null);
      const 끝 = c.length;
      지금 = { 협회: "생명보험협회", 회사: c[0], 상품: c[1], 남: null, 여: null, 갱신: c[끝 - 6] || null, 채널: c[끝 - 4] || null, 판매일: c[끝 - 3] || null, 특이: c[끝 - 2] || "", 보장: [] };
      if (i > 0) {
        지금.남 = 원(c[i]); 지금.여 = 원(c[i + 1]);
        // 보험료 남 · 여 → 금리 3칸 → 보험가격지수 남 · 여 → 보장범위지수(보장마다) (생명보험협회 상품비교공시 엑셀 칸 순서)
        지금.가격지수 = 퍼(c[i + 5]); 지금.가격지수여 = 퍼(c[i + 6]);
        const 범위 = 범위이름.map((이름, n) => [이름, 퍼(c[i + 7 + n])]).filter(([, v]) => v != null);
        if (범위.length) { 지금.보장범위지수 = 범위[0][1] || null; 지금.보장범위지수들 = Object.fromEntries(범위); }   // 0 = 주계약에 그 보장이 없음 → 빈칸
      }
      if (c[2] === "주계약") 지금.보장.push({ 이름: c[3], 금액: c[i - 1] || c[i - 2] || "" });
      상품.push(지금);
      continue;
    }
    if (!지금 || !c.length) continue;
    // 다음 줄들: [구분, 급부, 지급사유, 지급금액, (가입금액), (남, 여)]
    if (c[0] === "주계약" || c[0] === "특약") {
      const i = c.findIndex((x, k) => k >= 2 && 원(x) != null);
      if (c[0] === "주계약" && i > 0) { 지금.남 = (지금.남 || 0) + 원(c[i]); 지금.여 = (지금.여 || 0) + (원(c[i + 1]) || 0); }   // 주계약 보험료 합 (실손: 상해 + 질병)
      if (지금.보장.length < 8) 지금.보장.push({ 이름: c[1], 금액: (i > 0 ? c[i - 1] : c[c.length - 1]) || "", 특약: c[0] === "특약" });
    }
  }
  return 상품.filter((p) => p.회사 && p.상품).map((p) => {
    const 나 = 기준나이(p.특이) || 40;
    const 지수기준 = p.보장범위지수 != null ? { 성별: null, 나이: 나, 글: `생명보험협회 상품비교공시 보장범위지수(${범위이름[0] || "주 보장"} · 주계약 · ${나}세 대표 조건)` } : undefined;
    return { ...p, 기준나이: 나, 조건: "주계약 보험료", 특이: 자르기(p.특이, 400), ...(지수기준 ? { 지수기준 } : {}) };
  });
}
function 생보저축성(html) {   // 연금: 같은 납입보험료라 '10년 환급률'을 값으로 (남 · 여)
  const 줄 = 표줄들(html), 상품 = [];
  let 지금 = null;
  for (const c of 줄) {
    if (c.length >= 15 && !/^(보험회사명|유지기간|계약자적립액|확정이율)$/.test(c[0]) && !/^\d+\s*년?$/.test(c[0])) {   // 유지기간 칸은 "3" 또는 "3년"(변액 표) → 상품 첫 줄로 읽지 않음 (2026-12-09)
      const 끝 = c.length;
      지금 = { 협회: "생명보험협회", 회사: c[0], 상품: c[1], 월납: null, 남: null, 여: null, 채널: c[끝 - 4] || null, 판매일: c[끝 - 3] || null, 특이: c[끝 - 2] || "", 유지: [] };
      상품.push(지금);
      c.splice(0, 2);
    } else if (!지금 || !/^\d+\s*년?$/.test(c[0])) continue;
    // [유지기간, 납입보험료, 남 적립액, 남 적립률, 남 환급금, 여 적립액, 여 적립률, 여 환급금, …]
    const 년 = parseInt(c[0], 10), 낸 = 원(c[1]), 남환 = 원(c[4]), 여환 = 원(c[7]);
    if (년 === 1 && 낸) 지금.월납 = Math.round(낸 / 12);
    if (낸) 지금.유지.push({ 년, 낸, 남: 남환 != null ? Math.round((남환 / 낸) * 1000) / 10 : null, 여: 여환 != null ? Math.round((여환 / 낸) * 1000) / 10 : null });
  }
  return 상품.filter((p) => p.회사 && p.상품).map((p) => {
    const 십 = p.유지.find((x) => x.년 === 10) || p.유지[p.유지.length - 1] || {};
    return { 협회: p.협회, 회사: p.회사, 상품: p.상품, 남: 십.남 ?? null, 여: 십.여 ?? null, 값종류: "환급률", 유지년: 십.년 || null, 월납: p.월납, 채널: p.채널, 판매일: p.판매일,
      기준나이: 기준나이(p.특이) || null, 조건: 십.년 ? `${십.년}년 유지 때 해약환급률` : "해약환급률", 유지: p.유지.slice(0, 8), 특이: 자르기(p.특이, 400) };
  });
}

/* ── 손해보험협회 목록 자료 읽기 ({list:[{KEY:'값', …}]} — JSON 이 아닌 자바스크립트 모양이라 직접 읽음 · eval 쓰지 않음) ── */
function 손보목록(글) {
  let i = 0; const s = String(글);
  const 빈칸 = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  function 값() {
    빈칸();
    const c = s[i];
    if (c === "{") { i++; const o = {}; 빈칸(); if (s[i] === "}") { i++; return o; }
      for (;;) { 빈칸(); let k = ""; if (s[i] === "'" || s[i] === '"') k = 글자(); else { const m = /^[A-Za-z_$][\w$]*/.exec(s.slice(i, i + 80)); if (!m) throw new Error("손보 자료 모양이 다릅니다 (" + i + ")"); k = m[0]; i += k.length; }
        빈칸(); if (s[i++] !== ":") throw new Error("손보 자료 모양이 다릅니다 (:)"); o[k] = 값(); 빈칸();
        if (s[i] === ",") { i++; continue; } if (s[i] === "}") { i++; return o; } throw new Error("손보 자료 모양이 다릅니다 (})"); } }
    if (c === "[") { i++; const a = []; 빈칸(); if (s[i] === "]") { i++; return a; }
      for (;;) { a.push(값()); 빈칸(); if (s[i] === ",") { i++; continue; } if (s[i] === "]") { i++; return a; } throw new Error("손보 자료 모양이 다릅니다 (])"); } }
    if (c === "'" || c === '"') return 글자();
    const m = /^(-?\d+(?:\.\d+)?|true|false|null)/.exec(s.slice(i, i + 40));
    if (!m) throw new Error("손보 자료 모양이 다릅니다 (값 " + i + ")");
    i += m[0].length; return m[0] === "true" ? true : m[0] === "false" ? false : m[0] === "null" ? null : Number(m[0]);
  }
  function 글자() {
    const q = s[i++]; let r = "";
    while (i < s.length && s[i] !== q) { if (s[i] === "\\") { const n = s[i + 1]; r += n === "n" ? "\n" : n === "r" ? "\r" : n === "t" ? "\t" : n; i += 2; } else r += s[i++]; }
    i++; return r;
  }
  const v = 값();
  return Array.isArray(v && v.list) ? v.list : [];
}
function 손보상품(목록) {
  const 묶음 = new Map();
  for (const x of 목록) {
    const k = x.TP_CODE || `${x.P_CODE}|${x.TP_NAME}`;
    let p = 묶음.get(k);
    if (!p) {
      const 특이 = String(x.TP_ETC || "");
      p = { 협회: "손해보험협회", 회사: String(x.P_CODE_NM || "").trim(), 상품: String(x.TP_NAME || "").trim(), 남: 숫자(x.TP_M_BILL), 여: 숫자(x.TP_W_BILL),
        구분: x.TPTY_BRIEF || null, 채널: x.TP_NEW_CHANNEL || null, 갱신: x.RENEW_INS ? 칸글(x.RENEW_INS) || null : null, 기준나이: 기준나이(특이) || null,
        조건: 기준조건(특이) || "공시 예시 보험료", 특이: 자르기(특이.replace(/\r?\n/g, " "), 400), 보장: [] };
      묶음.set(k, p);
    }
    if (x.TP_PAY_NAME && p.보장.length < 8 && !p.보장.some((b) => b.이름 === x.TP_PAY_NAME)) p.보장.push({ 이름: String(x.TP_PAY_NAME).trim(), 금액: String(x.TP_PAY || "").trim() });
  }
  return [...묶음.values()].filter((p) => p.회사 && p.상품);
}

/* 손보 장기저축성 · 연금저축: 같은 상품이 경과기간(PERIOD · TP_PERIOD)마다 여러 줄 → 10년 줄의 해약환급률(환급금 ÷ 낸 보험료 × 100) · 남 · 여 (생보 연금과 같은 '10년 환급률') */
function 손보저축상품(목록) {
  const 앞 = (v) => { const n = Number(String(v ?? "").split("__")[0].replace(/,/g, "")); return Number.isFinite(n) ? n : null; };
  const 묶음 = new Map();
  for (const x of 목록) {
    const k = x.TP_CODE || `${x.P_CODE}|${x.TP_NAME}`;
    const 년 = 앞(x.PERIOD ?? x.TP_PERIOD), 낸남 = 앞(x.PAYMENT ?? x.TP_M_PAYMENT), 낸여 = 앞(x.PAYMENT ?? x.TP_W_PAYMENT ?? x.TP_M_PAYMENT);
    const 환남 = 앞(x.M_REFUND ?? x.TP_M_REFUND), 환여 = 앞(x.W_REFUND ?? x.TP_W_REFUND);
    let p = 묶음.get(k);
    if (!p) {
      const 특이 = String(x.TP_ETC || "");
      p = { 협회: "손해보험협회", 회사: String(x.P_CODE_NM || "").trim(), 상품: 칸글(String(x.TP_NAME || "").replace(/<i[\s\S]*?<\/i>/g, "")), 남: null, 여: null, 년: null,
        구분: x.TPTY_BRIEF || null, 채널: x.TP_NEW_CHANNEL || null, 갱신: null, 기준나이: 기준나이(특이) || null, 조건: "해약환급률", 특이: 자르기(특이.replace(/\r?\n/g, " "), 400), 보장: [] };
      묶음.set(k, p);
    }
    const 율 = (환, 낸) => (환 != null && 낸 > 0 ? Math.round(환 / 낸 * 1000) / 10 : null);
    // 10년 줄 우선 · 없으면 10년에 가장 가까운 줄
    if (년 != null && (p.년 == null || Math.abs(년 - 10) < Math.abs(p.년 - 10))) { p.년 = 년; p.남 = 율(환남, 낸남); p.여 = 율(환여, 낸여); p.조건 = `${년}년 유지 때 해약환급률`; }
  }
  return [...묶음.values()].filter((p) => p.회사 && p.상품).map(({ 년, ...p }) => p);
}

/* ── 받기 ── */
async function 생보받기(곳) {
  const 주소 = 곳.길 === "saving" ? `${생보}/compareDis/prodCompare/saving/excelDownload.do` : `${생보}/compareDis/prodCompare/assurance/excelDownloadNew.do`;
  const html = await 가져오기(주소, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: `search_columnArea=simple&search_prodGroup=${곳.코드}`, 시간: 120000 });
  return { 상품: 곳.길 === "saving" ? 생보저축성(html) : 생보보장성(html), 화면: `${생보}/compareDis/prodCompare/${곳.길}/${곳.길 === "saving" ? "list" : "listNew"}.do?search_prodGroup=${곳.코드}` };
}
async function 손보받기(곳) {
  const 글 = await 가져오기(`${손보}/popup/disclosureList.do`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8", "X-Requested-With": "XMLHttpRequest" },
    body: `tabType=${곳.탭}&tptyCode=${곳.코드}&refreshYn=&detailYn=&pCode=&channel=&prdNm=&payNm=&payReason=`, 시간: 120000 });
  return { 상품: 곳.저축 ? 손보저축상품(손보목록(글)) : 손보상품(손보목록(글)), 화면: `${손보}/popup/disclosurePopup.do?tabType=${곳.탭}&tptyCode=${곳.코드}` };
}
function 오늘() { const d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 10); }
function 지금() { const d = new Date(Date.now() + 9 * 3600e3); return d.toISOString().slice(0, 19).replace("T", " "); }

/* ── 새 상품만 더하기 (2026-12-08 사장님 결정: 월 1회 · 같은 상품명은 건너뜀 · 새 상품명만 추가 · 없어진 상품은 지우지 않고 '판매 중지?' 표시) ──
   같은 상품 = 협회 · 회사 · 상품명이 같은 것. 이번에 받기에 성공한 협회의 상품만 '판매 중지?'를 붙임(받지 못한 협회 상품은 그대로).
   다시 나타나면 '판매 중지?'를 뗌. 새로 들어온 상품에는 들어온날을 붙임. */
const 상품키 = (p) => `${p.협회}|${p.회사}|${p.상품}`.replace(/\s+/g, " ").trim();
function 합치기(옛 = [], 새 = [], 날 = 오늘(), 성공협회 = null) {
  const 새키 = new Set(새.map(상품키)), 옛키 = new Set(옛.map(상품키)), 상품 = [];
  const 새것 = new Map(새.map((p) => [상품키(p), p]));
  // 지수 칸은 공시가 바뀌면 따라감 (2026-12-15 · 창고 37) — 이름 · 보험료 같은 다른 칸은 옛 자료 그대로
  const 지수칸 = (n) => { const o = {}; for (const k of ["가격지수", "가격지수여", "보장범위지수", "보장범위지수들", "지수기준"]) if (n && n[k] !== undefined) o[k] = n[k]; return o; };
  for (const p of 옛) {
    if (새키.has(상품키(p))) { const { 판매중지, 판매중지날, ...q } = p; 상품.push({ ...q, ...지수칸(새것.get(상품키(p))) }); }                       // 그대로 있음 → 건너뜀(옛 자료 유지)
    else if (!p.판매중지 && (!성공협회 || 성공협회.has(p.협회))) 상품.push({ ...p, 판매중지: true, 판매중지날: 날 });   // 이번에 안 보임 → 표시만
    else 상품.push(p);
  }
  let 새로 = 0;
  for (const p of 새) if (!옛키.has(상품키(p))) { 상품.push({ ...p, 들어온날: 날 }); 새로++; }
  return { 상품, 새로, 중지: 상품.filter((p) => p.판매중지).length };
}

// 협회 서버 부담 줄이기: 요청은 한 번에 하나씩, 사이에 쉬는 시간(기본 8초 · 시험은 MS_PRICE_GAP_MS 로 줄임)
const 쉬는시간 = () => { const n = Number(process.env.MS_PRICE_GAP_MS); return Number.isFinite(n) && n >= 0 ? n : 8000; };
const 쉬기 = (ms) => new Promise((r) => setTimeout(r, ms));
const 실손나이 = require("./실손나이별.js");

/* 🏥 실손 보험나이별 보험료 받기 (손해보험협회 실손 보험료 비교공시 · 태아~100세 · 요청 사이 쉬기) → 실손나이별.json 저장 → 보험료표.json 실손 종류에 붙임 */
let 나이받는중 = null;
async function 실손나이받기(기록 = () => {}, 방법 = "다시 받기") {
  if (나이받는중) return 나이받는중;
  나이받는중 = (async () => {
    const r = await 실손나이.모두받기({ 가져오기, 쉬기, 쉬는시간 }, 기록);
    if (!Object.keys(r.나이).length) { 받기기록.남기기({ 번호: 867, 자료: "실손 보험나이별 보험료", 성공: false, 출처: "손해보험협회 실손 보험료 비교공시", 방법, 오류: r.문제[0] || "받지 못함" }); throw new Error("실손 나이별 보험료를 받지 못했습니다. (" + (r.문제[0] || "") + ")"); }
    const 나이자료 = { ...r, 받은때: 지금(), 기준일: 오늘(), 출처: { 이름: "손해보험협회 실손의료보험 보험료 비교공시", 화면: 실손나이.화면 } };
    실손나이.저장(폴더, 나이자료);
    const d = 읽기();
    if (d && d.종류 && d.종류.실손) {
      d.종류.실손 = 실손나이.붙이기(d.종류.실손, 나이자료);
      fs.writeFileSync(파일 + ".tmp", JSON.stringify(d)); fs.renameSync(파일 + ".tmp", 파일); 캐시 = null;
    }
    받기기록.남기기({ 번호: 867, 자료: "실손 보험나이별 보험료", 건수: Object.keys(r.나이).length, 성공: true, 출처: "손해보험협회 실손 보험료 비교공시 (받은 나이 수)", 방법 });
    return { 나이수: Object.keys(r.나이).length, 문제: r.문제, 받은때: 나이자료.받은때 };
  })();
  try { return await 나이받는중; } finally { 나이받는중 = null; }
}
// 받기 기록: 창고 자료폴더/받기기록.jsonl (상품표와 같은 파일 · 최근 500줄)
const 받기기록 = { 남기기(x) { try { const f = path.join(폴더, "받기기록.jsonl"); fs.mkdirSync(폴더, { recursive: true });
  fs.appendFileSync(f, JSON.stringify({ 때: 지금(), ...x }) + "\n"); } catch (e) {} } };

let 받는중 = null;
async function 모두받기(기록 = () => {}, 방법 = "다시 받기") {
  if (받는중) return 받는중;
  받는중 = (async () => {
    const 이전 = 읽기(), 종류 = {}, 문제 = [], 날 = 오늘();
    let 첫요청 = true, 새로합 = 0, 중지합 = 0;
    for (const k of 종류순서) {
      const 곳 = 받을곳[k], 출처 = [], 상품 = [], 실패협회 = new Set(), 받은협회 = new Set();
      const 할일 = [];
      if (곳.생보) 할일.push(["생명보험협회", () => 생보받기(곳.생보)]);
      for (const s of 곳.손보 || []) 할일.push(["손해보험협회", () => 손보받기(s)]);
      for (const [협회, 일] of 할일) {
        if (!첫요청) await 쉬기(쉬는시간());
        첫요청 = false;
        try { const r = await 일(); 상품.push(...r.상품); 받은협회.add(협회); if (!출처.some((x) => x.협회 === 협회)) 출처.push({ 협회, 이름: `${협회} 상품비교공시`, 화면: r.화면 }); 기록(`${곳.이름} · ${협회} ${r.상품.length}개`); }
        catch (e) { 실패협회.add(협회); 문제.push(`${곳.이름} · ${협회}: ${e.message}`); 기록(`${곳.이름} · ${협회} 받지 못함: ${e.message}`); }
      }
      const 옛 = 이전 && 이전.종류 && 이전.종류[k];
      if (!상품.length && 옛) { 종류[k] = { ...옛, 지난자료: true, 새로: 0 }; 중지합 += (옛.상품 || []).filter((p) => p.판매중지).length; continue; }   // 못 받으면 지난 자료를 그대로 둠
      const 성공협회 = new Set([...받은협회].filter((x) => !실패협회.has(x)));
      const 합 = 합치기(((옛 && 옛.상품) || []).filter((p) => !p.실손공시), 상품, 날, 성공협회);
      새로합 += 합.새로; 중지합 += 합.중지;
      const 나이들 = 합.상품.map((p) => p.기준나이).filter(Boolean), 많은나이 = 최빈(나이들);
      const 옛출처 = ((옛 && 옛.출처) || []).filter((x) => !출처.some((y) => y.협회 === x.협회));
      종류[k] = { 이름: 곳.이름, 출처: [...출처, ...옛출처], 기준일: 날, 기준나이: 많은나이, 값종류: 환급률종류.has(k) ? "환급률" : "보험료", 새로: 합.새로, 판매중지: 합.중지, 상품: 합.상품 };
    }
    if (!Object.values(종류).some((v) => (v.상품 || []).length)) {
      받기기록.남기기({ 번호: 867, 자료: "보험상품 비교", 성공: false, 출처: "생명보험협회 · 손해보험협회", 방법, 오류: 문제[0] || "받지 못함" });
      throw new Error("협회 자료를 하나도 받지 못했습니다. 인터넷 연결을 확인하고 다시 받아 주세요. (" + (문제[0] || "") + ")");   // 지난 파일은 그대로 둠
    }
    if (종류.실손) 종류.실손 = 실손나이.붙이기(종류.실손, 실손나이.읽기(폴더));   // 🏥 실손 보험나이별 보험료 다시 붙임 (2026-12-15)
    const 자료 = { 형식: 2, 받은때: 지금(), 기준일: 날, 새로들어온: 새로합, 판매중지: 중지합, 종류, 문제 };
    fs.mkdirSync(폴더, { recursive: true });
    fs.writeFileSync(파일 + ".tmp", JSON.stringify(자료));
    fs.renameSync(파일 + ".tmp", 파일);
    캐시 = null;
    받기기록.남기기({ 번호: 867, 자료: "보험상품 비교", 건수: 새로합, 성공: true, 출처: "생명보험협회 · 손해보험협회 (새 상품 수)", 방법 });
    return 자료;
  })();
  try { return await 받는중; } finally { 받는중 = null; }
}
function 최빈(a) { const m = new Map(); a.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); let b = null, n = 0; for (const [k, v] of m) if (v > n) { b = k; n = v; } return b; }

let 캐시 = null;
function 읽기() {
  try {
    const st = fs.statSync(파일);
    if (캐시 && 캐시.때 === st.mtimeMs) return 캐시.자료;
    const 자료 = JSON.parse(fs.readFileSync(파일, "utf8"));
    캐시 = { 때: st.mtimeMs, 자료 };
    return 자료;
  } catch (e) { return null; }
}
function 요약(자료 = 읽기()) {
  if (!자료) return { 있음: false, 종류: 종류순서.map((k) => ({ 키: k, 이름: 받을곳[k].이름, 상품수: 0 })) };
  return { 있음: true, 받은때: 자료.받은때, 기준일: 자료.기준일, 문제: 자료.문제 || [], 받는중: !!받는중,
    새로들어온: Number(자료.새로들어온) || 0, 판매중지: Number(자료.판매중지) || 0,
    종류: 종류순서.map((k) => { const v = 자료.종류[k] || {}, 상품 = v.상품 || []; return { 키: k, 이름: 받을곳[k].이름, 상품수: 상품.length, 새로: Number(v.새로) || 0, 판매중지: 상품.filter((p) => p.판매중지).length, 기준일: v.기준일 || null, 출처: (v.출처 || []).map((x) => x.협회), 지난자료: !!v.지난자료 }; }) };
}

module.exports = { 받을곳, 종류순서, 모두받기, 실손나이받기, 실손나이읽기: () => 실손나이.읽기(폴더), 나이받는중: () => !!나이받는중, 읽기, 요약, 파일: () => 파일, 자료폴더정하기, 받는중: () => !!받는중,
  읽는부품: { 생보보장성, 생보저축성, 손보목록, 가져오기, 칸글 },   // 공통 보험사 · 상품 표(modules/products)가 같은 읽기 부품을 씀 (2026-12-09)
  _시험: { 손보저축상품, 생보보장성, 생보저축성, 손보목록, 손보상품, 기준나이, 기준조건, 합치기 } };
