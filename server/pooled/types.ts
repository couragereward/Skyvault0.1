import type { Readable } from 'node:stream';
import type { DrawerSlug, SimulatedProviderHealth } from '../../src/types/skyvault.ts';

export type SimulatedProviderSlug = 'google_drive' | 'dropbox' | 'onedrive' | 'box';

export type PooledProviderType =
  | SimulatedProviderSlug
  | 'starter'
  | 'skyvault_paid'
  | 's3'
  | 'mega'
  | 'webdav'
  | 'sftp';

export type PooledS3Preset =
  | 'cloudflare_r2'
  | 'backblaze_b2'
  | 'storj'
  | 'tigris'
  | 's3_custom'
  | null;

export type PooledAccountStatus =
  | 'awaiting_credentials'
  | 'active'
  | 'full'
  | 'error'
  | 'disabled'
  | 'rate_limited'
  | 'offline';

export type PooledFileStatus = 'active' | 'unavailable' | 'uploading';

export interface SimulatedCredentials {
  kind: 'simulated';
  provider: SimulatedProviderSlug;
  namespaceUserId: string;
  accountAlias: string;
  simulatedState?: SimulatedProviderHealth;
}

export interface S3Credentials {
  kind: 's3';
  preset: Exclude<PooledS3Preset, null>;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle?: boolean;
}

export interface MegaCredentials {
  kind: 'mega';
  email: string;
  password: string;
}

export interface WebDavCredentials {
  kind: 'webdav';
  url: string;
  username: string;
  password: string;
  basePath?: string;
}

export interface SftpCredentials {
  kind: 'sftp';
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKey?: string;
  basePath?: string;
}

export interface SkyVaultPaidCredentials {
  kind: 'skyvault_paid';
  namespaceUserId: string;
}

export interface StarterCredentials {
  kind: 'starter';
  namespaceUserId: string;
}

export type PooledProviderCredentials =
  | SimulatedCredentials
  | S3Credentials
  | MegaCredentials
  | WebDavCredentials
  | SftpCredentials
  | SkyVaultPaidCredentials
  | StarterCredentials;

export interface EncryptedCredentialEnvelope {
  v: 1;
  alg: 'aes-256-gcm';
  keyVersion: string;
  iv: string;
  tag: string;
  data: string;
}

