# 로그인·권한 (세션 D)

스텝의 공통 부품. 로그인한 사람만 `/api/*` 를 쓸 수 있고, 각 모듈은 `req.user` 로 "누가 무엇을 볼 수 있는지"를 거른다.

## 파일

| 파일 | 내용 |
|---|---|
| `schema.sql` | `auth_users`(계정), `auth_sessions`(로그인 세션), `auth_login_log`(로그인 기록). 모두 `auth_` 접두어 — 마이설계 테이블과 겹치지 않음 |
| `password.js` | 비밀번호 해시(Node 내장 `crypto.scrypt`), 강도 검사(8자 이상·문자+숫자), 임시 비밀번호 생성 |
| `scope.js` | 모듈용 헬퍼: `requireRole`, `assertRole`, `agentScope`, `orgScope`, `canSeeAgent`, `assertAgent`, `isAllScope`, `ROLES` |
| `index.js` | `attach(app, db)` — 스키마 적용, 첫 관리자 만들기, `/api/auth/*` 라우트, 로그인 검사 미들웨어 |
| `dev-users.js` | 개발용 시험 계정 만들기 (파일 이름이 `test-*.db` 인 DB에서만 동작) |
| `public/login.html` | 로그인 화면 |

헬퍼는 `src/util.js` 에서도 그대로 꺼낼 수 있다: `const { wrap, requireRole, agentScope, canSeeAgent } = require('../../util');`

## 역할과 볼 수 있는 범위

| 역할 (`role` 값) | `req.user.agentIds` | `req.user.orgUnitIds` |
|---|---|---|
| `클로컴퍼니관리자` (화면 표시 '클로 컴퍼니 관리자') | `null` (= 전체) | `null` |
| `본사관리자` | `null` (= 전체) | `null` |
| `정산인사담당` | `null` (= 전체) | `null` |

**클로컴퍼니관리자** (12-09 사장님 결정): 서비스 운영사 '클로 컴퍼니'의 관리자. 본사관리자가 들어가는 곳은 모두 들어간다 — 서버 `requireRole`/`assertRole`, `/api/modules`, 화면 `App.can` 모두 `roleIn` 규칙(클로컴퍼니관리자는 '본사관리자'가 허용된 곳이면 통과). 모듈이 역할을 직접 비교하면(`req.user.role === ROLES.ADMIN`, `[..].includes(req.user.role)`) 클로 컴퍼니 관리자를 모르므로 `auth.roleIn(req.user.role, [ROLES.ADMIN])` 을 쓸 것. 클로컴퍼니관리자 계정은 클로컴퍼니관리자만 만들고 · 바꾸고 · 비밀번호 재발급 · 잠금 해제한다. 마지막 클로컴퍼니관리자는 중지 · 역할 변경 불가. 본사관리자는 이제 '각 법인대리점의 관리자'.
| `조직장` | 자기가 `org_units.manager_id` 인 조직과 그 아래 모든 조직(`parent_id` 재귀)에 소속(`agents.org_unit_id`)된 설계사 + 본인 | 그 조직들 |
| `설계사` | `[본인 agents.id]` | `[]` |
| `고객` | `[]` — **자리만 있음. 지금은 로그인 불가** (아래 "고객 앱" 참고) | `[]` |

`req.user = { id, login_id, name, role, agent_id, agentIds, orgUnitIds }` — 요청마다 DB에서 다시 계산하므로 조직 이동·조직장 변경이 바로 반영된다.

정산인사담당의 `agentIds` 가 `null` 이라도 **영업 자료는 "계약만 읽기"** (통합안 4절)이므로, 영업 모듈은 역할로 한 번 더 걸러야 한다 (아래 모듈별 목록).

## 헬퍼 사용법

```js
const { wrap, httpError, requireRole, assertRole, agentScope, orgScope, canSeeAgent, assertAgent, isAllScope, ROLES } = require('../../util');

module.exports = (router, db) => {
  // 1) 목록: 내 범위만
  router.get('/customers', wrap((req) => {
    const where = ['c.removed_at IS NULL'], args = [];
    const s = agentScope(req, 'c.agent_id');      // → { sql:'c.agent_id IN (?,?)', args:[3,7] } / 전체면 '1=1' / 없으면 '0=1'
    where.push(s.sql); args.push(...s.args);
    return db.prepare(`SELECT c.* FROM customers c WHERE ${where.join(' AND ')}`).all(...args);
  }));

  // 2) 단건: 범위 밖이면 404 (있는지 여부도 숨김)
  router.get('/customers/:id', wrap((req) => {
    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!row) throw httpError(404, '대상을 찾을 수 없습니다');
    assertAgent(req, row.agent_id);                // = if (!canSeeAgent(req, row.agent_id)) 404
    return row;
  }));

  // 3) 역할 제한: 미들웨어 또는 라우트 안 검사
  router.post('/rules', requireRole(ROLES.ADMIN, ROLES.HR), wrap((req) => { /* ... */ }));
  router.put('/units/:id', wrap((req) => { assertRole(req, '본사관리자', '정산인사담당'); /* ... */ }));

  // 4) 조직 단위 집계(조직장): orgScope
  router.get('/report/by-unit', wrap((req) => {
    const s = orgScope(req, 'a.org_unit_id');
    return db.prepare(`SELECT a.org_unit_id, SUM(...) FROM ... a WHERE ${s.sql} GROUP BY a.org_unit_id`).all(...s.args);
  }));

  // 5) 설계사 본인이 만들 때 담당을 강제
  router.post('/customers', wrap((req) => {
    const body = { ...req.body };
    if (req.user.role === ROLES.AGENT) body.agent_id = req.user.agent_id;
    else if (!canSeeAgent(req, body.agent_id)) throw httpError(403, '내 범위 밖의 설계사로는 지정할 수 없습니다');
    // ...
  }));
};

// 6) 다 고쳤으면 routes.js 맨 끝에 선언 → server.js 가 직원 역할 모두에게 이 모듈을 연다
module.exports.scoped = true;
```

