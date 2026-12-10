# Sky Vault API Integration Guide

This comprehensive guide documents all Sky Vault API endpoints, authentication mechanisms, database models, and external integrations.

---

## Backend Framework & Architecture

### Express.js Version & Configuration

- **Express Version**: 4.21.2
- **Build System**: Vite (v8.3.0)
- **Runtime**: Node.js with ES Modules
- **Validation Library**: Zod (v4.6.7)

### Server Entry Point & Startup

The application uses a unified server architecture where all API routes are handled by a single Express application defined in `server.ts`.

**Startup Flow**:
1. Load environment variables via `dotenv`
2. Initialize persistence layer (Supabase or file-based)
3. Validate encryption configuration for production
4. Log environment status (mode, Firebase, encryption, Gemini, Payments, account limits)
5. Create Express app with middleware stack
6. Listen on port from `PORT` env variable (default: 3000)
7. Start pooled sync scheduler

```bash
# Development mode
npm run dev

# Production mode
npm start
```

### Middleware Stack

The Express app uses the following middleware in order:

1. **Request ID & Observability** - Adds unique request ID, HTTP logging
2. **CORS** - Strict origin checking with Vary header
3. **Request Profile** - Sets user profile from JWT token
4. **JSON Parser** - 25MB limit with rawBody extraction
5. **Demo Mode Guard** - Blocks writes in public demo mode

### Request/Response Flow

```
Client → Server.ts → Middleware Chain → Route Handler → Response
                                    ↓
                            Error Handler (global)
```

Each request gets a unique `X-Request-Id` header and is logged with method, path, status, and duration.

---

## API Routes & Endpoints

All API endpoints are prefixed with `/api/`. Authentication is handled via Bearer token in the `Authorization` header.

### Authentication API

#### Register Account

Creates a new user account with email/password authentication.

**Endpoint:** `POST /api/auth/register`

**Authentication:** No

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "full_name": "John Doe",
  "email": "john@example.com",
  "password": "securepassword123",
  "theme_preference": "dark"
}
```

**Response (201 Created):**
```json
{
  "profile": {
    "user_id": "user-uuid",
    "email": "john@example.com",
    "full_name": "John Doe",
    "role": "user",
    "plan_id": "free",
    "theme_preference": "dark",
    "vault_used_bytes": 0
  },
  "session_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**cURL Example:**
```bash
curl -X POST https://api.skyvault.com/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{
    "full_name": "John Doe",
    "email": "john@example.com",
    "password": "securepassword123",
    "theme_preference": "dark"
  }'
```

**JavaScript Example:**
```javascript
const res = await fetch('/api/auth/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    full_name: 'John Doe',
    email: 'john@example.com',
    password: 'securepassword123',
    theme_preference: 'dark'
  })
});
const data = await res.json();
```

#### Login

Authenticates a user with email and password.

**Endpoint:** `POST /api/auth/login`

**Authentication:** No

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "email": "john@example.com",
  "password": "securepassword123"
}
```

**Response (200 OK):**
```json
{
  "profile": {
    "user_id": "user-uuid",
    "email": "john@example.com",
    "full_name": "John Doe",
    "role": "user",
    "plan_id": "free",
    "theme_preference": "dark",
    "vault_used_bytes": 0
  },
  "session_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**cURL Example:**
```bash
curl -X POST https://api.skyvault.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "john@example.com",
    "password": "securepassword123"
  }'
```

#### Logout

Invalidate the current session token.

**Endpoint:** `POST /api/auth/logout`

**Authentication:** Yes (Bearer token required)

**Request Body:** Empty

**Response (200 OK):**
```json
{
  "signed_out": true
}
```

**cURL Example:**
```bash
curl -X POST https://api.skyvault.com/api/auth/logout \
  -H "Authorization: Bearer eyJhbG..." \
  -H "Content-Type: application/json"
```

#### Forgot Password

Initiate password reset flow via email.

**Endpoint:** `POST /api/auth/forgot-password`

**Authentication:** No

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "email": "john@example.com"
}
```

**Response (200 OK):**
```json
{
  "message": "Password reset email sent"
}
```

**cURL Example:**
```bash
curl -X POST https://api.skyvault.com/api/auth/forgot-password \
  -H "Content-Type: application/json" \
  -d '{"email": "john@example.com"}'
```

#### Reset Password

Complete password reset with verification code.

**Endpoint:** `POST /api/auth/reset-password`

**Authentication:** No

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "email": "john@example.com",
  "reset_code": "ABC123",
  "new_password": "newsecurepassword456"
}
```

**Response (200 OK):**
```json
{
  "message": "Password reset successful"
}
```

#### Get Current User

Retrieve the authenticated user's profile.

**Endpoint:** `GET /api/auth/me`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "profile": {
    "user_id": "user-uuid",
    "email": "john@example.com",
    "full_name": "John Doe",
    "role": "user",
    "plan_id": "free",
    "theme_preference": "dark",
    "vault_used_bytes": 0
  }
}
```

#### Delete Account

Permanently delete the user's account and data.

**Endpoint:** `DELETE /api/auth/account`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "message": "Account deleted successfully"
}
```

#### Firebase Session Sync

Sync user session from Firebase authentication.

**Endpoint:** `POST /api/auth/firebase-session`

