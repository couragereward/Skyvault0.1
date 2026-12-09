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

## 3. Environment & Deployment Steps

### Vercel Deployment Guide
For detailed deployment instructions, see [`docs/VERCEL_DEPLOYMENT.md`](./VERCEL_DEPLOYMENT.md) which covers:
- Public read-only demo deployment (no database)
- Persistent production deployment with Supabase
- Environment variable configuration
- Troubleshooting common issues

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

## 4. Supabase Database Setup

### Prerequisites
- A Supabase project (create at https://supabase.com)
- Project URL and service_role key from Project Settings → API

### Step 1: Apply the Database Schema
1. Go to your Supabase project's SQL Editor
2. Run the SQL commands from `supabase/app-managed-schema.sql`

The schema creates:
- `skyvault_app_users` - User accounts managed by the app (not Supabase Auth)
- `skyvault_app_sessions` - Active sessions with token hashes
- `skyvault_app_state` - Persistent application state
- `skyvault_write_app_state()` - Optimistic locking function for state updates
- Storage bucket `skyvault-app-data` for file storage

### Step 2: Configure Environment Variables

| Variable | Description | Required |
|----------|-------------|----------|
| `SUPABASE_URL` | Your Supabase project URL (https://your-project.supabase.co) | Yes (if not demo mode) |
| `SUPABASE_SECRET_KEY` | Your Supabase service_role key (server-side only) | Yes (if not demo mode) |
| `ENCRYPTION_KEY` | 32-byte hex/base64 key for encrypting credentials | Yes (production) |
| `PUBLIC_DEMO_MODE` | Set to `false` for production with Supabase | No (defaults to demo in production without Supabase) |

### Step 3: Verify Setup
1. Check the Supabase dashboard for created tables
2. Verify the `skyvault_app_state` table exists with `state_key`, `payload`, `revision` columns
3. Test account registration and login

See `supabase/setup-database.sql` for comprehensive setup instructions and troubleshooting.

## 5. Security Notes

### Environment Variables
- **NEVER** commit `.env` files to version control
- Use `.env.example` as a template
- Generate secure keys with `crypto.randomBytes(32).toString('base64')`
- Rotate `ENCRYPTION_KEY` periodically (requires re-entry of all cloud credentials)

### Supabase Security
- The `service_role` key is highly privileged - keep it secret
- The app uses Row Level Security (RLS) on all tables
- Only `service_role` has direct table access; client access goes through API endpoints

### Storage Security
- The `skyvault-app-data` bucket is private (non-public)
- Files are uploaded/downloader server-side using the service_role key
- Client never has direct storage access

## 6. Additional Resources
- [Vercel Deployment Guide](./VERCEL_DEPLOYMENT.md)
- [Supabase Documentation](https://supabase.com/docs)
- [Sky Vault Repository](https://github.com/your-org/skyvault)
