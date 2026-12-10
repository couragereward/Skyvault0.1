# Sky Vault Backend Rebuild Specification (SPEC2.md)

## TABLE OF CONTENTS

1. [Project Overview](#1-project-overview)
2. [Complete API Documentation](#2-complete-api-documentation)
3. [Database Structure](#3-database-structure)
4. [Authentication and Security](#4-authentication-and-security)
5. [Cloud Storage Integrations](#5-cloud-storage-integrations)
6. [Sky Vault Storage Management](#6-sky-vault-storage-management)
7. [Payments and Subscriptions](#7-payments-and-subscriptions)
8. [Email and Notifications](#8-email-and-notifications)
9. [Frontend Integration Requirements](#9-frontend-integration-requirements)
10. [Environment Variables](#10-environment-variables)
11. [Floot Backend Implementation Blueprint](#11-floot-backend-implementation-blueprint)
12. [Migration and Compatibility](#12-migration-and-compatibility)
13. [Testing and Acceptance Criteria](#13-testing-and-acceptance-criteria)
14. [Final Notes for the Floot Backend Developer](#14-final-notes-for-the-floot-backend-developer)

---

## 1. Project Overview

### 1.1 What Sky Vault Does

Sky Vault is a **cloud storage aggregation platform** that pools multiple cloud storage providers (Google Drive, Dropbox, Microsoft OneDrive, Box) into a unified interface with automatic overflow routing. It provides:

- **Unified Storage Pooling**: Files automatically overflow across multiple linked storage accounts in user-defined priority order
- **Multi-Cloud Backup**: Lossless SHA-256 verified backups across providers with deduplication
- **My Sky Vault Storage**: Native storage bucket with configurable quotas (Free: 0 GB, Premium: 100 GB, Premium Plus: 500 GB)
- **Simulated Provider Support**: Free tier uses Firebase-backed simulation (no external API credentials required)
- **External Provider Integration**: Google Drive, Dropbox, OneDrive, Box with full OAuth support
- **AI Assistant (SVI)**: Gemini-powered Sky Vault Intelligence for discovering providers, managing accounts, and backup help
- **Nigerian Payment Gateways**: Paystack and Flutterwave integration for NGN billing
- **Android Companion**: Background backup runs at 8 AM and 8 PM

### 1.2 Main Purpose and Real-World Problems Solved

- **Storage Fragmentation**: Users spread files across multiple cloud services - Sky Vault unifies access
- **Free Tier Limitations**: Free accounts have limited storage per provider - Sky Vault pools storage across providers
- **Backup Complexity**: Manual backups across providers are error-prone - Sky Vault provides automatic, verified backups
- **Cost Optimization**: Users can maximize free tier limits across multiple accounts
- **Data Loss Prevention**: Lossless SHA-256 checksums verify file integrity across storage

### 1.3 All Existing Features

| Feature Category | Free Tier | Premium Tier | Premium Plus Tier |
|-----------------|-----------|--------------|-------------------|
| Cloud Account Slots | 5 | 15 | 30 |
| My Sky Vault Storage | 0 GB | 100 GB | 500 GB |
| Duplicate Protection | No | Yes | Yes |
| Dedup Tools | No | Yes | Yes |
| Version History | No | 30 days | 180 days |
| Enhanced Recovery | No | Yes | Yes |
| Pricing (NGN) | Free | ₦4,500/mo | ₦12,500/mo |

**Additional Features:**
- Simulated providers (Google Drive, Dropbox, OneDrive, Box) on Firebase-backed storage
- External S3-compatible providers (Cloudflare R2, Backblaze B2, Storj DCS, Tigris Data)
- Mega, WebDAV, SFTP support
- Chunked uploads with resumable sessions
- File drawers (Photos, Videos, Music, Documents, Other)
- Backup exclusion patterns
- File integrity verification
- Replica storage for redundancy

### 1.4 User Types and Permissions

| User Type | Permissions |
|-----------|-------------|
| **Regular User** | Manage own cloud accounts, upload/download files, view backups, update profile |
| **Administrator** | Full workspace access, user management, provider policies, system settings, full audit log |
| **Demo User** | Read-only access to seeded data |

### 1.5 Free and Premium Subscription Structure

**Free Tier (stone):**
- 5 cloud account connections
- 0 GB My Sky Vault Storage
- Basic backup (no dedup, 0-day retention)

**Premium Tier (gold):**
- 15 cloud account connections
- 100 GB My Sky Vault Storage
- Duplicate protection, lossless dedup, 30-day retention, enhanced recovery

**Premium Plus Tier (diamond):**
- 30 cloud account connections
- 500 GB My Sky Vault Storage
- All Premium features + 180-day version history

### 1.6 Business Rules and Limitations

- Maximum 3 free accounts per provider (configurable via `MAX_FREE_ACCOUNTS_PER_PROVIDER`)
- Free tier has 0 GB native storage quota
- Admin can set `maintenance_mode` to disable writes
- Demo mode (`PUBLIC_DEMO_MODE=true`) blocks all writes
- Session tokens expire (admin sessions: 12 hours)

---

## 2. Complete API Documentation

All API endpoints are prefixed with `/api/`. The backend is implemented in Express.js (`server.ts`).

### 2.1 Authentication Endpoints

#### POST /api/auth/register
Creates a new user account with scrypt-hashed password.

**Request Body:**
```json
{
  "full_name": "string",
  "email": "string",
  "password": "string",
  "theme_preference": "light"|"dark"|"system"
}
```

**Response (201):**
```json
{
  "profile": {
    "user_id": "string",
    "email": "string",
    "full_name": "string",
    "role": "user",
    "plan_id": "free",
    "theme_preference": "string",
    "vault_used_bytes": 0
  },
  "session_token": "string"
}
```

#### POST /api/auth/login
Logs in an existing user.

**Request Body:**
```json
{
  "email": "string",
  "password": "string"
}
```

**Response (200):**
```json
{
  "profile": {
    "user_id": "string",
    "email": "string",
    "full_name": "string",
    ...
  },
  "session_token": "string"
}
```

#### POST /api/auth/logout
Logs out the current user.

**Headers:** `Authorization: Bearer <session_token>`

**Response (200):**
```json
{"signed_out": true}
```

#### POST /api/auth/forgot-password
Requests a password reset email.

**Request Body:**
```json
{"email": "string"}
```

#### POST /api/auth/reset-password
Resets password with reset code.

**Request Body:**
```json
{
  "email": "string",
  "reset_code": "string",
  "new_password": "string"
}
```

#### GET /api/auth/me
Gets current user profile.

**Headers:** `Authorization: Bearer <session_token>`

#### POST /api/auth/firebase-session
Synchronizes Firebase Auth user to Sky Vault account.

**Request Body:**
```json
{
  "user_id": "string",
  "email": "string",
  "full_name": "string?",
  "email_verified": "boolean"
}
```

### 2.2 Workspace Endpoints

#### GET /api/workspace
Gets complete workspace data for current user.

**Headers:** `Authorization: Bearer <session_token>`

**Response (200):**
```json
{
  "profile": { ... },
  "entitlements": {
    "plan_id": "string",
    "plan_name": "string",
    "max_cloud_accounts": 5,
    "max_vault_bytes": 0,
    "connected_account_count": 2,
    "subscription_status": "free"|"active"|"past_due"|"cancelled",
    "grace_period_ends_at": "ISO string?"
  },
  "cloud_accounts": [ ... ],
  "files": [ ... ],
  "backup_runs": [ ... ],
  ...
}
```

### 2.3 Profile Endpoints

#### PATCH /api/profile/theme
Updates theme preference.

**Request Body:**
```json
{"theme_preference": "light"|"dark"|"system"}
```

### 2.4 Provider Discovery

#### GET /api/providers
Lists available storage providers.

**Query Params:** `q` (search), `category` (consumer|enterprise|privacy)

**Response:**
```json
{
  "providers": [
    {
      "id": "google_drive",
      "name": "Google Drive",
      "description": "...",
      "category": "consumer",
      "enabled": true,
      "typical_free_quota_bytes": 16106127360
    }
  ]
}
```

#### GET /api/pooled/presets
Gets provider preset configurations.

### 2.5 Pooled Storage Endpoints

#### GET /api/pooled/state
Gets current storage state.

**Headers:** `Authorization: Bearer <session_token>`

**Response:**
```json
{
  "summary": {
    "total_used_bytes": 1073741824,
    "total_quota_bytes": 10737418240,
    "skyvault_used_bytes": 0,
    "skyvault_quota_bytes": 0
  },
  "accounts": [ ... ],
  "files": [ ... ]
}
```

#### POST /api/pooled/accounts
Connects or configures a storage account.

**Headers:** `Authorization: Bearer <session_token>`

**Request Body:**
```json
{
  "provider": "google_drive"|"dropbox"|"onedrive"|"box"|"s3"|"mega"|"webdav"|"sftp",
  "label": "string",
  "accountAlias": "string?",
  "quotaBytes": "number",
  "simulatedState": "active"|"rate_limited"|"offline"|"full",
  "credentials": {
    "kind": "simulated"|"s3"|"mega"|"webdav"|"sftp",
    ...
  }
}
```

#### PATCH /api/pooled/accounts/:id
Updates storage account configuration.

**Headers:** `Authorization: Bearer <session_token>`

#### DELETE /api/pooled/accounts/:id
Disconnects a storage account.

#### GET /api/pooled/accounts/:id/sync
Forces sync of account usage.

### 2.6 Cloud Account Endpoints

#### POST /api/cloud-accounts
Connects external cloud provider account.

**Headers:** `Authorization: Bearer <session_token>`

**Request Body:**
```json
{
  "provider": "google_drive"|"dropbox"|"onedrive"|"box",
  "oauth_token": "string",
  "account_alias": "string?",
  "quota_bytes": "number"
}
```

#### DELETE /api/cloud-accounts/:id
Disconnects external cloud provider.

### 2.7 Native Storage Endpoints

#### POST /api/native-storage/folders
Creates a folder in My Sky Vault Storage.

**Headers:** `Authorization: Bearer <session_token>`

#### POST /api/native-storage/files
Uploads file to My Sky Vault Storage.

**Headers:** `Authorization: Bearer <session_token>`

#### DELETE /api/native-storage/files/:id
Deletes file from My Sky Vault Storage.

### 2.8 File Management Endpoints

#### POST /api/files/upload
Initiates file upload (supports chunked uploads).

**Headers:** `Authorization: Bearer <session_token>`

#### POST /api/files/chunk
Uploads a chunk for resumable upload.

#### POST /api/files/complete
Completes resumable upload.

#### DELETE /api/files/:id
Deletes file from any storage.

### 2.9 Payment Endpoints

#### POST /api/plans/checkout
Initializes payment for plan upgrade.

**Headers:** `Authorization: Bearer <session_token>`

**Request Body:**
```json
{
  "plan_id": "premium"|"premium_plus",
  "billing_cycle": "monthly"|"annual",
  "gateway": "paystack"|"flutterwave"
}
```

**Response:**
```json
{
  "authorization_url": "string",
  "reference": "string",
  "access_code"?: "string"
}
```

#### POST /api/webhooks/paystack
Paystack webhook endpoint.

**Headers:** `X-Request-Signature: <signature>`

#### POST /api/webhooks/flutterwave
Flutterwave webhook endpoint.

### 2.10 Admin Endpoints

#### GET /api/admin/auth-status
Gets admin authentication status.

#### POST /api/admin/setup
Sets up first admin password.

**Request Body:**
```json
{
  "identifier": "string",
  "password": "string",
  "recovery_email": "string?"
}
```

#### GET /api/admin/overview
Gets admin overview.

#### PATCH /api/admin/users/:id
Updates user account.

#### PATCH /api/admin/provider-policies/:id
Updates provider policy.

### 2.11 SVI Assistant Endpoints

#### POST /api/svi/chat
Sends chat message to SVI AI assistant.

**Headers:** `Authorization: Bearer <session_token>`

**Request Body:**
```json
{
  "messages": [{ "role": "user"|"assistant", "content": "string" }],
  "tools": [ ... ]
}
```

**Response:**
```json
{
  "response": { "role": "assistant", "content": "string" },
  "pending_actions": [ ... ]
}
```

#### POST /api/svi/actions/:id/confirm
Confirms pending SVI action.

---

## 3. Database Structure

### 3.1 Database Provider

Currently uses **Supabase** for production persistence with optional fallback to file-based storage.

**Tables (Supabase):**
- `skyvault_app_users` - User accounts (not used in simulation mode)
- `skyvault_app_sessions` - Active sessions
- `skyvault_app_state` - State persistence with optimistic concurrency

### 3.2 File-Based Persistence (Fallback)

When Supabase is not configured, data is stored in `.skyvault-data/` directory:

| File | Purpose |
|------|---------|
| `workspace-state.json` | Workspace data, accounts, files, backups, audit log |
| `pooled-state.json` | Pooled storage accounts and files |
| `token-vault.enc.json` | Encrypted cloud provider credentials |
| `.runtime-master.key` | Master encryption key (0600 permissions) |
| `.pooled-runtime.key` | Pooled storage encryption key (0600 permissions) |

### 3.3 State Management

Three state keys are persisted:
- `workspace` - User workspace data
- `pooled` - Pooled storage accounts
- `token-vault` - Encrypted credentials

**Optimistic Concurrency:**
Each state key has a `revision` counter. Writes require expected revision number.

---

## 4. Authentication and Security

### 4.1 Password Security

- **Algorithm**: scrypt with 64-byte derived key
- **Salt**: 16-byte random salt per user
- **Timing-safe comparison**: Yes
- **Password Requirements**: 8-128 chars, at least one letter and one number

### 4.2 Session Management

- **Session Tokens**: 32-byte random hex string
- **Session Storage**: SHA256-hashed tokens in memory/database
- **Admin Sessions**: 12-hour expiry

### 4.3 Token Encryption

**Algorithm**: AES-256-GCM
**Key Derivation**: scrypt with salt `skyvault-pooled-vault-salt-v1` or `sky-vault-token-vault-salt-v1`
**Key Versioning**: Supports multiple versions via `ENCRYPTION_KEY_VERSION`

**Encrypted Envelope Format:**
```json
{
  "v": 1,
  "alg": "aes-256-gcm",
  "keyVersion": "string",
  "iv": "base64-encoded-12-byte-iv",
  "tag": "base64-encoded-16-byte-auth-tag",
  "data": "base64-encoded-ciphertext"
}
```

**AAD (Additional Authenticated Data)**: User ID string

### 4.4 Security Middleware

1. **Request ID & Logging**: Unique ID per request
2. **CORS**: Strict origin checking (no wildcards)
3. **Rate Limiting**:
   - Auth endpoints: 25/min per IP
   - Pool connection: 20/min per user
   - Uploads: 180/min per user
4. **Demo Mode Guard**: Blocks writes when `PUBLIC_DEMO_MODE=true`

### 4.5 CORS Configuration

**Allowed Origins:**
- Same origin (APP_URL)
- `localhost:*` and `127.0.0.1:*`
- `.run.app` domains (Cloud Run)
- `aistudio.google.com`

---

## 5. Cloud Storage Integrations

### 5.1 Google Drive (Simulated)

**Implementation Status**: ✅ Fully Implemented

**Provider Slug**: `google_drive`

**How It Works**:
- Uses Firebase-backed simulated storage
- No OAuth required in free tier
- Default quota: 15 GB (configurable)

**Account State**:
- `awaiting_credentials` - Not connected
- `active` - Connected and available
- `full` - Quota exceeded
- `disabled` - Paused by user

### 5.2 Dropbox (Simulated)

**Implementation Status**: ✅ Fully Implemented

**Provider Slug**: `dropbox`

**Default Quota**: 2 GB (configurable)

### 5.3 Microsoft OneDrive (Simulated)

**Implementation Status**: ✅ Fully Implemented

**Provider Slug**: `onedrive`

**Default Quota**: 5 GB (configurable)

### 5.4 Box (Simulated)

**Implementation Status**: ✅ Fully Implemented

**Provider Slug**: `box`

**Default Quota**: 10 GB (configurable)

### 5.5 External S3-Compatible Providers

**Implementation Status**: ✅ Fully Implemented

**Supported Presets**:
- Cloudflare R2
- Backblaze B2
- Storj DCS
- Tigris Data

**Credentials Required**:
- `endpoint` - S3 endpoint URL
- `region` - AWS region
- `bucket` - Bucket name
- `accessKeyId` - AWS access key
- `secretAccessKey` - AWS secret key

### 5.6 MEGA

**Implementation Status**: ✅ Fully Implemented

**Credentials Required**:
- `email` - MEGA email
- `password` - MEGA password

**Library**: `megajs`

### 5.7 WebDAV

**Implementation Status**: ✅ Fully Implemented

**Credentials Required**:
- `url` - WebDAV endpoint
- `username` - Username
- `password` - Password

### 5.8 SFTP

**Implementation Status**: ✅ Fully Implemented

**Credentials Required**:
- `host` - Hostname or IP
- `port` - Port (default 22)
- `username` - Username
- `password`? - Optional (can use privateKey)
- `privateKey`? - Optional PEM key

---

## 6. Sky Vault Storage Management

### 6.1 Default Pooled Slots

Each user gets 4 default storage slots automatically provisioned:

| Provider | Priority | Suggested Quota |
|----------|----------|-----------------|
| Google Drive | 1 | 15 GB |
| Dropbox | 2 | 2 GB |
| OneDrive | 3 | 5 GB |
| Box | 4 | 10 GB |

### 6.2 Storage Overflow

**Algorithm**: Priority-based overflow
1. Files upload to highest-priority active account
2. When account is full, overflow to next account
3. Chunked uploads can span multiple accounts

**Managed Providers**:
- `starter` - Sky Vault starter storage (2 GB default)
- `skyvault_paid` - Sky Vault paid overflow

### 6.3 Free vs Premium Limits

| Limit | Free | Premium | Premium Plus |
|-------|------|---------|--------------|
| Cloud Accounts | 5 | 15 | 30 |
| Native Storage | 0 GB | 100 GB | 500 GB |

### 6.4 Chunked Uploads

**Upload Session**:
- Created via `/api/pooled/files/resumable/init`
- Expiry: 6 hours
- Temp directory: OS temp under `skyvault-uploads/{uploadId}/`

**Upload Flow**:
1. Initiate session → get `uploadId`
2. Upload chunks → `/api/pooled/files/resumable/part`
3. Complete → `/api/pooled/files/resumable/complete`

**Replica Support**:
Files can have primary and replica storage locations for redundancy.

### 6.5 File Metadata

**Pooled File Record**:
```json
{
  "id": "string",
  "userId": "string",
  "name": "string",
  "size": "number",
  "mimeType": "string",
  "drawerSlug": "photos"|"videos"|"music"|"documents"|"other",
  "remotePath": "string",
  "accountId": "string",
  "remoteKey": "string",
  "replicaAccountId": "string?",
  "replicaKey": "string?",
  "isChunked": "boolean",
  "chunks": [
    {
      "index": "number",
      "accountId": "string",
      "remoteKey": "string",
      "size": "number",
      "sha256": "string"
    }
  ],
  "status": "active"|"unavailable"|"uploading",
  "checksumSha256": "string?",
  "createdAt": "ISO string",
  "updatedAt": "ISO string"
}
```

### 6.6 Backup System

**Backup Windows**:
- Android Companion: 8 AM and 8 PM daily
- Requires Wi-Fi for full sync

**Backup Features**:
- Lossless SHA-256 verification
- Deduplication across providers
- Folder exclusions (configurable)
- Integrity check jobs

---

## 7. Payments and Subscriptions

### 7.1 Payment Gateways

**Paystack**:
- Environment: `PAYSTACK_SECRET_KEY`
- Test mode: `sk_test_...`
- Live mode: `sk_live_...`

**Flutterwave**:
- Environment: `FLUTTERWAVE_SECRET_KEY`
- Live mode only

### 7.2 Payment Flow

1. Frontend calls `/api/plans/checkout`
2. Backend creates checkout session
3. User redirected to gateway checkout URL
4. Gateway redirects back to `callback_url`
5. Backend verifies transaction
6. Subscription updated

### 7.3 Webhook Endpoints

**Paystack Webhook**:
- Endpoint: `/api/webhooks/paystack`
- Verify: `X-Request-Signature` header

**Flutterwave Webhook**:
- Endpoint: `/api/webhooks/flutterwave`
- Verify: Signature in request body

### 7.4 Subscription States

| State | Description |
|-------|-------------|
| `free` | No paid subscription |
| `active` | Subscription paid and active |
| `past_due` | Payment failed, grace period |
| `cancelled` | User cancelled subscription |

**Grace Period**: Configurable per plan (Free: 0, Premium: 14 days, Premium Plus: 30 days)

---

## 8. Email and Notifications

### 8.1 Email Provider

**Resend**: `RESEND_API_KEY`

### 8.2 Email Types

**Password Reset**:
- User reset: `/api/auth/forgot-password`
- Admin reset: `/api/admin/forgot-password`

**Email Format**:
- Subject: "Sky Vault Password Reset Code"
- Contains single-use 6-digit code
- Valid for 15 minutes

### 8.3 Environment Variables

| Variable | Purpose |
|----------|---------|
| `RESEND_API_KEY` | Resend API key |
| `EMAIL_FROM` | Sender email address |

---

## 9. Frontend Integration Requirements

### 9.1 Frontend Technology

- **Framework**: React 19 + TypeScript
- **State Management**: TanStack Query
- **Styling**: Tailwind CSS v4 + Motion
- **Build**: Vite

### 9.2 Frontend-to-Backend Communication

**API Calls Use Relative Paths**:
```javascript
// All API calls use relative /api/ paths
await fetch('/api/auth/login', { method: 'POST', ... })
await fetch('/api/pooled/state', { headers: { 'Authorization': `Bearer ${token}` } })
```

### 9.3 Authentication Flow

1. Frontend calls `/api/auth/login` or `/api/auth/register`
2. Receives `session_token` in response
3. Stores token in memory (not localStorage)
4. Adds `Authorization: Bearer <token>` to all subsequent requests

### 9.4 Required Environment Variables

The frontend expects these in `import.meta.env`:

| Variable | Purpose |
|----------|---------|
| `VITE_FIREBASE_API_KEY` | Firebase config (for Google auth) |
| `VITE_FIREBASE_AUTH_DOMAIN` | Firebase config |
| `VITE_FIREBASE_PROJECT_ID` | Firebase config |

### 9.5 CORS Requirements

Backend CORS must allow:
- Vercel frontend origin (e.g., `https://your-app.vercel.app`)
- Localhost for development
- `aistudio.google.com` (for AI Studio integration)

---

## 10. Environment Variables

### 10.1 Required Variables

| Variable | Purpose | Example |
|----------|---------|---------|
| `SUPABASE_URL` | Supabase project URL | `https://xxx.supabase.co` |
| `SUPABASE_SECRET_KEY` | Supabase service role key | `sb_secret_...` |
| `ENCRYPTION_KEY` | 32-byte key for encryption | `base64-encoded-32-bytes` |
| `PUBLIC_DEMO_MODE` | Demo mode flag | `false` (production) |
| `NODE_ENV` | Environment | `production` |

### 10.2 Optional Variables

| Variable | Purpose |
|----------|---------|
| `APP_URL` | Override app origin for CORS |
| `GEMINI_API_KEY` | SVI AI assistant |
| `RESEND_API_KEY` | Email delivery |
| `EMAIL_FROM` | Sender email address |
| `PAYSTACK_SECRET_KEY` | Paystack payments |
| `FLUTTERWAVE_SECRET_KEY` | Flutterwave payments |
| `STARTER_STORAGE_ENABLED` | Enable starter storage |
| `STARTER_DEFAULT_QUOTA_BYTES` | Default starter quota |
| `MAX_FREE_ACCOUNTS_PER_PROVIDER` | Max free accounts per provider |
| `ADMIN_EMAILS` | Admin email whitelist |
| `ADMIN_RECOVERY_EMAIL` | Admin recovery email |

### 10.3 Encryption Key Rotation

Supports multiple key versions:
- `ENCRYPTION_KEY_V1` - Version 1 key
- `ENCRYPTION_KEY_V2` - Version 2 key
- Current version via `ENCRYPTION_KEY_VERSION`

---

## 11. Floot Backend Implementation Blueprint

### 11.1 Required Modules

| Module | Purpose |
|--------|---------|
| `auth` | User registration, login, password reset |
| `workspace` | Workspace data management |
| `pooled` | Storage account management |
| `files` | File operations (upload, download, delete) |
| `payments` | Paystack/Flutterwave integration |
| `svi` | Gemini AI assistant |
| `mail` | Email delivery via Resend |
| `storage` | Supabase or file-based persistence |

### 11.2 Database Schema

**Table: `skyvault_app_state`**
```sql
CREATE TABLE skyvault_app_state (
  state_key TEXT PRIMARY KEY,
  payload JSONB NOT NULL,
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

**State Keys**: `workspace`, `pooled`, `token-vault`

### 11.3 API Routes to Recreate

**Authentication** (8 endpoints)
- POST /api/auth/register
- POST /api/auth/login
- POST /api/auth/logout
- POST /api/auth/forgot-password
- POST /api/auth/reset-password
- GET /api/auth/me
- DELETE /api/auth/account
- POST /api/auth/firebase-session

**Workspace** (1 endpoint)
- GET /api/workspace

**Profile** (1 endpoint)
- PATCH /api/profile/theme

**Providers** (2 endpoints)
- GET /api/providers
- GET /api/pooled/presets

**Pooled Storage** (12 endpoints)
- GET /api/pooled/state
- POST /api/pooled/accounts
- PATCH /api/pooled/accounts/:id
- DELETE /api/pooled/accounts/:id
- GET /api/pooled/accounts/:id/test
- GET /api/pooled/accounts/:id/sync
- POST /api/pooled/accounts/:id/migrate
- POST /api/pooled/files/resumable/init
- POST /api/pooled/files/resumable/part
- POST /api/pooled/files/resumable/complete
- POST /api/pooled/files/resumable/abort
- POST /api/pooled/files/direct

**Cloud Accounts** (3 endpoints)
- POST /api/cloud-accounts
- PATCH /api/cloud-accounts/:id
- DELETE /api/cloud-accounts/:id

**Native Storage** (4 endpoints)
- POST /api/native-storage/folders
- POST /api/native-storage/files
- GET /api/native-storage/files/:id
- DELETE /api/native-storage/files/:id

**Files** (4 endpoints)
- POST /api/files
- PATCH /api/files/:id
- DELETE /api/files/:id
- GET /api/files/:id/download

**Payments** (4 endpoints)
- POST /api/plans/checkout
- POST /api/plans/downgrade
- POST /api/plans/apply-license-key
- POST /api/plans/create-custom

**Webhooks** (2 endpoints)
- POST /api/webhooks/paystack
- POST /api/webhooks/flutterwave

**Admin** (15+ endpoints)
- GET /api/admin/auth-status
- POST /api/admin/setup
- POST /api/admin/login
- POST /api/admin/logout
- POST /api/admin/change-password
- POST /api/admin/forgot-password
- POST /api/admin/reset-password
- GET /api/admin/overview
- PATCH /api/admin/users/:id
- PATCH /api/admin/provider-policies/:id
- PATCH /api/admin/system-settings
- GET /api/admin/starter-config
- PATCH /api/admin/starter-config
- PATCH /api/admin/plans/:id
- POST /api/admin/plans

**SVI** (2 endpoints)
- POST /api/svi/chat
- POST /api/svi/actions/:id/confirm

**Utility** (2 endpoints)
- GET /api/health
- GET /api/auth/bootstrap

### 11.4 Authentication Architecture

**Session Token Format**: 32-byte random hex string

**Storage**: SHA256-hashed tokens

**Admin Authentication**: Separate session namespace with 12-hour expiry

### 11.5 Storage Provider Integration

**Required Libraries**:
- `@aws-sdk/client-s3` - S3-compatible providers
- `megajs` - MEGA
- `webdav` - WebDAV
- `ssh2-sftp-client` - SFTP

**OAuth Providers**: Google Drive, Dropbox, OneDrive, Box

### 11.6 Background Jobs

| Job | Frequency | Purpose |
|-----|-----------|---------|
| `syncAllPooledAccountsForUser` | Daily | Sync storage usage |
| `startPooledSyncScheduler` | On startup | Schedule sync jobs |

### 11.7 Security Requirements

**Encryption**:
- All credentials: AES-256-GCM
- Key rotation: Support multiple versions
- User isolation: AAD = userId

**Rate Limiting**:
- Auth: 25/min per IP
- Pool connection: 20/min per user
- Uploads: 180/min per user

**CORS**:
- Strict origin whitelist
- No wildcards

---

## 12. Migration and Compatibility

### 12.1 Features Transferable

| Feature | Migration Complexity |
|---------|---------------------|
| Authentication | Low |
| Workspace data | Medium |
| Storage accounts | High (credentials encrypted) |
| Files | High (blob storage) |
| Subscriptions | Medium |
| Admin users | Low |

### 12.2 Database Records Requiring Migration

**Encrypted Credentials**:
- Must migrate with same encryption key
- Key must be preserved from original deployment

**User Accounts**:
- Password hashes are scrypt (portable)
- Session tokens are SHA256 (can be preserved)

**Files**:
- Binary blobs in Supabase storage bucket
- Must migrate entire bucket

### 12.3 Critical Considerations

1. **Encryption Key**: Must be preserved - regenerate = all credentials lost
2. **User Accounts**: Can be migrated with same password hashes
3. **Session Tokens**: Can be migrated (SHA256 hash format)
4. **Files**: Require full Supabase storage bucket migration
5. **Storage Accounts**: Credentials encrypted with user ID as AAD

---

## 13. Testing and Acceptance Criteria

### 13.1 Registration and Login

- [ ] User can register with valid credentials
- [ ] User can login with correct password
- [ ] Invalid credentials are rejected
- [ ] Password reset email is sent
- [ ] Password reset with code works

### 13.2 User Authentication

- [ ] Session tokens are generated correctly
- [ ] Invalid tokens return 401
- [ ] Session persists across requests
- [ ] Logout invalidates token

### 13.3 Dashboard Data

- [ ] Workspace data is returned correctly
- [ ] Cloud accounts are listed
- [ ] Files are listed with metadata
- [ ] Backup runs are displayed

### 13.4 Storage Account Connections

- [ ] Simulated accounts can be connected
- [ ] External providers can be connected
- [ ] Account credentials are encrypted
- [ ] Accounts can be disconnected

### 13.5 File Operations

- [ ] Files can be uploaded
- [ ] Files can be downloaded
- [ ] Files can be deleted
- [ ] Chunked uploads work correctly

### 13.6 Storage Usage

- [ ] Quota is calculated correctly
- [ ] Overflow to next account works
- [ ] Usage is synchronized

### 13.7 Automatic Synchronization

- [ ] Sync jobs run on schedule
- [ ] Usage is updated after sync

### 13.8 Payments

- [ ] Checkout initializes correctly
- [ ] Webhooks verify signatures
- [ ] Subscription updates on payment

### 13.9 Security

- [ ] Credentials are encrypted
- [ ] Rate limiting is enforced
- [ ] CORS restrictions work

### 13.10 Frontend Communication

- [ ] All API endpoints respond correctly
- [ ] CORS allows frontend origin
- [ ] Authentication works end-to-end

---

## 14. Final Notes for the Floot Backend Developer

### 14.1 Key Architectural Decisions

1. **Unified Server Architecture**: Single Express app handles API and serves static files
2. **Hybrid Persistence**: Supabase optional, falls back to file-based storage
3. **Simulated Providers**: Free tier uses Firebase-backed simulation (no external APIs)
4. **Credential Encryption**: AES-256-GCM with user ID as AAD for integrity

### 14.2 Critical Dependencies

- **Encryption**: Must support AES-256-GCM with scrypt key derivation
- **Database**: Supabase or compatible PostgreSQL
- **AI**: Google GenAI (Gemini) for SVI assistant
- **Payments**: Paystack and Flutterwave API clients

### 14.3 Compatibility Requirements

1. **API Contract**: Maintain exact endpoint paths and request/response formats
2. **Encryption**: Preserve original `ENCRYPTION_KEY` - regenerate = data loss
3. **Sessions**: Maintain SHA256-hashed token storage
4. **File Storage**: Preserve Supabase storage bucket structure

### 14.4 Risk Areas

1. **Encryption Key Migration**: Most critical - lost key = lost credentials
2. **Session Persistence**: Must maintain token hash format
3. **File Storage**: Binary blobs in Supabase bucket
4. **Database Schema**: Optimistic concurrency on state keys

### 14.5 Recommended Migration Sequence

1. Deploy new backend with original encryption key
2. Migrate `skyvault_app_state` with all state
3. Migrate user accounts with password hashes
4. Migrate session tokens
5. Migrate Supabase storage bucket
6. Test thoroughly before switching over

### 14.6 Testing Priority

1. Authentication (login, register, password reset)
2. Storage account connections
3. File upload/download
4. Payment flow
5. Admin operations

### 14.7 Environment Variables

Ensure these are configured identically to original:

```
SUPABASE_URL
SUPABASE_SECRET_KEY
ENCRYPTION_KEY
ENCRYPTION_KEY_VERSION
PUBLIC_DEMO_MODE
NODE_ENV
```

---

## END OF SPECIFICATION

This document provides a complete specification for rebuilding Sky Vault backend using Floot. All existing functionality should be preserved, with particular attention to encryption key preservation and data migration.