`crud()` 를 쓰는 곳은 옵션 두 개로 끝난다:

```js
crud(router, db, '/customers', { table:'customers', alias:'c', ..., agentCol:'agent_id',            // 목록·단건·수정·삭제 범위 + 넣는 담당 검사
                                                          writeRoles:[ROLES.ADMIN, ROLES.AGENT] }); // POST/PUT/DELETE 허용 역할
```

### 모듈이 `scoped` 를 선언하기 전 (지금 상태)

설계사·조직장에게 전체 자료가 새지 않도록 `server.js` 가 모듈 단위로 막아 둔다.

| 모듈 | `scoped` 선언 전 들어갈 수 있는 역할 | 선언 후 |
|---|---|---|
| org | 본사관리자, 정산인사담당 | 직원 4역할 모두 (모듈이 거름) |
| sales | 본사관리자 | 직원 4역할 모두 |
| commission | 본사관리자, 정산인사담당 | 직원 4역할 모두 |

막힌 모듈은 `403`, 대시보드의 `/api/modules` 목록과 왼쪽 메뉴에서도 빠진다. 서버 시작 로그에 `[범위 미적용: …만]` 으로 표시된다.

## 모듈별 적용할 일

### 영업관리 (세션 B: `src/modules/sales/*`, `public/modules/sales.js`)
- [ ] 고객 목록·검색·생일/후속 목록(`/customers`, `/customers/upcoming`): `agentScope(req, 'c.agent_id')`. 담당 없는 고객(`agent_id` NULL, `orphan=1`)은 전체 권한자만.
- [ ] 고객 단건·연락이력·가족(`/customers/:id`, `/contacts/:id`): `assertAgent(req, customer.agent_id)`.
- [ ] 계약 목록·단건·회차·상태(`/contracts*`): 계약의 `agent_id`(또는 고객 담당) 기준 `agentScope` / `assertAgent`.
- [ ] 정산인사담당: 계약 **읽기만** — 고객 개인정보 화면·쓰기 라우트는 `assertRole(req, ROLES.ADMIN, ROLES.MANAGER, ROLES.AGENT)` 등으로 제외. 계약 목록에서 고객 연락처 컬럼은 빼거나 가리기.
- [ ] 쓰기: 설계사는 자기 담당으로만 생성(`agent_id = req.user.agent_id`), 담당 이관(`/customers/transfer`)은 본사관리자(필요하면 조직장 — 자기 범위 안에서만, `canSeeAgent` 로 양쪽 확인).
- [ ] 보험사·상품(`insurers`, `products`) 쓰기는 `requireRole(ROLES.ADMIN)`, 읽기는 직원 전체.
- [ ] `/summary`: 같은 범위로 집계(설계사=내 실적, 조직장=조직 실적).
- [ ] 마이설계 회원자료(14종)·건강자료 라우트가 생기면: 조직장·정산인사 ✕, 설계사는 담당 고객 + 동의 있을 때만, 관리자 열람은 기록(누가·언제·무엇, 값 없이).
- [ ] 끝나면 `module.exports.scoped = true`. 화면에서 관리자 전용 버튼은 `App.can('본사관리자')` 로 숨김.

### 수수료·급여 (세션 C: `src/modules/commission/*`, `public/modules/commission.js`)
- [ ] 설계사: 자기 분배·지급·명세서만 — `agentScope(req, 'd.agent_id')`, 명세서 `#payroll--YYYY-MM:agentId` 는 `assertAgent`.
- [ ] 조직장: 자기 조직 **집계**만 (`orgScope` 로 조직별 합계, 개인별 상세는 `agentScope`). 다른 조직장 오버라이드 금액은 보이지 않게.
- [ ] 정산인사·관리자: 전체.
- [ ] 쓰기(수입 등록, 규정, 정산 확정·지급, 조정): `requireRole(ROLES.ADMIN, ROLES.HR)`.
- [ ] `/summary`, 1200%룰 점검, 리포트도 같은 범위.
- [ ] 끝나면 `module.exports.scoped = true`; 화면의 규정·확정 메뉴는 `roles:['본사관리자','정산인사담당']`.

