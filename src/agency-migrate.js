// 대리점 나누기 1단계 — 업무 표에 agency_id 칸 · 대리점 안에서만 겹치면 안 되는 번호 · 자식 표 자동 채우기 (총괄 몫, 시스템 관리 세션이 만듦 · 2026-12-10)
// 설계: docs/대리점_나누기_설계.md 1장. 거르기는 core/tenant.js (step-auth) 한 곳에서만 — 이 파일은 칸과 채우기만.
//
// db.js open() 끝에서 매번 부른다. 모자란 것만 더하고, 이미 있으면 그대로(여러 번 불러도 같은 결과).
//   1) 1번 대리점: system_agencies 가 비어 있으면 1줄 만듦(이름 = step_settings.company_name). 지금 시험 자료는 모두 이 대리점.
//   2) 칸: 아래 TABLES 의 표마다 agency_id INTEGER 가 없으면 더함 + 색인.
//   3) 번호: UNIQUE(번호) → UNIQUE(agency_id, 번호) 로 바꾸기 (표를 새로 만들어 같은 id 그대로 옮김 — SQLite 공식 12단계 방법).
//   4) 처음 한 번만(step_settings.agency_mig_v1): 비어 있는 agency_id 를 1번 대리점으로. 클로 컴퍼니 관리자 계정은 비워 둠(대리점 없음).
//   5) 트리거: 새 줄을 넣을 때 agency_id 가 비었으면 부모 줄의 값을 복사 (모듈 코드를 안 고쳐도 자식 표가 채워짐).
//      부모가 없는 표(com_rule_sets · com_payroll_runs · papers_types · products · 맨 위 조직)는 모듈이 직접 넣어야 함(2단계).
// 일부러 안 건드리는 것: fcqual_*(자기 agency_id 규칙이 따로 있음), insurers · system_rules(같이 씀), auth_sessions 등 로그인 부속(계정을 따라감),
//   com_payroll_runs 의 month PRIMARY KEY(수수료 코드가 ON CONFLICT(month) 를 씀 → 수수료 세션이 2단계에 바꿈).
'use strict';

