// 외부 로그인 열쇠 읽기 (세션 D 소유) — 값은 코드·문서에 절대 적지 않는다.
// 순서: 환경변수 → data/로그인열쇠.json (예시 모양은 src/auth/로그인열쇠.예시.json, 값은 비어 있음)
// 파일을 고치면 서버를 다시 켜지 않아도 다음 요청부터 반영된다.
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', '..', 'data', '로그인열쇠.json');
const NAMES = [
  'KAKAO_REST_API_KEY', 'KAKAO_CLIENT_SECRET',
  'NAVER_CLIENT_ID', 'NAVER_CLIENT_SECRET',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET',
  'PORTONE_STORE_ID', 'PORTONE_IDV_CHANNEL_KEY', 'PORTONE_API_SECRET',
  'STEP_PUBLIC_BASE_URL', // 콜백 주소의 앞부분 (예: https://step.회사도메인) — 비우면 들어온 주소 기준
];

let cache = { mtime: -1, data: {} };
function fileData() {
  try {
    const st = fs.statSync(FILE);
    if (st.mtimeMs !== cache.mtime) {
      const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^﻿/, ''));
      cache = { mtime: st.mtimeMs, data: raw && typeof raw === 'object' ? raw : {} };
    }
    return cache.data;
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn('[auth] data/로그인열쇠.json 을 읽지 못했습니다:', e.message);
    cache = { mtime: -1, data: {} };
    return {};
  }
}

const get = (name) => String(process.env[name] || fileData()[name] || '').trim();

const PROVIDERS = {
  kakao: { label: '카카오', id: () => get('KAKAO_REST_API_KEY'), secret: () => get('KAKAO_CLIENT_SECRET') },
  naver: { label: '네이버', id: () => get('NAVER_CLIENT_ID'), secret: () => get('NAVER_CLIENT_SECRET') },
  google: { label: '구글', id: () => get('GOOGLE_CLIENT_ID'), secret: () => get('GOOGLE_CLIENT_SECRET') },
};
// 한공구와 같은 판단: 카카오는 REST 키만 있으면, 네이버·구글은 시크릿까지 있어야 실제 연동
const live = (p) => !!(PROVIDERS[p] && PROVIDERS[p].id() && (p === 'kakao' || PROVIDERS[p].secret()));
const portone = () => ({ store: get('PORTONE_STORE_ID'), channel: get('PORTONE_IDV_CHANNEL_KEY'), secret: get('PORTONE_API_SECRET') });
const portoneLive = () => { const p = portone(); return !!(p.store && p.channel && p.secret); };

module.exports = { get, NAMES, FILE, PROVIDERS, live, portone, portoneLive };
