import type {
  CloudProvider,
  DrawerSlug,
  FileLocationProvider,
  PooledProviderId,
  ProviderCategory,
} from '../types/skyvault';

export const APP_NAME = 'Sky Vault';

export const PROVIDER_LABELS: Record<CloudProvider | FileLocationProvider, string> = {
  google_drive: 'Google Drive',
  dropbox: 'Dropbox',
  onedrive: 'Microsoft OneDrive',
  box: 'Box',
  sky_vault: 'My Sky Vault Storage',
  skyvault_paid: 'Sky Vault Paid Overflow',
  starter: 'Sky Vault Starter Pool',
};

export const PROVIDER_SHORT_LABELS: Record<CloudProvider | FileLocationProvider, string> = {
  google_drive: 'Google Drive',
  dropbox: 'Dropbox',
  onedrive: 'OneDrive',
  box: 'Box',
  sky_vault: 'My Sky Vault Storage',
  skyvault_paid: 'Sky Vault Paid Overflow',
  starter: 'Sky Vault Starter Pool',
};

export function resolvePooledDisplayName(
  provider: PooledProviderId | string,
  _preset?: string | null,
): string {
  if (provider === 'google_drive') return 'Google Drive';
  if (provider === 'dropbox') return 'Dropbox';
  if (provider === 'onedrive') return 'Microsoft OneDrive';
  if (provider === 'box') return 'Box';
  if (provider === 'starter') return 'Sky Vault Starter Pool';
  if (provider === 'skyvault_paid') return 'Sky Vault Paid Overflow';
  return 'Cloud Storage';
}

export const CATEGORY_LABELS: Record<ProviderCategory, string> = {
  consumer: 'Cloud Drive',
  enterprise: 'Business Drive',
  object_storage: 'Pool Node',
  privacy: 'Protected Vault',
};

export const DRAWER_LABELS: Record<DrawerSlug, string> = {
  photos: 'Photos',
  videos: 'Videos',
  music: 'Music',
  documents: 'Documents',
  other: 'Other',
};

export const CAPABILITY_LABELS: Record<string, string> = {
  list_files: 'File Listing',
  upload_files: 'File Upload',
  download_files: 'File Download',
  delete_files: 'File Deletion',
  create_folders: 'Folder Creation',
  move_files: 'Move & Rename',
  share_links: 'Share Links',
  search: 'Search',
  sync: 'Quota Sync',
  storage_quota: 'Quota Tracking',
  multi_account: 'Pooled Overflow',
};

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatNaira(amount: number): string {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
