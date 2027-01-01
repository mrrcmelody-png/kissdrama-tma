# KissDrama — Telegram Mini App for Movie Drama Shots

A full-stack **Telegram Mini App (TMA)** designed for vertical short-drama series ("Drama Shots") with bilingual **Khmer (ខ្មែរ) / English** support, TikTok/ReelShort-style swipe player (MP4 & HLS `.m3u8`), SQLite persistence, and HMAC-SHA256 Telegram `initData` authentication.

## Project Structure

- `server/` — Node.js + Express + `node:sqlite` REST API, Telegram `initData` auth verification, sample drama seeding, and optional `/start` Bot poller.
- `client/` — React + TypeScript + Vite + Tailwind CSS + `hls.js` mobile-first Dark Cinema Mini App.
- `scripts/dev.mjs` — Runs both backend (`:4000`) and frontend (`:5173`) concurrently.

## Quick Start (Local Browser Preview)

1. Copy environment variables:
   ```powershell
   Copy-Item .env.example .env
   ```
2. Install dependencies (already installed if scaffolded):
   ```powershell
   npm --prefix server install
   npm --prefix client install
   ```
3. Run tests:
   ```powershell
   npm test
   ```
4. Start both backend & frontend in dev mode:
   ```powershell
   npm run dev
   ```
   Open `http://localhost:5173` in your browser (uses Dev Preview user automatically when `ALLOW_DEV_AUTH=true`).

## Connect to Telegram (`@BotFather`)

1. Open **@BotFather** on Telegram, run `/newbot`, and copy your `BOT_TOKEN`.
2. Build the frontend or expose your server via HTTPS (e.g. `cloudflared tunnel --url http://localhost:4000` or `ngrok http 4000`).
3. Build production client so Express serves both API + UI on a single port (`4000`):
   ```powershell
   npm run build
   ```
4. Update `.env`:
   ```env
   BOT_TOKEN=your-bot-token
   WEBAPP_URL=https://your-https-tunnel-url
   AUTH_SECRET=replace-with-random-secret
   ALLOW_DEV_AUTH=false
   ENABLE_BOT_POLLING=true
   ```
5. Start the production server:
   ```powershell
   npm start
   ```
6. Send `/start` to your bot in Telegram and tap **🎬 បើក KissDrama Shots / Watch Now**!