**Authentication:** No

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "user_id": "firebase-uid-123",
  "email": "john@example.com",
  "full_name": "John Doe",
  "email_verified": true
}
```

**Response (200 OK):**
```json
{
  "profile": {
    "user_id": "user-uuid",
    "email": "john@example.com",
    "full_name": "John Doe",
    "role": "user",
    "plan_id": "free",
    "theme_preference": "dark",
    "vault_used_bytes": 0
  },
  "session_token": "eyJhbGci..."
}
```

### Workspace API

#### Get Workspace Data

Retrieve complete workspace state including user profile, subscriptions, files, and storage.

**Endpoint:** `GET /api/workspace`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "mode": "simulation",
  "public_demo_mode": false,
  "demo_notice": "Cloud Pool Active",
  "feature_flags": { ... },
  "profile": { ... },
  "entitlements": { ... },
  "providers": [ ... ],
  "plans": [ ... ],
  "subscriptions": [ ... ],
  "gateway_availability": { ... },
  "cloud_accounts": [ ... ],
  "native_storage": { ... },
  "drawers": [ ... ],
  "files": [ ... ],
  "backup_runs": [ ... ],
  "backup_exclusions": [ ... ],
  "recovery_jobs": [ ... ],
  "audit_log": [ ... ],
  "integrations": [ ... ]
}
```

### Profile API

#### Update Theme Preference

Change the user's theme preference.

**Endpoint:** `PATCH /api/profile/theme`

**Authentication:** Yes

**Request Body:**
```json
{
  "theme_preference": "dark"
}
```

**Valid values:** `light`, `dark`, `system`

**Response (200 OK):**
```json
{
  "profile": {
    "user_id": "user-uuid",
    "theme_preference": "dark",
    // ... other profile fields
  }
}
```

### Provider Discovery API

#### List Providers

Get available cloud storage providers with optional filtering.

**Endpoint:** `GET /api/providers`

**Authentication:** Yes

**Query Parameters:**
- `q` (optional): Search query for provider name/description
- `category` (optional): Filter by category (consumer, enterprise, object_storage, privacy)

**Response (200 OK):**
```json
{
  "providers": [
    {
      "id": "google_drive",
      "name": "Google Drive",
      "short_name": "Google",
      "description": "Google's cloud storage solution",
      "integration_state": "ready",
      "status_label": "Ready",
      "auth_method": "simulation",
      "enabled": true,
      "typical_free_quota_bytes": 15000000000,
      "capabilities": { ... }
    }
  ]
}
```

### Pooled Storage API

#### Get Pooled Presets

Get available storage provider presets with quota information.

**Endpoint:** `GET /api/pooled/presets`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "presets": [
    {
      "provider": "google_drive",
      "label": "Google Drive",
      "typicalFreeQuotaBytes": 15000000000,
      "enabled": true
    }
  ],
  "skyvaultS3Configured": true,
  "maxFreeAccountsPerProvider": 2
}
```

#### Get Pooled State

Get current pooled storage state including accounts and files.

**Endpoint:** `GET /api/pooled/state`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "summary": {
    "totalQuotaBytes": 20000000000,
    "totalUsedBytes": 5000000000,
    "totalFreeBytes": 15000000000,
    "accountCount": 2,
    "fileCount": 125
  },
  "accounts": [ ... ],
  "files": [ ... ]
}
```

#### Test Provider Connection

Test connectivity to a storage provider.

**Endpoint:** `POST /api/pooled/test`

**Authentication:** Yes

**Rate Limiting:** 20 requests per minute per user

**Request Body:**
```json
{
  "provider": "google_drive",
  "simulatedState": "active",
  "accountAlias": "john.doe@gmail.com"
}
```

**Response (200 OK):**
```json
{
  "ok": true,
  "message": "Connection test successful",
  "detectedUsedBytes": 5000000000,
  "detectedTotalBytes": 15000000000
}
```

#### Add Pooled Account

Connect a new cloud storage account to the pooled storage.

**Endpoint:** `POST /api/pooled/accounts`

**Authentication:** Yes

**Rate Limiting:** 20 requests per minute per user

**Request Body:**
```json
{
  "provider": "google_drive",
  "label": "Google Drive - Personal",
  "quotaBytes": 15000000000,
  "simulatedState": "active",
  "accountAlias": "john.doe@gmail.com",
  "credentials": {
    "kind": "simulated",
    "provider": "google_drive",
    "accountAlias": "john.doe@gmail.com"
  }
}
```

**Response (201 Created):**
```json
{
  "account": {
    "id": "acc-uuid",
    "provider": "google_drive",
    "label": "Google Drive - Personal",
    "quotaBytes": 15000000000,
    "usedBytes": 0,
    "status": "active"
  },
  "exceedsFreeProviderLimit": false,
  "warning": null,
  "probeMessage": "Google Drive connected successfully",
  "accounts": [ ... ],
  "summary": { ... }
}
```

#### Update Pooled Account

Modify settings for an existing pooled account.

**Endpoint:** `PATCH /api/pooled/accounts/:id`

**Authentication:** Yes

**Request Body:**
```json
{
  "label": "Google Drive - Updated",
  "accountAlias": "updated.alias@gmail.com",
  "quotaBytes": 20000000000,
  "priority": 1,
  "disabled": false,
  "status": "active"
}
```

