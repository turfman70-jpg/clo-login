-- 공통 핵심 테이블 (총괄 소유). 모듈 전용 테이블은 src/modules/<모듈>/schema.sql 에 둔다.
-- 금액은 모두 원 단위 INTEGER, 날짜는 'YYYY-MM-DD' TEXT, 정산월은 'YYYY-MM' TEXT.

-- 조직 6단계: 총괄(1) > 사업부(2) > 지역단(3) > 본부(4) > 지점(5) > 팀(6)   (2026-12-08 사장님: '점포' → '팀', 지역단 위에 총괄·사업부 추가. 2단계는 A 직영 '사업부' / B 지사 '사업단')
CREATE TABLE IF NOT EXISTS org_units (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id   INTEGER,                         -- 법인대리점(system_agencies.id). 대리점 나누기 — core/tenant 로만 거름 (src/agency-migrate.js)
  code        TEXT,                            -- 조직 코드 (같은 대리점 안에서만 겹치면 안 됨)
  name        TEXT NOT NULL,
  level       INTEGER NOT NULL CHECK (level BETWEEN 1 AND 6),
  type        TEXT NOT NULL CHECK (type IN ('총괄','사업부','사업단','지역단','본부','지점','팀')),
  parent_id   INTEGER REFERENCES org_units(id),
  manager_id  INTEGER REFERENCES agents(id),   -- 조직장(FC/직원)
  operation_type TEXT NOT NULL DEFAULT '직영' CHECK (operation_type IN ('직영','지사')),  -- 운영 형태: A 직영(대리점이 직접 운영) / B 지사(계약한 지사장이 독자 운영)
  address     TEXT,
  phone       TEXT,
  status      TEXT NOT NULL DEFAULT '운영' CHECK (status IN ('운영','폐쇄')),
  opened_at   TEXT,
  closed_at   TEXT,
  use_mysolve INTEGER NOT NULL DEFAULT 0,       -- 마이설계 사용(0/1). 위 조직부터 모두 켜져 있어야 실제 사용 — core/mysolve-access.js 로만 바꿈
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (agency_id, code)
);

-- FC 및 내근 직원
CREATE TABLE IF NOT EXISTS agents (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id       INTEGER,                         -- 법인대리점
  emp_no          TEXT NOT NULL,                   -- 사번(같은 대리점 안에서만 겹치면 안 됨). FC는 F + 숫자 6자리(F000001), 내근직은 E000001
  name            TEXT NOT NULL,
  birth_date      TEXT,
  gender          TEXT CHECK (gender IN ('남','여')),
  phone           TEXT,
  email           TEXT,
  address         TEXT,
  org_unit_id     INTEGER REFERENCES org_units(id), -- 소속(보통 팀)
  position        TEXT NOT NULL DEFAULT 'FC'
                  CHECK (position IN ('FC','팀장','지점장','본부장','지역단장','사업부장','사업단장','총괄이사','총괄대표','내근직')),  -- FC = 설계사 (2026-12-08 사장님: 화면 · 코드 모두 'FC')
  employment_type TEXT NOT NULL DEFAULT '위촉' CHECK (employment_type IN ('위촉','정규','계약')),
  status          TEXT NOT NULL DEFAULT '재직' CHECK (status IN ('재직','휴직','해촉','퇴사')),
  appointed_at    TEXT,   -- 위촉(입사)일
  dismissed_at    TEXT,   -- 해촉(퇴사)일
  recruiter_id    INTEGER REFERENCES agents(id),  -- 도입자
  license_life    INTEGER NOT NULL DEFAULT 0,     -- 생명보험 자격
  license_nonlife INTEGER NOT NULL DEFAULT 0,     -- 손해보험 자격
  license_third   INTEGER NOT NULL DEFAULT 0,     -- 제3보험 자격
  license_variable INTEGER NOT NULL DEFAULT 0,    -- 변액 자격
  reg_no          TEXT,   -- 협회 등록번호
  planner_code    TEXT,         -- 마이설계 설계사 코드(P01 …, 같은 대리점 안에서 하나)
  bank_name       TEXT,
  bank_account    TEXT,
  memo            TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (agency_id, emp_no),
  UNIQUE (agency_id, planner_code)
);

-- 원수 보험사
CREATE TABLE IF NOT EXISTS insurers (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  name   TEXT UNIQUE NOT NULL,
  kind   TEXT NOT NULL CHECK (kind IN ('생명','손해')),
  active INTEGER NOT NULL DEFAULT 1
);

