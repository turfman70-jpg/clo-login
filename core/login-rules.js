'use strict';
// 로그인 규칙 — 한곳 (사장님 결정 2026-12-11 "가로 해": 클로 프로 '로그인 규칙' 칸에서 보고 고침)
// 처음 값 = 사장님이 정하신 네 가지: 아이디 10001 · 비밀번호 8자리 이상 숫자 · 문자 · 특수문자 · 이 컴퓨터 기억 제한 없음 · 로그인 방식 A/B/C(처음 B+C)
// 읽기: GET /api/auth/rules (누구나 — 비밀번호 칸 옆 안내용) · 쓰기: PUT /api/auth/rules (클로컴퍼니관리자만) · 바꾼 기록 clo_login_rules_log
// 주의: 웹(무료 Render)은 잠들었다 깨면 DB가 처음으로 돌아가 이 값도 처음 값(사장님 결정)으로 돌아감.

const DEFAULTS = Object.freeze({
  owner_id: '10001',
  pw_min: 8,
  pw_digit: true,
  pw_letter: true,
  pw_special: true,
  remember_unlimited: true,
  remember_days: 365, // remember_unlimited 가 꺼졌을 때만 씀
  methods: Object.freeze({ A: false, B: true, C: true }),
  // 직원 등록 처음 비밀번호 = 아이디 · 첫 로그인 뒤 새 비밀번호로 바꿔야만 씀 (사장님 결정 2026-12-11 "그렇게 해" · 클로드사용법 총괄 경유)
  //   세션이 넣었던 '강제 변경'과 다름 — 직원 등록(창고 31)으로 만든 계정만 · 사장님 아이디(owner_id)는 빼고 · 다른 기존 계정은 강제하지 않음
  first_pw_is_id: true,
});

let cache = { ...DEFAULTS, methods: { ...DEFAULTS.methods } };

function ensure(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS clo_login_rules (id INTEGER PRIMARY KEY CHECK (id = 1), value TEXT NOT NULL,
    updated_by TEXT, updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
  db.exec(`CREATE TABLE IF NOT EXISTS clo_login_rules_log (id INTEGER PRIMARY KEY AUTOINCREMENT, before TEXT, after TEXT,
    who TEXT, at TEXT NOT NULL DEFAULT (datetime('now','localtime')))`);
  load(db);
}
function load(db) {
  const r = db.prepare('SELECT value FROM clo_login_rules WHERE id = 1').get();
  let v = {}; try { v = r ? JSON.parse(r.value) : {}; } catch { v = {}; }
  cache = clean({ ...DEFAULTS, ...v, methods: { ...DEFAULTS.methods, ...(v.methods || {}) } });
  return cache;
}
const current = () => cache;

function fail(msg) { const e = new Error(msg); e.status = 400; throw e; }
function clean(v) {
  const o = {
    owner_id: String(v.owner_id || '').trim(),
    pw_min: Number(v.pw_min),
    pw_digit: !!v.pw_digit, pw_letter: !!v.pw_letter, pw_special: !!v.pw_special,
    remember_unlimited: !!v.remember_unlimited,
    remember_days: Number(v.remember_days),
    methods: { A: !!(v.methods || {}).A, B: !!(v.methods || {}).B, C: !!(v.methods || {}).C },
    first_pw_is_id: v.first_pw_is_id === undefined ? DEFAULTS.first_pw_is_id : !!v.first_pw_is_id,
  };
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(o.owner_id)) fail('사장님 아이디는 영문 · 숫자 2~40자로 넣어 주세요');
  if (!Number.isInteger(o.pw_min) || o.pw_min < 4 || o.pw_min > 64) fail('비밀번호 최소 자리는 4~64 사이 숫자로 넣어 주세요');
  if (!Number.isInteger(o.remember_days) || o.remember_days < 1) o.remember_days = DEFAULTS.remember_days;
  if (!o.methods.A && !o.methods.B && !o.methods.C) fail('로그인 방식은 하나 이상 켜 주세요');
  return o;
}

// 비밀번호 칸 옆에 보일 글 (예: '8자리 이상 · 숫자 · 문자 · 특수문자')
function ruleText(r = cache) {
  const p = [`${r.pw_min}자리 이상`];
  if (r.pw_digit) p.push('숫자'); if (r.pw_letter) p.push('문자'); if (r.pw_special) p.push('특수문자');
  return p.join(' · ');
}
const rememberDays = (r = cache) => (r.remember_unlimited ? 36500 : r.remember_days);

// 사장님 아이디를 바꾸면 그 계정의 아이디도 함께 바꿈(같은 사람 · 같은 비밀번호)
function save(db, next, who) {
  const before = cache;
  const after = clean({ ...before, ...next, methods: { ...before.methods, ...((next || {}).methods || {}) } });
  if (after.owner_id !== before.owner_id) {
    if (db.prepare('SELECT 1 FROM auth_users WHERE login_id = ?').get(after.owner_id)) fail('그 아이디는 이미 다른 계정이 쓰고 있어요');
    db.prepare("UPDATE auth_users SET login_id = ?, updated_at = datetime('now','localtime') WHERE login_id = ?").run(after.owner_id, before.owner_id);
  }
  db.prepare(`INSERT INTO clo_login_rules (id, value, updated_by) VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now','localtime')`)
    .run(JSON.stringify(after), who || null);
  db.prepare('INSERT INTO clo_login_rules_log (before, after, who) VALUES (?, ?, ?)').run(JSON.stringify(before), JSON.stringify(after), who || null);
  cache = after;
  return after;
}
const log = (db, n = 20) => db.prepare('SELECT before, after, who, at FROM clo_login_rules_log ORDER BY id DESC LIMIT ?').all(n)
  .map((r) => ({ ...r, before: JSON.parse(r.before || '{}'), after: JSON.parse(r.after || '{}') }));

// 사장님이 정하지 않은, 코드에 남은 다른 로그인 규칙 (클로 프로에 보여 드리고 사장님이 남길지 정함 · 2026-12-11 기준)
const 다른규칙 = () => {
  const AT = require('./auth-token');
  return [
    { 이름: '프로그램 넘어갈 때 쓰는 표(토큰) 유효 시간', 값: AT.DEFAULT_TTL + '초(최대 ' + AT.MAX_TTL + '초)', 위치: 'core/auth-token.js DEFAULT_TTL · MAX_TTL' },
    { 이름: '로그인 유지(세션) 기간', 값: '기한 없음(100년)', 위치: 'src/auth/index.js SESSION_DAYS' },
    { 이름: '비밀번호 최대 길이', 값: '200자', 위치: 'src/auth/password.js checkStrength' },
    { 이름: '비밀번호 찾기 · 아이디 찾기 요청 유효 시간', 값: '30분', 위치: 'src/auth/recovery.js REQ_TTL_MS' },
    { 이름: '비밀번호 찾기 · 아이디 찾기 인증번호 틀림 허용', 값: '5번(넘으면 처음부터)', 위치: 'src/auth/recovery.js MAX_TRIES' },
    { 이름: '소셜 로그인 왕복 유효 시간', 값: '10분', 위치: 'src/auth/social.js STATE_TTL_MS' },
    { 이름: '패스키(지문 · 얼굴) 한 사람당 개수', 값: '10개', 위치: 'core/passkey.js MAX_PER_USER' },
    { 이름: '패스키 등록 · 로그인 대기 시간', 값: '5분', 위치: 'core/passkey.js TICKET_MS' },
  ];
};

module.exports = { 다른규칙, DEFAULTS, ensure, load, current, save, log, ruleText, rememberDays };