**Response (200 OK):**
```json
{
  "accounts": [ ... ],
  "summary": { ... }
}
```

#### Re-test Pooled Account

Re-test connectivity for a specific account.

**Endpoint:** `POST /api/pooled/accounts/:id/test`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "result": { "ok": true, "message": "..." },
  "accounts": [ ... ],
  "summary": { ... }
}
```

#### Sync Account Usage

Synchronize usage statistics from the cloud provider.

**Endpoint:** `POST /api/pooled/accounts/:id/sync`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "account": { ... },
  "summary": { ... }
}
```

#### Migrate Account Files

Migrate files from one account to another.

**Endpoint:** `POST /api/pooled/accounts/:id/migrate`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "migratedFiles": 50,
  "migratedBytes": 1000000000,
  "accounts": [ ... ],
  "files": [ ... ],
  "summary": { ... }
}
```

#### Remove Pooled Account

Disconnect a cloud storage account.

**Endpoint:** `DELETE /api/pooled/accounts/:id`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "removed": true,
  "accounts": [ ... ],
  "files": [ ... ],
  "summary": { ... }
}
```

#### Sync All Accounts

Synchronize all pooled accounts for the user.

**Endpoint:** `POST /api/pooled/sync-all`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "accounts": [ ... ],
  "summary": { ... }
}
```

#### Update Pooled Settings

Configure pooled storage behavior.

**Endpoint:** `PATCH /api/pooled/settings`

**Authentication:** Yes

**Request Body:**
```json
{
  "replicationEnabled": true,
  "skyvaultOverflowEnabled": true
}
```

**Response (200 OK):**
```json
{
  "settings": { ... },
  "accounts": [ ... ],
  "summary": { ... }
}
```

#### Initialize Resumable Upload

Start a resumable file upload session.

**Endpoint:** `POST /api/pooled/uploads/init`

**Authentication:** Yes

**Rate Limiting:** 180 requests per minute per user

**Request Body:**
```json
{
  "fileName": "vacation_video.mp4",
  "mimeType": "video/mp4",
  "drawerSlug": "videos",
  "remotePath": "/Videos/2024/",
  "targetAccountId": "acc-uuid",
  "totalSize": 1073741824,
  "chunkSize": 16777216
}
```

**Response (201 Created):**
```json
{
  "uploadId": "upload-uuid",
  "chunkSize": 16777216,
  "expiresAt": "2024-12-31T23:59:59Z"
}
```

#### Upload Chunk

Upload a single chunk of a resumable upload.

**Endpoint:** `PUT /api/pooled/uploads/:uploadId/part/:partIndex`

**Authentication:** Yes

**Content-Type:** `application/octet-stream`

**Response (200 OK):**
```json
{
  "uploadId": "upload-uuid",
  "partIndex": 5,
  "partsReceived": 6
}
```

#### Complete Resumable Upload

Complete and finalize a resumable upload.

**Endpoint:** `POST /api/pooled/uploads/:uploadId/complete`

**Authentication:** Yes

**Response (201 Created):**
```json
{
  "file": { ... },
  "accounts": [ ... ],
  "files": [ ... ],
  "summary": { ... }
}
```

#### Abort Upload Session

Cancel an in-progress upload.

**Endpoint:** `DELETE /api/pooled/uploads/:uploadId`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "aborted": true
}
```

#### Direct File Upload

Upload a file in a single request.

**Endpoint:** `POST /api/pooled/upload`

**Authentication:** Yes

**Rate Limiting:** 180 requests per minute per user

**Request Body:**
```json
{
  "name": "document.pdf",
  "mimeType": "application/pdf",
  "drawerSlug": "documents",
  "remotePath": "/Documents/",
  "targetAccountId": "acc-uuid",
  "contentBase64": "JVBERi0xLjQKJcOkw7zDtsO..."
}
```

**Response (201 Created):**
```json
{
  "file": { ... },
  "accounts": [ ... ],
  "files": [ ... ],
  "summary": { ... }
}
```

#### Update Pooled File

Rename or move a pooled file.

**Endpoint:** `PATCH /api/pooled/files/:id`

**Authentication:** Yes

**Request Body (Rename):**
```json
{
  "action": "rename",
  "name": "new_document.pdf"
}
```

**Request Body (Move):**
```json
{
  "action": "move",
  "drawerSlug": "photos",
  "remotePath": "/Photos/2024/",
  "targetAccountId": "new-acc-uuid"
}
```

**Response (200 OK):**
```json
{
  "file": { ... },
  "accounts": [ ... ],
  "files": [ ... ],
  "summary": { ... }
}
```

#### Download Pooled File

Download a file from pooled storage.

**Endpoint:** `GET /api/pooled/files/:id/download`

**Authentication:** Yes

**Response Headers:**
```
Content-Type: application/pdf
Content-Disposition: attachment; filename="document.pdf"
Content-Length: 1048576
```

**Response Body:** Binary file content

#### Delete Pooled File

Delete a file from pooled storage.