-- 상품 (수수료율은 보험사로부터 받는 기준율, 월납보험료 대비 %)
CREATE TABLE IF NOT EXISTS products (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id           INTEGER,                    -- 법인대리점 (수수료율이 대리점마다 다름)
  insurer_id          INTEGER NOT NULL REFERENCES insurers(id),
  name                TEXT NOT NULL,
  category            TEXT NOT NULL,   -- 종신, 정기, 건강, 암, 실손, 연금, 저축, 자동차, 화재, 운전자, 어린이 등
  first_year_rate     REAL NOT NULL DEFAULT 0,  -- 초년도 수수료율(월납 대비 %, 예: 1000 = 월납의 10배)
  renewal_rate        REAL NOT NULL DEFAULT 0,  -- 2차년도 이후 유지 수수료율(월납 대비 %/월)
  active              INTEGER NOT NULL DEFAULT 1
);

-- 가족 그룹 (마이설계와 같은 모양 · 번호 G000001)
-- member_id = 마이설계 앱 회원(members.id). 앱에 가입하지 않은 대리점 고객의 그룹은 비어 있음 → 나중에 가입하면 이어 붙임
CREATE TABLE IF NOT EXISTS family_groups (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id   INTEGER,                         -- 법인대리점
  group_no    TEXT,                            -- 같은 대리점 안에서 하나
  member_id   INTEGER UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (agency_id, group_no)
);

-- 고객 = 정보가 있는 개인 한 명 (마이설계 고객 모양 + 대리점 칸). 번호 C000001. 주민등록번호는 저장하지 않는다.
CREATE TABLE IF NOT EXISTS customers (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id         INTEGER,                       -- 법인대리점
  customer_no       TEXT,                          -- 같은 대리점 안에서 하나
  group_id          INTEGER NOT NULL REFERENCES family_groups(id),
  member_id         INTEGER UNIQUE,              -- 이 고객이 앱 회원 본인이면 회원 id
  relation          TEXT NOT NULL DEFAULT '본인' CHECK (relation IN ('본인','배우자','자녀','부모','기타')),
  relation_detail   TEXT,                        -- 아버지 · 어머니 …
  name              TEXT NOT NULL,
  birth             TEXT,
  rrn_enc           TEXT,                          -- 주민등록번호 암호문(AES-256-GCM, core/rrn.js 로만 읽고 씀). 고객 앱(마이설계)에 절대 내주지 않음
  rrn_masked        TEXT,                          -- 화면 표시용 800301-1******
  gender            TEXT CHECK (gender IN ('남','여')),
  phone             TEXT,
  email             TEXT,
  zip               TEXT,
  addr1             TEXT,
  addr2             TEXT,
  job               TEXT,
  agent_id          INTEGER REFERENCES agents(id), -- 담당 FC
  grade             TEXT,                           -- 고객 등급(자동 계산 결과 사본): 가망·유망·계약·VIP·로열·아너스·프레스티지 (core/grade.js)
  source            TEXT,                           -- 출처: 소개·지인·개척·DB·앱·기타
  referrer_customer_id INTEGER REFERENCES customers(id), -- 출처가 '소개'면 소개한 고객
  referrer_name     TEXT,                           -- 소개자가 우리 고객이 아니면 이름만
  consent_marketing INTEGER NOT NULL DEFAULT 0,
  memo              TEXT,
  removed_at        TEXT,                           -- 가족에서 빠짐(자료 보존)
  reg_from          TEXT NOT NULL DEFAULT '스텝' CHECK (reg_from IN ('스텝','마이설계')), -- 등록한 쪽
  created_at        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at        TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (agency_id, customer_no)
);

-- 보험 계약. ours=1 우리 대리점 모집(수수료·환수·유지율 대상), ours=0 타사 계약(계약 현황·보장분석용)
CREATE TABLE IF NOT EXISTS contracts (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  agency_id        INTEGER,                -- 법인대리점
  policy_no        TEXT,                   -- 증권번호 (타사는 비어 있을 수 있음, 같은 대리점 안에서 하나)
  customer_id      INTEGER NOT NULL REFERENCES customers(id),  -- 계약자
  ours             INTEGER NOT NULL DEFAULT 1,
  product_id       INTEGER REFERENCES products(id),  -- 상품 목록에 있으면
  product_name     TEXT,                   -- 목록에 없는 상품(타사 등) 이름
  vehicle_no       TEXT,                   -- 자동차보험 차량번호(용도)
  ins_line         TEXT CHECK (ins_line IN ('자동차','장기','생명','일반')),  -- 보험 구분(고객 화면 탭)
  agent_id         INTEGER REFERENCES agents(id),     -- 모집 FC (ours=1 이면 필수)
  contract_date    TEXT NOT NULL,          -- 청약일
  effective_date   TEXT,                   -- 계약(성립)일
  monthly_premium  INTEGER NOT NULL,       -- 월납 환산 보험료(원)
  pay_cycle        TEXT NOT NULL DEFAULT '월납' CHECK (pay_cycle IN ('월납','분기납','반기납','연납','일시납')),
  pay_years        INTEGER,
  paid_rounds      INTEGER NOT NULL DEFAULT 1,
  status           TEXT NOT NULL DEFAULT '정상'
                   CHECK (status IN ('청약','정상','실효','해지','철회','취소','납입완료','만기')),
  status_date      TEXT,
  renew_date       TEXT,                   -- 갱신·만기일 (후속 관리 알림)
  pay_day          INTEGER CHECK (pay_day IS NULL OR pay_day BETWEEN 1 AND 31),  -- 보험료 납입일(매월 며칠, 달력 '분납' 표시용 · 2026-12-08)
  memo             TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  CHECK (product_id IS NOT NULL OR product_name IS NOT NULL),
  CHECK (ours = 0 OR (agent_id IS NOT NULL AND product_id IS NOT NULL)),
  UNIQUE (agency_id, policy_no)
);