export interface LinkedAccountRecord {
  id: string;
  userId: string;
  provider: PooledProviderType;
  preset: PooledS3Preset;
  label: string;
  accountAlias?: string;
  isSimulated?: boolean;
  priority: number;
  quotaBytes: number;
  usedBytes: number;
  reservedBytes: number;
  disabled: boolean;
  status: PooledAccountStatus;
  statusMessage: string | null;
  isDefaultSlot?: boolean;
  suggestedQuotaBytes?: number;
  suggestedQuotaHint?: string;
  encryptedCreds: EncryptedCredentialEnvelope | null;
  credentialHints: Record<string, string>;
  lastSyncedAt: string | null;
  lastCheckedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PooledFileChunkRef {
  index: number;
  accountId: string;
  remoteKey: string;
  size: number;
  sha256: string;
}

export interface PooledFileRecord {
  id: string;
  userId: string;
  name: string;
  size: number;
  mimeType: string;
  drawerSlug: DrawerSlug;
  remotePath?: string;
  accountId: string;
  remoteKey: string;
  replicaAccountId: string | null;
  replicaKey: string | null;
  isChunked?: boolean;
  chunks?: PooledFileChunkRef[];
  status: PooledFileStatus;
  checksumSha256: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PooledUploadSession {
  uploadId: string;
  userId: string;
  fileName: string;
  mimeType: string;
  drawerSlug: DrawerSlug;
  targetAccountId?: string | null;
  remotePath?: string;
  totalSize: number;
  chunkSize: number;
  status: 'uploading' | 'completing' | 'aborted';
  partsReceived: number[];
  partChecksums: Record<number, string>;
  tempDir: string;
  storagePrefix?: string;
  createdAt: string;
  expiresAt: string;
}

export interface PooledUserSettingsRecord {
  userId: string;
  replicationEnabled: boolean;
  skyvaultOverflowEnabled: boolean;
  updatedAt: string;
}

export interface AdapterConnectionResult {
  ok: boolean;
  message: string;
  detectedUsedBytes?: number;
  detectedTotalBytes?: number;
}

export interface AdapterUploadResult {
  remoteKey: string;
  bytesWritten: number;
  etag?: string;
}

export interface AdapterDownloadResult {
  stream: Readable;
  contentLength?: number;
  contentType?: string;
}

export interface AdapterUsageResult {
  usedBytes: number | null;
  totalBytes: number | null;
  objectCount?: number;
  exact: boolean;
}

export interface UnifiedStorageAdapter {
  readonly provider: PooledProviderType;
  testConnection(): Promise<AdapterConnectionResult>;
  upload(
    stream: Readable,
    key: string,
    size: number,
    mimeType?: string,
  ): Promise<AdapterUploadResult>;
  download(key: string): Promise<AdapterDownloadResult>;
  delete(key: string): Promise<void>;
  getUsage(): Promise<AdapterUsageResult>;
  exists(key: string): Promise<boolean>;
}

export interface PooledProviderPresetInfo {
  id: string;
  provider: PooledProviderType;
  preset: PooledS3Preset;
  name: string;
  typicalFreeQuotaBytes: number;
  typicalFreeQuotaHint: string;
  defaultEndpointHint: string;
  defaultRegion: string;
  credentialFields: Array<{
    key: string;
    label: string;
    type: 'text' | 'password' | 'url' | 'number';
    placeholder: string;
    required: boolean;
  }>;
  disclaimer: string;
  enabled: boolean;
  simulatedState?: SimulatedProviderHealth;
}

export function getMaxFreeAccountsPerProvider(): number {
  const parsed = Number.parseInt(process.env.MAX_FREE_ACCOUNTS_PER_PROVIDER ?? '3', 10);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 50) {
    return parsed;
  }
  return 3;
}

export function isSkyVaultS3Configured(): boolean {
  // In Simulation Mode, Sky Vault Paid Overflow works out of the box via simulated development storage.
  return true;
}

export function isStarterStorageEnabled(): boolean {
  const envVal = process.env.STARTER_STORAGE_ENABLED?.trim().toLowerCase();
  if (envVal === 'false') return false;
  return true;
}

export function isStarterS3Configured(): boolean {
  return true;
}

export function getDefaultStarterQuotaBytes(): number {
  const parsed = Number.parseInt(process.env.STARTER_DEFAULT_QUOTA_BYTES ?? '', 10);
  if (Number.isFinite(parsed) && parsed >= 1024) {
    return parsed;
  }
  return 2 * 1024 * 1024 * 1024; // 2 GB default Starter Pool quota
}

export const POOLED_FREE_TIER_DISCLAIMER =
  'Backed by Sky Vault Firebase-linked development storage. No third-party provider API credentials are required.';

export const POOLED_ALL_PROVIDER_PRESETS: PooledProviderPresetInfo[] = [
  {
    id: 'google_drive',
    provider: 'google_drive',
    preset: null,
    name: 'Google Drive',
    typicalFreeQuotaBytes: 15 * 1024 * 1024 * 1024,
    typicalFreeQuotaHint: '15 GB quota (configurable)',
    defaultEndpointHint: 'skyvault://google-drive',
    defaultRegion: 'default',
    credentialFields: [],
    disclaimer: POOLED_FREE_TIER_DISCLAIMER,
    enabled: true,
    simulatedState: 'active',
  },
  {
    id: 'dropbox',
    provider: 'dropbox',
    preset: null,
    name: 'Dropbox',
    typicalFreeQuotaBytes: 2 * 1024 * 1024 * 1024,
    typicalFreeQuotaHint: '2 GB quota (configurable)',
    defaultEndpointHint: 'skyvault://dropbox',
    defaultRegion: 'default',
    credentialFields: [],
    disclaimer: POOLED_FREE_TIER_DISCLAIMER,
    enabled: true,
    simulatedState: 'active',
  },
  {
    id: 'onedrive',
    provider: 'onedrive',
    preset: null,
    name: 'Microsoft OneDrive',
    typicalFreeQuotaBytes: 5 * 1024 * 1024 * 1024,
    typicalFreeQuotaHint: '5 GB quota (configurable)',
    defaultEndpointHint: 'skyvault://onedrive',
    defaultRegion: 'default',
    credentialFields: [],
    disclaimer: POOLED_FREE_TIER_DISCLAIMER,
    enabled: true,
    simulatedState: 'active',
  },
  {
    id: 'box',
    provider: 'box',
    preset: null,
    name: 'Box',
    typicalFreeQuotaBytes: 10 * 1024 * 1024 * 1024,
    typicalFreeQuotaHint: '10 GB quota (configurable)',
    defaultEndpointHint: 'skyvault://box',
    defaultRegion: 'default',
    credentialFields: [],
    disclaimer: POOLED_FREE_TIER_DISCLAIMER,
    enabled: true,
    simulatedState: 'active',
  },
];

export const POOLED_S3_PRESETS: PooledProviderPresetInfo[] = [];
