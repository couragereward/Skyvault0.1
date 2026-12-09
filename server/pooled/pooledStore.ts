import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  DrawerSlug,
  PooledAccountView,
  PooledFileView,
  PooledProviderId,
  PooledStorageSummary,
  PooledUserSettings,
  SimulatedProviderHealth,
} from '../../src/types/skyvault.ts';
import { setSimulatedAccountLookup } from './adapters/factory.ts';
import {
  buildMaskedCredentialHints,
  decryptPooledCredentials,
  encryptPooledCredentials,
  isEncryptionKeyEnvConfigured,
} from './credentialVault.ts';
import {
  getDefaultStarterQuotaBytes,
  getMaxFreeAccountsPerProvider,
  isSkyVaultS3Configured,
  isStarterS3Configured,
  isStarterStorageEnabled,
  type LinkedAccountRecord,
  type PooledAccountStatus,
  type PooledFileChunkRef,
  type PooledFileRecord,
  type PooledProviderCredentials,
  type PooledProviderType,
  type PooledS3Preset,
  type PooledUploadSession,
  type PooledUserSettingsRecord,
  type SimulatedProviderSlug,
} from './types.ts';
import { isSupabaseStatePersistenceEnabled, persistSupabaseState } from '../supabaseState.ts';
import { isPublicDemoMode } from '../deploymentMode.ts';
import { deletePersistentObjects, isPersistentObjectStorageEnabled, listPersistentObjects } from '../supabaseStorage.ts';

const POOLED_STATE_FILE = path.resolve(process.cwd(), '.skyvault-data', 'pooled-state.json');

const ALLOWED_POOLED_PROVIDERS = new Set<string>([
  'google_drive',
  'dropbox',
  'onedrive',
  'box',
  'starter',
  'skyvault_paid',
  's3',
  'mega',
  'webdav',
  'sftp',
]);

const SIMULATED_SLUGS = new Set<string>(['google_drive', 'dropbox', 'onedrive', 'box']);

export interface DefaultPooledSlotSpec {
  provider: SimulatedProviderSlug;
  preset: null;
  label: string;
  priority: number;
  suggestedQuotaBytes: number;
  suggestedQuotaHint: string;
}

export const DEFAULT_POOLED_SLOTS: DefaultPooledSlotSpec[] = [
  {
    provider: 'google_drive',
    preset: null,
    label: 'Google Drive',
    priority: 1,
    suggestedQuotaBytes: 15 * 1024 * 1024 * 1024,
    suggestedQuotaHint: '15 GB capacity (configurable)',
  },
  {
    provider: 'dropbox',
    preset: null,
    label: 'Dropbox',
    priority: 2,
    suggestedQuotaBytes: 2 * 1024 * 1024 * 1024,
    suggestedQuotaHint: '2 GB capacity (configurable)',
  },
  {
    provider: 'onedrive',
    preset: null,
    label: 'Microsoft OneDrive',
    priority: 3,
    suggestedQuotaBytes: 5 * 1024 * 1024 * 1024,
    suggestedQuotaHint: '5 GB capacity (configurable)',
  },
  {
    provider: 'box',
    preset: null,
    label: 'Box',
    priority: 4,
    suggestedQuotaBytes: 10 * 1024 * 1024 * 1024,
    suggestedQuotaHint: '10 GB capacity (configurable)',
  },
];

interface PersistedPooledState {
  linkedAccounts: LinkedAccountRecord[];
  files: PooledFileRecord[];
  userSettings: PooledUserSettingsRecord[];
  uploadSessions?: PooledUploadSession[];
}

function toPublicAccount(a: LinkedAccountRecord): PooledAccountView {
  const isAwaiting = a.status === 'awaiting_credentials';
  const isBlocked = a.disabled || isAwaiting || a.status === 'offline' || a.status === 'error';
  return {
    id: a.id,
    provider: (a.provider as PooledProviderId) || 'google_drive',
    preset: null,
    label: a.label,
    accountAlias: a.accountAlias || a.credentialHints?.alias || `${a.provider}@skyvault.local`,
    isSimulated: a.isSimulated !== false,
    priority: a.priority,
    quotaBytes: a.quotaBytes,
    usedBytes: a.usedBytes,
    reservedBytes: a.reservedBytes,
    freeBytes: isBlocked ? 0 : Math.max(0, a.quotaBytes - a.usedBytes - a.reservedBytes),
    disabled: a.disabled,
    status: a.status,
    statusMessage: a.statusMessage,
    isDefaultSlot: Boolean(a.isDefaultSlot),
    suggestedQuotaBytes: a.suggestedQuotaBytes,
    suggestedQuotaHint: a.suggestedQuotaHint,
    credentialHints: { ...a.credentialHints },
    lastSyncedAt: a.lastSyncedAt,
    lastCheckedAt: a.lastCheckedAt ?? a.lastSyncedAt,
    createdAt: a.createdAt,
  };
}

class PooledStorageStore {
  private linkedAccounts: LinkedAccountRecord[] = [];
  private files: PooledFileRecord[] = [];
  private userSettings: Map<string, PooledUserSettingsRecord> = new Map();
  private uploadSessions: Map<string, PooledUploadSession> = new Map();

