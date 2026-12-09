import { MegaStorageAdapter } from './megaAdapter.ts';
import { S3CompatibleAdapter } from './s3Adapter.ts';
import { SftpStorageAdapter } from './sftpAdapter.ts';
import { SimulatedDiskStorageAdapter } from './simulatedDiskAdapter.ts';
import { WebDavStorageAdapter } from './webdavAdapter.ts';
import type { PooledProviderCredentials, UnifiedStorageAdapter } from '../types.ts';

type CustomAdapterResolver = (
  accountId: string,
  creds: PooledProviderCredentials,
) => UnifiedStorageAdapter | null;

export interface SimulatedAccountLookup {
  quotaBytes: number;
  simulatedState?: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled';
}

let testAdapterResolver: CustomAdapterResolver | null = null;
let simulatedAccountLookup: ((accountId: string) => SimulatedAccountLookup | null) | null = null;

export function setTestAdapterResolver(resolver: CustomAdapterResolver | null): void {
  testAdapterResolver = resolver;
}

export function setSimulatedAccountLookup(
  lookup: ((accountId: string) => SimulatedAccountLookup | null) | null,
): void {
  simulatedAccountLookup = lookup;
}

export function createStorageAdapter(
  creds: PooledProviderCredentials,
  accountId?: string,
): UnifiedStorageAdapter {
  if (testAdapterResolver && accountId) {
    const custom = testAdapterResolver(accountId, creds);
    if (custom) return custom;
  }

  if (creds.kind === 'simulated' || creds.kind === 'starter' || creds.kind === 'skyvault_paid') {
    const lookedUp = accountId && simulatedAccountLookup ? simulatedAccountLookup(accountId) : null;
    const defaultQuota =
      creds.kind === 'starter'
        ? 2 * 1024 * 1024 * 1024
        : creds.kind === 'skyvault_paid'
          ? 250 * 1024 * 1024 * 1024
          : 15 * 1024 * 1024 * 1024;
    return new SimulatedDiskStorageAdapter({
      provider: creds.kind === 'simulated' ? creds.provider : creds.kind,
      namespaceUserId: creds.namespaceUserId,
      accountId: accountId || `${creds.kind}-default`,
      quotaBytes: lookedUp?.quotaBytes ?? defaultQuota,
      simulatedState:
        lookedUp?.simulatedState ??
        (creds.kind === 'simulated' ? creds.simulatedState : undefined) ??
        'active',
    });
  }
  if (creds.kind === 's3') {
    return new S3CompatibleAdapter(creds);
  }
  if (creds.kind === 'mega') {
    return new MegaStorageAdapter(creds);
  }
  if (creds.kind === 'webdav') {
    return new WebDavStorageAdapter(creds);
  }
  if (creds.kind === 'sftp') {
    return new SftpStorageAdapter(creds);
  }
  throw new Error('Unsupported pooled storage provider.');
}