-- 피보험자 1~3 (엑셀 「고객별계약리스트」). 가족 고객이면 customer_id, 아니면 이름만
CREATE TABLE IF NOT EXISTS contract_insureds (
  contract_id  INTEGER NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  seq          INTEGER NOT NULL CHECK (seq BETWEEN 1 AND 3),
  customer_id  INTEGER REFERENCES customers(id),
  name         TEXT,
  PRIMARY KEY (contract_id, seq),
  CHECK (customer_id IS NOT NULL OR name IS NOT NULL)
);


-- 고객 전화번호 여러 개 (customers.phone 은 대표 휴대폰 사본 — 마이설계 호환)
CREATE TABLE IF NOT EXISTS customer_phones (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT '휴대폰' CHECK (kind IN ('휴대폰','자택','직장','팩스','기타')),
  number       TEXT NOT NULL,
  is_primary   INTEGER NOT NULL DEFAULT 0,
  memo         TEXT
);

-- 고객 주소 여러 개 (customers.zip/addr1/addr2 는 대표 주소 사본). 직장이면 직장명·직장 전화·팩스
CREATE TABLE IF NOT EXISTS customer_addresses (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id    INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL DEFAULT '자택' CHECK (kind IN ('자택','직장','기타')),
  zip            TEXT,
  addr1          TEXT,
  addr2          TEXT,
  company_name   TEXT,
  company_phone  TEXT,
  company_fax    TEXT,
  is_primary     INTEGER NOT NULL DEFAULT 0
);

-- 회사(법인대리점) 설정: company_name 등. 이름은 마이설계 app_settings 와 겹치지 않게 step_ 접두어
CREATE TABLE IF NOT EXISTS step_settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);
INSERT OR IGNORE INTO step_settings (key, value) VALUES ('company_name', '스텝 법인대리점(예시)');
-- 고객 등급 기준(가족 합산 자사 정상 계약 월납보험료, 원) · 협력자 기준(소개 인원) — 화면에서 바꿀 수 있게
INSERT OR IGNORE INTO step_settings (key, value) VALUES ('grade_rules', '{"VIP":1000000,"로열":3000000,"아너스":5000000,"프레스티지":10000000,"basis":"자사 정상 계약","family":true}');
INSERT OR IGNORE INTO step_settings (key, value) VALUES ('referrer_rules', '{"소개자":1,"키맨":3,"VIP 키맨":10}');

CREATE INDEX IF NOT EXISTS ix_agents_org ON agents(org_unit_id);
CREATE INDEX IF NOT EXISTS ix_customers_agent ON customers(agent_id);
CREATE INDEX IF NOT EXISTS ix_contracts_agent ON contracts(agent_id);
CREATE INDEX IF NOT EXISTS ix_contracts_customer ON contracts(customer_id);
CREATE INDEX IF NOT EXISTS ix_customers_group ON customers(group_id);
CREATE INDEX IF NOT EXISTS ix_customers_name ON customers(name);
CREATE INDEX IF NOT EXISTS ix_customers_birth ON customers(birth);
CREATE INDEX IF NOT EXISTS ix_customers_referrer ON customers(referrer_customer_id);
CREATE INDEX IF NOT EXISTS ix_phones_customer ON customer_phones(customer_id);
CREATE INDEX IF NOT EXISTS ix_phones_number ON customer_phones(number);
CREATE INDEX IF NOT EXISTS ix_addr_customer ON customer_addresses(customer_id);

-- 주민번호 수집 · 제공 동의 기록 (통합안 6절 공통 표 · 2026-12-10 sales/schema.sql 에서 옮김, 같은 모양)
CREATE TABLE IF NOT EXISTS customer_rrn_consents (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id  INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL DEFAULT '수집',          -- 수집 · 제3자제공
  source       TEXT NOT NULL,                         -- 스텝 · 마이설계
  method       TEXT,                                  -- 회원가입 · 서면 · 전화 …
  to_agent_id  INTEGER REFERENCES agents(id),         -- 어느 FC 고객으로
  agreed_at    TEXT NOT NULL,                         -- 고객이 동의한 때 (보낸 쪽 기록)
  withdrawn_at TEXT,
  by_user_id   INTEGER,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_rrn_consents_customer ON customer_rrn_consents(customer_id);
