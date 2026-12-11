// 스텝 계정 · 조직 → 클로 로그인 가져오기 (이 PC 전용 · 스텝 DB 는 읽기만)
// 쓰는 법: node 가져오기.js [스텝 DB 경로]   (기본 ../스텝시스템/data/ga.db)
// 스텝이 클로 로그인으로 넘어오기 전(전환 전)까지는 다시 돌리면 스텝 것으로 덮어씀. 전환 뒤에는 클로 로그인이 원본 → 돌리지 않음.
// 옮기지 않는 것: 로그인 세션(auth_sessions) · '이 컴퓨터 기억'(auth_devices, 쿠키 이름이 달라 새로 기억) · 웹으로는 절대 옮기지 않음.
'use strict';
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { open } = require('./src/db');
const auth = require('./src/auth');

const 표 = ['org_units', 'agents', 'system_agencies', 'step_settings', 'agency_settings', 'agency_settings_log',
  'auth_users', 'auth_social', 'auth_passkeys', 'auth_temp_pw_log', 'auth_settings', 'auth_mysolve_log'];

// 로그인에 필요 없는 개인 정보는 안 옮김 (세션 D 2026-12-11): FC 생년월일 · 성별 · 주소 · 계좌 · 등록번호 · 메모 등
const 안옮길칸 = { agents: ['birth_date', 'gender', 'email', 'address', 'reg_no', 'bank_name', 'bank_account', 'memo', 'license_life', 'license_nonlife', 'license_third', 'license_variable', 'recruiter_id'] };

function 가져오기(스텝파일, db) {
  if (!fs.existsSync(스텝파일)) throw new Error('스텝 DB 가 없어요: ' + 스텝파일);
  const src = new DatabaseSync(스텝파일, { readOnly: true });
  const 있나 = (d, t) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const 칸 = (d, t) => d.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
  const 결과 = {};
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN');
  try {
    for (const t of [...표].reverse()) if (있나(db, t)) db.exec(`DELETE FROM ${t}`);
    for (const t of 표) {
      if (!있나(src, t) || !있나(db, t)) { 결과[t] = '없음'; continue; }
      const 같은칸 = 칸(src, t).filter((c) => 칸(db, t).includes(c) && !(안옮길칸[t] || []).includes(c));
      const 줄 = src.prepare(`SELECT ${같은칸.map((c) => `"${c}"`).join(',')} FROM ${t}`).all();
      const ins = db.prepare(`INSERT INTO ${t} (${같은칸.map((c) => `"${c}"`).join(',')}) VALUES (${같은칸.map(() => '?').join(',')})`);
      for (const r of 줄) ins.run(...같은칸.map((c) => r[c]));
      결과[t] = 줄.length;
    }
    db.exec('DELETE FROM auth_sessions');
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name='auth_devices'").get()) db.exec('DELETE FROM auth_devices');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); src.close(); }
  return 결과;
}

if (require.main === module) {
  const 스텝파일 = path.resolve(process.argv[2] || path.join(__dirname, '..', '스텝시스템', 'data', 'ga.db'));
  const db = open();
  auth.attach(require('express')(), db); // 표 · 칸 준비
  console.log('가져옴:', 가져오기(스텝파일, db));
  // 표 준비 때 새로 만든 첫 계정 안내 파일은 가져온 계정으로 바뀌었으니 지움
  for (const f of fs.readdirSync(path.join(__dirname, 'data'))) if (/^초기.*\(clo-login\)\.txt$/.test(f)) fs.rmSync(path.join(__dirname, 'data', f));
}
module.exports = { 가져오기, 표 };