### 조직·인사 (세션 A: `src/modules/org/*`, `public/modules/org.js`)
- [ ] 설계사: 자기 정보만 — `/agents` 는 `agentScope(req, 'a.id')`, `/agents/:id` 는 `assertAgent(req, id)`. 계좌·생년월일 원본은 본인·관리자·정산인사만.
- [ ] 조직장: 자기 조직 — `/units` 는 `orgScope(req, 'u.id')`, 소속 설계사는 `agentScope(req, 'a.id')`. 상위 조직 이름(경로)은 보여도 됨.
- [ ] 수정(조직 생성·이동·폐쇄, 위촉·해촉·직급·소속 변경, 인사 이력·교육): `requireRole(ROLES.ADMIN, ROLES.HR)`.
- [ ] `App.lookup('agents')` 가 범위로 줄어들므로 다른 모듈 선택 목록도 자동으로 좁아짐(의도한 동작).
- [ ] 설계사를 지우는 라우트가 있으면: `auth_users.agent_id` 가 `agents(id)` 를 참조하므로 계정이 연결된 설계사는 지울 수 없다(FK 오류). 해촉 처리를 쓰거나, 지우기 전에 관리자에게 계정 정리를 안내. 해촉·퇴사 설계사 계정은 로그인이 막힌다.
- [ ] 끝나면 `module.exports.scoped = true`.

### 공통 화면 (`public/app.js`)
- `App.me` — 로그인한 사람 `{ id, login_id, name, role, agent_id, agent_name, org_unit_id, org_name, agentIds, orgUnitIds, must_change_pw }`
- `App.can('본사관리자', '정산인사담당')` — 역할 확인 (버튼 숨김용)
- `App.ROLES` — `{ ADMIN, HR, MANAGER, AGENT }`
- `App.register({ ..., roles:['본사관리자'] })` — 그 역할에게만 메뉴·화면이 보임. **화면 숨김은 편의일 뿐, 막는 건 서버**.
- 서버가 막은 모듈(그룹 `조직·인사`→org, `영업관리`→sales, `수수료·급여`→commission)의 화면은 메뉴에서 자동으로 빠진다.
- API 가 401 을 주면 자동으로 로그인 화면으로 가고, 로그인 뒤 보던 화면(해시)으로 돌아온다.

## API (`/api/auth`)

| 메서드·주소 | 누가 | 내용 |
|---|---|---|
| `POST /login` `{login_id, password}` | 누구나 | 성공 시 HttpOnly 쿠키 `step_sid` + 내 정보 |
| `POST /logout` | 누구나 | 세션 삭제, 쿠키 지움 |
| `GET /me` | 로그인 | 내 정보 (`App.me` 와 같음) |
| `POST /password` `{current, next}` | 로그인 | 비밀번호 변경. 다른 기기의 로그인은 끊음 |
| `GET/POST /users`, `PUT /users/:id` | 본사관리자 | 계정 목록·추가·수정(역할·연결 설계사·표시 이름·사용 여부). 비밀번호를 비우고 추가하면 임시 비밀번호를 한 번만 돌려줌 |
| `POST /users/:id/reset-password`, `/unlock` | 본사관리자 | 임시 비밀번호 발급(한 번만 보임), 잠금 해제 |
| `GET /login-log`, `GET /agents` | 본사관리자 | 최근 로그인 기록 300건, 계정 연결용 설계사 목록 |

화면: 왼쪽 메뉴 `설정 › 계정 관리`(관리자), 오른쪽 위 이름·역할·[비밀번호 변경]·[로그아웃].

## 보안 규칙

- 비밀번호: `scrypt`(N=16384, r=8, p=1, 64바이트, 무작위 salt) — `scrypt$N$r$p$salt$hash`. 평문·되돌릴 수 있는 형태는 어디에도 저장·기록하지 않음.
- 세션: 쿠키에는 무작위 32바이트 토큰, DB에는 SHA-256 해시만. `HttpOnly; SameSite=Lax; Path=/`. 8시간 동안 안 쓰면 만료(쓰는 동안 연장), 로그인 후 최대 24시간. https 로 운영하면 환경변수 `STEP_COOKIE_SECURE=1` 로 `Secure` 추가.
- 로그인 실패: 계정별 5번 연속 실패 → 10분 잠금(관리자가 풀 수 있음). IP별 15분에 30번 실패 → 잠시 거부(429). 없는 아이디도 같은 시간이 걸리게 가짜 해시 검사.
- 역할·연결 설계사·사용 여부가 바뀌거나 비밀번호를 재발급하면 그 사람의 기존 로그인은 끊는다. 마지막 본사관리자는 중지·역할 변경 불가.
- 로그인 기록(`auth_login_log`)은 아이디·성공여부·사유·IP·시각만. 비밀번호 값은 남기지 않음.

## 처음 실행 (관리자 계정)

