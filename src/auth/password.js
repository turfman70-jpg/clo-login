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

// 규칙: 8자 이상, 문자와 숫자 섞기
function checkStrength(pw) {
  pw = String(pw || '');
  if (pw.length < MIN_LEN) return `비밀번호는 ${MIN_LEN}자 이상이어야 합니다`;
  if (pw.length > 200) return '비밀번호가 너무 깁니다';
  if (!/[0-9]/.test(pw) || !/[^0-9]/.test(pw)) return '비밀번호에 문자와 숫자를 함께 넣어 주세요';
  return null;
}

// 읽기 쉬운 무작위 비밀번호 (헷갈리는 글자 0/O/1/l/I 제외)
function randomPassword(len = 14) {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  while (true) {
    s = '';
    for (let i = 0; i < len; i++) s += chars[crypto.randomInt(chars.length)];
    if (!checkStrength(s)) return s;
  }
}

module.exports = { hash, hashSync, verify, DUMMY, checkStrength, randomPassword, MIN_LEN };
