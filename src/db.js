// 클로 로그인 DB (2026-12-11 · 창고 총괄) — 스텝 src/db.js 를 로그인에 필요한 만큼만 줄임
// 표: 계정(auth_*) · 조직(org_units · agents — 역할 · 범위 계산에 씀) · 대리점(system_agencies · agency_settings) · step_settings
// 업무 표(고객 · 계약 등)는 스텝 schema.sql 을 그대로 실행해 빈 표로만 생김(대리점 나누기 코드가 이름을 찾기 때문, 자료는 넣지 않음).
'use strict';
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
// 로그인 코드(src/auth · core)는 GA_DB 로 DB 파일을 찾으므로 같은 값을 씀. 기본 data/clo-login.db
if (!process.env.GA_DB) process.env.GA_DB = process.env.CLO_DB || path.join('data', 'clo-login.db');
const DB_FILE = path.resolve(ROOT, process.env.GA_DB);

function open() {
  fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
  const db = new DatabaseSync(DB_FILE);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  db.exec(fs.readFileSync(path.join(__dirname, 'modules', 'system', 'schema.sql'), 'utf8'));
  require('./agency-migrate').migrate(db);
  return db;
}

module.exports = { open, DB_FILE };