활성 본사관리자가 하나도 없으면 서버가 시작할 때 `admin` 계정을 만든다.
- 환경변수 `STEP_ADMIN_PASSWORD` 가 있으면 그 비밀번호(규칙에 맞아야 함).
- 없으면 무작위 비밀번호를 DB 옆 파일에 적고 콘솔에 위치를 알린다: 운영 DB `data/ga.db` → `data/초기관리자.txt`, 시험 DB `data/test-x.db` → `data/초기관리자(test-x).txt`. 처음 로그인하면 비밀번호 변경 창이 뜬다. **바꾼 뒤 파일은 지울 것.**
- 클로컴퍼니관리자도 같은 방법: 활성 클로컴퍼니관리자가 없으면 `clo` 계정을 만든다. 환경변수 `STEP_CLO_PASSWORD`, 없으면 `data/초기클로컴퍼니관리자.txt` (시험 DB는 `초기클로컴퍼니관리자(test-x).txt`).
- 예전 DB는 서버가 시작할 때 `auth_users` 역할 검사(CHECK)에 `클로컴퍼니관리자`를 더해 표를 다시 만든다(자료 · 연결 그대로, 한 번만). 12-09에 잠깐 쓴 옛 이름 `클로관리자`가 들어 있는 DB는 CHECK · 계정 역할을 `클로컴퍼니관리자`로 바꿔 옮긴다.

## 개발용 시험 계정

```powershell
$env:GA_DB='data/test-auth.db'; node server.js --reset --exit   # 시험 DB 새로 + admin
$env:GA_DB='data/test-auth.db'; node src/auth/dev-users.js       # 시험 계정 만들기
$env:GA_DB='data/test-auth.db'; $env:PORT=3104; node server.js
```

`dev-users.js` 는 `test-*.db` 에서만 동작한다. 만드는 계정: `dev-manager`(하위 조직이 있는 첫 조직의 조직장), `dev-agent1`(그 산하 설계사), `dev-agent2`(산하 밖 설계사), `dev-hr`(정산인사). 비밀번호는 무작위로 `data/개발계정(test-auth).txt` 에 적힌다 — 다시 실행하면 바뀜. 다른 세션도 자기 시험 DB 이름으로 똑같이 쓰면 된다.

## 고객 앱(마이설계) 쪽 원칙 — 자리만 설계

- **고객 앱 쪽 주소에서는 수수료·인사 자료를 절대 내주지 않는다.** `server.js` 는 `고객` 역할을 `org`·`commission` 모듈에 어떤 경우에도 붙이지 않으며(`NEVER_FOR_CUSTOMER`), 고객용 라우트(`/api/customers`·`/api/member-data` 예정)는 수수료·인사 테이블(`com_*`, `hr_*`, `agents` 의 계좌·주민 관련 칸)을 SQL 에서 아예 읽지 않는다.
- 지금 `고객` 역할은 `auth_users.role` 의 CHECK 값과 `member_id` 칸만 있다. `/api/auth/login` 은 고객 역할 로그인을 거부한다.
- 나중에 연결할 때: 마이설계 회원 로그인(4300)이 회원 id 를 확인 → `auth_users(role='고객', member_id=…)` 와 이어 붙임 → `req.user.familyGroupId` 를 계산해 "자기 가족 그룹만" 범위를 거는 `familyScope(req, 'c.family_group_id')` 헬퍼를 `scope.js` 에 추가. 고객 세션은 직원 세션과 쿠키 이름·만료를 따로 두고, 직원 화면(`/index.html`)에는 들어올 수 없게 한다.
- 고객 역할의 `agentIds` 는 항상 `[]` 이므로, 실수로 직원용 라우트에 들어와도 `agentScope` 결과는 `0=1`(아무것도 안 보임)이다.

## 아이디·비밀번호 찾기 · 간편 로그인 (2026-12-08 추가, 한공구를 본뜸)

파일: `recovery.js`(찾기·내 휴대폰), `social.js`(카카오·네이버·구글), `keys.js`(열쇠 읽기), `로그인열쇠.예시.json`(빈 모양). 표: `auth_social`(소셜 연결), `auth_users.phone`(비밀번호 찾기용 휴대폰, 예전 DB는 시작할 때 칸 추가).

### 흐름
- **비밀번호 찾기**: 아이디 → 등록된 휴대폰으로 본인인증 → 새 비밀번호. 인증한 번호가 등록 번호와 같아야 함. 바꾸면 잠금이 풀리고 그 계정의 모든 로그인이 끊김.
- **아이디 찾기**: 이름 + 휴대폰 본인인증 → 아이디 앞 3글자만 보여 줌(예: `dev*******`). 포트원이면 인증한 실명도 같아야 함.
- **등록된 휴대폰** = 연결된 FC의 `agents.phone`, 없으면 `auth_users.phone`([내 정보] 또는 [계정 관리]에서 등록). 둘 다 없으면 찾기 불가 → 관리자 임시 비밀번호.
- **간편 로그인**: 소셜로 새 계정을 만들지 않음. 아이디로 로그인 → [내 정보]에서 연결 → 다음부터 로그인 화면 버튼으로. 연결 안 된 소셜 계정은 "연결된 스텝 계정이 없습니다". 사용 중지·해촉 계정은 소셜로도 못 들어옴. 소셜 계정 하나는 스텝 계정 하나에만, 계정 하나에 업체별 하나.