  constructor() {
    this.loadFromDisk();
    setSimulatedAccountLookup((accountId) => {
      const acc = this.linkedAccounts.find((a) => a.id === accountId);
      if (!acc) return null;
      let simulatedState: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled' = 'active';
      if (acc.disabled || acc.status === 'disabled') simulatedState = 'disabled';
      else if (acc.status === 'rate_limited') simulatedState = 'rate_limited';
      else if (acc.status === 'offline' || acc.status === 'error') simulatedState = 'offline';
      else if (acc.status === 'full') simulatedState = 'full';
      return {
        quotaBytes: acc.quotaBytes,
        simulatedState,
      };
    });
  }

  private loadFromDisk(): void {
    if (process.env.NODE_ENV === 'test' || isPublicDemoMode()) return;
    try {
      if (!fs.existsSync(POOLED_STATE_FILE)) return;
      this.restorePersistedState(JSON.parse(fs.readFileSync(POOLED_STATE_FILE, 'utf8')));
    } catch {
      this.linkedAccounts = [];
      this.files = [];
      this.userSettings = new Map();
    }
  }

  getPersistedStateSnapshot(): PersistedPooledState {
    return {
      linkedAccounts: this.linkedAccounts,
      files: this.files,
      userSettings: Array.from(this.userSettings.values()),
      uploadSessions: Array.from(this.uploadSessions.values()),
    };
  }

