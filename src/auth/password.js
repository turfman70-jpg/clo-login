// 비밀번호 해시 — Node 내장 crypto.scrypt 만 사용 (세션 D 소유)
const crypto = require('crypto');

const N = 16384, R = 8, P = 1, KEYLEN = 64;
const MIN_LEN = 8;

function hashSync(pw) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(pw), salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

function hash(pw) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16);
    crypto.scrypt(String(pw), salt, KEYLEN, { N, r: R, p: P }, (err, key) => {
      if (err) return reject(err);
      resolve(`scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`);
    });
  });
}

function verify(pw, stored) {
  return new Promise((resolve) => {
    const parts = String(stored || '').split('$');
    if (parts.length !== 6 || parts[0] !== 'scrypt') return resolve(false);
    const [, n, r, p, saltB64, keyB64] = parts;
    const expected = Buffer.from(keyB64, 'base64');
    crypto.scrypt(String(pw), Buffer.from(saltB64, 'base64'), expected.length,
      { N: Number(n), r: Number(r), p: Number(p) }, (err, key) => {
        if (err) return resolve(false);
        resolve(crypto.timingSafeEqual(key, expected));
      });
  });
}

// 존재하지 않는 아이디에도 같은 시간을 쓰게 하는 가짜 해시 (아이디 존재 여부 추측 방지)
const DUMMY = hashSync(crypto.randomBytes(12).toString('hex'));

// 규칙(사장님 결정 2026-12-11 · PC 공통 규칙 4번): 8자리 이상 + 숫자 · 문자 · 특수문자 모두. 화면에도 RULE_TEXT 를 칸 옆에 표시
const RULE_TEXT = '8자리 이상 · 숫자 · 문자 · 특수문자';
function checkStrength(pw) {
  pw = String(pw || '');
  const R = require('../../core/login-rules'), r = R.current(), 글 = R.ruleText(r); // 규칙은 한곳(core/login-rules)에서
  if (pw.length < r.pw_min) return `비밀번호는 ${글}를 모두 넣어 주세요`;
  if (pw.length > 200) return '비밀번호가 너무 깁니다';
  if ((r.pw_digit && !/[0-9]/.test(pw)) || (r.pw_letter && !/[A-Za-z가-힣]/.test(pw)) || (r.pw_special && !/[^0-9A-Za-z가-힣\s]/.test(pw))) return `비밀번호는 ${글}를 모두 넣어 주세요`;
  return null;
}

// 읽기 쉬운 무작위 비밀번호 (헷갈리는 글자 0/O/1/l/I 제외)
function randomPassword(len = 14) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%*?';
  let s = '';
  while (true) {
    s = '';
    for (let i = 0; i < len; i++) s += chars[crypto.randomInt(chars.length)];
    if (!checkStrength(s)) return s;
  }
}

module.exports = { hash, hashSync, verify, DUMMY, checkStrength, randomPassword, MIN_LEN, RULE_TEXT };