// [표, 부모에서 값을 찾는 식(NEW.칸 사용) | null]
const TABLES = [
  ['org_units', 'SELECT agency_id FROM org_units WHERE id = NEW.parent_id'],
  ['agents', 'SELECT agency_id FROM org_units WHERE id = NEW.org_unit_id'],
  ['auth_users', 'SELECT agency_id FROM agents WHERE id = NEW.agent_id'],
  ['family_groups', null], // 고객이 들어올 때 고객 트리거가 채움
  ['customers', 'COALESCE((SELECT agency_id FROM agents WHERE id = NEW.agent_id), (SELECT agency_id FROM family_groups WHERE id = NEW.group_id))'],
  ['contracts', 'COALESCE((SELECT agency_id FROM customers WHERE id = NEW.customer_id), (SELECT agency_id FROM agents WHERE id = NEW.agent_id))'],
  ['products', null],
  ['customer_addresses', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_phones', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_contacts', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_memos', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_rrn_views', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_transfers', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_rrn_consents', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['customer_rrn_intake', 'COALESCE((SELECT agency_id FROM customers WHERE id = NEW.customer_id), (SELECT agency_id FROM agents WHERE id = NEW.agent_id))'],
  ['sales_customer_notices', 'SELECT agency_id FROM customers WHERE id = NEW.customer_id'],
  ['contract_insureds', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['contract_events', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['contract_details', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['contract_coverages', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['sales_contract_managers', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['sales_contract_transfers', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['sales_transfer_batches', 'SELECT agency_id FROM agents WHERE id = NEW.from_agent_id'],
  ['papers_types', null],
  ['papers_items', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['papers_files', 'SELECT agency_id FROM papers_items WHERE id = NEW.item_id'],
  ['com_rule_sets', null],
  ['com_rule_position_rates', 'SELECT agency_id FROM com_rule_sets WHERE id = NEW.rule_set_id'],
  ['com_rule_clawbacks', 'SELECT agency_id FROM com_rule_sets WHERE id = NEW.rule_set_id'],
  ['com_rule_items', 'SELECT agency_id FROM com_rule_sets WHERE id = NEW.rule_set_id'],
  ['com_rule_cb_tiers', 'SELECT agency_id FROM com_rule_sets WHERE id = NEW.rule_set_id'],
  ['com_income', 'SELECT agency_id FROM contracts WHERE id = NEW.contract_id'],
  ['com_dist', 'SELECT agency_id FROM com_income WHERE id = NEW.income_id'],
  ['com_payouts', 'SELECT agency_id FROM com_dist WHERE id = NEW.dist_id'],
  ['com_payroll', 'SELECT agency_id FROM agents WHERE id = NEW.agent_id'],
  ['com_payroll_runs', null],
  ['com_adjustments', 'SELECT agency_id FROM agents WHERE id = NEW.agent_id'],
  ['hr_events', 'SELECT agency_id FROM agents WHERE id = NEW.agent_id'],
  ['hr_trainings', 'SELECT agency_id FROM agents WHERE id = NEW.agent_id'],
  ['org_branch_contracts', 'SELECT agency_id FROM org_units WHERE id = NEW.unit_id'],
  ['board_posts', 'COALESCE((SELECT agency_id FROM org_units WHERE id = NEW.target_org_id), (SELECT agency_id FROM auth_users WHERE id = NEW.author_user_id))'],
  ['board_files', 'SELECT agency_id FROM board_posts WHERE id = NEW.post_id'],
  ['catalog_links', 'SELECT agency_id FROM products WHERE id = NEW.product_id'],
  ['work_events', 'COALESCE((SELECT agency_id FROM auth_users WHERE id = NEW.user_id), (SELECT agency_id FROM customers WHERE id = NEW.customer_id))'],
];

// 대리점 안에서만 겹치면 안 되는 번호 (표 → 칸들)
const UNIQUES = {
  org_units: ['code'],
  agents: ['emp_no', 'planner_code'],
  family_groups: ['group_no'],
  customers: ['customer_no'],
  contracts: ['policy_no'],
  papers_types: ['name'],
  com_rule_sets: ['effective_month'],
};

const MARK = 'agency_mig_v1';
const CLO = '클로컴퍼니관리자';

const exists = (db, t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const cols = (db, t) => db.prepare(`PRAGMA table_info("${t}")`).all().map((c) => c.name);

// CREATE TABLE 글에서 주석을 빼고, 괄호 안을 맨 바깥 쉼표로 나눈다
function splitCreate(sql) {
  const s = sql.replace(/--[^\n]*/g, '');
  const open = s.indexOf('(');
  const close = s.lastIndexOf(')');
  const head = s.slice(0, open).trim();
  const body = s.slice(open + 1, close);
  const parts = [];
  let depth = 0, cur = '', q = null;
  for (const ch of body) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"') { q = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { parts.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return { head, parts };
}
const colName = (def) => (def.match(/^"?([A-Za-z_][\w]*)"?\s/) || [])[1];
const isConstraint = (def) => /^(UNIQUE|CHECK|PRIMARY|FOREIGN|CONSTRAINT)\b/i.test(def);
const inlineUnique = (sql, col) => splitCreate(sql).parts.some((d) => !isConstraint(d) && colName(d) === col && /\bUNIQUE\b/i.test(d));

// 번호 칸의 UNIQUE 를 대리점별로: 새 표 만들기 → 같은 id 로 옮기기 → 옛 표 지우기 → 이름 바꾸기 → 색인 다시
function rebuildUnique(db, table, ucols) {
  const row = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
  if (!row) return false;
  const need = ucols.filter((c) => inlineUnique(row.sql, c));
  if (!need.length) return false;
  const { parts } = splitCreate(row.sql);
  const defs = parts.map((d) => (!isConstraint(d) && need.includes(colName(d)) ? d.replace(/\s+UNIQUE\b/i, '') : d));
  if (!defs.some((d) => !isConstraint(d) && colName(d) === 'agency_id')) {
    const firstCon = defs.findIndex(isConstraint);
    defs.splice(firstCon < 0 ? defs.length : firstCon, 0, 'agency_id INTEGER');
  }
  for (const c of need) defs.push(`UNIQUE (agency_id, ${c})`);
  const tmp = `${table}__agency_new`;
  const oldCols = cols(db, table);
  const indexes = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL").all(table).map((r) => r.sql);
  db.exec(`DROP TABLE IF EXISTS "${tmp}"`);
  db.exec(`CREATE TABLE "${tmp}" (\n  ${defs.join(',\n  ')}\n)`);
  const keep = oldCols.filter((c) => cols(db, tmp).includes(c)).map((c) => `"${c}"`).join(', ');
  db.exec(`INSERT INTO "${tmp}" (${keep}) SELECT ${keep} FROM "${table}"`);
  db.exec(`DROP TABLE "${table}"`);
  db.exec(`ALTER TABLE "${tmp}" RENAME TO "${table}"`);
  for (const sql of indexes) db.exec(sql.replace(/^CREATE (UNIQUE )?INDEX (?!IF NOT EXISTS)/i, 'CREATE $1INDEX IF NOT EXISTS '));
  return true;
}

function ensureAgencyOne(db) {
  if (!exists(db, 'system_agencies')) return null;
  const any = db.prepare('SELECT MIN(id) AS id FROM system_agencies').get().id;
  if (any) return any;
  let name = '스텝 법인대리점(예시)';
  try { const r = db.prepare("SELECT value FROM step_settings WHERE key = 'company_name'").get(); if (r && r.value) name = r.value; } catch {}
  return Number(db.prepare('INSERT INTO system_agencies (id, name, memo) VALUES (1, ?, ?)').run(name, '지금까지의 시험 자료가 속한 대리점 (대리점 나누기 1단계에서 만듦)').lastInsertRowid);
}

function migrate(db) {
  const report = { columns: [], rebuilt: [], filled: 0, triggers: 0 };
  const present = TABLES.filter(([t]) => exists(db, t));
  // 우리 트리거는 다시 만들 것이므로 먼저 지움 (표를 다시 만들 때 걸리지 않게)
  for (const r of db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'trg_agency_%'").all()) db.exec(`DROP TRIGGER "${r.name}"`);

  // 3) 번호 UNIQUE 바꾸기 — 외래키 검사를 잠시 끄고 한 번에
  const toRebuild = Object.entries(UNIQUES).filter(([t, cs]) => {
    const row = exists(db, t) && db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    return row && cs.some((c) => inlineUnique(row.sql, c));
  });
  if (toRebuild.length) {
    const before = db.prepare('PRAGMA foreign_key_check').all().length;
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec('PRAGMA legacy_alter_table = ON');
    db.exec('BEGIN');
    try {
      for (const [t, cs] of toRebuild) if (rebuildUnique(db, t, cs)) report.rebuilt.push(t);
      const after = db.prepare('PRAGMA foreign_key_check').all().length;
      if (after > before) throw new Error(`외래키 어긋남이 생김 (${before} → ${after})`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error('[대리점 나누기] 번호 칸 바꾸기 실패 — 되돌림: ' + e.message);
    } finally {
      db.exec('PRAGMA legacy_alter_table = OFF');
      db.exec('PRAGMA foreign_keys = ON');
    }
  }

  // 2) 칸 · 색인
  for (const [t] of present) {
    if (!cols(db, t).includes('agency_id')) { db.exec(`ALTER TABLE "${t}" ADD COLUMN agency_id INTEGER`); report.columns.push(t); }
    db.exec(`CREATE INDEX IF NOT EXISTS ix_${t}_agency ON "${t}"(agency_id)`);
  }

  // 1) · 4) 처음 한 번만: 1번 대리점 만들고 빈 칸 채우기
  const done = db.prepare('SELECT value FROM step_settings WHERE key = ?').get(MARK);
  if (!done) {
    const ag = ensureAgencyOne(db);
    if (ag) {
      db.exec('BEGIN');
      try {
        for (const [t] of present) {
          const where = t === 'auth_users' ? `agency_id IS NULL AND role <> '${CLO}'` : 'agency_id IS NULL';
          report.filled += db.prepare(`UPDATE "${t}" SET agency_id = ? WHERE ${where}`).run(ag).changes;
        }
        db.prepare('INSERT INTO step_settings (key, value) VALUES (?, ?)').run(MARK, `agency:${ag} · ${new Date().toISOString()}`);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  }

  // 5) 트리거: 비어 있으면 부모 값 복사
  for (const [t, expr] of present) {
    if (!expr) continue;
    const need = [...expr.matchAll(/NEW\.(\w+)/g)].map((m) => m[1]);
    if (!need.every((c) => cols(db, t).includes(c))) continue; // 그 칸이 없는 옛 표면 건너뜀
    let extra = '';
    if (t === 'customers') extra = `\n  UPDATE family_groups SET agency_id = (SELECT agency_id FROM customers WHERE rowid = NEW.rowid) WHERE id = NEW.group_id AND agency_id IS NULL;`;
    db.exec(`CREATE TRIGGER IF NOT EXISTS trg_agency_${t} AFTER INSERT ON "${t}" WHEN NEW.agency_id IS NULL BEGIN
  UPDATE "${t}" SET agency_id = (${expr}) WHERE rowid = NEW.rowid;${extra}
END`);
    report.triggers++;
  }
  // 고객이 처음부터 agency_id 를 갖고 들어와도 가족 묶음은 채움
  if (exists(db, 'customers') && exists(db, 'family_groups')) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS trg_agency_customers_group AFTER INSERT ON customers WHEN NEW.agency_id IS NOT NULL BEGIN
  UPDATE family_groups SET agency_id = NEW.agency_id WHERE id = NEW.group_id AND agency_id IS NULL;
END`);
  }
  return report;
}

module.exports = { migrate, TABLES, UNIQUES };
