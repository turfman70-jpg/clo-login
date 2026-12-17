/* 04 보험사 · 상품 목록 — 창고 서버 부분 (2026-12-09 마이설계 서버/modules/products 에서 이사 · 옛 주소 그대로)
   GET  /api/m/products            ?보험사=&종류=&검색=&협회=생보|손보&판매중지=포함|만|뺌&쪽=1&개수=100(최대 1000)
        → { 받은때, 기준일, 전체, 쪽, 개수, 상품: [{ id, 협회, 보험사, 상품명, 종류, 종류들, 세부, 채널, 판매시작, 처음본날, 마지막본날, 판매중지, 판매중지날, 공시화면, 보험사주소 }] }
   GET  /api/m/products/summary · /companies(+ 누리집 · 설계사로그인 · 설계사로그인_출처 · 설계사로그인_확인일 · 로고 · 로고_출처 · 로고_확인일 · 자산총계_억원 · 자산총계_기준일 · 자산총계_출처 · 순서 · 별칭 · 별칭_출처) · /kinds · /item/:id · /log (받기 기록)
   POST /api/m/products/refresh    → 지금 받기 시작 (이 PC 안에서 온 요청만 · 마이설계 4300 은 관리자 확인 뒤 여기로 넘김)
   자료: 도구.자료폴더/상품표.json · 받기기록.jsonl
   저절로 받기: 월 1회 · 새 상품만 · 요청 사이 8초 (CLAW_PRODUCTS_AUTO=0 이면 끔) · 창고 켜고 15분 뒤 처음 살핌
   읽기는 공개 자료라 아무 주소에서나 (공개CORS) */
"use strict";
const 표 = require("./상품표.js");