  restorePersistedState(value: unknown): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid persisted pooled storage state.');
    }
    const raw = value as Partial<PersistedPooledState>;
    try {
      let cleaned = false;
      if (Array.isArray(raw.linkedAccounts)) {
        this.linkedAccounts = raw.linkedAccounts
          .filter((acc) => {
            const allowed = ALLOWED_POOLED_PROVIDERS.has(acc.provider);
            // Clean up stale legacy unconfigured s3/mega default slots from before simulation migration
            const isLegacyDefaultSlot =
              Boolean(acc.isDefaultSlot) &&
              !SIMULATED_SLUGS.has(acc.provider) &&
              acc.status === 'awaiting_credentials';
            if (!allowed || isLegacyDefaultSlot) {
              cleaned = true;
              return false;
            }
            return true;
          })
          .map((acc) => {
            let status = acc.status as string;
            if (status === 'unavailable') {
              status = acc.encryptedCreds ? 'error' : 'awaiting_credentials';
              cleaned = true;
            }
            return {
              ...acc,
              isSimulated: acc.isSimulated ?? SIMULATED_SLUGS.has(acc.provider),
              status: status as PooledAccountStatus,
              reservedBytes: typeof acc.reservedBytes === 'number' ? acc.reservedBytes : 0,
              disabled: Boolean(acc.disabled),
              isDefaultSlot: Boolean(acc.isDefaultSlot),
              lastCheckedAt: acc.lastCheckedAt ?? acc.lastSyncedAt ?? null,
            };
          });
      }
      if (Array.isArray(raw.files)) {
        const validIds = new Set(this.linkedAccounts.map((a) => a.id));
        this.files = raw.files
          .filter((f) => {
            const keep = validIds.size === 0 || validIds.has(f.accountId) || f.status === 'unavailable';
            if (!keep) cleaned = true;
            return keep;
          })
          .map((f) => ({
            ...f,
            drawerSlug: f.drawerSlug || 'other',
            remotePath: f.remotePath || `/${f.drawerSlug || 'other'}/${f.name}`,
            isChunked: Boolean(f.isChunked),
            chunks: Array.isArray(f.chunks) ? f.chunks : undefined,
          }));
      }
      if (Array.isArray(raw.userSettings)) {
        this.userSettings = new Map(raw.userSettings.map((s) => [s.userId, s]));
      }
      if (Array.isArray(raw.uploadSessions)) {
        this.uploadSessions = new Map(
          raw.uploadSessions
            .filter((session) => Date.now() <= Date.parse(session.expiresAt))
            .map((session) => [session.uploadId, session]),
        );
      }
      if (cleaned) {
        this.saveToDisk();
      }
    } catch (error) {
      throw new Error(
        `Failed to restore persisted pooled storage state: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private saveToDisk(): void {
    if (process.env.NODE_ENV === 'test' || isPublicDemoMode()) return;
    const snapshot = this.getPersistedStateSnapshot();
    if (isSupabaseStatePersistenceEnabled()) {
      persistSupabaseState('pooled', snapshot);
      return;
    }

    try {
      const dir = path.dirname(POOLED_STATE_FILE);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(POOLED_STATE_FILE, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
    } catch {
      // Ignore write errors in read-only sandbox environments
    }
  }

  private recomputeStatus(account: LinkedAccountRecord): void {
    if (!account.encryptedCreds || account.status === 'awaiting_credentials') {
      account.status = 'awaiting_credentials';
      return;
    }
    if (account.disabled) {
      account.status = 'disabled';
      return;
    }
    if (account.status === 'error' || account.status === 'offline' || account.status === 'rate_limited') {
      return;
    }
    if (account.quotaBytes > 0 && account.usedBytes >= account.quotaBytes) {
      account.status = 'full';
    } else {
      account.status = 'active';
    }
  }

  provisionDefaultSlotsForUser(
    userId: string,
    opts?: {
      autoConnectDefaults?: boolean;
      defaultEmail?: string;
      quotaOverrides?: Partial<Record<SimulatedProviderSlug, number>>;
    },
  ): PooledAccountView[] {
    if (!userId) return [];
    const existing = this.linkedAccounts.filter((a) => a.userId === userId);
    const now = new Date().toISOString();
    let changed = false;

    for (const slot of DEFAULT_POOLED_SLOTS) {
      const match = existing.find((a) => a.provider === slot.provider);
      const suggestedQuota = opts?.quotaOverrides?.[slot.provider] ?? slot.suggestedQuotaBytes;
      if (match) {
        if (!match.isDefaultSlot) {
          match.isDefaultSlot = true;
          match.suggestedQuotaBytes = suggestedQuota;
          match.suggestedQuotaHint = slot.suggestedQuotaHint;
          changed = true;
        }
        continue;
      }

      const shouldAutoConnect =
        Boolean(opts?.autoConnectDefaults) &&
        (slot.provider === 'google_drive' || slot.provider === 'dropbox');

      if (shouldAutoConnect) {
        const alias = opts?.defaultEmail || `${slot.provider}.sim@skyvault.local`;
        const creds: PooledProviderCredentials = {
          kind: 'simulated',
          provider: slot.provider,
          namespaceUserId: userId,
          accountAlias: alias,
          simulatedState: 'active',
        };
        this.linkedAccounts.push({
          id: `pacc-slot-${slot.provider}-${crypto.randomBytes(5).toString('hex')}`,
          userId,
          provider: slot.provider,
          preset: null,
          label: slot.label,
          accountAlias: alias,
          isSimulated: true,
          priority: slot.priority,
          quotaBytes: suggestedQuota,
          usedBytes: 0,
          reservedBytes: 0,
          disabled: false,
          status: 'active',
          statusMessage: 'Cloud storage environment active.',
          isDefaultSlot: true,
          suggestedQuotaBytes: suggestedQuota,
          suggestedQuotaHint: slot.suggestedQuotaHint,
          encryptedCreds: encryptPooledCredentials(creds, userId),
          credentialHints: buildMaskedCredentialHints(creds),
          lastSyncedAt: now,
          lastCheckedAt: now,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        this.linkedAccounts.push({
          id: `pacc-slot-${slot.provider}-${crypto.randomBytes(5).toString('hex')}`,
          userId,
          provider: slot.provider,
          preset: null,
          label: slot.label,
          accountAlias: `${slot.provider}@skyvault.local`,
          isSimulated: true,
          priority: slot.priority,
          quotaBytes: 0,
          usedBytes: 0,
          reservedBytes: 0,
          disabled: false,
          status: 'awaiting_credentials',
          statusMessage: 'Click Connect Cloud Drive to activate this storage slot.',
          isDefaultSlot: true,
          suggestedQuotaBytes: suggestedQuota,
          suggestedQuotaHint: slot.suggestedQuotaHint,
          encryptedCreds: null,
          credentialHints: {},
          lastSyncedAt: null,
          lastCheckedAt: null,
          createdAt: now,
          updatedAt: now,
        });
      }
      changed = true;
    }

    if (changed) {
      this.saveToDisk();
    }

    return this.listPublicAccountsForUser(userId);
  }

  getUserSettings(userId: string): PooledUserSettings {
    const existing = this.userSettings.get(userId);
    if (existing) {
      return {
        replicationEnabled: existing.replicationEnabled,
        skyvaultOverflowEnabled: existing.skyvaultOverflowEnabled,
      };
    }
    return {
      replicationEnabled: false,
      skyvaultOverflowEnabled: false,
    };
  }

  updateUserSettings(
    userId: string,
    patch: Partial<{ replicationEnabled: boolean; skyvaultOverflowEnabled: boolean }>,
  ): PooledUserSettings {
    const current = this.getUserSettings(userId);
    const updated: PooledUserSettingsRecord = {
      userId,
      replicationEnabled:
        typeof patch.replicationEnabled === 'boolean'
          ? patch.replicationEnabled
          : current.replicationEnabled,
      skyvaultOverflowEnabled:
        typeof patch.skyvaultOverflowEnabled === 'boolean'
          ? patch.skyvaultOverflowEnabled
          : current.skyvaultOverflowEnabled,
      updatedAt: new Date().toISOString(),
    };
    this.userSettings.set(userId, updated);
    this.saveToDisk();
    return {
      replicationEnabled: updated.replicationEnabled,
      skyvaultOverflowEnabled: updated.skyvaultOverflowEnabled,
    };
  }

  listAccountsForUser(userId: string): LinkedAccountRecord[] {
    return this.linkedAccounts
      .filter((a) => a.userId === userId)
      .sort((a, b) => a.priority - b.priority || a.createdAt.localeCompare(b.createdAt));
  }

  listAllAccounts(): LinkedAccountRecord[] {
    return [...this.linkedAccounts];
  }

  listAllUserIdsWithAccounts(): string[] {
    return Array.from(new Set(this.linkedAccounts.map((a) => a.userId)));
  }

  listPublicAccountsForUser(userId: string): PooledAccountView[] {
    return this.listAccountsForUser(userId).map(toPublicAccount);
  }

  getAccountForUser(accountId: string, userId: string): LinkedAccountRecord | null {
    return this.linkedAccounts.find((a) => a.id === accountId && a.userId === userId) ?? null;
  }

  getDecryptedCredentials(accountId: string, userId: string): PooledProviderCredentials {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) {
      throw new Error('Linked storage account not found.');
    }
    if (!account.encryptedCreds || account.status === 'awaiting_credentials') {
      throw new Error('Storage account is not connected yet.');
    }
    return decryptPooledCredentials(account.encryptedCreds, userId);
  }

  countProviderAccounts(
    userId: string,
    provider: PooledProviderType,
    preset: PooledS3Preset = null,
  ): number {
    return this.linkedAccounts.filter(
      (a) =>
        a.userId === userId &&
        a.provider === provider &&
        (preset === null || a.preset === preset) &&
        a.status !== 'awaiting_credentials',
    ).length;
  }

  addLinkedAccount(input: {
    userId: string;
    provider: PooledProviderType;
    preset: PooledS3Preset;
    label: string;
    accountAlias?: string;
    quotaBytes: number;
    usedBytes?: number;
    simulatedState?: SimulatedProviderHealth;
    credentials: PooledProviderCredentials;
    priority?: number;
    slotAccountId?: string;
    allowNewSeparate?: boolean;
    maxFreePerProviderOverride?: number;
  }): { account: PooledAccountView; exceedsFreeProviderLimit: boolean } {
    const maxPerProvider = input.maxFreePerProviderOverride ?? getMaxFreeAccountsPerProvider();
    const existingSameProvider = this.countProviderAccounts(
      input.userId,
      input.provider,
      input.preset,
    );
    const exceedsFreeProviderLimit =
      input.provider !== 'skyvault_paid' &&
      input.provider !== 'starter' &&
      existingSameProvider >= maxPerProvider;

    const now = new Date().toISOString();
    const quotaBytes = Math.max(0, Math.round(input.quotaBytes));
    const usedBytes = Math.max(0, Math.round(input.usedBytes ?? 0));
    const desiredStatus: PooledAccountStatus =
      input.simulatedState === 'rate_limited'
        ? 'rate_limited'
        : input.simulatedState === 'offline'
          ? 'offline'
          : input.simulatedState === 'full' || (quotaBytes > 0 && usedBytes >= quotaBytes)
            ? 'full'
            : 'active';

    let targetSlot: LinkedAccountRecord | undefined;
    if (input.slotAccountId) {
      targetSlot = this.linkedAccounts.find(
        (a) =>
          a.id === input.slotAccountId &&
          a.userId === input.userId &&
          a.status === 'awaiting_credentials',
      );
    } else if (!input.allowNewSeparate) {
      targetSlot = this.linkedAccounts.find(
        (a) =>
          a.userId === input.userId &&
          a.provider === input.provider &&
          a.status === 'awaiting_credentials',
      );
    }

    const alias =
      input.accountAlias?.trim() ||
      (input.credentials.kind === 'simulated' ? input.credentials.accountAlias : `${input.provider}@skyvault.local`);

    if (targetSlot) {
      targetSlot.label = input.label.trim() || targetSlot.label;
      targetSlot.accountAlias = alias;
      targetSlot.isSimulated = input.credentials.kind === 'simulated' || SIMULATED_SLUGS.has(input.provider);
      targetSlot.quotaBytes = quotaBytes;
      targetSlot.usedBytes = usedBytes;
      targetSlot.reservedBytes = 0;
      targetSlot.disabled = false;
      targetSlot.status = desiredStatus;
      targetSlot.statusMessage =
        desiredStatus === 'active'
          ? 'Cloud storage environment connected.'
          : `Connection state: ${desiredStatus}`;
      targetSlot.isDefaultSlot = true;
      targetSlot.encryptedCreds = encryptPooledCredentials(input.credentials, input.userId);
      targetSlot.credentialHints = buildMaskedCredentialHints(input.credentials);
      targetSlot.lastSyncedAt = now;
      targetSlot.lastCheckedAt = now;
      targetSlot.updatedAt = now;
      this.saveToDisk();

      return {
        account: toPublicAccount(targetSlot),
        exceedsFreeProviderLimit,
      };
    }

    const externalAccounts = this.listAccountsForUser(input.userId).filter(
      (a) => a.provider !== 'starter' && a.provider !== 'skyvault_paid',
    );
    const nextPriority =
      typeof input.priority === 'number'
        ? input.priority
        : externalAccounts.reduce((max, a) => Math.max(max, a.priority), 0) + 1;

    const record: LinkedAccountRecord = {
      id: `pacc-${crypto.randomBytes(8).toString('hex')}`,
      userId: input.userId,
      provider: input.provider,
      preset: input.preset,
      label: input.label.trim(),
      accountAlias: alias,
      isSimulated: input.credentials.kind === 'simulated' || SIMULATED_SLUGS.has(input.provider),
      priority: nextPriority,
      quotaBytes,
      usedBytes,
      reservedBytes: 0,
      disabled: false,
      status: desiredStatus,
      statusMessage:
        desiredStatus === 'active'
          ? 'Cloud storage environment active.'
          : `Connection state: ${desiredStatus}`,
      isDefaultSlot: false,
      encryptedCreds: encryptPooledCredentials(input.credentials, input.userId),
      credentialHints: buildMaskedCredentialHints(input.credentials),
      lastSyncedAt: now,
      lastCheckedAt: now,
      createdAt: now,
      updatedAt: now,
    };

    this.linkedAccounts.push(record);
    this.saveToDisk();

    return {
      account: toPublicAccount(record),
      exceedsFreeProviderLimit,
    };
  }

  updateAccountState(
    accountId: string,
    userId: string,
    patch: Partial<{
      label: string;
      accountAlias: string;
      priority: number;
      quotaBytes: number;
      usedBytes: number;
      disabled: boolean;
      status: PooledAccountStatus;
      statusMessage: string | null;
      lastSyncedAt: string | null;
      lastCheckedAt: string | null;
    }>,
  ): LinkedAccountRecord {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) {
      throw new Error('Linked storage account not found.');
    }
    if (typeof patch.label === 'string' && patch.label.trim()) {
      account.label = patch.label.trim();
    }
    if (typeof patch.accountAlias === 'string' && patch.accountAlias.trim()) {
      account.accountAlias = patch.accountAlias.trim();
    }
    if (typeof patch.priority === 'number' && Number.isFinite(patch.priority)) {
      const minPriority = account.provider === 'starter' ? 0 : 1;
      account.priority = Math.max(minPriority, Math.round(patch.priority));
    }
    if (typeof patch.quotaBytes === 'number' && Number.isFinite(patch.quotaBytes)) {
      account.quotaBytes = Math.max(0, Math.round(patch.quotaBytes));
    }
    if (typeof patch.usedBytes === 'number' && Number.isFinite(patch.usedBytes)) {
      account.usedBytes = Math.max(0, Math.round(patch.usedBytes));
    }
    if (typeof patch.disabled === 'boolean') {
      if (account.status === 'awaiting_credentials' && !account.encryptedCreds) {
        account.disabled = false;
      } else {
        account.disabled = patch.disabled;
        if (!patch.disabled && account.status === 'disabled') {
          account.status = 'active';
        }
      }
    }
    if (patch.status) {
      account.status = patch.status;
    } else {
      this.recomputeStatus(account);
    }
    if (patch.statusMessage !== undefined) {
      account.statusMessage = patch.statusMessage;
    }
    if (patch.lastSyncedAt !== undefined) {
      account.lastSyncedAt = patch.lastSyncedAt;
    }
    if (patch.lastCheckedAt !== undefined) {
      account.lastCheckedAt = patch.lastCheckedAt;
    } else if (patch.lastSyncedAt !== undefined) {
      account.lastCheckedAt = patch.lastSyncedAt;
    }
    account.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return account;
  }

  setAccountDisabled(accountId: string, userId: string, disabled: boolean): LinkedAccountRecord {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) {
      throw new Error('Linked storage account not found.');
    }
    if (account.status === 'awaiting_credentials' || !account.encryptedCreds) {
      throw new Error('Connect this storage slot before pausing or enabling it.');
    }
    account.disabled = disabled;
    if (disabled) {
      account.status = 'disabled';
      account.statusMessage = 'Paused by user';
    } else {
      account.status = 'active';
      account.statusMessage = null;
      this.recomputeStatus(account);
    }
    account.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return account;
  }

  reorderAccountPriority(
    accountId: string,
    userId: string,
    direction: 'up' | 'down',
  ): LinkedAccountRecord[] {
    const all = this.listAccountsForUser(userId);
    const target = all.find((a) => a.id === accountId);
    if (!target) {
      throw new Error('Linked storage account not found.');
    }
    if (target.provider === 'starter' || target.provider === 'skyvault_paid') {
      throw new Error('Managed storage overflow priority is fixed automatically.');
    }

    const external = all.filter((a) => a.provider !== 'starter' && a.provider !== 'skyvault_paid');
    const idx = external.findIndex((a) => a.id === accountId);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx !== -1 && targetIdx >= 0 && targetIdx < external.length) {
      const [item] = external.splice(idx, 1);
      external.splice(targetIdx, 0, item);
    }
    const now = new Date().toISOString();
    external.forEach((acc, i) => {
      acc.priority = i + 1;
      acc.updatedAt = now;
    });
    this.saveToDisk();
    return this.listAccountsForUser(userId);
  }

  reserveSpace(accountId: string, userId: string, bytes: number): boolean {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) return false;
    if (
      account.disabled ||
      !account.encryptedCreds ||
      account.status === 'awaiting_credentials' ||
      account.status === 'error' ||
      account.status === 'disabled' ||
      account.status === 'offline'
    ) {
      return false;
    }
    const needed = Math.max(0, Math.round(bytes));
    const available = account.quotaBytes - account.usedBytes - account.reservedBytes;
    if (available < needed) {
      return false;
    }
    account.reservedBytes += needed;
    account.updatedAt = new Date().toISOString();
    return true;
  }

  releaseReservation(accountId: string, userId: string, bytes: number): void {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) return;
    account.reservedBytes = Math.max(0, account.reservedBytes - Math.max(0, Math.round(bytes)));
    account.updatedAt = new Date().toISOString();
  }

  commitReservedUpload(
    accountId: string,
    userId: string,
    reservedBytes: number,
    actualBytes: number,
  ): void {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) return;
    account.reservedBytes = Math.max(
      0,
      account.reservedBytes - Math.max(0, Math.round(reservedBytes)),
    );
    account.usedBytes = Math.max(0, account.usedBytes + Math.max(0, Math.round(actualBytes)));
    this.recomputeStatus(account);
    account.updatedAt = new Date().toISOString();
    this.saveToDisk();
  }

  adjustUsedBytes(accountId: string, userId: string, deltaBytes: number): void {
    const account = this.getAccountForUser(accountId, userId);
    if (!account) return;
    account.usedBytes = Math.max(0, account.usedBytes + Math.round(deltaBytes));
    this.recomputeStatus(account);
    account.updatedAt = new Date().toISOString();
    this.saveToDisk();
  }

  removeLinkedAccount(
    accountId: string,
    userId: string,
  ): { deletedAccountId: string; resetToSlot: boolean; affectedFilesCount: number } {
    const idx = this.linkedAccounts.findIndex((a) => a.id === accountId && a.userId === userId);
    if (idx === -1) {
      throw new Error('Linked storage account not found.');
    }
    const target = this.linkedAccounts[idx];
    if (target.provider === 'starter' || target.provider === 'skyvault_paid') {
      throw new Error('Managed Sky Vault storage buckets cannot be disconnected here.');
    }

    const now = new Date().toISOString();
    const isDefaultSlot = Boolean(target.isDefaultSlot);

    if (isDefaultSlot) {
      const slotSpec = DEFAULT_POOLED_SLOTS.find((s) => s.provider === target.provider);
      target.label = slotSpec?.label ?? target.label;
      target.encryptedCreds = null;
      target.credentialHints = {};
      target.quotaBytes = 0;
      target.usedBytes = 0;
      target.reservedBytes = 0;
      target.disabled = false;
      target.status = 'awaiting_credentials';
      target.statusMessage = 'Disconnected by user · Click Connect to reactivate this storage slot.';
      target.lastSyncedAt = null;
      target.lastCheckedAt = now;
      target.updatedAt = now;
    } else {
      this.linkedAccounts.splice(idx, 1);
    }

    let affectedFilesCount = 0;
    for (const file of this.files) {
      if (file.userId !== userId) continue;
      if (file.isChunked && Array.isArray(file.chunks)) {
        if (file.chunks.some((c) => c.accountId === accountId)) {
          file.status = 'unavailable';
          file.updatedAt = now;
          affectedFilesCount += 1;
        }
        continue;
      }
      if (file.accountId === accountId) {
        if (file.replicaAccountId && file.replicaKey) {
          file.accountId = file.replicaAccountId;
          file.remoteKey = file.replicaKey;
          file.replicaAccountId = null;
          file.replicaKey = null;
          file.updatedAt = now;
        } else {
          file.status = 'unavailable';
          file.updatedAt = now;
          affectedFilesCount += 1;
        }
      } else if (file.replicaAccountId === accountId) {
        file.replicaAccountId = null;
        file.replicaKey = null;
        file.updatedAt = now;
      }
    }

    this.saveToDisk();
    return { deletedAccountId: accountId, resetToSlot: isDefaultSlot, affectedFilesCount };
  }

  insertPooledFile(input: {
    userId: string;
    name: string;
    size: number;
    mimeType: string;
    drawerSlug?: DrawerSlug;
    remotePath?: string;
    accountId: string;
    remoteKey: string;
    replicaAccountId?: string | null;
    replicaKey?: string | null;
    isChunked?: boolean;
    chunks?: PooledFileChunkRef[];
    checksumSha256?: string | null;
  }): PooledFileRecord {
    const now = new Date().toISOString();
    const drawerSlug = input.drawerSlug ?? 'other';
    const record: PooledFileRecord = {
      id: `pfile-${crypto.randomBytes(8).toString('hex')}`,
      userId: input.userId,
      name: input.name,
      size: Math.max(0, Math.round(input.size)),
      mimeType: input.mimeType || 'application/octet-stream',
      drawerSlug,
      remotePath: input.remotePath || `/${drawerSlug}/${input.name}`,
      accountId: input.accountId,
      remoteKey: input.remoteKey,
      replicaAccountId: input.replicaAccountId ?? null,
      replicaKey: input.replicaKey ?? null,
      isChunked: Boolean(input.isChunked),
      chunks: input.chunks,
      status: 'active',
      checksumSha256: input.checksumSha256 ?? null,
      createdAt: now,
      updatedAt: now,
    };
    this.files.unshift(record);
    this.saveToDisk();
    return record;
  }

  renamePooledFile(fileId: string, userId: string, newName: string): PooledFileRecord {
    const file = this.getFileForUser(fileId, userId);
    if (!file) {
      throw new Error('File not found.');
    }
    const clean = newName.trim();
    if (!clean) {
      throw new Error('File name cannot be empty.');
    }
    const dirPart = (file.remotePath || `/${file.drawerSlug}/${file.name}`)
      .split('/')
      .slice(0, -1)
      .join('/');
    file.name = clean;
    file.remotePath = `${dirPart || `/${file.drawerSlug}`}/${clean}`;
    file.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return file;
  }

  updatePooledFileLocation(
    fileId: string,
    userId: string,
    patch: {
      drawerSlug?: DrawerSlug;
      remotePath?: string;
      accountId?: string;
      remoteKey?: string;
    },
  ): PooledFileRecord {
    const file = this.getFileForUser(fileId, userId);
    if (!file) {
      throw new Error('File not found.');
    }
    if (patch.drawerSlug) {
      file.drawerSlug = patch.drawerSlug;
    }
    if (patch.accountId) {
      file.accountId = patch.accountId;
    }
    if (patch.remoteKey) {
      file.remoteKey = patch.remoteKey;
    }
    if (patch.remotePath) {
      const normalized = patch.remotePath.startsWith('/') ? patch.remotePath : `/${patch.remotePath}`;
      file.remotePath = normalized.endsWith(`/${file.name}`)
        ? normalized
        : `${normalized.replace(/\/+$/, '')}/${file.name}`;
    } else if (patch.drawerSlug) {
      file.remotePath = `/${patch.drawerSlug}/${file.name}`;
    }
    file.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return file;
  }

  reassignPooledFilePrimary(
    fileId: string,
    userId: string,
    newAccountId: string,
    newRemoteKey: string,
  ): PooledFileRecord | null {
    const file = this.getFileForUser(fileId, userId);
    if (!file) return null;
    file.accountId = newAccountId;
    file.remoteKey = newRemoteKey;
    file.status = 'active';
    file.updatedAt = new Date().toISOString();
    this.saveToDisk();
    return file;
  }

  listFilesForUser(userId: string): PooledFileView[] {
    const accountsById = new Map(this.listAccountsForUser(userId).map((a) => [a.id, a]));
    return this.files
      .filter((f) => f.userId === userId)
      .map((f) => {
        const primary = accountsById.get(f.accountId);
        const replica = f.replicaAccountId ? accountsById.get(f.replicaAccountId) : undefined;
        return {
          id: f.id,
          name: f.name,
          size: f.size,
          mimeType: f.mimeType,
          drawerSlug: f.drawerSlug || 'other',
          remotePath: f.remotePath || `/${f.drawerSlug || 'other'}/${f.name}`,
          accountId: f.accountId,
          accountLabel: f.isChunked
            ? `Split across ${f.chunks?.length ?? 0} storage accounts`
            : primary?.label ?? 'Removed account',
          provider: (primary?.provider as PooledProviderId) ?? 'google_drive',
          preset: null,
          isSimulated: primary ? primary.isSimulated !== false : true,
          hasReplica: Boolean(f.replicaAccountId && f.replicaKey),
          replicaAccountLabel: replica?.label ?? null,
          isChunked: Boolean(f.isChunked),
          chunkCount: f.chunks?.length ?? (f.isChunked ? 0 : 1),
          status: f.status,
          checksumSha256: f.checksumSha256,
          createdAt: f.createdAt,
          updatedAt: f.updatedAt,
        };
      });
  }

  listAllFiles(): PooledFileRecord[] {
    return [...this.files];
  }

  listFilesOnAccount(accountId: string, userId: string): PooledFileRecord[] {
    return this.files.filter(
      (f) =>
        f.userId === userId &&
        (f.accountId === accountId || Boolean(f.chunks?.some((c) => c.accountId === accountId))),
    );
  }

  getFileForUser(fileId: string, userId: string): PooledFileRecord | null {
    return this.files.find((f) => f.id === fileId && f.userId === userId) ?? null;
  }

  deleteFileRecord(fileId: string, userId: string): PooledFileRecord | null {
    const idx = this.files.findIndex((f) => f.id === fileId && f.userId === userId);
    if (idx === -1) return null;
    const [removed] = this.files.splice(idx, 1);
    this.saveToDisk();
    return removed;
  }

  removeManagedStarterBucketIfEmpty(userId: string): void {
    const idx = this.linkedAccounts.findIndex(
      (a) => a.userId === userId && a.provider === 'starter',
    );
    if (idx === -1) return;
    const acc = this.linkedAccounts[idx];
    const hasFiles = this.listFilesOnAccount(acc.id, userId).length > 0;
    if (hasFiles) {
      acc.disabled = true;
      acc.status = 'disabled';
      acc.statusMessage = 'Starter pool paused by administrator.';
      acc.updatedAt = new Date().toISOString();
    } else {
      this.linkedAccounts.splice(idx, 1);
    }
    this.saveToDisk();
  }

  getSummaryForUser(
    userId: string,
    overrides?: { starterQuotaOverride?: number; maxFreePerProvider?: number; starterEnabled?: boolean },
  ): PooledStorageSummary {
    const accounts = this.listAccountsForUser(userId);
    const eligibleAccounts = accounts.filter(
      (a) => !a.disabled && (a.status === 'active' || a.status === 'full'),
    );
    const connectedExternalAccounts = accounts.filter(
      (a) =>
        a.provider !== 'starter' &&
        a.provider !== 'skyvault_paid' &&
        a.status !== 'awaiting_credentials',
    );
    const totalQuotaBytes = eligibleAccounts.reduce((s, a) => s + a.quotaBytes, 0);
    const totalUsedBytes = eligibleAccounts.reduce((s, a) => s + a.usedBytes, 0);
    const totalReservedBytes = eligibleAccounts.reduce((s, a) => s + a.reservedBytes, 0);
    const totalFreeBytes = Math.max(0, totalQuotaBytes - totalUsedBytes - totalReservedBytes);
    const userFiles = this.files.filter((f) => f.userId === userId);
    const settings = this.getUserSettings(userId);

    return {
      totalQuotaBytes,
      totalUsedBytes,
      totalReservedBytes,
      totalFreeBytes,
      accountCount: connectedExternalAccounts.length,
      activeAccountCount: eligibleAccounts.filter(
        (a) => a.status === 'active' && a.quotaBytes > a.usedBytes + a.reservedBytes,
      ).length,
      fileCount: userFiles.length,
      maxFreeAccountsPerProvider: overrides?.maxFreePerProvider ?? getMaxFreeAccountsPerProvider(),
      encryptionConfigured: isEncryptionKeyEnvConfigured(),
      skyvaultS3Configured: isSkyVaultS3Configured(),
      starterStorageEnabled: overrides?.starterEnabled ?? isStarterStorageEnabled(),
      starterS3Configured: isStarterS3Configured(),
      starterQuotaBytes: overrides?.starterQuotaOverride ?? getDefaultStarterQuotaBytes(),
      simulationMode: true,
      settings,
    };
  }

  /* ========================================================================
     CHUNKED / RESUMABLE UPLOAD SESSIONS
     ======================================================================== */
  async createUploadSession(input: {
    userId: string;
    fileName: string;
    mimeType: string;
    drawerSlug: DrawerSlug;
    targetAccountId?: string | null;
    remotePath?: string;
    totalSize: number;
    chunkSize: number;
  }): Promise<PooledUploadSession> {
    await this.pruneExpiredUploadSessions();
    const uploadId = `pupl-${crypto.randomBytes(10).toString('hex')}`;
    const storagePrefix = isPersistentObjectStorageEnabled()
      ? `uploads/${input.userId.replace(/[^a-zA-Z0-9_-]/g, '_')}/${uploadId}`
      : undefined;
    const tempDir = storagePrefix ? '' : path.join(os.tmpdir(), 'skyvault-uploads', uploadId);
    if (tempDir) fs.mkdirSync(tempDir, { recursive: true, mode: 0o700 });
    const now = Date.now();
    const session: PooledUploadSession = {
      uploadId,
      userId: input.userId,
      fileName: input.fileName,
      mimeType: input.mimeType || 'application/octet-stream',
      drawerSlug: input.drawerSlug,
      targetAccountId: input.targetAccountId ?? null,
      remotePath: input.remotePath,
      totalSize: Math.max(0, Math.round(input.totalSize)),
      chunkSize: Math.max(1024 * 1024, Math.round(input.chunkSize)),
      status: 'uploading',
      partsReceived: [],
      partChecksums: {},
      tempDir,
      storagePrefix,
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 1000 * 60 * 60 * 6).toISOString(),
    };
    this.uploadSessions.set(uploadId, session);
    this.saveToDisk();
    return session;
  }

  async getUploadSession(uploadId: string, userId: string): Promise<PooledUploadSession | null> {
    const session = this.uploadSessions.get(uploadId);
    if (!session || session.userId !== userId) return null;
    if (Date.now() > Date.parse(session.expiresAt)) {
      await this.deleteUploadSession(uploadId, userId);
      return null;
    }
    return session;
  }

  async recordUploadPart(
    uploadId: string,
    userId: string,
    partIndex: number,
    checksum: string,
  ): Promise<PooledUploadSession> {
    const session = await this.getUploadSession(uploadId, userId);
    if (!session) {
      throw new Error('Upload session not found or expired.');
    }
    if (!session.partsReceived.includes(partIndex)) {
      session.partsReceived.push(partIndex);
      session.partsReceived.sort((a, b) => a - b);
    }
    session.partChecksums[partIndex] = checksum;
    this.saveToDisk();
    return session;
  }

  async deleteUploadSession(uploadId: string, userId?: string): Promise<void> {
    const session = this.uploadSessions.get(uploadId);
    if (!session) return;
    if (userId && session.userId !== userId) return;
    if (session.storagePrefix) {
      const objects = await listPersistentObjects(session.storagePrefix);
      await deletePersistentObjects(objects.map((object) => object.key));
    }
    this.uploadSessions.delete(uploadId);
    if (session.tempDir) {
      fs.rmSync(session.tempDir, { recursive: true, force: true });
    }
    this.saveToDisk();
  }

  async pruneExpiredUploadSessions(): Promise<void> {
    const now = Date.now();
    for (const [id, session] of this.uploadSessions.entries()) {
      if (now > Date.parse(session.expiresAt)) {
        await this.deleteUploadSession(id);
      }
    }
  }

  async deleteAllUserData(userId: string): Promise<void> {
    this.linkedAccounts = this.linkedAccounts.filter((a) => a.userId !== userId);
    this.files = this.files.filter((f) => f.userId !== userId);
    this.userSettings.delete(userId);
    for (const [id, session] of this.uploadSessions.entries()) {
      if (session.userId === userId) {
        await this.deleteUploadSession(id);
      }
    }
    this.saveToDisk();
  }
}

export const pooledStore = new PooledStorageStore();
