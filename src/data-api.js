'use strict';
// 클로 프로 '데이터 관리' 메뉴용 읽기 길 (사장님 2026-12-11 "데이터 관리 메뉴 지금 만들어 놔") — 클로컴퍼니관리자만 · 읽기만
//   GET /api/auth/logins?limit=50&before=<id>   로그인 기록(최근 순 · 쪽 나누기: 다음 쪽은 받은 마지막 id 를 before 로)
//   GET /api/auth/accounts                       계정 목록 (비밀번호 · 해시 · 토큰은 내보내지 않음)
// 로그인 기록 보관 = 영구 (사장님 2026-12-11 "그렇게 해") — auth_login_log 를 지우는 자동 동작을 만들지 않는다
// src/auth/index.js attach 안에서 붙임 (authenticate 가 req.user 를 채운 다음)

module.exports = function 데이터길(app, db, ROLES) {
  const 관리자만 = (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: '로그인이 필요합니다' });
    if (req.user.role !== ROLES.CLO) return res.status(403).json({ error: '클로 컴퍼니 관리자만 볼 수 있어요' });
    next();
  };
  const 기기 = (ua) => {
    const s = String(ua || '');
    if (!s) return null;
    const os = /iPhone|iPad/.test(s) ? 'iPhone/iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS/.test(s) ? 'Mac' : '기타';
    const br = /Edg\//.test(s) ? 'Edge' : /SamsungBrowser/.test(s) ? '삼성 인터넷' : /KAKAOTALK/i.test(s) ? '카카오톡' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : /node|undici/i.test(s) ? '프로그램' : '기타';
    return `${os} · ${br}`;
  };
  const 까닭 = { bad_password: '비밀번호 틀림', no_user: '없는 아이디', device: '이 컴퓨터 기억', inactive: '사용 중지 계정', role: '들어갈 수 없는 역할', dismissed: '해촉 · 퇴사', device_fail: '기억 정보 없음', rules_change: '로그인 규칙 바꿈', device_remember: '이 컴퓨터 기억 켬' };

  app.get('/api/auth/logins', 관리자만, (req, res) => {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 500);
    const before = parseInt(req.query.before, 10) || null;
    const rows = db.prepare(`
      SELECT l.id, l.login_id, l.user_id, l.ok, l.reason, l.ip, l.created_at,
             COALESCE(u.display_name, l.login_id) AS name, l.user_agent AS ua
        FROM auth_login_log l LEFT JOIN auth_users u ON u.id = l.user_id
       ${before ? 'WHERE l.id < ?' : ''}
       ORDER BY l.id DESC LIMIT ?`).all(...(before ? [before, limit] : [limit]));
    res.json({
      기록: rows.map((r) => ({ id: r.id, 아이디: r.login_id, 이름: r.name, 언제: r.created_at, IP: r.ip || null, 기기: 기기(r.ua), 성공: !!r.ok, 까닭: r.reason ? (까닭[r.reason] || r.reason) : (r.ok ? '아이디 · 비밀번호' : null) })),
      다음before: rows.length === limit ? rows[rows.length - 1].id : null,
      전체: db.prepare('SELECT COUNT(*) AS n FROM auth_login_log').get().n,
    });
  });

  app.get('/api/auth/accounts', 관리자만, (req, res) => {
    const rows = db.prepare(`SELECT id, login_id, display_name, role, active, last_login_at, created_at, org_site, org_grade, org_duty, org_dept FROM auth_users ORDER BY active DESC, role, login_id`).all();
    res.json({ 계정: rows.map((r) => ({ id: r.id, 아이디: r.login_id, 이름: r.display_name || null, 역할: r.role, 상태: r.active ? '사용 중' : '중지', 마지막로그인: r.last_login_at || null, 만든날: r.created_at || null,
      사업장: r.org_site || null, 직급: r.org_grade || null, 직책: r.org_duty || null, 부서: r.org_dept || null })) });   // 직원 등록 4칸 (2026-12-11)
  });
};