**Endpoint:** `DELETE /api/pooled/files/:id`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "deleted": true,
  "accounts": [ ... ],
  "files": [ ... ],
  "summary": { ... }
}
```

### Cloud Accounts API

#### Connect Cloud Account

Connect a new cloud storage account using simulated authentication.

**Endpoint:** `POST /api/cloud-accounts/connect-key`

**Authentication:** Yes

**Request Body:**
```json
{
  "provider": "google_drive",
  "account_label": "Google Drive - Personal",
  "account_alias": "john.doe@gmail.com"
}
```

**Response (201 Created):**
```json
{
  "account": {
    "id": "cloud-acc-uuid",
    "provider": "google_drive",
    "account_label": "Google Drive - Personal",
    "account_email": "john.doe@gmail.com",
    "external_account_id": "user-123456",
    "connection_source": "simulated_engine",
    "is_simulated": true,
    "quota_total_bytes": 15000000000,
    "quota_used_bytes": 5000000000,
    "status": "connected",
    "granted_scopes": ["https://www.googleapis.com/auth/drive.readonly"]
  }
}
```

#### Sync Cloud Account

Synchronize a connected cloud account.

**Endpoint:** `POST /api/cloud-accounts/:id/sync`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "account": { ... }
}
```

#### Disconnect Cloud Account

Disconnect a cloud storage account.

**Endpoint:** `POST /api/cloud-accounts/:id/disconnect`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "account": { ... }
}
```

#### Toggle Cloud Account

Connect or disconnect a provider account.

**Endpoint:** `POST /api/cloud-accounts/:provider/:action`

**Authentication:** Yes

**Parameters:**
- `provider`: `google_drive`, `dropbox`, `onedrive`, or `box`
- `action`: `connect` or `disconnect`

**Response (200 OK):**
```json
{
  "account": { ... }
}
```

### Native Storage API

#### Create Folder

Create a folder in the native Sky Vault storage.

**Endpoint:** `POST /api/native-storage/folders`

**Authentication:** Yes

**Request Body:**
```json
{
  "name": "Projects",
  "parent_path": "/"
}
```

**Response (201 Created):**
```json
{
  "folder": {
    "id": "folder-uuid",
    "path": "/Projects",
    "name": "Projects",
    "parent_path": "/",
    "created_at": "2024-12-01T10:00:00Z"
  }
}
```

#### Upload File to Native Storage

Upload a file to native Sky Vault storage.

**Endpoint:** `POST /api/native-storage/upload`

**Authentication:** Yes

**Rate Limiting:** 180 requests per minute per user

**Request Body:**
```json
{
  "name": "document.pdf",
  "folder_path": "/Documents",
  "mime_type": "application/pdf",
  "content_base64": "JVBERi0xLjQKJcOkw7zDtsO..."
}
```

**Response (201 Created):**
```json
{
  "file": {
    "id": "file-uuid",
    "name": "document.pdf",
    "folder_path": "/Documents",
    "mime_type": "application/pdf",
    "size_bytes": 1048576,
    "sha256_checksum": "abc123...",
    "backup_status": "not_backed_up",
    "version_number": 1,
    "created_at": "2024-12-01T10:00:00Z"
  }
}
```

#### Download Native File

Download a file from native Sky Vault storage.

**Endpoint:** `GET /api/native-storage/files/:id/download`

**Authentication:** Yes

**Response Headers:**
```
Content-Type: application/pdf
Content-Disposition: attachment; filename="document.pdf"
X-Content-SHA256: abc123...
```

**Response Body:** Binary file content

#### Delete Native File

Delete a file from native Sky Vault storage.

**Endpoint:** `DELETE /api/native-storage/files/:id`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "deleted": true
}
```

### Subscription & Billing API

#### Initialize Checkout

Create a checkout session for subscription payment.

**Endpoint:** `POST /api/subscriptions/checkout`

**Authentication:** Yes

**Request Body:**
```json
{
  "plan_id": "premium",
  "gateway": "paystack",
  "billing_cycle": "monthly"
}
```

**Response (200 OK) - Simulation Mode:**
```json
{
  "status": "simulation_checkout_ready",
  "mode": "simulation",
  "simulated": true,
  "reference": "SV-CH-ABC123",
  "plan_id": "premium",
  "gateway": "paystack",
  "billing_cycle": "monthly",
  "amount_ngn": 4500
}
```

**Response (200 OK) - Live Gateway:**
```json
{
  "status": "checkout_initialized",
  "mode": "live",
  "simulated": false,
  "authorization_url": "https://checkout.paystack.com/xyz",
  "reference": "SV-CH-ABC123",
  "access_code": "ACC-XYZ789"
}
```

#### Verify Payment

Verify a payment transaction.

**Endpoint:** `POST /api/subscriptions/verify`

**Authentication:** Yes

**Request Body:**
```json
{
  "reference": "SV-CH-ABC123",
  "transaction_id": "TXN-123456"
}
```

**Response (200 OK):**
```json
{
  "verified": true,
  "mode": "live",
  "profile": { ... },
  "subscription": { ... },
  "entitlements": { ... }
}
```

#### Downgrade to Free

Downgrade current subscription to free tier.

