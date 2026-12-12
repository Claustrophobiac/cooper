# Cooper Sync Server (Cloudflare Workers)

End-to-end encrypted cross-machine sync backend for Cooper, running entirely on Cloudflare:
- **Cloudflare Workers + Hono** for API routing
- **Better Auth + Cloudflare D1** for passwordless Magic Link accounts & connected device tracking
- **Cloudflare Durable Objects (SQLite + WebSocket Hibernation)** — one isolated `UserSyncDO` per account for opaque E2EE sync blobs and realtime fan-out

## Local Development

```sh
cd sync-server
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

The server runs on `http://127.0.0.1:8787`. With `ALLOW_DEV_MAGIC_LINK=true` and no `RESEND_API_KEY`, Cooper displays a one-click **Complete local dev sign-in** button in **Settings → Account & Sync** so you can test the full magic-link + E2EE sync flow locally without configuring email.

## Production Deployment

1. Create the D1 database and update `database_id` in `wrangler.jsonc`:
   ```sh
   npx wrangler d1 create cooper-sync
   ```
2. Apply migrations to remote D1:
   ```sh
   npm run db:migrate:remote
   ```
3. Set secrets and production vars (`BETTER_AUTH_URL`, `ALLOW_DEV_MAGIC_LINK="false"` in `wrangler.jsonc`):
   ```sh
   npx wrangler secret put BETTER_AUTH_SECRET
   npx wrangler secret put RESEND_API_KEY
   ```
4. Deploy:
   ```sh
   npm run deploy
   ```