### 켜짐 판단
| 상태 | 본인인증 | 소셜 버튼 |
|---|---|---|
| 열쇠 있음 | 포트원 휴대폰 본인인증 창 | 실제 카카오·네이버·구글 화면으로 |
| 열쇠 없음 + 시험 모드(`STEP_TEST_LOGIN=1` + 이 PC 127.0.0.1) | 모의: 등록된 번호를 직접 입력 | '시험 모의' — 이름으로 만든 가짜 계정으로 연결·로그인 |
| 열쇠 없음 + 그 밖(운영) | '준비 중'(503) | '준비 중'(버튼 잠김) |

시험 모드 판단은 총괄이 넣은 `testOn`(바로 들어가기와 같은 것)을 그대로 씀.

### 열쇠 (값은 코드·문서에 적지 않음)
환경변수 또는 `data/로그인열쇠.json`(예시: `src/auth/로그인열쇠.예시.json` 복사). 환경변수가 먼저. 파일을 고치면 서버 재시작 없이 반영.
`KAKAO_REST_API_KEY`(+`KAKAO_CLIENT_SECRET` 선택), `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`, `PORTONE_STORE_ID`·`PORTONE_IDV_CHANNEL_KEY`·`PORTONE_API_SECRET`, `STEP_PUBLIC_BASE_URL`(콜백 주소 앞부분 — 비우면 들어온 주소).
각 개발자센터에 등록할 콜백 주소: `<주소>/api/auth/oauth/kakao/callback`, `/naver/callback`, `/google/callback`.

### 제한 값 (한공구와 같음)
- 찾기 요청 하나: 30분 유효, 확인 시도 5번 넘으면 처음부터
- 찾기·모의 로그인/연결: 같은 IP 15분에 30번
- 소셜 로그인 요청(state): 10분 — 이 브라우저 쿠키(`step_oauth`)에도 묶어 남이 만든 콜백 주소로 로그인되는 것을 막음(한공구에 없던 보호, 제한 값은 아님)
- 비밀번호 로그인 잠금(5번 → 10분)은 1단계에서 정한 그대로 (한공구는 IP+아이디 15분 10번)

### API (`/api/auth`)
| 주소 | 누가 | 내용 |
|---|---|---|
| `GET /providers` | 누구나 | 소셜별 live·mock, 본인인증 방식(portone·mock·off), 시험 모드 여부 |
| `POST /pw-reset/start` `{login_id}` → `POST /pw-reset/complete` `{identity_verification_id, new_password, phone(모의만)}` | 누구나 | 비밀번호 찾기 |
| `POST /find-id/start` `{name}` → `POST /find-id/complete` `{identity_verification_id, phone(모의만)}` | 누구나 | 아이디 찾기 |
| `GET/PUT /my-phone` `{password, phone}` | 로그인 | 비밀번호 찾기용 휴대폰 |
| `GET /oauth/:p/start?mode=login\|link&next=` · `GET /oauth/:p/callback` | 브라우저 | 실제 소셜 로그인·연결 |
| `POST /oauth/mock-login` · `POST /oauth/mock-link` `{provider, name}` | 시험 모드만 | 모의 로그인·연결 |
| `GET /social` · `DELETE /social/:p` | 로그인 | 내 소셜 연결 보기·해제 |

기록(`auth_login_log.reason`): `pw_reset_*`, `find_id_*`, `phone_set/clear`, `social:<p>`, `social_link:<p>`, `social_unlink:<p>`, `social_unlinked:<p>`(연결 안 된 소셜로 시도) — 값(번호·비밀번호)은 남기지 않음.

## 마이설계 사용 — 조직 단위 켜기 (2026-12-09, 사장님 결정 · 마이설계총괄과 합의)