**Endpoint:** `POST /api/subscriptions/downgrade`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "status": "downgraded",
  "profile": { ... },
  "entitlements": { ... }
}
```

#### Apply Subscription Lifecycle

Apply lifecycle changes to a subscription (admin only).

**Endpoint:** `POST /api/subscriptions/lifecycle`

**Authentication:** Yes (admin or user)

**Request Body:**
```json
{
  "action": "enter_grace_period"
}
```

**Valid Actions:**
- `enter_grace_period`
- `expire_subscription`
- `cancel_subscription`
- `refund_latest`
- `restore_active`

**Response (200 OK):**
```json
{
  "entitlements": { ... }
}
```

### Webhooks API

#### Paystack Webhook

Receive Paystack payment webhooks.

**Endpoint:** `POST /api/webhooks/paystack`

**Authentication:** HMAC-SHA512 signature verification

**Request Headers:**
```
X-Paystack-Signature: hmac-sha512=abc123...
```

**Request Body:**
```json
{
  "event": "charge.success",
  "data": {
    "reference": "SV-CH-ABC123",
    "amount": 450000,
    "currency": "NGN",
    "metadata": {
      "user_id": "user-uuid",
      "plan_id": "premium",
      "billing_cycle": "monthly"
    }
  }
}
```

**Response (200 OK):**
```json
{
  "received": true,
  "duplicate": false,
  "plan_id": "premium"
}
```

#### Flutterwave Webhook

Receive Flutterwave payment webhooks.

**Endpoint:** `POST /api/webhooks/flutterwave`

**Authentication:** Verif-hash header

**Request Headers:**
```
Verif-Hash: abc123...
```

**Request Body:**
```json
{
  "data": {
    "status": "successful",
    "tx_ref": "SV-CH-ABC123",
    "amount": 4500
  }
}
```

**Response (200 OK):**
```json
{
  "received": true
}
```

### Admin API

#### Get Admin Auth Status

Check admin authentication status.

**Endpoint:** `GET /api/admin/auth/status`

**Authentication:** No

**Response (200 OK):**
```json
{
  "has_admin_credentials": false,
  "firebase_project_id": "skyvault-123"
}
```

#### Setup Admin Password

Create admin credentials.

**Endpoint:** `POST /api/admin/setup-password`

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "identifier": "admin@example.com",
  "password": "adminsecurepassword",
  "recovery_email": "recovery@example.com"
}
```

**Response (201 Created):**
```json
{
  "identifier": "admin@example.com",
  "recovery_email": "recovery@example.com",
  "claimed_at": "2024-12-01T10:00:00Z"
}
```

#### Admin Login

Authenticate as an administrator.

**Endpoint:** `POST /api/admin/login`

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "identifier": "admin@example.com",
  "password": "adminsecurepassword"
}
```

**Response (200 OK):**
```json
{
  "admin_profile": {
    "user_id": "admin-uuid",
    "email": "admin@example.com",
    "full_name": "Admin User",
    "role": "admin",
    "plan_id": "premium_plus",
    "theme_preference": "dark",
    "vault_used_bytes": 0
  },
  "session_token": "eyJhbG..."
}
```

#### Admin Logout

Invalidate admin session.

**Endpoint:** `POST /api/admin/logout`

**Authentication:** Yes (admin token required)

**Response (200 OK):**
```json
{
  "signed_out": true
}
```

#### Change Admin Password

Update admin password.

**Endpoint:** `POST /api/admin/change-password`

**Authentication:** Yes (admin token required)

**Request Body:**
```json
{
  "current_password": "oldpassword",
  "new_password": "newsecurepassword",
  "recovery_email": "newrecovery@example.com"
}
```

**Response (200 OK):**
```json
{
  "message": "Password changed successfully"
}
```

#### Admin Forgot Password

Initiate admin password reset.

**Endpoint:** `POST /api/admin/forgot-password`

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "email": "admin@example.com"
}
```

**Response (200 OK):**
```json
{
  "message": "Password reset email sent"
}
```

#### Admin Reset Password

Complete admin password reset.

**Endpoint:** `POST /api/admin/reset-password`

**Rate Limiting:** 25 requests per minute per IP

**Request Body:**
```json
{
  "email": "admin@example.com",
  "reset_code": "ABC123",
  "new_password": "newadminpassword"
}
```

**Response (200 OK):**
```json
{
  "message": "Password reset successful"
}
```

#### Verify Admin Session

Check if admin session is valid.

**Endpoint:** `GET /api/admin/session`

**Authentication:** Yes (admin token required)

**Response (200 OK):**
```json
{
  "authenticated": true
}
```

#### Get Admin Overview

Get comprehensive administrative overview.

**Endpoint:** `GET /api/admin/overview`

**Authentication:** Yes (admin token required)

**Response (200 OK):**
```json
{
  "admin_identifier": "admin@example.com",
  "recovery_email": "recovery@example.com",
  "claimed_at": "2024-12-01T10:00:00Z",
  "gemini_configured": true,
  "firebase_project_id": "skyvault-123",
  "users": [ ... ],
  "plans": [ ... ],
  "subscriptions": [ ... ],
  "provider_policies": [ ... ],
  "system_settings": { ... },
  "audit_log": [ ... ]
}
```

#### Admin Update User

Update user configuration (plan, status, quota).

**Endpoint:** `PATCH /api/admin/users/:userId`

**Authentication:** Yes (admin token required)

**Request Body:**
```json
{
  "plan_id": "premium",
  "account_status": "active",
  "quota_override_bytes": 10000000000
}
```

**Response (200 OK):**
```json
{
  "profile": { ... }
}
```

#### Update Provider Policy

Enable/disable providers and configure default quotas.

**Endpoint:** `PATCH /api/admin/providers/:providerId`

**Authentication:** Yes (admin token required)

