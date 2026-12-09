# Sky Vault — Setup, Architecture & Integration Status

## 1. Platform & Scope
- **Platforms**: Web + Android Companion only.
- **Web App**: React 19 + TypeScript + Tailwind CSS v4 + TanStack Query + Motion, backed by Express (`server.ts`). Vercel can serve a public read-only demo without a database; persistent deployments can use the optional Supabase adapter.
- **Android Companion**: Native Kotlin app shares the same backend/Supabase project and performs background device backup runs during the `~08:00 AM` and `~08:00 PM` windows. The web app displays, monitors, and manages backup settings and history.
- **Sky Vault Intelligence (SVI)**: Powered by Gemini (`gemini-4-hydrogen`) strictly on the server (`/api/svi/chat` in Express and `supabase/functions/svi-assistant/index.ts` in Supabase).

## 2. Direct Credential-Based Pooled Cloud Storage
Every new account is pre-provisioned with 5 default storage slots (`Cloudflare R2`, `Backblaze B2`, `Storj DCS`, `Tigris Data`, and `MEGA`) in `awaiting_credentials` state, plus support for linking `WebDAV` (Nextcloud, ownCloud, NAS) and `SFTP` servers. Credentials are encrypted per-user with AES-256-GCM (`ENCRYPTION_KEY` / `TOKEN_ENCRYPTION_KEY`, with optional `ENCRYPTION_KEY_VERSION` key rotation):
- **S3-Compatible Presets**: Cloudflare R2, Backblaze B2, Storj DCS, Tigris Data (`@aws-sdk/client-s3` + `@aws-sdk/lib-storage`)
- **MEGA**: Email + password native encrypted protocol (`megajs`)
- **WebDAV**: Nextcloud / ownCloud / NAS App Tokens & WebDAV (`webdav`)
- **SFTP**: Hostname, port, username, password or PEM private key (`ssh2-sftp-client`)
- **Starter Storage Bucket (Optional)**: Feature-flagged via `STARTER_STORAGE_ENABLED=true` and `STARTER_S3_*`, placed at priority `0` ahead of external accounts with admin-configurable quota (default 1 GB).
- **SkyVault Paid S3 Storage**: Feature-flagged via `SKYVAULT_S3_*` and gated to active paid subscribers.

Uploads automatically overflow across linked accounts in user-defined priority order, split cleanly across accounts when needed with SHA-256 verification, and optionally maintain cross-provider replicas.

## 3. Environment & Deployment Steps
### Public Vercel demo
1. Deploy without Supabase environment variables. Vercel defaults to public demo mode unless `PUBLIC_DEMO_MODE=false` is explicitly set; production without Supabase also defaults to the demo.
2. The demo uses seeded dummy data. Sign-up, uploads, billing, and all other state-changing API requests are disabled. The demo is read-only and does not persist visitor changes.
3. Vercel serves the Vite frontend and the Express API through `api/[...route].ts`.

### Persistent Supabase deployment
1. Configure `PUBLIC_DEMO_MODE=false`, `SUPABASE_URL`, and `SUPABASE_SECRET_KEY`. The secret key is privileged and must remain server-side; never expose it through a `VITE_` variable or commit it.
2. Apply `supabase/app-managed-schema.sql` using the Supabase SQL Editor. Do not apply the existing `supabase/migrations` as a substitute: those migrations reference Supabase Auth users, while the current app manages its own accounts.
3. Configure a stable `ENCRYPTION_KEY` (32-byte hex or base64), then add only the additional integration credentials required by the features you enable.

### Local development
1. Copy `.env.example` to `.env` and optionally configure `GEMINI_API_KEY`, `ENCRYPTION_KEY`, and payment/storage integrations.
2. Build & run web app:
   - `npm install`
   - `npm run build`
   - `npm start`
