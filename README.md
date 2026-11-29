# Games On Web

A minimal, 100% Cloudflare-native platform where creators can sign up, publish HTML5 games (`.html` or `.zip`), and anyone can play them directly in the browser.

## Features

- **Play in Browser:** Every game runs inside a sandboxed `<iframe>` (`sandbox="allow-scripts allow-pointer-lock allow-modals"`) with a Fullscreen toggle.
- **Publish Games:** Upload a single `.html` file or a `.zip` archive (extracted client-side with `fflate`), with optional title, description, version notes, and `16:9` cover thumbnail.
- **Accounts & Sessions:** Username/email/password signup and login using Web Crypto `PBKDF2` (SHA-256, 100k iterations, random 16-byte salt) and `HttpOnly` `SameSite=Lax` session cookies stored in D1.
- **Creator Dashboard (`/profile`):**
  - Summary stats (total games, likes, comments)
  - Edit title, description, and thumbnail (`PATCH /api/games/:slug`, `POST /api/games/:slug/thumbnail`)
  - Push new versions with changelog notes (`POST /api/games/:slug/versions`)
  - Download your uploaded `.html` or packed `.zip` game files (`GET /api/games/:slug/download`)
  - Delete games and clean up R2 assets (`DELETE /api/games/:slug`)
- **Social & Versioning:**
  - Likes & dislikes (`POST /api/games/:slug/vote`)
  - Comments with owner delete (`POST /api/games/:slug/comments`, `DELETE /api/comments/:id`)
  - Version history panel on each game page
- **UI & Theme:**
  - Styled with Vercel's Geist design tokens (`DESIGN.md`) using `Geist` / `Geist Mono` and `lucide-react` icons.
  - Light and Dark mode toggle persisted in `localStorage`.

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Runtime & API** | Cloudflare Workers + Hono (TypeScript) |
| **Frontend** | React 19 + Vite + Workers Static Assets |
| **Database** | Cloudflare D1 (SQLite) |
| **Storage** | Cloudflare R2 (game bundles + thumbnails) |
| **Zip Handling** | `fflate` (client-side unzip on upload, Worker zip on download) |
| **Icons** | `lucide-react` |
| **CLI / Deploy** | `wrangler` |

## Security

- **Iframe Isolation:** `allow-same-origin` is omitted from the game `<iframe>`, giving games an opaque `null` origin so uploaded JS cannot access cookies, `localStorage`, or authenticated `/api/*` endpoints.
- **D1 Rate Limiting:**
  - `POST /api/auth/login` & `POST /api/auth/signup`: 10 requests / 15 min per IP
  - `POST /api/games`: 10 uploads / hour per user + IP
  - `POST /api/games/:slug/comments`: 20 comments / 10 min per user
  - `POST /api/games/:slug/vote`: 60 votes / 5 min per user
- **Cloudflare Turnstile (Optional):** Automatically enforced on `/login`, `/signup`, and `/publish` when `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET` are configured.

### Planned Hardening
- Add `Content-Security-Policy: sandbox allow-scripts allow-pointer-lock allow-modals; frame-ancestors 'self'` on `/sandbox/*` (or serve `/sandbox/*` from a separate domain).
- Add strict file extension allowlist for game bundles and magic-byte validation for thumbnails.

## Project Structure

```text
├── index.html                  # App shell, Geist fonts, no-flash theme script
├── wrangler.jsonc              # Workers, Assets, D1, and R2 bindings
├── DESIGN.md                   # Vercel Geist design system reference
├── migrations/
│   ├── 0001_init.sql           # games table
│   ├── 0002_auth.sql           # users, sessions, games.user_id
│   ├── 0003_social_and_versions.sql  # game_votes, game_comments, game_versions
│   ├── 0004_description.sql    # games.description
│   ├── 0005_thumbnail.sql      # games.thumbnail_key
│   └── 0006_rate_limits.sql    # rate_limits table
└── src/
    ├── worker/index.ts         # Hono API, auth, R2 upload/download, sandbox
    └── client/
        ├── main.tsx
        ├── App.tsx             # All routes (/, /login, /signup, /publish, /profile, /play/:slug)
        └── index.css           # Light & dark Geist theme styles
```

## Local Development

```bash
npm install
npm run db:local
npm run dev
```

Run typecheck and production build:

```bash
npm run typecheck
npm run build
```

## Deploying to Cloudflare

1. Create your D1 database and R2 bucket, then set `database_id` in `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create games-on-web-db
   npx wrangler r2 bucket create games-on-web-bucket
   ```
2. Apply migrations to the remote D1 database:
   ```bash
   npx wrangler d1 migrations apply games-on-web-db --remote
   ```
3. *(Optional)* Enable Cloudflare Turnstile:
   - Set `TURNSTILE_SITE_KEY` in `wrangler.jsonc` (`vars`).
   - Add the secret:
     ```bash
     npx wrangler secret put TURNSTILE_SECRET
     ```
4. Deploy:
   ```bash
   npm run deploy
   ```