**Valid Provider IDs:** `google_drive`, `dropbox`, `onedrive`, `box`

**Request Body:**
```json
{
  "enabled": true,
  "default_quota_bytes": 20000000000,
  "simulated_state": "active"
}
```

**Response (200 OK):**
```json
{
  "policy": { ... }
}
```

#### Update System Settings

Configure system-wide settings.

**Endpoint:** `PATCH /api/admin/system-settings`

**Authentication:** Yes (admin token required)

**Request Body:**
```json
{
  "simulation_banner_text": "System Maintenance",
  "maintenance_mode": false,
  "starter_storage_enabled": true,
  "starter_default_quota_bytes": 1073741824,
  "max_free_accounts_per_provider": 3,
  "default_replication_enabled": true,
  "default_overflow_enabled": true
}
```

**Response (200 OK):**
```json
{
  "settings": { ... }
}
```

#### Get Starter Config

Retrieve starter storage configuration.

**Endpoint:** `GET /api/admin/starter-config`

**Authentication:** Yes (admin token required)

**Response (200 OK):**
```json
{
  "starter_quota_bytes": 1073741824,
  "starter_storage_enabled": true
}
```

#### Update Starter Config

Update starter storage quota.

**Endpoint:** `PATCH /api/admin/starter-config`

**Authentication:** Yes (admin token required)

**Request Body:**
```json
{
  "starter_quota_bytes": 2147483648
}
```

**Response (200 OK):**
```json
{
  "starter_quota_bytes": 2147483648,
  "starter_storage_enabled": true
}
```

#### Update Plan Configuration

Modify existing plan settings.

**Endpoint:** `PATCH /api/admin/plans/:planId`

**Authentication:** Yes (admin token required)

**Request Body:**
```json
{
  "name": "Premium Updated",
  "audience_label": "15 cloud drives + 150GB vault",
  "max_cloud_accounts": 20,
  "vault_quota_bytes": 161061273600,
  "price_ngn_monthly": 5000,
  "price_ngn_annual": 50000,
  "grace_period_days": 14,
  "retention_days": 30,
  "duplicate_copy_protection": true,
  "lossless_dedup_tools": true,
  "version_history_days": 30,
  "billing_intervals": ["monthly", "annual"]
}
```

**Response (200 OK):**
```json
{
  "plan": { ... }
}
```

#### Create Custom Plan

Create a new custom plan.

**Endpoint:** `POST /api/admin/plans`

**Authentication:** Yes (admin token required)

**Request Body:**
```json
{
  "id": "custom_business",
  "name": "Custom Business",
  "tier_code": "gold",
  "audience_label": "Business tier with custom features",
  "max_cloud_accounts": 50,
  "vault_quota_bytes": 1073741824000,
  "price_ngn_monthly": 50000,
  "price_ngn_annual": 500000,
  "grace_period_days": 30,
  "retention_days": 90
}
```

**Response (201 Created):**
```json
{
  "plan": { ... }
}
```

### Files & Backups API

#### Upload File

Upload a file to cloud storage or native vault.

**Endpoint:** `POST /api/files/upload`

**Authentication:** Yes

**Rate Limiting:** 180 requests per minute per user

**Request Body:**
```json
{
  "name": "vacation.jpg",
  "drawer_slug": "photos",
  "provider": "sky_vault",
  "cloud_account_id": null,
  "mime_type": "image/jpeg",
  "content_base64": "/9j/4AAQSkZJRgABAQE...",
  "size_bytes": 2048576
}
```

**Response (201 Created):**
```json
{
  "file": { ... }
}
```

#### Update File

Rename, move, trash, or restore a file.

**Endpoint:** `PATCH /api/files/:id`

**Authentication:** Yes

**Request Body (Rename):**
```json
{
  "action": "rename",
  "name": "new_name.jpg"
}
```

**Request Body (Move):**
```json
{
  "action": "move",
  "drawer_slug": "videos",
  "remote_path": "/2024/Vacation/"
}
```

**Request Body (Trash):**
```json
{
  "action": "trash",
  "confirm_only_copy": false
}
```

**Request Body (Restore):**
```json
{
  "action": "restore",
  "confirm_only_copy": false
}
```

**Response (200 OK):**
```json
{
  "file": { ... }
}
```

#### Delete File

Permanently delete a file.

**Endpoint:** `DELETE /api/files/:id`

**Authentication:** Yes

**Query Parameters:**
- `confirm_only_copy` (optional): Set to "true" to confirm deletion of only the copy

**Response (200 OK):**
```json
{
  "deleted": true
}
```

#### Retry Failed Backup

Retry a failed backup run.