exports.mount = (app, 도구) => {
  표.자료폴더정하기(도구.자료폴더);
  const 시작 = (방법) => { if (!표.받는중()) 표.모두받기((t) => console.log("[04 보험사 · 상품]", t), 방법).catch((e) => console.log("[04 보험사 · 상품] 받기 못함:", e.message)); };
  const 받을때 = (d) => !d || !d.받은때 || d.받은때.slice(0, 7) !== new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
  if (process.env.CLAW_PRODUCTS_AUTO !== "0" && !process.env.NODE_TEST_CONTEXT) {
    const 살피기 = () => { if (받을때(표.읽기())) 시작("저절로"); };
    setTimeout(살피기, 15 * 60e3).unref(); setInterval(살피기, 3600e3).unref();
  }
  const r = 도구.express.Router();
  r.use((req, res, next) => { 도구.공개CORS(res); next(); });
  const 상품들 = () => ((표.읽기() || {}).상품 || []);
  const 글 = (v) => String(v ?? "").replace(/\s+/g, "").toLowerCase();

  r.get("/", (req, res) => {
    const q = req.query || {}, d = 표.읽기();
    const 보험사 = 글(q.보험사), 종류 = String(q.종류 || "").trim(), 검색 = 글(q.검색), 협회 = String(q.협회 || "").trim(), 중지 = String(q.판매중지 || "포함");
    let a = 상품들();
    if (보험사) a = a.filter((p) => 글(p.보험사).includes(보험사));
    if (종류) a = a.filter((p) => (p.종류들 || [p.종류]).includes(종류));
    if (협회) a = a.filter((p) => p.협회 === 협회 || (협회 === "생보" && p.협회 === "생명보험협회") || (협회 === "손보" && p.협회 === "손해보험협회"));
    if (검색) a = a.filter((p) => 글(p.보험사 + p.상품명).includes(검색));
    if (중지 === "뺌") a = a.filter((p) => !p.판매중지); else if (중지 === "만") a = a.filter((p) => p.판매중지);
    const 개수 = Math.min(1000, Math.max(1, Number(q.개수) || 100)), 쪽 = Math.max(1, Number(q.쪽) || 1);
    res.set("Cache-Control", "no-cache");
    res.json({ 받은때: d ? d.받은때 : null, 기준일: d ? d.기준일 : null, 전체: a.length, 쪽, 개수, 상품: a.slice((쪽 - 1) * 개수, 쪽 * 개수).map(표.내보내기) });
  });
  r.get("/summary", (req, res) => res.json({ ...표.요약(), 창고: true }));
  r.get("/kinds", (req, res) => res.json(표.요약().종류));
  r.get("/log", (req, res) => res.json(표.기록(Math.min(200, Number(req.query.n) || 50))));
  r.get("/companies", (req, res) => {
    const m = new Map();
    for (const p of 상품들()) { const k = p.협회 + "|" + p.보험사; const x = m.get(k) || { 보험사: p.보험사, 협회: p.협회, 상품수: 0, 판매중: 0 }; x.상품수++; if (!p.판매중지) x.판매중++; m.set(k, x); }
    // 🔗 누리집 · 설계사 로그인 주소 (보험사정보.json · 스텝 보험사 바로가기 · 사장님 2026-12-14) — 모르면 null
    let 정보 = {}; try { 정보 = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "보험사정보.json"), "utf8")).보험사 || {}; } catch (e) { /* 없음 */ }
    const 빈 = { 누리집: null, 설계사로그인: null, 설계사로그인_출처: null, 설계사로그인_확인일: null, 로고: null, 로고_출처: null, 로고_확인일: null, 자산총계_억원: null, 자산총계_기준일: null, 자산총계_출처: null, 순서: null, 별칭: [], 별칭_출처: null };   // 별칭 = 예전 이름 · 줄인 이름 (스텝 FC 보험사 아이디 맞추기 · 2026-12-17)
    res.set("Cache-Control", "no-cache");
    res.json([...m.values()].map((x) => ({ ...x, ...빈, ...(정보[x.보험사] || {}) })).sort((a, b) => a.협회.localeCompare(b.협회) || (a.순서 ?? 1e9) - (b.순서 ?? 1e9) || a.보험사.localeCompare(b.보험사, "ko")));   // 순서(규모순 · 협회별) 먼저 · 없으면 이름 순
  });
  r.get("/item/:id", (req, res) => {
    const p = 상품들().find((x) => x.id === req.params.id);
    if (!p) return res.status(404).json({ error: "없는 상품입니다." });
    res.json(표.내보내기(p));
  });
  const 이PC = (req) => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(req.socket.remoteAddress || "");
  r.post("/refresh", (req, res) => {
    if (!이PC(req)) return res.status(403).json({ error: "이 PC 안에서만 다시 받을 수 있습니다." });
    시작("다시 받기"); res.json({ 받는중: true, ...표.요약() });
  });
  app.use("/api/m/products", r);

  /* 💰 보험료 표 (2026-12-10 마이설계 보장 분석에서 이사 · 옛 주소 /api/m/insurance/prices 그대로 + 새 이름 /api/m/premiums)
     GET  /prices            → 요약 { 있음, 받은때, 기준일, 새로들어온, 판매중지, 종류: [{ 키, 이름, 상품수, 새로, 판매중지, 기준일, 출처, 지난자료 }] }
     GET  /prices/:종류       → { 키, 이름, 있음, 출처, 기준일, 받은때, 기준나이, 값종류, 지난자료, 상품: [...] } (?간단=1 → 휴대폰용 가벼운 칸)
     POST /prices/refresh    → 지금 받기 (이 PC 안에서만 · 2~3분 기다렸다 요약을 돌려줌)
     저절로 받기: 월 1회 · 새 상품만 · 요청 사이 8초 (CLAW_PRODUCTS_AUTO=0 이면 끔) */
  const 보험료 = require("./보험료.js");
  보험료.자료폴더정하기(도구.자료폴더);
  const 보험료받을때 = (d) => !d || !d.받은때 || d.받은때.slice(0, 7) !== new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 7);
  if (process.env.CLAW_PRODUCTS_AUTO !== "0" && !process.env.NODE_TEST_CONTEXT) {
    // 🏥 실손 보험나이별 보험료(2026-12-15)도 같은 주기 · 보험료 표를 다 받은 뒤 이어서 (협회에 한 번에 하나씩)
    const 나이받기 = () => { if (!보험료.나이받는중() && 보험료받을때(보험료.실손나이읽기())) return 보험료.실손나이받기((t) => console.log("[04 실손 나이별]", t), "저절로").catch((e) => console.log("[04 실손 나이별] 받기 못함:", e.message)); };
    const 살피기 = () => { if (!보험료.받는중() && 보험료받을때(보험료.읽기())) 보험료.모두받기((t) => console.log("[04 보험료 표]", t), "저절로").catch((e) => console.log("[04 보험료 표] 받기 못함:", e.message)).then(나이받기); else if (!보험료.받는중()) 나이받기(); };
    setTimeout(살피기, 20 * 60e3).unref(); setInterval(살피기, 3600e3).unref();
  }
  const p = 도구.express.Router();
  p.use((req, res, next) => { 도구.공개CORS(res); next(); });
  p.get("/prices", (req, res) => res.json({ ...보험료.요약(), 창고: true }));
  p.get("/prices/:kind", (req, res) => {
    const k = String(req.params.kind || "");
    if (!보험료.받을곳[k]) return res.status(404).json({ error: "없는 보험 종류입니다." });
    const d = 보험료.읽기(), v = d && d.종류 && d.종류[k];
    if (!v) return res.json({ 키: k, 이름: 보험료.받을곳[k].이름, 있음: false, 받는중: 보험료.받는중(), 상품: [] });
    const 간단 = req.query.간단 === "1";
    const 상품 = 간단 ? v.상품.map((x) => ({ 협회: x.협회, 회사: x.회사, 상품: x.상품, 남: x.남, 여: x.여, 기준나이: x.기준나이, 조건: x.조건, 갱신: x.갱신 || null, 구분: x.구분 || null, 나이별: x.나이별 || null, 변경일: x.변경일 || null, 예정이율: x.예정이율 || null, 판매중지: !!x.판매중지, 보장: (x.보장 || []).slice(0, 3) })) : v.상품;
    res.set("Cache-Control", "no-cache");
    res.json({ 키: k, 이름: v.이름, 있음: true, 출처: v.출처, 기준일: v.기준일 || d.기준일, 받은때: d.받은때, 기준나이: v.기준나이, 값종류: v.값종류, 지난자료: !!v.지난자료, 나이별기준일: v.나이별기준일 || null, 인상률손해율: v.인상률손해율 || null, 상품 });
  });
  p.post("/prices/refresh", async (req, res) => {
    if (!이PC(req)) return res.status(403).json({ error: "이 PC 안에서만 다시 받을 수 있습니다." });
    try { await 보험료.모두받기((t) => console.log("[04 보험료 표]", t), "다시 받기"); res.json(보험료.요약()); }
    catch (e) { res.status(502).json({ error: e.message, ...보험료.요약() }); }
  });
  /* 🏥 POST /prices/silson-age/refresh → 실손 보험나이별 보험료 지금 받기 (이 PC 안에서만 · 102번 × 쉬는 시간이라 기다리지 않고 바로 답함) */
  p.post("/prices/silson-age/refresh", (req, res) => {
    if (!이PC(req)) return res.status(403).json({ error: "이 PC 안에서만 다시 받을 수 있습니다." });
    if (!보험료.나이받는중()) 보험료.실손나이받기((t) => console.log("[04 실손 나이별]", t), "다시 받기").catch((e) => console.log("[04 실손 나이별] 받기 못함:", e.message));
    res.json({ 받는중: true });
  });
  app.use("/api/m/insurance", p);
  app.use("/api/m/premiums", p);
};