- 칸: `org_units.use_mysolve` (0/1, 이름 고정). `src/schema.sql` 은 고치지 않고 `core/mysolve-access.js` 의 `ensure(db)` 가 시작할 때 칸을 더함(기본 0). 처음 한 번만 맨 위 조직(본사·총괄)을 켬 — `auth_settings.mysolve_init` 로 한 번만.
- 실제 사용 = 그 계정의 조직부터 맨 위까지 모두 켜짐. 소속 조직이 없는 계정(본사관리자·내근)은 본사 소속으로 봄.
- 바꿀 수 있는 사람 (12-09 클로 컴퍼니 결정): 맨 위 조직(그 법인대리점을 처음 여는 것) = **클로컴퍼니관리자만** / 2단계(사업부·사업단) = 본사관리자 또는 본사 조직 관리자 / 그 아래 = 바로 위 조직의 관리자(`manager_id` 에 연결된 계정) / 바로 위 조직에 관리자가 없으면 = 클로컴퍼니관리자가 대신. 신청 승인 API는 `M.openRoot(db, 승인한 auth_users.id 또는 req.user, unitId)` 로 새 맨 위 조직(법인대리점 · 개인)을 처음 켠다 — 역할은 DB에서 다시 읽어 클로컴퍼니관리자만, 맨 위 조직만, 이미 켜졌으면 `already: true`. 위가 꺼져 있으면 켤 수 없음(409), 끄기는 언제나 가능. 위를 꺼도 아래 설정값은 그대로 남고 실제로만 안 씀.
- 마이설계 창 (12-09 사장님 정리): 관리자 창(`admin`)은 운영사 클로 컴퍼니의 **클로컴퍼니관리자만** (`isOperator()` = 역할이 클로컴퍼니관리자) — 조직 켜짐과 상관없이 늘 `allowed: true`, 범위 `all`. 본사관리자 → `fc` + 범위 `all`(대리점 전체), 조직장 → `fc` + `team`, FC → `fc` + `self`, 정산인사담당 → 창 없음. 고객 앱(회원)은 상관없음.
- API: `GET /api/auth/mysolve` → `{ allowed, window, role, unit_id, chain, blocked_by, reason }` (마이설계 서버는 브라우저의 `step_sid` 쿠키를 붙여 부르면 됨), `GET /api/auth/mysolve/units`(조직별 on · effective · parent_on · can_edit · reason), `PUT /api/auth/mysolve/units/:id {on}`, `GET /api/auth/mysolve/log`(관리자, 누가·언제·어느 조직). `/api/auth/me` 에도 `mysolve: { allowed, window }`.
- 화면: 설정 › 마이설계 사용 (본사관리자·조직장, 내가 바로 위 관리자인 조직만). 다른 화면용 부품 `App.mysolve` — `list()`, `badge(row)`, `toggleHtml(row)`, `toggle(id, on)`, `detail(row)`([> 자세히] 팝업).
- (12-09 추가, 사장님 답) 조직장 = FC 창 + 산하 FC 보기(관리자 창 아님). 응답에 `scope`: `self`(FC, 본인 고객만) · `team`(조직장, 산하 FC) · `all`(본사관리자). `/me` 의 `mysolve` 에도 `scope`.
- `GET /api/auth/mysolve/team` (`M.teamFor`) → `{ scope, fcs:[{ agent_id, emp_no, name, position, org_name }] }` — 범위는 기존 `computeOrgUnitIds`·`orgScope`(내가 조직장인 조직과 그 아래), 마이설계 사용이 실제로 켜진 FC만, 해촉·퇴사·내근직·본인 제외. 연락처·주민번호·계좌는 내주지 않음. 본인이 마이설계를 못 쓰면 403, FC 는 빈 목록, 정산인사 403. 그 FC 고객 보기는 마이설계 쪽에서 `agent_id` 로.
- (12-09 추가) `/api/auth/mysolve` · `/me` 의 `mysolve` 에 `position`(직급: FC·팀장·지점장…), `emp_no`(FC 번호 F000001), `planner_code`(마이설계 설계사 코드 P01…) 포함. `/mysolve/team` 의 각 FC 에도 `org_unit_id` · `planner_code`. 설계사 코드 칸은 새로 만들지 않고 이미 있는 `agents.planner_code`(중복 불가 · 조직 화면 'FC 정보'에 입력 칸 있음 · 마이설계 옮겨 담기가 이 칸으로 연결)를 씀.

## 로그인 · 비밀번호 찾기 방식 — 대리점마다 (2026-12-09, 사장님 확정 A · B · C)

부품: `core/login-methods.js` (express 없음, 첫 인자 db). 판단은 여기 한 곳에서만 한다.

| 방법 (저장 키) | 화면 이름 · 뜻 | 기본 |
|---|---|---|
| `A` | **A 방법(전부 열기)** — 카카오 · 네이버 · 구글 · 지문/얼굴(패스키) · 문자 인증(포트원 본인인증 길: 아이디 찾기 · 비밀번호 찾기). 문자 비용은 대리점 부담 | 끔 |
| `B` | **B 방법(무료만)** — 카카오 · 네이버 · 구글 연결 로그인. 연결해 둔 사람은 비밀번호를 잊어도 간편 로그인으로 들어와 **15분 안에** 지금 비밀번호 없이 새 비밀번호를 정함(한 번만) | 켬 |
| `C` | **C 방법(관리자가 풀어 주기)** — 상위 · 차상위 조직장 · 총무가 [설정 › 임시 비밀번호]에서 발급. 받은 사람은 첫 로그인 때 바로 바꿈 | 켬 |