**Endpoint:** `POST /api/backups/retry/:id`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "run": { ... }
}
```

#### Add Backup Exclusion

Exclude a folder from backup.

**Endpoint:** `POST /api/backups/exclusions`

**Authentication:** Yes

**Request Body:**
```json
{
  "folder_path": "/Android/WhatsApp/Media",
  "reason": "Low-priority transient media"
}
```

**Response (201 Created):**
```json
{
  "exclusion": { ... }
}
```

#### Remove Backup Exclusion

Remove a folder from backup exclusions.

**Endpoint:** `DELETE /api/backups/exclusions/:id`

**Authentication:** Yes

**Response (200 OK):**
```json
{
  "deleted": true
}
```

### Recovery API

#### Create Recovery Job

Create a file recovery or integrity check job.

**Endpoint:** `POST /api/recovery/jobs`

**Authentication:** Yes

**Request Body:**
```json
{
  "target_type": "integrity_check",
  "target_provider": "sky_vault",
  "file_ids": ["file-uuid-1", "file-uuid-2"]
}
```

**Valid Target Types:**
- `restore_to_account`
- `download_pc`
- `integrity_check`

**Response (201 Created):**
```json
{
  "job": {
    "id": "rec-uuid",
    "target_type": "integrity_check",
    "target_provider": "sky_vault",
    "file_ids": ["file-uuid-1", "file-uuid-2"],
    "file_count": 2,
    "total_bytes": 5000000000,
    "checksum_verified": true,
    "status": "queued",
    "created_at": "2024-12-01T10:00:00Z"
  }
}
```

### SVI Assistant API

#### Chat with SVI Assistant

Send a message to the AI assistant.

**Endpoint:** `POST /api/svi/chat`

**Authentication:** Yes

**Rate Limiting:** 20 requests per minute per user

**Request Body:**
```json
{
  "message": "Find all photos from my vacation",
  "history": [
    { "id": "msg-1", "role": "user", "content": "I need help finding files" },
    { "id": "msg-2", "role": "assistant", "content": "How can I help you?" }
  ]
}
```

**Response (200 OK):**
```json
{
  "message": {
    "id": "msg-uuid",
    "role": "assistant",
    "content": "I found 42 photos from your vacation in August 2024.",
    "tools_used": ["list_files", "search"]
  }
}
```

#### Confirm SVI Action

Confirm or cancel an action suggested by SVI.

**Endpoint:** `POST /api/svi/confirm`

**Authentication:** Yes

**Request Body:**
```json
{
  "action_id": "action-uuid",
  "decision": "confirm"
}
```

**Valid Decisions:** `confirm`, `cancel`

**Response (200 OK):**
```json
{
  "confirmed": true,
  "result": "Action executed successfully"
}
```

### Utility API

#### Health Check

Basic health check endpoint.

**Endpoint:** `GET /api/health`

**Authentication:** No

**Response (200 OK):**
```json
{
  "status": "ok",
  "service": "sky-vault"
}
```

#### Bootstrap Configuration

Get initial application configuration.

**Endpoint:** `GET /api/auth/bootstrap`

**Authentication:** No

**Response (200 OK):**
```json
{
  "mode": "simulation",
  "public_demo_mode": false,
  "firebase_configured": true,
  "firebase_project_id": "skyvault-123"
}
```

---

## Authentication

### Session-Based Authentication

Sky Vault uses Bearer token authentication for all authenticated endpoints.

### JWT Implementation

Session tokens are JWT-based with the following structure:
- **Header**: Algorithm and token type
- **Payload**: User ID, email, role, plan_id, and session metadata
- **Signature**: HMAC-SHA256 signed with server secret

### Authorization Rules

- **User endpoints**: Require valid user session token
- **Admin endpoints**: Require valid admin session token
- **Public endpoints**: No authentication required (health, bootstrap, auth flows)

---

## CORS Configuration

### Supported Origins

CORS is restricted to specific origins:
- Application URL from `APP_URL` environment variable
- Local development: `localhost` and `127.0.0.1` on any port
- Vercel preview deployments: `*.vercel.app`
- Google AI Studio: `aistudio.google.com`

### Allowed Methods

- GET
- POST
- PUT
- PATCH
- DELETE
- OPTIONS

### Allowed Headers

- Authorization
- Content-Type

---

## Database Models

### UserWorkspace

Top-level workspace container containing all user data.

### UserPrivateInfo

User authentication and profile information:
- `user_id`: Unique identifier
- `email`: Email address
- `full_name`: Display name
- `role`: `user` or `admin`
- `plan_id`: Subscription plan
- `theme_preference`: `light`, `dark`, or `system`
- `vault_used_bytes`: Storage usage
- `account_status`: `active` or `suspended`
- `quota_override_bytes`: Custom quota limit

### SimulatedAccount

Cloud storage account representation:
- `id`: Unique identifier
- `provider`: `google_drive`, `dropbox`, `onedrive`, or `box`
- `label`: User-friendly name
- `account_alias`: Account identifier
- `quota_bytes`: Total storage quota
- `used_bytes`: Current usage
- `status`: `active`, `full`, `error`, `disabled`, etc.

### SimulatedFile

File stored in pooled storage:
- `id`: Unique identifier
- `name`: Filename
- `size`: File size in bytes
- `mimeType`: MIME type
- `drawerSlug`: Category (`photos`, `videos`, `music`, `documents`, `other`)
- `remotePath`: Storage path
- `accountId`: Source account
- `checksumSha256`: SHA-256 hash

### ProviderPolicy

Provider configuration policy:
- `provider_id`: Provider identifier
- `display_name`: Display name
- `enabled`: Enable/disable toggle
- `default_quota_bytes`: Default storage quota
- `simulated_state`: `active`, `rate_limited`, `offline`, `full`

### ActivityLogEntry

Audit log record:
- `id`: Unique identifier
- `actor`: `user`, `svi`, `system`, `android_worker`, or `admin`
- `action`: Action performed
- `resource_type`: Type of resource
- `resource_id`: Resource identifier
- `metadata`: Additional data
- `created_at`: Timestamp

---

## External Integrations

### Supabase

**Purpose**: Optional database persistence layer

**Features**:
- User session storage
- File metadata persistence
- State synchronization

### Firebase

**Purpose**: Authentication and real-time data

**Features**:
- User authentication
- Configuration storage
- Applet integration

### Cloud Storage Providers

**Supported Providers**:
1. **Google Drive**
   - Authentication: Simulation
   - Scopes: `https://www.googleapis.com/auth/drive.readonly`
   - Default Quota: 15 GB

