-- 시스템 관리 모듈 (세션 H) — 규칙 관리에서 화면으로 고친 값만 둔다.
-- 처음 규칙은 rules/지시사항_규칙.json · rules/프로그램_규칙.json 파일(코드와 함께 보관). 화면에서 고치면 같은 rule_key 로 여기에 저장 → 파일 값 위에 덮어 보여 줌.
-- 이름은 system_ 접두어 (마이설계 테이블 members · requests · goals · module_data · customer_data · planner_* 와 겹치지 않음)
CREATE TABLE IF NOT EXISTS system_rules (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_key    TEXT UNIQUE NOT NULL,      -- 파일 규칙은 파일의 id(예: P01), 화면에서 새로 넣은 규칙은 P-U1 처럼
  book        TEXT NOT NULL CHECK (book IN ('지시사항','프로그램')),
  grp         TEXT,                      -- 묶음
  cat         TEXT,                      -- 분류
  title       TEXT NOT NULL,
  body        TEXT,                      -- 내용
  basis       TEXT,                      -- 근거 (날짜 · 사장님 말씀)
  src         TEXT,                      -- 출처 (문서 · 파일)
  status      TEXT NOT NULL DEFAULT '확인 전' CHECK (status IN ('확정','확인 전')),
  origin      TEXT NOT NULL DEFAULT '화면',   -- '파일'(파일 규칙을 고침) | '화면'(화면에서 새로 넣음)
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at  TEXT,
  updated_by  TEXT,
  deleted_at  TEXT                       -- 없앰 표시만 (기록은 남김)
);

-- 바뀐 기록: 언제 · 누가 · 무엇 · 전/후 (규칙 글이라 개인정보 없음)
CREATE TABLE IF NOT EXISTS system_rules_log (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_key  TEXT NOT NULL,
  at        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  by_name   TEXT,
  action    TEXT NOT NULL,
  before    TEXT,
  after     TEXT
);
CREATE INDEX IF NOT EXISTS ix_system_rules_log_key ON system_rules_log(rule_key);

-- 법인대리점 목록 (2026-12-09 사장님: 이름을 미리 정하지 않고, 실제 법인대리점이 들어올 때마다 관리자가 하나씩 입력)
-- 필수 칸 · 형식 검사 없음 (새 규칙은 사장님 승인 뒤). 전화는 core/phone 모양 맞춤만, 맞출 수 없으면 입력 그대로.
-- 지금 쓰는 법인대리점 = step_settings.company_agency_id, 그 이름을 step_settings.company_name 에 맞춰 둠 (조직 관리 · FC 소속 줄이 그 이름을 씀)
CREATE TABLE IF NOT EXISTS system_agencies (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT,                      -- 법인대리점 이름
  biz_no      TEXT,                      -- 사업자등록번호
  ceo_name    TEXT,                      -- 대표자
  phone       TEXT,                      -- 대표 전화
  zip         TEXT,
  addr1       TEXT,
  addr2       TEXT,
  memo        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at  TEXT,
  updated_by  TEXT
);
