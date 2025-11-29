# Social Content Scheduler

Plan TikTok and Instagram content backed by Google Cloud Storage. Pick assets, configure captions/settings, and push directly to TikTok via the Content Posting API or trigger Slack-powered Instagram draft handoffs.

## Features
- Google Cloud Storage browser with mock fallback for local dev
- Multi-platform composer with direct TikTok publishing + Instagram notification flows
- In-memory scheduling queue with auto processing and manual override
- Slack notifications that prompt the Instagram draft automation
- Front-end written in TypeScript and bundled via esbuild for the browser
- Hamburger navigation that links to a dedicated Settings page (stored in `data/settings.json`)
- HEIC images from Google Cloud Storage automatically convert to JPEG previews in-browser
- "Schedule now" control to force-run every queued job in one click
- Clear queue button to wipe pending jobs immediately

## Getting Started
1. **Install dependencies**
   ```bash
   npm install
   ```
2. **Copy env template and fill in credentials**
   ```bash
   # macOS/Linux
   cp .env.example .env
   # Windows (PowerShell)
   copy .env.example .env
   ```
3. **Run in development** (watches server + client bundle)
   ```bash
   npm run dev
   ```
4. **Production build**
   ```bash
   npm run build
   npm start
   ```

The dashboard lives at `http://localhost:4000/` and the Settings UI at `http://localhost:4000/settings.html` (or via the hamburger menu in the header). Both pages are served by the same Express app.

## Environment Variables
See `.env.example` for the complete list:
- **Google Cloud**: `GCP_PROJECT_ID`, `GCS_BUCKET`, `GOOGLE_APPLICATION_CREDENTIALS`
- **TikTok**: `TIKTOK_ACCESS_TOKEN`, `TIKTOK_OPEN_ID`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI`
- **Instagram Graph**: `IG_BUSINESS_ACCOUNT_ID`, `IG_APP_ID`, `IG_APP_SECRET`, `IG_ACCESS_TOKEN`
- **Slack**: `SLACK_BOT_TOKEN`, `SLACK_CHANNEL`, optional `SLACK_USER_ID`

Without credentials the app falls back to mock assets and simulated API calls so you can test the workflow end-to-end. You can also adjust credentials at runtime from `settings.html`; changes persist to `data/settings.json`.

> **Note:** `.heic` / `.heif` files are converted to JPEG on the fly for previewing. Download links remain available if you prefer the original file.

## API Overview
- `GET /api/assets?mediaType=photo|reel`
- `POST /api/schedule` - create job `{ assetId, platform, caption, scheduledFor, settings }`
- `GET /api/jobs` - inspect queue
- `POST /api/jobs/:id/run` - force processing
- `POST /api/jobs/run-all` - process every queued job
- `POST /api/jobs/clear` - delete all jobs
- `GET /api/settings` / `PUT /api/settings` - read or update runtime settings

## Notes
- The in-memory queue is for demo purposes; swap in Redis/BullMQ for persistence.
- TikTok publishing uses the official Content Posting API (see `src/server/services/tiktokService.ts`). Instagram still relies on Slack notifications for manual draft handling.
- Slack draft notifications rely on a bot token with `chat:write` scope.