2. **Dropbox**
   - Authentication: Simulation
   - Scopes: `files.content.read files.content.write`
   - Default Quota: 2 GB

3. **OneDrive**
   - Authentication: Simulation
   - Scopes: `Files.Read Files.ReadWrite`
   - Default Quota: 5 GB

4. **Box**
   - Authentication: Simulation
   - Scopes: `base_preview base_download`
   - Default Quota: 10 GB

### Payment Gateways

**Paystack**
- Test mode support
- Live payment verification
- Webhook HMAC-SHA512 signature verification
- NGN (Nigerian Naira) currency

**Flutterwave**
- Test mode support
- Live payment verification
- Webhook hash verification
- NGN currency support

---

## Environment Variables

### Required Variables (Production)

- `ENCRYPTION_KEY` or `TOKEN_ENCRYPTION_KEY`: 64-byte hex key for token encryption
- `APP_URL`: Application base URL

### Optional Variables

- `GEMINI_API_KEY`: Google Gemini API key for SVI assistant
- `ADMIN_EMAILS`: Comma-separated admin email addresses
- `ADMIN_RECOVERY_EMAIL`: Admin password recovery email
- `RESEND_API_KEY`: Email delivery service key
- `EMAIL_FROM`: Sender email address
- `MAX_FREE_ACCOUNTS_PER_PROVIDER`: Maximum free accounts per provider (default: 2)
- `STARTER_STORAGE_ENABLED`: Enable starter storage feature (default: true)
- `STARTER_DEFAULT_QUOTA_BYTES`: Starter storage quota in bytes (default: 1GB)
- `PUBLIC_DEMO_MODE`: Enable public read-only demo mode
- `NODE_ENV`: Environment (`development`, `production`)
- `PORT`: Server port (default: 3000)
- `VERCEL`: Set to `1` for Vercel deployment

---

## Error Responses

### Standard Error Format

```json
{
  "error": "Error message describing what went wrong",
  "requestId": "uuid"
}
```

### HTTP Status Codes

- `200 OK`: Successful request
- `201 Created`: Resource created
- `400 Bad Request`: Invalid request parameters
- `401 Unauthorized`: Missing or invalid authentication
- `403 Forbidden`: Insufficient permissions
- `404 Not Found`: Resource not found
- `409 Conflict`: Resource conflict (e.g., quota exceeded)
- `429 Too Many Requests`: Rate limit exceeded
- `500 Internal Server Error`: Server error
- `503 Service Unavailable`: Service temporarily unavailable

### Common Error Codes

- `SKYVAULT_S3_NOT_CONFIGURED`: SkyVault S3 storage not configured
- `POOL_FULL`: Storage pool is full
- `QUOTA_EXCEEDED`: User quota exceeded

---

## Rate Limiting

### Authentication Endpoints

- Registration: 25/minute per IP
- Login: 25/minute per IP
- Password Reset: 25/minute per IP
- Firebase Session: 25/minute per IP
- Admin Login: 25/minute per IP

### Storage Endpoints

- Account Connection Tests: 20/minute per user
- File Uploads: 180/minute per user

### SVI Assistant

- Chat Requests: 20/minute per user

---

## Example Integration

### JavaScript Client Example

```javascript
// Initialize
const API_BASE = 'https://api.skyvault.com';

// Login
async function login(email, password) {
  const res = await fetch(`${API_BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password })
  });
  const data = await res.json();
  return data.session_token;
}

// Get workspace
async function getWorkspace(token) {
  const res = await fetch(`${API_BASE}/api/workspace`, {
    headers: { 'Authorization': `Bearer ${token}` }
  });
  return await res.json();
}

// Upload file
async function uploadFile(token, file, account_id) {
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

  const res = await fetch(`${API_BASE}/api/pooled/upload`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      name: file.name,
      mimeType: file.type,
      drawerSlug: 'documents',
      targetAccountId: account_id,
      contentBase64: base64
    })
  });
  return await res.json();
}
```

### cURL Examples

```bash
# Login
curl -X POST https://api.skyvault.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"user@example.com","password":"password123"}'

# Upload file (base64 encoded)
curl -X POST https://api.skyvault.com/api/pooled/upload \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "document.pdf",
    "mimeType": "application/pdf",
    "drawerSlug": "documents",
    "targetAccountId": "acc-uuid",
    "contentBase64": "BASE64_CONTENT"
  }'

# Get workspace
curl https://api.skyvault.com/api/workspace \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## Additional Resources

- **Project Structure**: See `server.ts` for server configuration, `workspaceStore.ts` for data models
- **Types**: See `src/types/skyvault.ts` for TypeScript interfaces
- **Documentation**: See `docs/` directory for deployment guides
- **Security**: See `security_spec.md` for security specifications
