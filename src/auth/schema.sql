-- 로그인·권한 (세션 D 소유). 이름은 모두 auth_ 접두어 — 나중에 마이설계 DB와 합쳐도 겹치지 않게.
-- 역할: 클로컴퍼니관리자(서비스 운영사) / 본사관리자 / 정산인사담당 / 조직장 / FC / 총무(내근, 임시 비밀번호 발급) / 고객(자리만 — 마이설계 회원 로그인과 연결 예정, 지금은 로그인 불가)

CREATE TABLE IF NOT EXISTS auth_users (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  login_id       TEXT NOT NULL UNIQUE COLLATE NOCASE,   -- 로그인 아이디
  password_hash  TEXT NOT NULL,                         -- scrypt$N$r$p$salt$hash (Node 내장 crypto.scrypt)
  display_name   TEXT,                                  -- 화면 표시 이름(비우면 연결된 FC 이름)
  role           TEXT NOT NULL CHECK (role IN ('클로컴퍼니관리자','본사관리자','정산인사담당','조직장','FC','총무','개발자','고객')),
  agent_id       INTEGER REFERENCES agents(id),         -- 조직장·FC는 필수, 내근은 선택
  member_id      TEXT,                                  -- (예약) 고객 역할: 마이설계 회원 id
  phone          TEXT,                                  -- 비밀번호 찾기용 휴대폰(숫자만). FC 정보(agents.phone)가 있으면 그것이 먼저. 예전 DB는 index.js 가 칸을 추가
  active         INTEGER NOT NULL DEFAULT 1,            -- 사용 여부
  must_change_pw INTEGER NOT NULL DEFAULT 0,            -- 다음 로그인 때 비밀번호 바꾸기 권고
  failed_count   INTEGER NOT NULL DEFAULT 0,            -- 연속 로그인 실패 횟수
  locked_until   TEXT,                                  -- 잠금 해제 시각 (YYYY-MM-DD HH:MM:SS, 로컬)
  last_login_at  TEXT,
  pw_changed_at  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_auth_users_agent ON auth_users(agent_id);

-- 소셜 로그인 연결 (카카오·네이버·구글). 계정 하나에 업체별 하나, 소셜 계정 하나는 스텝 계정 하나에만.
CREATE TABLE IF NOT EXISTS auth_social (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  provider    TEXT NOT NULL CHECK (provider IN ('kakao','naver','google')),
  provider_id TEXT NOT NULL,          -- 업체가 주는 회원 번호 (모의 연결은 mock-…)
  email       TEXT,                   -- 화면 표시용(업체가 준 경우만)
  linked_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (provider, provider_id),
  UNIQUE (user_id, provider)
);

-- 로그인 세션. 쿠키에는 무작위 토큰, DB에는 그 SHA-256 해시만 저장한다.
CREATE TABLE IF NOT EXISTS auth_sessions (
  token_hash   TEXT PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  expires_at   TEXT NOT NULL,
  ip           TEXT,
  user_agent   TEXT,
  login_how    TEXT          -- 어떻게 들어왔나(null = 아이디 · 비밀번호, social:kakao …). 소셜로 막 들어온 사람만 지금 비밀번호 없이 새 비밀번호를 정함
);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_user ON auth_sessions(user_id);

-- 로그인 기록 (누가·언제·성공여부만. 비밀번호 값은 절대 남기지 않음)
CREATE TABLE IF NOT EXISTS auth_login_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  login_id   TEXT,
  user_id    INTEGER,
  ok         INTEGER NOT NULL,
  reason     TEXT,
  ip         TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