- 실제로 되는 일(cap) — `LM.allows(db, 사람, cap)`: `social` = A 또는 B, `passkey` = A, `sms` = A, `temp` = C.
- 저장: `agency_settings(agency_id, key='login_methods', value=JSON {A,B,C})`. 표가 없으면 `LM.ensure` 가 만든다(대리점 나누기 설계 4장의 표). 12-09 잠깐 쓴 `{social,temp,sms}` 값은 B · C · A 로 읽는다.
- 사람의 대리점: `auth_users.agency_id` → 소속 맨 위 조직의 `org_units.agency_id` → `step_settings.company_agency_id` → 0. (agency_id 칸은 대리점 나누기 1단계에서 생김)
- 안 되는 일: 간편 로그인 · 연결 403, 비밀번호 찾기 403(유료 인증을 부르기 전에 막음) · 아이디 찾기는 문자 인증이 되는 대리점 계정만 찾음, 조직장 · 총무 발급 403. **본사관리자 · 클로는 C와 상관없이 [계정 관리]에서 늘 발급**.
- 지문/얼굴(패스키): 한공구 `backend/src/routes/passkey.js` 와 같은 길(@simplewebauthn/server 14.0.3, 표 `user_passkeys` 모양 · 도전값 5분 한 번 · 기기 10개까지 · 잃어버리면 다른 방법으로 들어와 [내 정보]에서 삭제)로 만들 예정. **12-10 사장님 승인으로 설치함**(npm 공식 저장소, package.json 에 14.0.3 고정, 한공구와 같은 판 · 같은 지문). 가상 기기 시험(pktest) 통과.
- 로그인 화면은 사람을 모르므로 `GET /providers` 의 `methods_any`(어느 대리점이든 켰나)로 버튼을 숨긴다. 실제 허용은 사람을 안 뒤 다시 판단.
- 바꾸는 사람: 그 대리점 본사관리자 · 클로컴퍼니관리자(`?agency_id=` 로 다른 대리점). 화면: [계정 관리] 맨 위 칸.

### 임시 비밀번호
- 줄 수 있는 사람(`LM.canIssueTemp`): 클로(모두) · 본사관리자(자기 대리점, 클로 계정 빼고) · **총무**(자기 대리점 FC · 조직장 · 총무만 — 본사관리자 · 정산인사담당 · 클로는 못 줌) · 조직장(그 사람의 **상위 · 차상위** 조직장일 때, 대상은 FC · 조직장). 본인에게는 못 줌.
- 상위 · 차상위: 대상 FC 소속 조직부터 위로 올라가며 본인이 아닌 조직장을 차례로 두 명.
- 비밀번호는 응답에서 한 번만. DB 에는 해시만, `auth_temp_pw_log` 에는 누가 · 누구에게 · 어떻게 · 언제 줬나 · 언제 썼나(`used_at`) · 언제 바꿨나(`changed_at`)만. 계정 관리의 새 계정 · 재발급도 같은 기록.
- API: `GET /temp-password/targets`, `POST /temp-password/:userId`, `GET /temp-password/log`(본사관리자 · 클로, 자기 대리점).

### 총무 역할 (`총무`)
- 대리점 안 내근직. FC 연결은 선택. 업무 자료 범위 없음(agentIds `[]`), 마이설계 창 없음. 할 수 있는 일 = 임시 비밀번호 발급.

### 승인 때 맨 위 관리자 계정 (step-migrate 승인 API용)
```js
const LM = require('../../core/login-methods');
LM.createAgencyAdmin(db, 승인한계정id, { agency_id, login_id, display_name, phone, role /* '본사관리자'(법인, 기본) | '조직장'(개인, agent_id 필수) */, agent_id, methods /* {social,temp,sms} 선택 */ })
// → { user_id, login_id, role, agency_id, temp_password(한 번만), methods, first_login: 'temp_password' }
```
- 승인한 계정은 DB에서 다시 읽어 클로컴퍼니관리자만. 같은 아이디는 409. 트랜잭션 안에서 불러도 됨(SAVEPOINT).

## '이 사람 누구?' 짧게 사는 토큰 (2026-12-09, 창고 이사 대비)

부품 `core/auth-token.js`, 설계 메모 `src/auth/토큰설계.md`.
- `POST /api/auth/token { aud }` (로그인한 사람) → `{ token, expires_in: 300 }`. aud = step · mysolve · han · gugak · warehouse.
- `POST /api/auth/token/verify { token, aud }` → 이름 · 역할 · 번호 · 대리점 · 마이설계 창 (민감 정보 없음). **지금은 이 PC(127.0.0.1)에서만**. 바깥 공개 · CORS 는 사장님 · 창고 설정 확인 뒤.
- 열쇠: `STEP_TOKEN_SECRET` 또는 `data/토큰열쇠.key`(처음 쓸 때 무작위로 만듦). 토큰은 만든 로그인 세션에 묶여, 로그아웃 · 만료 · 계정 중지면 바로 무효. DB에 저장하지 않음.

## 한공구 로그인 조각 붙이기 (2026-12-09, 사장님 확정: 로그인 원본 = 스텝)

한공구 파일은 읽기만 하고, 스텝 모양(express 없는 core + 주소만 있는 src/auth)으로 다시 짰다. 4차 때 이대로 창고 07로 옮긴다.

