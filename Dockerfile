# 클로 로그인 (Render · Docker) — 스텝 Dockerfile 을 본뜸 (2026-12-11)
#  data/ (DB · 토큰 열쇠 · 첫 비밀번호 파일) 은 들어가지 않음 → 웹은 빈 DB 로 시작, 첫 계정은 환경변수 비밀번호.
FROM node:24-slim
WORKDIR /srv/clo
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production
ENV CLO_DB=/srv/data/clo-login.db
ENV STEP_COOKIE_SECURE=1
EXPOSE 10000
CMD ["node", "server.js"]
