import type { ActiveCloudProvider, CloudProvider } from '../../src/types/skyvault.ts';
import { createStorageAdapter } from '../pooled/adapters/factory.ts';
import type { PooledProviderCredentials } from '../pooled/types.ts';
import type { StoredProviderCredentials } from '../security/tokenVault.ts';

export interface ProviderIdentityQuota {
  external_account_id: string;
  account_email: string;
  account_label?: string;
  quota_total_bytes: number | null;
  quota_used_bytes: number;
}

export interface StorageProviderAdapter {
  provider: CloudProvider;
  verifyAndFetchIdentity(creds: StoredProviderCredentials): Promise<ProviderIdentityQuota>;
}

const SIMULATED_PROVIDERS: ActiveCloudProvider[] = [
  'google_drive',
  'dropbox',
  'onedrive',
  'box',
];

function toPooledCreds(creds: StoredProviderCredentials): PooledProviderCredentials {
  if (SIMULATED_PROVIDERS.includes(creds.provider as ActiveCloudProvider)) {
    return {
      kind: 'simulated',
      provider: creds.provider as ActiveCloudProvider,
      namespaceUserId: creds.user_id,
      accountAlias: creds.username || `${creds.provider}@skyvault.local`,
      simulatedState: 'active',
    };
  }
  throw new Error('Unsupported storage provider.');
}

export function getProviderAdapter(provider: CloudProvider): StorageProviderAdapter {
  if (!SIMULATED_PROVIDERS.includes(provider as ActiveCloudProvider)) {
    return {
      provider,
      async verifyAndFetchIdentity() {
        throw new Error('Unsupported storage provider.');
      },
    };
  }

  return {
    provider,
    async verifyAndFetchIdentity(creds) {
      const adapter = createStorageAdapter(toPooledCreds(creds), creds.account_id);
      const res = await adapter.testConnection();
      return {
        external_account_id: `sv:${creds.provider}:${creds.account_id}`,
        account_email: creds.username || `${creds.provider}@skyvault.local`,
        account_label: creds.provider,
        quota_total_bytes: res.detectedTotalBytes ?? null,
        quota_used_bytes: res.detectedUsedBytes ?? 0,
      };
    },
  };
}