| 한공구 | 스텝 | 메모 |
|---|---|---|
| routes/social.js · userLogins.js | `src/auth/social.js` (이미 있던 길 하나로) | 연결 · 해제 · 업체마다 하나 · 남의 계정에 붙은 소셜 거절 = 같은 규칙. 스텝은 소셜로 계정을 만들지 않음 |
| socialPending.js | (안 옮김) | 소셜 회원가입 임시 정보 — 스텝에 고객 가입 길이 생길 때 그대로 가져옴 |
| routes/passkey.js | `core/passkey.js` + `src/auth/passkey.js` | 표 `auth_passkeys`. A 방법일 때만. `@simplewebauthn/server` 14.0.3 설치됨(빠지면 '준비 중' 503) |
| adminDevices.js · buyerDevices.js | `core/device-keys.js` | 표 `auth_devices` 하나. 쿠키 `step_dk`(HttpOnly · /api/auth). 로그인 [이 컴퓨터 기억] · [내 정보] 끊기. 기간: 기본 365일, 대리점 설정에서 더 짧게만(아래) |
| middleware/auth.js (JWT) | `core/auth-token.js` `bearer` · `fromRequest` | 스텝도 쿠키가 없으면 `Authorization: Bearer <토큰 aud=step>` 을 받음. 토큰은 5분 · 세션에 묶임 |

주소: `POST /device-login` · `GET/POST/DELETE /devices(/:id)` · `GET /passkey/status` · `POST /passkey/register/options|verify` · `POST /passkey/login/options|verify` · `GET /passkeys` · `DELETE /passkeys/:id`.

## 마이설계 응답 칸 더함 (2026-12-09)
`/api/auth/mysolve` · `/api/auth/me` 의 `mysolve`: `agent_name`(FC 이름, agents.name) · `agency_id` · `agency_name`(system_agencies.name, 없으면 step_settings.company_name).

## 이 컴퓨터 기억 기간 — 대리점마다 (2026-12-10, 사장님 결정)
- 기본 365일(한공구와 같음, 쓸 때마다 연장). 대리점이 [계정 관리 › 로그인 · 비밀번호 찾기 방식] 칸에서 **더 짧게만** 바꿈(1~365일, 정수). 바꾸는 사람 = 로그인 방식과 같음(그 대리점 본사관리자 · 클로).
- 저장 `agency_settings(key='device_days')`, 판단 `LM.deviceDays(db, 대리점)` · `LM.deviceDaysFor(db, 사람)`, 쓰는 곳 `DK.daysFor`.
- 줄이면 이미 기억한 컴퓨터에도 바로 적용(마지막 사용이 새 기간보다 오래면 끝).
- 바꾼 기록: 표 `agency_settings_log`(대리점 · 무엇 · 전 · 후 · 누가 · 언제). 로그인 방식 A/B/C 를 바꾼 것도 같은 표에. `GET /login-methods` 의 `log`(바꿀 수 있는 사람에게만).
- 환경변수 `STEP_DEVICE_DAYS` 는 없앰(값은 대리점 설정 한 곳).

## 대리점 나누기 1단계 (2026-12-10 · 설계 docs/대리점_나누기_설계.md · core/tenant.js)
- 로그인하면 `req.user.agency_id`(계정의 대리점) · `view_agency_id`(클로가 고른 대리점) · `tenant`(지금 보는 대리점) · `agencyAgentIds` · `agencyUnitIds` 가 붙음.
- 모듈은 `core/tenant.js` 만 부름: `T.where(db, 'c', req.user, 'customers')` · `T.stamp` · `T.check`. 스스로 대리점을 고르지 않음.
- `scope.js`: 본사관리자 · 정산인사의 '전체(null)'는 **자기 대리점 안**. `agentScope(req, 'c.agent_id')` 는 그 대리점 FC들로, `agentScope(req, 'c.agent_id', 'c')` 처럼 별칭을 주면 `c.agency_id = ?`(담당 없는 줄도 그 대리점 것은 보임). `canSeeAgent` · `orgScope` 도 같음.
- **주의(2단계 몫)**: `req.user.agentIds === null` 을 직접 보고 '전체'로 쓰는 곳(sales `idsOf`, core/customers `findCustomers` 등)은 아직 대리점을 안 거름 → `T.where` 또는 별칭 붙인 agentScope 로 바꿔야 함.
- 계정 관리(`/users` · 임시 비번 · 잠금 풀기 · 로그인 기록 · FC 목록)는 지금 보는 대리점 안만, 남의 대리점 계정은 404. 마지막 본사관리자 검사는 대리점마다. 새 계정의 대리점 = 지금 보는 대리점(클로 계정은 비움).
- 클로 컴퍼니 관리자: 머리 줄에서 대리점을 고름(`PUT /api/auth/view-agency {agency_id|null}`, 세션 `auth_sessions.view_agency_id`). 고르기 전엔 업무 범위 빈 목록 · 대리점 목록과 숫자 요약(`GET /api/auth/agencies`)만. 고름 · 그만 봄 · 열람(같은 주소 1분에 한 번)을 `auth_agency_view_log` 에 남기고, 그 대리점 본사관리자가 계정 관리 화면에서 봄(`GET /api/auth/agency-view-log`).
- 표에 `agency_id` 칸이 없으면(마이그레이션 전) 거르지 않음 = 지금처럼.
- 아직 안 함(사장님 답 뒤): 클로에게 개인정보 가림, 주민번호 열쇠 대리점별.
