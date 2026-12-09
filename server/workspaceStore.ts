import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type {
  ActiveCloudProvider,
  AdminOverviewPayload,
  AdminUserSummary,
  AuditLogRecord,
  BackupExclusionRecord,
  BackupRunRecord,
  CloudAccountRecord,
  CloudProvider,
  DrawerRecord,
  DrawerSlug,
  EntitlementSummary,
  FileLocationProvider,
  IntegrationStatusItem,
  NativeStorageState,
  NativeVaultFileRecord,
  NativeVaultFolderRecord,
  PaymentGateway,
  PendingSviAction,
  PlanId,
  PlanRecord,
  ProfileRecord,
  RecoveryJobRecord,
  SimulatedProviderHealth,
  SimulatedProviderPolicy,
  SubscriptionRecord,
  SystemSettingsConfig,
  ThemePreference,
  VaultFileRecord,
  WorkspacePayload,
} from '../src/types/skyvault.ts';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };
import { isEmailDeliveryConfigured, sendPasswordResetEmail } from './mail.ts';
import {
  deleteNativeFileBytes,
  readNativeFileBytes,
  writeNativeFileBytes,
} from './nativeStorage.ts';
import { getGatewayAvailability, getPaystackKeyMode } from './payments.ts';
import { ensureStarterAccountIfEnabled } from './pooled/overflowEngine.ts';
import { pooledStore } from './pooled/pooledStore.ts';
import {
  getDefaultStarterQuotaBytes,
  getMaxFreeAccountsPerProvider,
  isSkyVaultS3Configured,
  isStarterS3Configured,
  isStarterStorageEnabled,
  type SimulatedProviderSlug,
} from './pooled/types.ts';
import { getProviderAdapter } from './providers/adapters.ts';
import { getProviderDefinition, listProviderDefinitions } from './providers/registry.ts';
import { tokenVault, type StoredProviderCredentials } from './security/tokenVault.ts';
import { isSupabaseStatePersistenceEnabled, persistSupabaseState } from './supabaseState.ts';
import { isPublicDemoMode } from './deploymentMode.ts';

const ACTIVE_CLOUD_PROVIDERS = new Set<string>([
  'google_drive',
  'dropbox',
  'onedrive',
  'box',
]);

const ACTIVE_FILE_PROVIDERS = new Set<string>([
  'google_drive',
  'dropbox',
  'onedrive',
  'box',
  'sky_vault',
  'skyvault_paid',
  'starter',
]);

function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

const DEFAULT_PROVIDER_POLICIES: SimulatedProviderPolicy[] = [
  {
    provider_id: 'google_drive',
    display_name: 'Google Drive',
    enabled: true,
    default_quota_bytes: 15 * 1024 * 1024 * 1024,
    simulated_state: 'active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    provider_id: 'dropbox',
    display_name: 'Dropbox',
    enabled: true,
    default_quota_bytes: 2 * 1024 * 1024 * 1024,
    simulated_state: 'active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    provider_id: 'onedrive',
    display_name: 'Microsoft OneDrive',
    enabled: true,
    default_quota_bytes: 5 * 1024 * 1024 * 1024,
    simulated_state: 'active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  {
    provider_id: 'box',
    display_name: 'Box',
    enabled: true,
    default_quota_bytes: 10 * 1024 * 1024 * 1024,
    simulated_state: 'active',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
];

const DEFAULT_SYSTEM_SETTINGS: SystemSettingsConfig = {
  simulation_mode: true,
  simulation_banner_text:
    'Cloud Pool Active · Google Drive, Dropbox, OneDrive & Box operate on Sky Vault Firebase-backed storage.',
  maintenance_mode: false,
  starter_storage_enabled: isStarterStorageEnabled(),
  starter_default_quota_bytes: getDefaultStarterQuotaBytes(),
  max_free_accounts_per_provider: getMaxFreeAccountsPerProvider(),
  default_replication_enabled: false,
  default_overflow_enabled: false,
  updated_at: '2026-12-01T00:00:00.000Z',
};

const DEFAULT_PLANS: PlanRecord[] = [
  {
    id: 'free',
    tier_code: 'stone',
    name: 'Free',
    audience_label: 'Connect up to 5 cloud storage accounts across Google Drive, Dropbox, OneDrive & Box',
    logo_path: '/brand/logo-stone.png',
    logo_alt: 'Sky Vault Stone Shield Logo — Free Tier',
    vault_quota_bytes: 0,
    max_cloud_accounts: 5,
    price_ngn_monthly: 0,
    price_ngn_annual: 0,
    billing_intervals: ['monthly', 'annual'],
    grace_period_days: 0,
    retention_days: 0,
    duplicate_copy_protection: false,
    lossless_dedup_tools: false,
    version_history_days: 0,
    enhanced_recovery: false,
    sort_order: 1,
  },
  {
    id: 'premium',
    tier_code: 'gold',
    name: 'Premium',
    audience_label: '15 cloud drive accounts + 100 GB My Sky Vault Storage',
    logo_path: '/brand/logo-gold.png',
    logo_alt: 'Sky Vault Gold Shield Logo — Premium Tier',
    vault_quota_bytes: 100 * 1024 * 1024 * 1024,
    max_cloud_accounts: 15,
    price_ngn_monthly: 4500,
    price_ngn_annual: 45000,
    billing_intervals: ['monthly', 'annual'],
    grace_period_days: 14,
    retention_days: 30,
    duplicate_copy_protection: true,
    lossless_dedup_tools: true,
    version_history_days: 30,
    enhanced_recovery: true,
    sort_order: 2,
  },
  {
    id: 'premium_plus',
    tier_code: 'diamond',
    name: 'Premium Plus',
    audience_label: '30 cloud drive accounts + 500 GB My Sky Vault Storage & extended recovery',
    logo_path: '/brand/logo-diamond.png',
    logo_alt: 'Sky Vault Diamond Shield Logo — Premium Plus Tier',
    vault_quota_bytes: 500 * 1024 * 1024 * 1024,
    max_cloud_accounts: 30,
    price_ngn_monthly: 12500,
    price_ngn_annual: 125000,
    billing_intervals: ['monthly', 'annual'],
    grace_period_days: 30,
    retention_days: 90,
    duplicate_copy_protection: true,
    lossless_dedup_tools: true,
    version_history_days: 180,
    enhanced_recovery: true,
    sort_order: 3,
  },
];

const DRAWERS: DrawerRecord[] = [
  { slug: 'photos', label: 'Photos', sort_order: 1 },
  { slug: 'videos', label: 'Videos', sort_order: 2 },
  { slug: 'music', label: 'Music', sort_order: 3 },
  { slug: 'documents', label: 'Documents', sort_order: 4 },
  { slug: 'other', label: 'Other', sort_order: 5 },
];

interface StoredAccountRecord {
  profile: ProfileRecord;
  salt: string;
  passwordHash: string;
  created_at?: string;
  last_active_at?: string;
}

interface PendingCheckoutRecord {
  reference: string;
  user_id: string;
  email: string;
  plan_id: PlanId;
  gateway: Exclude<PaymentGateway, 'free'>;
  billing_cycle: 'monthly' | 'annual';
  amount_ngn: number;
  status: 'pending' | 'completed' | 'failed' | 'abandoned';
  failure_reason?: string;
  created_at: string;
  completed_at?: string;
}

const WORKSPACE_STATE_FILE = path.resolve(process.cwd(), '.skyvault-data', 'workspace-state.json');
const PUBLIC_DEMO_EMAIL = 'adaeze.okonkwo@example.com';
const PUBLIC_DEMO_SESSION_TOKEN = 'skyvault-public-read-only-demo';

function hashPassword(password: string, salt?: string): { salt: string; passwordHash: string } {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, passwordHash: derived };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

interface AdminCredentialRecord {
  identifier: string; // email or username (lowercase)
  recovery_email: string;
  salt: string;
  passwordHash: string;
  claimed_at: string;
}

interface PasswordResetRecord {
  tokenHash: string;
  expiresAt: number;
  attempts: number;
  requestedAt: number;
  requestCount: number;
}

class WorkspaceStore {
  private plans: PlanRecord[];
  private baseProfile: ProfileRecord;
  private readonly requestProfile = new AsyncLocalStorage<ProfileRecord>();
  private accountsByEmail: Map<string, StoredAccountRecord>;
  private sessions: Map<string, string>;
  private adminCredential: AdminCredentialRecord | null;
  private adminSessions: Map<string, number>;
  private userPasswordResets: Map<string, PasswordResetRecord>;
  private adminPasswordReset: PasswordResetRecord | null;
  private subscriptions: Array<SubscriptionRecord & { user_id?: string; user_email?: string }>;
  private pendingCheckouts: Map<string, PendingCheckoutRecord>;
  private processedWebhookKeys: Set<string>;
  private subscriptionLifecycleByUser: Map<string, EntitlementSummary['subscription_status']>;
  private gracePeriodByUser: Map<string, string | null>;
  private cloudAccounts: CloudAccountRecord[];
  private nativeFolders: NativeVaultFolderRecord[];
  private nativeFiles: Array<NativeVaultFileRecord & { storage_key: string }>;
  private files: VaultFileRecord[];
  private backupRuns: BackupRunRecord[];
  private backupExclusions: BackupExclusionRecord[];
  private recoveryJobs: RecoveryJobRecord[];
  private auditLog: AuditLogRecord[];
  private pendingSviActions: Map<string, PendingSviAction>;
  private providerPolicies: SimulatedProviderPolicy[];
  private systemSettings: SystemSettingsConfig;

  private get profile(): ProfileRecord {
    return this.requestProfile.getStore() ?? this.baseProfile;
  }

  private get subscriptionLifecycleState(): EntitlementSummary['subscription_status'] {
    return this.subscriptionLifecycleByUser.get(this.profile.user_id) ?? 'free';
  }

  private set subscriptionLifecycleState(status: EntitlementSummary['subscription_status']) {
    this.subscriptionLifecycleByUser.set(this.profile.user_id, status);
  }

  private get gracePeriodEndsAt(): string | null {
    return this.gracePeriodByUser.get(this.profile.user_id) ?? null;
  }

  private set gracePeriodEndsAt(value: string | null) {
    this.gracePeriodByUser.set(this.profile.user_id, value);
  }

  private getSubscriptionLifecycleState(userId: string): EntitlementSummary['subscription_status'] {
    return this.subscriptionLifecycleByUser.get(userId) ?? 'free';
  }

  private getGracePeriodEnd(userId: string): string | null {
    return this.gracePeriodByUser.get(userId) ?? null;
  }

  private set profile(profile: ProfileRecord) {
    const requestProfile = this.requestProfile.getStore();
    if (requestProfile) {
      Object.assign(requestProfile, profile);
    } else {
      this.baseProfile = profile;
    }
  }

  runWithRequestProfile<T>(profile: ProfileRecord, callback: () => T): T {
    return this.requestProfile.run({ ...profile }, callback);
  }

  constructor() {
    this.plans = DEFAULT_PLANS.map((p) => ({ ...p, billing_intervals: [...p.billing_intervals] }));
    this.providerPolicies = DEFAULT_PROVIDER_POLICIES.map((p) => ({ ...p }));
    this.systemSettings = { ...DEFAULT_SYSTEM_SETTINGS };

    this.baseProfile = {
      user_id: 'demo-user-001',
      email: 'adaeze.okonkwo@example.com',
      full_name: 'Adaeze Okonkwo',
      role: 'user',
      plan_id: 'free',
      theme_preference: 'system',
      vault_used_bytes: 0,
      account_status: 'active',
      quota_override_bytes: null,
    };

    const demoCreds = hashPassword('skyvault-demo');
    const nowIso = new Date().toISOString();
    this.accountsByEmail = new Map([
      [
        this.profile.email.toLowerCase(),
        {
          profile: { ...this.profile },
          salt: demoCreds.salt,
          passwordHash: demoCreds.passwordHash,
          created_at: nowIso,
          last_active_at: nowIso,
        },
      ],
    ]);
    this.sessions = new Map();
    this.adminCredential = null;
    this.adminSessions = new Map();
    this.userPasswordResets = new Map();
    this.adminPasswordReset = null;
    this.pendingCheckouts = new Map();
    this.processedWebhookKeys = new Set();
    this.subscriptionLifecycleByUser = new Map();
    this.gracePeriodByUser = new Map();
    this.subscriptionLifecycleState = 'free';
    this.gracePeriodEndsAt = null;

    this.subscriptions = [
      {
        id: 'sub-initial-01',
        user_id: this.profile.user_id,
        user_email: this.profile.email,
        plan_id: 'free',
        gateway: 'free',
        gateway_reference: 'SV-FREE-INIT',
        amount_ngn: 0,
        billing_cycle: 'monthly',
        status: 'active',
        paid_at: '2026-11-01T08:00:00.000Z',
        expires_at: null,
        verification_note: 'Free tier entitlement (5 cloud accounts)',
      },
    ];

    this.cloudAccounts = [];

    this.nativeFolders = [
      {
        id: 'nf-root-docs',
        path: '/Vault Documents',
        name: 'Vault Documents',
        parent_path: '/',
        created_at: '2026-11-15T10:00:00.000Z',
      },
      {
        id: 'nf-root-masters',
        path: '/Lossless Masters',
        name: 'Lossless Masters',
        parent_path: '/',
        created_at: '2026-11-15T10:05:00.000Z',
      },
    ];
    this.nativeFiles = [];
    this.files = [];

    this.backupRuns = [
      {
        id: 'run-01',
        device_name: 'Pixel 9 Pro (Android Companion)',
        window_label: '08:00 PM Window',
        status: 'verified',
        files_processed: 48,
        bytes_transferred: 842_000_000,
        bytes_saved_dedup: 184_000_000,
        error_message: null,
        started_at: '2026-12-01T20:04:00.000Z',
        completed_at: '2026-12-01T20:11:30.000Z',
      },
      {
        id: 'run-02',
        device_name: 'Pixel 9 Pro (Android Companion)',
        window_label: '08:00 AM Window',
        status: 'waiting_wifi',
        files_processed: 1,
        bytes_transferred: 0,
        bytes_saved_dedup: 0,
        error_message: 'Paused by Android WorkManager: waiting for unmetered Wi-Fi',
        started_at: '2026-12-02T08:00:00.000Z',
        completed_at: null,
      },
    ];

    this.backupExclusions = [
      {
        id: 'excl-01',
        folder_path: '/Android/WhatsApp/Media/WhatsApp Animated Gifs',
        reason: 'Low-priority transient media',
        created_at: '2026-11-10T10:00:00.000Z',
      },
      {
        id: 'excl-02',
        folder_path: '/Downloads/Temp_Render_Cache',
        reason: 'Temporary scratch renders',
        created_at: '2026-11-14T15:30:00.000Z',
      },
    ];

    this.recoveryJobs = [
      {
        id: 'rec-01',
        target_type: 'integrity_check',
        target_provider: 'sky_vault',
        file_ids: [],
        file_count: 0,
        total_bytes: 0,
        checksum_verified: true,
        status: 'completed',
        created_at: '2026-12-01T21:00:00.000Z',
        completed_at: '2026-12-01T21:00:12.000Z',
      },
    ];

    this.auditLog = [
      {
        id: 'aud-01',
        actor: 'system',
        action: 'simulation_environment_initialized',
        resource_type: 'system_settings',
        resource_id: null,
        metadata: { providers: ['google_drive', 'dropbox', 'onedrive', 'box'] },
        created_at: '2026-12-01T20:11:30.000Z',
      },
    ];

    this.pendingSviActions = new Map();
    this.loadPersistedState();
    this.assignMissingOwners(this.profile.user_id);
  }

  private assignMissingOwners(userId: string): void {
    for (const record of [
      ...this.cloudAccounts,
      ...this.nativeFolders,
      ...this.nativeFiles,
      ...this.files,
      ...this.backupRuns,
      ...this.backupExclusions,
      ...this.recoveryJobs,
    ]) {
      record.owner_user_id ??= userId;
    }
  }

  private persistState(): void {
    if (process.env.NODE_ENV === 'test' || isPublicDemoMode()) return;
    const snapshot = this.getPersistedStateSnapshot();
    if (isSupabaseStatePersistenceEnabled()) {
      persistSupabaseState('workspace', snapshot);
      return;
    }

    try {
      fs.mkdirSync(path.dirname(WORKSPACE_STATE_FILE), { recursive: true });
      fs.writeFileSync(WORKSPACE_STATE_FILE, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
    } catch {
      // Ignore persistence write error in restricted fs
    }
  }

  getPersistedStateSnapshot(): Record<string, unknown> {
    return {
      plans: this.plans,
      profile: this.baseProfile,
      accountsByEmail: Array.from(this.accountsByEmail.entries()),
      sessions: Array.from(this.sessions.entries()),
      adminCredential: this.adminCredential,
      adminSessions: Array.from(this.adminSessions.entries()),
      userPasswordResets: Array.from(this.userPasswordResets.entries()),
      adminPasswordReset: this.adminPasswordReset,
      subscriptions: this.subscriptions,
      pendingCheckouts: Array.from(this.pendingCheckouts.entries()),
      processedWebhookKeys: Array.from(this.processedWebhookKeys),
      subscriptionLifecycleState: this.getSubscriptionLifecycleState(this.baseProfile.user_id),
      gracePeriodEndsAt: this.getGracePeriodEnd(this.baseProfile.user_id),
      subscriptionLifecycleByUser: Array.from(this.subscriptionLifecycleByUser.entries()),
      gracePeriodByUser: Array.from(this.gracePeriodByUser.entries()),
      providerPolicies: this.providerPolicies,
      systemSettings: this.systemSettings,
      cloudAccounts: this.cloudAccounts,
      nativeFolders: this.nativeFolders,
      nativeFiles: this.nativeFiles,
      files: this.files,
      backupRuns: this.backupRuns,
      backupExclusions: this.backupExclusions,
      recoveryJobs: this.recoveryJobs,
      auditLog: this.auditLog,
      pendingSviActions: Array.from(this.pendingSviActions.entries()),
    };
  }

  prepareFreshProductionState(): void {
    const guestProfile: ProfileRecord = {
      user_id: 'production-guest',
      email: 'guest@skyvault.local',
      full_name: 'Sky Vault User',
      role: 'user',
      plan_id: 'free',
      theme_preference: 'system',
      vault_used_bytes: 0,
      account_status: 'active',
      quota_override_bytes: null,
    };

    this.profile = guestProfile;
    this.accountsByEmail.clear();
    this.sessions.clear();
    this.adminCredential = null;
    this.adminSessions.clear();
    this.userPasswordResets.clear();
    this.adminPasswordReset = null;
    this.subscriptions = [];
    this.pendingCheckouts.clear();
    this.processedWebhookKeys.clear();
    this.subscriptionLifecycleByUser.clear();
    this.gracePeriodByUser.clear();
    this.subscriptionLifecycleState = 'free';
    this.gracePeriodEndsAt = null;
    this.cloudAccounts = [];
    this.nativeFolders = [];
    this.nativeFiles = [];
    this.files = [];
    this.backupRuns = [];
    this.backupExclusions = [];
    this.recoveryJobs = [];
    this.auditLog = [];
    this.pendingSviActions.clear();
  }

  private loadPersistedState(): void {
    if (process.env.NODE_ENV === 'test' || isPublicDemoMode()) return;
    try {
      if (!fs.existsSync(WORKSPACE_STATE_FILE)) return;
      this.restorePersistedState(JSON.parse(fs.readFileSync(WORKSPACE_STATE_FILE, 'utf8')));
    } catch {
      // Fall back cleanly to initial state if corrupt
    }
  }

  restorePersistedState(value: unknown): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid persisted workspace state.');
    }
    const raw = value as Record<string, unknown>;
    try {
      if (Array.isArray(raw.plans) && raw.plans.length > 0) this.plans = raw.plans as PlanRecord[];
      if (raw.profile && typeof raw.profile === 'object') {
        this.profile = { ...(raw.profile as ProfileRecord), role: 'user' };
      }
      if (Array.isArray(raw.accountsByEmail)) {
        this.accountsByEmail = new Map(
          (raw.accountsByEmail as Array<[string, StoredAccountRecord]>).map(([k, v]) => [
            k,
            { ...v, profile: { ...v.profile, role: 'user' } },
          ]),
        );
      }
      if (Array.isArray(raw.sessions)) {
        this.sessions = new Map(raw.sessions as Array<[string, string]>);
      }
      if (Array.isArray(raw.adminSessions)) {
        this.adminSessions = new Map(raw.adminSessions as Array<[string, number]>);
      }
      if (raw.adminCredential && typeof raw.adminCredential === 'object') {
        const cred = raw.adminCredential as Partial<AdminCredentialRecord>;
        if (cred.salt && cred.passwordHash && cred.identifier) {
          this.adminCredential = {
            identifier: cred.identifier,
            recovery_email: cred.recovery_email || '',
            salt: cred.salt,
            passwordHash: cred.passwordHash,
            claimed_at: cred.claimed_at || new Date().toISOString(),
          };
        }
      }
      if (Array.isArray(raw.userPasswordResets)) {
        this.userPasswordResets = new Map(
          raw.userPasswordResets as Array<[string, PasswordResetRecord]>,
        );
      }
      if (raw.adminPasswordReset && typeof raw.adminPasswordReset === 'object') {
        this.adminPasswordReset = raw.adminPasswordReset as PasswordResetRecord;
      }
      if (Array.isArray(raw.subscriptions)) this.subscriptions = raw.subscriptions as SubscriptionRecord[];
      if (Array.isArray(raw.pendingCheckouts)) {
        this.pendingCheckouts = new Map(
          raw.pendingCheckouts as Array<[string, PendingCheckoutRecord]>,
        );
      }
      if (Array.isArray(raw.processedWebhookKeys)) {
        this.processedWebhookKeys = new Set(raw.processedWebhookKeys as string[]);
      }
      if (Array.isArray(raw.subscriptionLifecycleByUser)) {
        this.subscriptionLifecycleByUser = new Map(
          raw.subscriptionLifecycleByUser as Array<
            [string, EntitlementSummary['subscription_status']]
          >,
        );
      } else if (typeof raw.subscriptionLifecycleState === 'string') {
        this.subscriptionLifecycleState = raw.subscriptionLifecycleState as EntitlementSummary['subscription_status'];
      }
      if (Array.isArray(raw.gracePeriodByUser)) {
        this.gracePeriodByUser = new Map(raw.gracePeriodByUser as Array<[string, string | null]>);
      } else if (raw.gracePeriodEndsAt === null || typeof raw.gracePeriodEndsAt === 'string') {
        this.gracePeriodEndsAt = raw.gracePeriodEndsAt;
      }
      if (Array.isArray(raw.providerPolicies) && raw.providerPolicies.length > 0) {
        const validIds = new Set(['google_drive', 'dropbox', 'onedrive', 'box']);
        const loaded = (raw.providerPolicies as SimulatedProviderPolicy[])
          .filter((p) => validIds.has(p.provider_id))
          .map((p) => ({
            ...p,
            display_name: p.display_name.replace(/\s*\(Simulated\)/gi, ''),
          }));
        if (loaded.length === 4) {
          this.providerPolicies = loaded;
        }
      }
      if (raw.systemSettings && typeof raw.systemSettings === 'object') {
        const loadedSettings = raw.systemSettings as Partial<SystemSettingsConfig>;
        const rawBanner = typeof loadedSettings.simulation_banner_text === 'string'
          ? loadedSettings.simulation_banner_text
          : '';
        this.systemSettings = {
          ...DEFAULT_SYSTEM_SETTINGS,
          ...loadedSettings,
          simulation_banner_text: /simulat/i.test(rawBanner)
            ? DEFAULT_SYSTEM_SETTINGS.simulation_banner_text
            : rawBanner || DEFAULT_SYSTEM_SETTINGS.simulation_banner_text,
          simulation_mode: true,
        };
      }
      if (Array.isArray(raw.cloudAccounts)) this.cloudAccounts = raw.cloudAccounts as CloudAccountRecord[];
      if (Array.isArray(raw.nativeFolders)) this.nativeFolders = raw.nativeFolders as NativeVaultFolderRecord[];
      if (Array.isArray(raw.nativeFiles)) {
        this.nativeFiles = raw.nativeFiles as Array<NativeVaultFileRecord & { storage_key: string }>;
      }
      if (Array.isArray(raw.files)) this.files = raw.files as VaultFileRecord[];
      if (Array.isArray(raw.backupRuns)) this.backupRuns = raw.backupRuns as BackupRunRecord[];
      if (Array.isArray(raw.backupExclusions)) {
        this.backupExclusions = raw.backupExclusions as BackupExclusionRecord[];
      }
      if (Array.isArray(raw.recoveryJobs)) this.recoveryJobs = raw.recoveryJobs as RecoveryJobRecord[];
      if (Array.isArray(raw.auditLog)) this.auditLog = raw.auditLog as AuditLogRecord[];
      if (Array.isArray(raw.pendingSviActions)) {
        this.pendingSviActions = new Map(raw.pendingSviActions as Array<[string, PendingSviAction]>);
        for (const action of this.pendingSviActions.values()) {
          action.owner_user_id ??= this.profile.user_id;
        }
      }

      const removedIds = new Set<string>();
      const beforeAccounts = this.cloudAccounts.length;
      this.cloudAccounts = this.cloudAccounts.filter((acc) => {
        if (!ACTIVE_CLOUD_PROVIDERS.has(acc.provider)) {
          removedIds.add(acc.id);
          tokenVault.deleteCredentials(acc.id);
          return false;
        }
        return true;
      });

      const beforeFiles = this.files.length;
      this.files = this.files.filter((file) => {
        if ((file.cloud_account_id && removedIds.has(file.cloud_account_id)) || !ACTIVE_FILE_PROVIDERS.has(file.provider)) {
          return false;
        }
        return true;
      });

      if (removedIds.size > 0 || this.cloudAccounts.length !== beforeAccounts || this.files.length !== beforeFiles) {
        this.persistState();
      }
      this.assignMissingOwners(this.profile.user_id);
    } catch {
      throw new Error('Failed to restore persisted workspace state.');
    }
  }

  ensureUserPooledProvisioned(userId: string): void {
    if (isPublicDemoMode()) return;

    const quotaOverrides: Partial<Record<SimulatedProviderSlug, number>> = {};
    for (const policy of this.providerPolicies) {
      quotaOverrides[policy.provider_id] = policy.default_quota_bytes;
    }
    const existingAccounts = pooledStore.listAccountsForUser(userId);
    const hasConnectedExternal = existingAccounts.some(
      (a) =>
        a.provider !== 'starter' &&
        a.provider !== 'skyvault_paid' &&
        a.status !== 'awaiting_credentials',
    );
    pooledStore.provisionDefaultSlotsForUser(userId, {
      autoConnectDefaults: !hasConnectedExternal,
      quotaOverrides,
    });
    if (this.systemSettings.starter_storage_enabled) {
      ensureStarterAccountIfEnabled(userId, this.systemSettings.starter_default_quota_bytes);
    } else {
      pooledStore.removeManagedStarterBucketIfEmpty(userId);
    }
  }

  private addAudit(
    actor: AuditLogRecord['actor'],
    action: string,
    resourceType: string,
    resourceId: string | null,
    metadata: Record<string, unknown> = {},
    userEmail?: string,
  ): void {
    this.auditLog.unshift({
      id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      actor,
      action,
      resource_type: resourceType,
      resource_id: resourceId,
      metadata,
      user_email: userEmail ?? (actor === 'user' || actor === 'svi' ? this.profile.email : undefined),
      created_at: new Date().toISOString(),
    });
    if (this.auditLog.length > 250) {
      this.auditLog.length = 250;
    }
    this.persistState();
  }

  recordExternalAudit(
    actor: AuditLogRecord['actor'],
    action: string,
    resourceType: string,
    resourceId: string | null,
    metadata: Record<string, unknown> = {},
    userEmail?: string,
  ): void {
    this.addAudit(actor, action, resourceType, resourceId, metadata, userEmail);
  }

  private findAccountByUserId(userId: string): StoredAccountRecord | null {
    for (const acc of this.accountsByEmail.values()) {
      if (acc.profile.user_id === userId) return acc;
    }
    return null;
  }

  getProfileById(userId?: string): ProfileRecord | null {
    if (!userId) return { ...this.profile };
    if (this.profile.user_id === userId) return { ...this.profile };
    const found = this.findAccountByUserId(userId);
    return found ? { ...found.profile, role: 'user' } : null;
  }

  getActivePlan(userId?: string): PlanRecord {
    const p = this.getProfileById(userId) ?? this.profile;
    return this.plans.find((pl) => pl.id === p.plan_id) ?? this.plans[0];
  }

  getConnectedAccountsCount(userId?: string): number {
    const uid = userId ?? this.profile.user_id;
    const directActive = this.cloudAccounts.filter(
      (a) =>
        a.owner_user_id === uid &&
        (a.status === 'connected' || a.status === 'warning' || a.status === 'expired'),
    ).length;
    const pooledExternalCount = pooledStore
      .listAccountsForUser(uid)
      .filter(
        (a) =>
          a.provider !== 'skyvault_paid' &&
          a.provider !== 'starter' &&
          a.status !== 'awaiting_credentials',
      ).length;
    return directActive + pooledExternalCount;
  }

  getEntitlements(userId?: string): EntitlementSummary {
    const targetProfile = this.getProfileById(userId) ?? this.profile;
    const lifecycleState = this.getSubscriptionLifecycleState(targetProfile.user_id);
    const gracePeriodEnd = this.getGracePeriodEnd(targetProfile.user_id);
    const plan = this.getActivePlan(targetProfile.user_id);
    const connectedCount = this.getConnectedAccountsCount(targetProfile.user_id);
    const maxAccounts = plan.max_cloud_accounts;
    const limitExceeded = connectedCount > maxAccounts;
    const excessCount = Math.max(0, connectedCount - maxAccounts);

    const nativeUsed = this.nativeFiles
      .filter((file) => file.owner_user_id === targetProfile.user_id)
      .reduce((s, f) => s + f.size_bytes, 0);
    if (targetProfile.user_id === this.profile.user_id) {
      this.profile.vault_used_bytes = nativeUsed;
    }

    const baseQuota =
      typeof targetProfile.quota_override_bytes === 'number'
        ? targetProfile.quota_override_bytes
        : plan.vault_quota_bytes;

    const effectiveVaultQuota =
      lifecycleState === 'expired' || lifecycleState === 'cancelled'
        ? 0
        : baseQuota;

    const overVaultQuota = nativeUsed > effectiveVaultQuota && nativeUsed > 0;
    const vaultRemaining = Math.max(0, effectiveVaultQuota - nativeUsed);
    const usagePercent =
      effectiveVaultQuota > 0
        ? Math.min(100, Math.round((nativeUsed / effectiveVaultQuota) * 100))
        : nativeUsed > 0
          ? 100
          : 0;

    const latestSub = this.subscriptions.find(
      (s) => s.user_id === targetProfile.user_id && s.plan_id === plan.id && s.status === 'active',
    );

    let status: EntitlementSummary['subscription_status'] = lifecycleState;
    if (plan.id === 'free' && status === 'active') {
      status = 'free';
    }

    const retentionSummary =
      plan.retention_days > 0
        ? `If your ${plan.name} plan expires, Sky Vault preserves your native files during a ${plan.grace_period_days}-day grace period and ${plan.retention_days}-day retention window for download or renewal—never silently deleting data.`
        : 'Free tier includes 0 GB My Sky Vault Storage. Upgrade to Premium or Premium Plus in sandbox NGN billing to unlock dedicated Sky Vault storage.';

    return {
      plan_id: plan.id,
      plan_name: plan.name,
      max_cloud_accounts: maxAccounts,
      connected_accounts_count: connectedCount,
      remaining_account_slots: Math.max(0, maxAccounts - connectedCount),
      limit_exceeded: limitExceeded,
      excess_account_count: excessCount,
      vault_quota_bytes: effectiveVaultQuota,
      vault_used_bytes: nativeUsed,
      vault_remaining_bytes: vaultRemaining,
      vault_usage_percent: usagePercent,
      has_native_vault_access:
        baseQuota > 0 && status !== 'expired' && status !== 'cancelled',
      subscription_status: status,
      over_vault_quota: overVaultQuota,
      renewal_date: latestSub?.expires_at ?? null,
      grace_period_ends_at: gracePeriodEnd,
      retention_policy_summary: retentionSummary,
    };
  }

  assertAccountLimitAllowsConnection(existingAccountId?: string, userId?: string): void {
    const uid = userId ?? this.profile.user_id;
    const ent = this.getEntitlements(uid);
    const existingDirect = existingAccountId
      ? this.cloudAccounts.find(
          (a) => a.id === existingAccountId && a.owner_user_id === uid,
        )
      : undefined;
    const existingPooled = existingAccountId
      ? pooledStore.getAccountForUser(existingAccountId, uid)
      : null;

    const alreadyCounted =
      (existingDirect &&
        (existingDirect.status === 'connected' ||
          existingDirect.status === 'warning' ||
          existingDirect.status === 'expired')) ||
      Boolean(
        existingPooled &&
          existingPooled.provider !== 'starter' &&
          existingPooled.provider !== 'skyvault_paid' &&
          existingPooled.status !== 'awaiting_credentials',
      );

    const projectedCount = alreadyCounted
      ? ent.connected_accounts_count
      : ent.connected_accounts_count + 1;
    if (projectedCount > ent.max_cloud_accounts) {
      const err = new Error(
        ent.plan_id === 'free'
          ? `You've reached your Free plan limit of ${ent.max_cloud_accounts} connected storage accounts. Upgrade to Premium to connect more cloud accounts and unlock Sky Vault Storage.`
          : `You've reached your ${ent.plan_name} limit of ${ent.max_cloud_accounts} connected storage accounts (${ent.connected_accounts_count} connected). Upgrade your plan or disconnect an unused account first.`,
      ) as Error & { statusCode?: number; code?: string };
      err.statusCode = 403;
      err.code = 'ACCOUNT_LIMIT_REACHED';
      throw err;
    }
  }

  getNativeStorageState(userId = this.profile.user_id): NativeStorageState {
    const ent = this.getEntitlements(userId);
    const userProfile = this.getProfileById(userId) ?? this.profile;
    return {
      total_quota_bytes: ent.vault_quota_bytes,
      used_bytes: ent.vault_used_bytes,
      remaining_bytes: ent.vault_remaining_bytes,
      usage_percent: ent.vault_usage_percent,
      over_quota: ent.over_vault_quota,
      subscription_status: ent.subscription_status,
      grace_period_ends_at: ent.grace_period_ends_at,
      folders: this.nativeFolders
        .filter((folder) => folder.owner_user_id === userId)
        .map(({ owner_user_id: _owner, ...folder }) => folder),
      files: this.nativeFiles
        .filter((file) => file.owner_user_id === userId)
        .map(({ storage_key: _sk, owner_user_id: _owner, ...pub }) => pub),
      recent_activity: this.auditLog
        .filter(
          (a) =>
            a.user_email?.toLowerCase() === userProfile.email.toLowerCase() &&
            (a.resource_type === 'native_storage' || a.resource_type === 'subscriptions'),
        )
        .slice(0, 12),
    };
  }

  getProviderPolicies(): SimulatedProviderPolicy[] {
    return this.providerPolicies.map((p) => ({ ...p }));
  }

  getProviderPolicy(providerId: ActiveCloudProvider): SimulatedProviderPolicy | undefined {
    return this.providerPolicies.find((p) => p.provider_id === providerId);
  }

  updateProviderPolicy(
    providerId: ActiveCloudProvider,
    patch: Partial<{
      enabled: boolean;
      default_quota_bytes: number;
      simulated_state: SimulatedProviderHealth;
    }>,
    adminToken?: string,
  ): SimulatedProviderPolicy {
    this.assertAdminAccess(adminToken);
    const idx = this.providerPolicies.findIndex((p) => p.provider_id === providerId);
    if (idx === -1) {
      throw new Error('Unknown storage provider.');
    }
    const current = this.providerPolicies[idx];
    const nextQuota =
      patch.default_quota_bytes !== undefined
        ? Math.max(1024 * 1024, Math.round(Number(patch.default_quota_bytes)))
        : current.default_quota_bytes;

    const updated: SimulatedProviderPolicy = {
      ...current,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      default_quota_bytes: nextQuota,
      simulated_state: patch.simulated_state ?? current.simulated_state,
      updated_at: new Date().toISOString(),
    };
    this.providerPolicies[idx] = updated;

    // Sync existing awaiting/default accounts if state or availability changed
    for (const acc of pooledStore.listAllAccounts()) {
      if (acc.provider === providerId && acc.status !== 'awaiting_credentials') {
        if (!updated.enabled) {
          pooledStore.updateAccountState(acc.id, acc.userId, {
            disabled: true,
            status: 'disabled',
            statusMessage: 'Disabled globally by Administrator.',
          });
        } else if (updated.simulated_state !== 'active') {
          pooledStore.updateAccountState(acc.id, acc.userId, {
            disabled: false,
            status: updated.simulated_state,
            statusMessage: `Connection state set by Administrator: ${updated.simulated_state}`,
          });
        } else if (acc.disabled && acc.statusMessage?.includes('Administrator')) {
          pooledStore.updateAccountState(acc.id, acc.userId, {
            disabled: false,
            status: 'active',
            statusMessage: null,
          });
        }
      }
    }

    this.addAudit('admin', 'admin_provider_policy_updated', 'provider_policies', providerId, {
      enabled: updated.enabled,
      default_quota_bytes: updated.default_quota_bytes,
      simulated_state: updated.simulated_state,
    });
    return updated;
  }

  getSystemSettings(): SystemSettingsConfig {
    return { ...this.systemSettings };
  }

  updateSystemSettings(
    patch: Partial<{
      simulation_banner_text: string;
      maintenance_mode: boolean;
      starter_storage_enabled: boolean;
      starter_default_quota_bytes: number;
      max_free_accounts_per_provider: number;
      default_replication_enabled: boolean;
      default_overflow_enabled: boolean;
    }>,
    adminToken?: string,
  ): SystemSettingsConfig {
    this.assertAdminAccess(adminToken);
    const nextStarterQuota =
      patch.starter_default_quota_bytes !== undefined
        ? Math.max(1024 * 1024, Math.min(100 * 1024 * 1024 * 1024, Math.round(Number(patch.starter_default_quota_bytes))))
        : this.systemSettings.starter_default_quota_bytes;
    const nextMaxFree =
      patch.max_free_accounts_per_provider !== undefined
        ? Math.max(1, Math.min(25, Math.round(Number(patch.max_free_accounts_per_provider))))
        : this.systemSettings.max_free_accounts_per_provider;

    this.systemSettings = {
      ...this.systemSettings,
      simulation_mode: true,
      simulation_banner_text:
        patch.simulation_banner_text !== undefined
          ? patch.simulation_banner_text.trim().slice(0, 280) || DEFAULT_SYSTEM_SETTINGS.simulation_banner_text
          : this.systemSettings.simulation_banner_text,
      maintenance_mode:
        patch.maintenance_mode !== undefined
          ? Boolean(patch.maintenance_mode)
          : this.systemSettings.maintenance_mode,
      starter_storage_enabled:
        patch.starter_storage_enabled !== undefined
          ? Boolean(patch.starter_storage_enabled)
          : this.systemSettings.starter_storage_enabled,
      starter_default_quota_bytes: nextStarterQuota,
      max_free_accounts_per_provider: nextMaxFree,
      default_replication_enabled:
        patch.default_replication_enabled !== undefined
          ? Boolean(patch.default_replication_enabled)
          : this.systemSettings.default_replication_enabled,
      default_overflow_enabled:
        patch.default_overflow_enabled !== undefined
          ? Boolean(patch.default_overflow_enabled)
          : this.systemSettings.default_overflow_enabled,
      updated_at: new Date().toISOString(),
    };

    for (const uid of pooledStore.listAllUserIdsWithAccounts()) {
      if (this.systemSettings.starter_storage_enabled) {
        ensureStarterAccountIfEnabled(uid, this.systemSettings.starter_default_quota_bytes);
      } else {
        pooledStore.removeManagedStarterBucketIfEmpty(uid);
      }
    }

    this.addAudit('admin', 'admin_system_settings_updated', 'system_settings', null, {
      starter_storage_enabled: this.systemSettings.starter_storage_enabled,
      starter_default_quota_bytes: this.systemSettings.starter_default_quota_bytes,
      max_free_accounts_per_provider: this.systemSettings.max_free_accounts_per_provider,
      maintenance_mode: this.systemSettings.maintenance_mode,
    });
    return this.getSystemSettings();
  }

  private getIntegrations(): IntegrationStatusItem[] {
    const geminiReady = Boolean(process.env.GEMINI_API_KEY?.trim());
    const paystackLive = Boolean(process.env.PAYSTACK_SECRET_KEY?.trim());
    const flwLive = Boolean(process.env.FLUTTERWAVE_SECRET_KEY?.trim());

    return [
      {
        key: 'svi_gemini',
        name: 'Sky Vault Intelligence (Gemini AI Server Route)',
        state: geminiReady ? 'IMPLEMENTED' : 'PENDING',
        detail: geminiReady
          ? 'Active via server-side @google/genai SDK with pooled storage discovery, file actions, & entitlement awareness.'
          : 'Configure GEMINI_API_KEY in server environment variables to enable live Gemini AI responses.',
      },
      {
        key: 'cloud_providers',
        name: 'Cloud Storage Pool (Google Drive, Dropbox, OneDrive, Box)',
        state: 'ACTIVE',
        detail:
          'All four cloud providers operate via Sky Vault storage engine with real upload, download, rename, move, delete, search, quota sync, and overflow routing.',
      },
      {
        key: 'firebase_infra',
        name: `Firebase Infrastructure (${firebaseConfig.projectId})`,
        state: 'IMPLEMENTED',
        detail: `Configured for Firebase Authentication, Firestore (${firebaseConfig.firestoreDatabaseId}), Cloud Storage bucket (${firebaseConfig.storageBucket}), and deployed security rules.`,
      },
      {
        key: 'native_storage',
        name: 'My Sky Vault Storage',
        state: 'IMPLEMENTED',
        detail: 'Lossless file vault with SHA-256 checksums, folder hierarchy, download streaming, & configurable plan quotas.',
      },
      {
        key: 'ngn_payments',
        name: `NGN Billing (${paystackLive || flwLive ? `Live · ${getPaystackKeyMode().toUpperCase()}` : 'Sandbox Mode'})`,
        state: paystackLive || flwLive ? 'IMPLEMENTED' : 'SANDBOX',
        detail: paystackLive || flwLive
          ? 'Live payment gateway checkout, backend verification, idempotency protection, and webhooks active.'
          : 'Operating in Sandbox Billing Mode so plans and billing upgrades complete cleanly without live gateway API keys.',
      },
      {
        key: 'android_backup_worker',
        name: 'Android Background Device Backup Monitor',
        state: 'ANDROID_APP',
        detail: 'Monitors scheduled ~08:00 AM / ~08:00 PM device backup runs, Wi-Fi state, & folder exclusions.',
      },
    ];
  }

  getStarterConfig(): {
    starter_storage_enabled: boolean;
    starter_s3_configured: boolean;
    starter_quota_bytes: number;
  } {
    return {
      starter_storage_enabled: !isPublicDemoMode() && this.systemSettings.starter_storage_enabled,
      starter_s3_configured: !isPublicDemoMode(),
      starter_quota_bytes: isPublicDemoMode() ? 0 : this.systemSettings.starter_default_quota_bytes,
    };
  }

  updateStarterConfig(quotaBytes: number, adminToken?: string): {
    starter_storage_enabled: boolean;
    starter_s3_configured: boolean;
    starter_quota_bytes: number;
  } {
    this.updateSystemSettings({ starter_default_quota_bytes: quotaBytes }, adminToken);
    return this.getStarterConfig();
  }

  getWorkspace(userId?: string): WorkspacePayload {
    const appUrl = process.env.APP_URL || 'http://localhost:3000';
    const targetProfile = this.getProfileById(userId) ?? this.profile;
    this.ensureUserPooledProvisioned(targetProfile.user_id);

    return {
      mode: 'simulation',
      public_demo_mode: isPublicDemoMode(),
      demo_notice: isPublicDemoMode()
        ? 'Public read-only demo. Changes are disabled and are not saved.'
        : this.systemSettings.simulation_banner_text,
      feature_flags: {
        simulation_mode: true,
        skyvault_s3_configured: !isPublicDemoMode() && isSkyVaultS3Configured(),
        starter_storage_enabled: !isPublicDemoMode() && this.systemSettings.starter_storage_enabled,
        starter_s3_configured: !isPublicDemoMode() && isStarterS3Configured(),
        starter_quota_bytes: isPublicDemoMode() ? 0 : this.systemSettings.starter_default_quota_bytes,
        gemini_configured: !isPublicDemoMode() && Boolean(process.env.GEMINI_API_KEY?.trim()),
      },
      profile: { ...targetProfile },
      entitlements: this.getEntitlements(targetProfile.user_id),
      providers: listProviderDefinitions(this.providerPolicies),
      plans: this.plans.map((p) => ({ ...p })),
      subscriptions: this.subscriptions
        .filter((subscription) => subscription.user_id === targetProfile.user_id)
        .map(({ user_id: _u, user_email: _e, ...s }) => ({ ...s })),
      gateway_availability: isPublicDemoMode()
        ? {
            paystack_configured: false,
            flutterwave_configured: false,
            simulation_mode: true,
            public_app_url: appUrl,
          }
        : getGatewayAvailability(appUrl),
      cloud_accounts: this.cloudAccounts
        .filter((account) => account.owner_user_id === targetProfile.user_id)
        .map(({ owner_user_id: _owner, ...account }) => account),
      native_storage: this.getNativeStorageState(targetProfile.user_id),
      drawers: DRAWERS,
      files: this.files
        .filter((file) => file.owner_user_id === targetProfile.user_id)
        .map(({ owner_user_id: _owner, ...file }) => file),
      backup_runs: this.backupRuns
        .filter((run) => run.owner_user_id === targetProfile.user_id)
        .map(({ owner_user_id: _owner, ...run }) => run),
      backup_exclusions: this.backupExclusions
        .filter((exclusion) => exclusion.owner_user_id === targetProfile.user_id)
        .map(({ owner_user_id: _owner, ...exclusion }) => exclusion),
      recovery_jobs: this.recoveryJobs
        .filter((job) => job.owner_user_id === targetProfile.user_id)
        .map(({ owner_user_id: _owner, ...job }) => job),
      audit_log: this.auditLog.filter(
        (entry) => entry.user_email?.toLowerCase() === targetProfile.email.toLowerCase(),
      ),
      integrations: isPublicDemoMode()
        ? this.getIntegrations().map((integration) => ({
            ...integration,
            state: 'SIMULATION' as const,
            detail: 'Disabled in the public read-only demo.',
          }))
        : this.getIntegrations(),
    };
  }

  getPlans(): PlanRecord[] {
    return this.plans;
  }

  getFiles(includeTrashed = false): VaultFileRecord[] {
    return this.files
      .filter(
        (file) =>
          file.owner_user_id === this.profile.user_id && (includeTrashed ? true : !file.is_trashed),
      )
      .map(({ owner_user_id: _owner, ...file }) => file);
  }

  getCloudAccounts(): CloudAccountRecord[] {
    return this.cloudAccounts
      .filter((account) => account.owner_user_id === this.profile.user_id)
      .map(({ owner_user_id: _owner, ...account }) => account);
  }

  getBackupState() {
    return {
      runs: this.backupRuns
        .filter((run) => run.owner_user_id === this.profile.user_id)
        .map(({ owner_user_id: _owner, ...run }) => run),
      exclusions: this.backupExclusions
        .filter((exclusion) => exclusion.owner_user_id === this.profile.user_id)
        .map(({ owner_user_id: _owner, ...exclusion }) => exclusion),
    };
  }

  getRecoveryJobs(): RecoveryJobRecord[] {
    return this.recoveryJobs
      .filter((job) => job.owner_user_id === this.profile.user_id)
      .map(({ owner_user_id: _owner, ...job }) => job);
  }

  private syncActiveAccountRecord(): void {
    const key = this.profile.email.toLowerCase();
    const existing = this.accountsByEmail.get(key);
    if (existing) {
      this.accountsByEmail.set(key, {
        ...existing,
        profile: { ...this.profile },
        last_active_at: new Date().toISOString(),
      });
    }
    this.persistState();
  }

  registerAccount(input: {
    full_name: string;
    email: string;
    password: string;
    theme_preference?: ThemePreference;
  }): { profile: ProfileRecord; session_token: string } {
    if (isPublicDemoMode()) {
      const err = new Error('Account registration is disabled in the public demo.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 403;
      throw err;
    }

    const cleanName = input.full_name.trim().replace(/\s+/g, ' ');
    if (cleanName.length < 2 || cleanName.length > 80) {
      throw new Error('Full name must be between 2 and 80 characters.');
    }
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 160) {
      throw new Error('Enter a valid email address.');
    }
    if (this.accountsByEmail.has(normalizedEmail)) {
      const err = new Error('An account with this email already exists. Please sign in.');
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    const password = input.password;
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128 ||
      !/[a-zA-Z]/.test(password) ||
      !/\d/.test(password)
    ) {
      throw new Error('Password must be 8–128 characters and include at least one letter and one number.');
    }

    const theme: ThemePreference =
      input.theme_preference && ['light', 'dark', 'system'].includes(input.theme_preference)
        ? input.theme_preference
        : 'system';

    const { salt, passwordHash } = hashPassword(password);
    const nowIso = new Date().toISOString();
    const newProfile: ProfileRecord = {
      user_id: `usr-${crypto.randomBytes(6).toString('hex')}`,
      email: normalizedEmail,
      full_name: cleanName,
      role: 'user',
      plan_id: 'free',
      theme_preference: theme,
      vault_used_bytes: 0,
      account_status: 'active',
      quota_override_bytes: null,
    };

    this.accountsByEmail.set(normalizedEmail, {
      profile: { ...newProfile },
      salt,
      passwordHash,
      created_at: nowIso,
      last_active_at: nowIso,
    });
    const sessionToken = crypto.randomBytes(32).toString('hex');
    this.sessions.set(sha256Hex(sessionToken), newProfile.email);
    this.ensureUserPooledProvisioned(newProfile.user_id);

    this.addAudit('user', 'account_created', 'profiles', newProfile.user_id, { plan_id: 'free' }, normalizedEmail);
    return { profile: { ...newProfile }, session_token: sessionToken };
  }

  loginAccount(input: {
    email: string;
    password: string;
  }): { profile: ProfileRecord; session_token: string } {
    const normalizedEmail = input.email.trim().toLowerCase();
    const record = this.accountsByEmail.get(normalizedEmail);
    if (isPublicDemoMode() && normalizedEmail !== PUBLIC_DEMO_EMAIL) {
      const err = new Error('Only the public demo account is available.') as Error & {
        statusCode?: number;
      };
      err.statusCode = 401;
      throw err;
    }
    if (!record || typeof input.password !== 'string') {
      const err = new Error('Invalid email or password.');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    if (!verifyPassword(input.password, record.salt, record.passwordHash)) {
      const err = new Error('Invalid email or password.');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    if (record.profile.account_status === 'suspended') {
      const err = new Error('This account has been suspended by an administrator.');
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }

    if (isPublicDemoMode()) {
      return {
        profile: { ...record.profile, role: 'user' },
        session_token: PUBLIC_DEMO_SESSION_TOKEN,
      };
    }

    record.last_active_at = new Date().toISOString();
    const sessionToken = crypto.randomBytes(32).toString('hex');
    this.sessions.set(sha256Hex(sessionToken), record.profile.email);
    this.ensureUserPooledProvisioned(record.profile.user_id);

    this.addAudit('user', 'user_signed_in', 'profiles', record.profile.user_id, {}, normalizedEmail);
    return { profile: { ...record.profile, role: 'user' }, session_token: sessionToken };
  }

  syncFirebaseUser(input: {
    user_id: string;
    email: string;
    full_name?: string;
    theme_preference?: ThemePreference;
    email_verified?: boolean;
  }): { profile: ProfileRecord; session_token: string } {
    if (!input.email_verified) {
      throw new Error('Verified email is required to establish a Firebase session.');
    }
    return this.syncExternalAuthUser(input, 'user_signed_in_firebase');
  }

  syncSupabaseUser(input: {
    user_id: string;
    email: string;
    full_name?: string;
    theme_preference?: ThemePreference;
  }): { profile: ProfileRecord; session_token: string } {
    return this.syncExternalAuthUser(input, 'user_signed_in_external');
  }

  private syncExternalAuthUser(
    input: {
      user_id: string;
      email: string;
      full_name?: string;
      theme_preference?: ThemePreference;
    },
    auditAction: string,
  ): { profile: ProfileRecord; session_token: string } {
    const normalizedEmail = input.email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 160) {
      throw new Error('Authenticated account is missing a valid email address.');
    }

    const nowIso = new Date().toISOString();
    let record = this.accountsByEmail.get(normalizedEmail);
    if (!record) {
      const cleanName = (input.full_name || normalizedEmail.split('@')[0] || 'Sky Vault User')
        .trim()
        .replace(/\s+/g, ' ')
        .slice(0, 80);
      const randomCreds = hashPassword(crypto.randomBytes(24).toString('hex'));
      const createdProfile: ProfileRecord = {
        user_id: input.user_id.trim() || `usr-${crypto.randomBytes(6).toString('hex')}`,
        email: normalizedEmail,
        full_name: cleanName.length >= 2 ? cleanName : 'Sky Vault User',
        role: 'user',
        plan_id: 'free',
        theme_preference:
          input.theme_preference && ['light', 'dark', 'system'].includes(input.theme_preference)
            ? input.theme_preference
            : 'system',
        vault_used_bytes: 0,
        account_status: 'active',
        quota_override_bytes: null,
      };
      record = {
        profile: createdProfile,
        salt: randomCreds.salt,
        passwordHash: randomCreds.passwordHash,
        created_at: nowIso,
        last_active_at: nowIso,
      };
      this.accountsByEmail.set(normalizedEmail, record);
    } else {
      if (record.profile.account_status === 'suspended') {
        const err = new Error('This account has been suspended by an administrator.');
        (err as Error & { statusCode?: number }).statusCode = 403;
        throw err;
      }
      if (input.full_name?.trim()) {
        const nextName = input.full_name.trim().replace(/\s+/g, ' ').slice(0, 80);
        if (nextName.length >= 2) {
          record.profile = { ...record.profile, full_name: nextName, role: 'user' };
        }
      }
      record.last_active_at = nowIso;
      this.accountsByEmail.set(normalizedEmail, record);
    }

    const sessionToken = crypto.randomBytes(32).toString('hex');
    this.sessions.set(sha256Hex(sessionToken), record.profile.email);
    this.ensureUserPooledProvisioned(record.profile.user_id);

    this.addAudit('user', auditAction, 'profiles', record.profile.user_id, {}, normalizedEmail);
    return { profile: { ...record.profile, role: 'user' }, session_token: sessionToken };
  }

  verifySession(token: string): ProfileRecord | null {
    if (isPublicDemoMode() && token === PUBLIC_DEMO_SESSION_TOKEN) {
      const demoAccount = this.accountsByEmail.get(PUBLIC_DEMO_EMAIL);
      return demoAccount ? { ...demoAccount.profile, role: 'user' } : null;
    }

    const email = this.sessions.get(sha256Hex(token));
    if (!email) return null;
    const record = this.accountsByEmail.get(email.toLowerCase());
    if (!record || record.profile.account_status === 'suspended') return null;
    return { ...record.profile, role: 'user' };
  }

  logoutSession(token: string): void {
    if (isPublicDemoMode()) return;

    this.sessions.delete(sha256Hex(token));
    this.persistState();
  }

  async deleteUserAccount(userId: string): Promise<{ deleted: true }> {
    for (const nativeFile of this.nativeFiles.filter((file) => file.owner_user_id === userId)) {
      await deleteNativeFileBytes(userId, nativeFile.storage_key);
    }

    tokenVault.deleteUserCredentials(userId);
    await pooledStore.deleteAllUserData(userId);
    for (const account of this.cloudAccounts.filter((item) => item.owner_user_id === userId)) {
      tokenVault.deleteCredentials(account.id);
    }
    this.cloudAccounts = this.cloudAccounts.filter((item) => item.owner_user_id !== userId);
    this.nativeFolders = this.nativeFolders.filter((item) => item.owner_user_id !== userId);
    this.nativeFiles = this.nativeFiles.filter((item) => item.owner_user_id !== userId);
    this.files = this.files.filter((item) => item.owner_user_id !== userId);
    this.backupRuns = this.backupRuns.filter((item) => item.owner_user_id !== userId);
    this.backupExclusions = this.backupExclusions.filter((item) => item.owner_user_id !== userId);
    this.recoveryJobs = this.recoveryJobs.filter((item) => item.owner_user_id !== userId);
    this.subscriptions = this.subscriptions.filter((item) => item.user_id !== userId);
    this.subscriptionLifecycleByUser.delete(userId);
    this.gracePeriodByUser.delete(userId);
    for (const [reference, checkout] of this.pendingCheckouts) {
      if (checkout.user_id === userId) this.pendingCheckouts.delete(reference);
    }
    for (const [actionId, action] of this.pendingSviActions) {
      if (action.owner_user_id === userId) this.pendingSviActions.delete(actionId);
    }

    let deletedEmail: string | null = null;
    for (const [emailKey, rec] of this.accountsByEmail.entries()) {
      if (rec.profile.user_id === userId) {
        deletedEmail = emailKey;
        this.accountsByEmail.delete(emailKey);
        this.userPasswordResets.delete(emailKey);
      }
    }
    if (deletedEmail) {
      this.auditLog = this.auditLog.filter(
        (entry) => entry.user_email?.toLowerCase() !== deletedEmail,
      );
      for (const [token, sEmail] of this.sessions.entries()) {
        if (sEmail.toLowerCase() === deletedEmail) {
          this.sessions.delete(token);
        }
      }
    }

    if (this.profile.user_id === userId) {
      const nextAccount = this.accountsByEmail.values().next().value as StoredAccountRecord | undefined;
      this.profile = nextAccount
        ? { ...nextAccount.profile, role: 'user' }
        : {
            user_id: `usr-anon-${crypto.randomBytes(4).toString('hex')}`,
            email: 'guest@skyvault.local',
            full_name: 'Sky Vault User',
            role: 'user',
            plan_id: 'free',
            theme_preference: 'system',
            vault_used_bytes: 0,
            account_status: 'active',
          };
    }

    this.addAudit('user', 'user_account_deleted', 'profiles', userId, {});
    this.persistState();
    return { deleted: true };
  }

  async requestUserPasswordReset(emailInput: string): Promise<{
    accepted: true;
    email_configured: boolean;
    message: string;
  }> {
    const normalizedEmail = emailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 160) {
      throw new Error('Enter a valid email address.');
    }

    const emailConfigured = isEmailDeliveryConfigured();
    const neutralMessage = emailConfigured
      ? 'If an account exists for that email address, a single-use password reset code has been sent.'
      : 'Password reset recorded. Email delivery (RESEND_API_KEY) is not configured in this environment.';

    const account = this.accountsByEmail.get(normalizedEmail);
    if (!account) {
      return { accepted: true, email_configured: emailConfigured, message: neutralMessage };
    }

    const now = Date.now();
    const existing = this.userPasswordResets.get(normalizedEmail);
    const sameWindow = existing && now - existing.requestedAt < 15 * 60_000;
    if (sameWindow && existing.requestCount >= 3) {
      const err = new Error('Too many reset requests. Please wait 15 minutes before trying again.');
      (err as Error & { statusCode?: number }).statusCode = 429;
      throw err;
    }

    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    this.userPasswordResets.set(normalizedEmail, {
      tokenHash: sha256Hex(rawCode),
      expiresAt: now + 15 * 60_000,
      attempts: 0,
      requestedAt: sameWindow ? existing.requestedAt : now,
      requestCount: sameWindow ? existing.requestCount + 1 : 1,
    });
    this.addAudit('user', 'user_password_reset_requested', 'profiles', account.profile.user_id, {}, normalizedEmail);

    await sendPasswordResetEmail({ to: normalizedEmail, code: rawCode, scope: 'user' });
    return { accepted: true, email_configured: emailConfigured, message: neutralMessage };
  }

  confirmUserPasswordReset(input: {
    email: string;
    reset_code: string;
    new_password: string;
  }): { reset: true } {
    const normalizedEmail = input.email.trim().toLowerCase();
    const code = input.reset_code.trim().toUpperCase();
    const newPassword = input.new_password;

    if (
      typeof newPassword !== 'string' ||
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[a-zA-Z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      throw new Error(
        'New password must be 8–128 characters and include at least one letter and one number.',
      );
    }

    const resetRec = this.userPasswordResets.get(normalizedEmail);
    const account = this.accountsByEmail.get(normalizedEmail);
    if (!resetRec || !account || Date.now() > resetRec.expiresAt || resetRec.attempts >= 5) {
      if (resetRec && Date.now() > resetRec.expiresAt) {
        this.userPasswordResets.delete(normalizedEmail);
        this.persistState();
      }
      const err = new Error('Invalid or expired password reset code.');
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const submittedHash = Buffer.from(sha256Hex(code), 'hex');
    const expectedHash = Buffer.from(resetRec.tokenHash, 'hex');
    if (
      submittedHash.length !== expectedHash.length ||
      !crypto.timingSafeEqual(submittedHash, expectedHash)
    ) {
      resetRec.attempts += 1;
      if (resetRec.attempts >= 5) {
        this.userPasswordResets.delete(normalizedEmail);
      }
      this.persistState();
      const err = new Error('Invalid or expired password reset code.');
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const { salt, passwordHash } = hashPassword(newPassword);
    this.accountsByEmail.set(normalizedEmail, {
      ...account,
      salt,
      passwordHash,
    });
    this.userPasswordResets.delete(normalizedEmail);

    for (const [token, sessionEmail] of this.sessions.entries()) {
      if (sessionEmail.toLowerCase() === normalizedEmail) {
        this.sessions.delete(token);
      }
    }

    this.addAudit('user', 'user_password_reset_completed', 'profiles', account.profile.user_id, {}, normalizedEmail);
    return { reset: true };
  }

  /* ==========================================================================
     ADMINISTRATOR AUTHENTICATION (FIRST-ADMIN SETUP, SIGN-IN, PASSWORD CHANGE, RECOVERY)
     ========================================================================== */
  private isAuthorizedAdminRecoveryEmail(email: string): boolean {
    const normalized = email.trim().toLowerCase();
    const envList = [
      process.env.ADMIN_RECOVERY_EMAIL?.trim(),
      process.env.ADMIN_EMAILS?.trim(),
    ]
      .filter(Boolean)
      .join(',')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (envList.includes(normalized)) return true;
    if (this.adminCredential) {
      if (this.adminCredential.recovery_email && this.adminCredential.recovery_email.toLowerCase() === normalized) {
        return true;
      }
      if (this.adminCredential.identifier.includes('@') && this.adminCredential.identifier === normalized) {
        return true;
      }
    }
    return false;
  }

  getAdminAuthStatus(): {
    env_configured: boolean;
    claimed: boolean;
    has_recovery_email: boolean;
  } {
    const envConfigured = Boolean(process.env.ADMIN_ACCESS_PASSWORD?.trim());
    return {
      env_configured: envConfigured,
      claimed: envConfigured || Boolean(this.adminCredential),
      has_recovery_email: Boolean(
        this.adminCredential?.recovery_email ||
          (this.adminCredential?.identifier && this.adminCredential.identifier.includes('@')) ||
          process.env.ADMIN_RECOVERY_EMAIL?.trim() ||
          process.env.ADMIN_EMAILS?.trim(),
      ),
    };
  }

  setupAdminPassword(input: {
    identifier: string;
    password: string;
    recovery_email?: string;
  }): { admin_session_token: string; claimed: true; identifier: string } {
    if (process.env.ADMIN_ACCESS_PASSWORD?.trim()) {
      const err = new Error(
        'Administrator credentials are already managed by server configuration.',
      );
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }
    if (this.adminCredential) {
      const err = new Error(
        'Administrator account has already been initialized. Sign in with your admin email or username.',
      );
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    const cleanIdentifier = (input.identifier || '').trim().toLowerCase();
    if (
      cleanIdentifier.length < 3 ||
      cleanIdentifier.length > 160 ||
      !/^[a-z0-9._@+-]+$/.test(cleanIdentifier)
    ) {
      throw new Error('Admin email or username must be 3–160 valid characters.');
    }

    const password = input.password;
    if (
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 128 ||
      !/[a-zA-Z]/.test(password) ||
      !/\d/.test(password)
    ) {
      throw new Error(
        'Admin password must be 8–128 characters and include at least one letter and one number.',
      );
    }

    const recoveryEmail = (
      input.recovery_email?.trim() ||
      (cleanIdentifier.includes('@') ? cleanIdentifier : '')
    ).toLowerCase();

    const { salt, passwordHash } = hashPassword(password);
    this.adminCredential = {
      identifier: cleanIdentifier,
      recovery_email: recoveryEmail,
      salt,
      passwordHash,
      claimed_at: new Date().toISOString(),
    };
    const token = crypto.randomBytes(32).toString('hex');
    this.adminSessions.set(sha256Hex(token), Date.now() + 12 * 60 * 60 * 1000);
    this.addAudit('admin', 'admin_account_initialized', 'admin_auth', null, {
      identifier: cleanIdentifier,
    });
    return { admin_session_token: token, claimed: true, identifier: cleanIdentifier };
  }

  loginAdmin(input: { identifier: string; password: string }): { admin_session_token: string } {
    const cleanIdentifier = (input.identifier || '').trim().toLowerCase();
    const password = input.password;
    if (!cleanIdentifier || typeof password !== 'string' || !password) {
      const err = new Error('Enter your administrator email/username and password.');
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const envPass = process.env.ADMIN_ACCESS_PASSWORD?.trim();
    if (envPass) {
      const allowedEnvIds = (process.env.ADMIN_EMAILS || 'admin')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const idMatches = allowedEnvIds.includes(cleanIdentifier) || cleanIdentifier === 'admin';
      const a = crypto.createHash('sha256').update(password, 'utf8').digest();
      const b = crypto.createHash('sha256').update(envPass, 'utf8').digest();
      if (!idMatches || !crypto.timingSafeEqual(a, b)) {
        const err = new Error('Invalid administrator credentials.');
        (err as Error & { statusCode?: number }).statusCode = 401;
        throw err;
      }
    } else if (this.adminCredential) {
      const expectedIdBuf = Buffer.from(sha256Hex(this.adminCredential.identifier), 'hex');
      const providedIdBuf = Buffer.from(sha256Hex(cleanIdentifier), 'hex');
      const idMatch =
        expectedIdBuf.length === providedIdBuf.length &&
        crypto.timingSafeEqual(expectedIdBuf, providedIdBuf);
      const passMatch = verifyPassword(
        password,
        this.adminCredential.salt,
        this.adminCredential.passwordHash,
      );
      if (!idMatch || !passMatch) {
        const err = new Error('Invalid administrator email/username or password.');
        (err as Error & { statusCode?: number }).statusCode = 401;
        throw err;
      }
    } else {
      const err = new Error(
        'No administrator account has been created yet. Complete First-Admin Setup first.',
      );
      (err as Error & { statusCode?: number; code?: string }).statusCode = 428;
      (err as Error & { statusCode?: number; code?: string }).code = 'ADMIN_NOT_INITIALIZED';
      throw err;
    }

    const token = crypto.randomBytes(32).toString('hex');
    this.adminSessions.set(sha256Hex(token), Date.now() + 12 * 60 * 60 * 1000);
    this.addAudit('admin', 'admin_signed_in', 'admin_auth', null, { identifier: cleanIdentifier });
    return { admin_session_token: token };
  }

  changeAdminPassword(
    input: {
      current_password: string;
      new_password: string;
      recovery_email?: string;
    },
    adminToken?: string,
  ): { admin_session_token: string; updated: true } {
    this.assertAdminAccess(adminToken);
    if (!this.adminCredential) {
      throw new Error('Administrator credential is managed by environment secret override.');
    }
    if (
      !verifyPassword(
        input.current_password || '',
        this.adminCredential.salt,
        this.adminCredential.passwordHash,
      )
    ) {
      const err = new Error('Current administrator password is incorrect.');
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }
    const newPassword = input.new_password;
    if (
      typeof newPassword !== 'string' ||
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[a-zA-Z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      throw new Error(
        'New admin password must be 8–128 characters and include at least one letter and one number.',
      );
    }
    const { salt, passwordHash } = hashPassword(newPassword);
    this.adminCredential = {
      ...this.adminCredential,
      recovery_email:
        input.recovery_email !== undefined
          ? input.recovery_email.trim().toLowerCase()
          : this.adminCredential.recovery_email,
      salt,
      passwordHash,
    };
    this.adminSessions.clear();
    const freshToken = crypto.randomBytes(32).toString('hex');
    this.adminSessions.set(sha256Hex(freshToken), Date.now() + 12 * 60 * 60 * 1000);
    this.addAudit('admin', 'admin_password_changed', 'admin_auth', null, {});
    return { admin_session_token: freshToken, updated: true };
  }

  async requestAdminPasswordReset(emailInput: string): Promise<{
    accepted: true;
    email_configured: boolean;
    env_override: boolean;
    message: string;
  }> {
    const normalizedEmail = emailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 160) {
      throw new Error('Enter a valid administrator recovery email address.');
    }

    const emailConfigured = isEmailDeliveryConfigured();
    const envOverride = Boolean(process.env.ADMIN_ACCESS_PASSWORD?.trim());
    const neutralMessage = emailConfigured
      ? 'If that email matches the registered administrator recovery address, a single-use reset code has been sent.'
      : 'Admin recovery verified. Configure RESEND_API_KEY in server environment variables to send recovery codes by email.';

    if (!this.isAuthorizedAdminRecoveryEmail(normalizedEmail)) {
      return {
        accepted: true,
        email_configured: emailConfigured,
        env_override: envOverride,
        message: neutralMessage,
      };
    }

    const now = Date.now();
    const existing = this.adminPasswordReset;
    const sameWindow = existing && now - existing.requestedAt < 15 * 60_000;
    if (sameWindow && existing.requestCount >= 3) {
      const err = new Error('Too many admin recovery requests. Wait 15 minutes before retrying.');
      (err as Error & { statusCode?: number }).statusCode = 429;
      throw err;
    }

    const rawCode = crypto.randomBytes(5).toString('hex').toUpperCase();
    this.adminPasswordReset = {
      tokenHash: sha256Hex(rawCode),
      expiresAt: now + 15 * 60_000,
      attempts: 0,
      requestedAt: sameWindow ? existing.requestedAt : now,
      requestCount: sameWindow ? existing.requestCount + 1 : 1,
    };
    this.addAudit('admin', 'admin_password_reset_requested', 'admin_auth', null, {});

    await sendPasswordResetEmail({ to: normalizedEmail, code: rawCode, scope: 'admin' });
    return {
      accepted: true,
      email_configured: emailConfigured,
      env_override: envOverride,
      message: neutralMessage,
    };
  }

  confirmAdminPasswordReset(input: {
    email: string;
    reset_code: string;
    new_password: string;
  }): { reset: true; env_override: boolean } {
    const normalizedEmail = input.email.trim().toLowerCase();
    const code = input.reset_code.trim().toUpperCase();
    const newPassword = input.new_password;

    if (
      typeof newPassword !== 'string' ||
      newPassword.length < 8 ||
      newPassword.length > 128 ||
      !/[a-zA-Z]/.test(newPassword) ||
      !/\d/.test(newPassword)
    ) {
      throw new Error(
        'New admin password must be 8–128 characters and include at least one letter and one number.',
      );
    }

    const resetRec = this.adminPasswordReset;
    if (
      !this.isAuthorizedAdminRecoveryEmail(normalizedEmail) ||
      !resetRec ||
      Date.now() > resetRec.expiresAt ||
      resetRec.attempts >= 5
    ) {
      if (resetRec && Date.now() > resetRec.expiresAt) {
        this.adminPasswordReset = null;
        this.persistState();
      }
      const err = new Error('Invalid or expired administrator reset code.');
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const submittedHash = Buffer.from(sha256Hex(code), 'hex');
    const expectedHash = Buffer.from(resetRec.tokenHash, 'hex');
    if (
      submittedHash.length !== expectedHash.length ||
      !crypto.timingSafeEqual(submittedHash, expectedHash)
    ) {
      resetRec.attempts += 1;
      if (resetRec.attempts >= 5) {
        this.adminPasswordReset = null;
      }
      this.persistState();
      const err = new Error('Invalid or expired administrator reset code.');
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const { salt, passwordHash } = hashPassword(newPassword);
    this.adminCredential = {
      identifier: this.adminCredential?.identifier || normalizedEmail,
      recovery_email: normalizedEmail,
      salt,
      passwordHash,
      claimed_at: new Date().toISOString(),
    };
    this.adminPasswordReset = null;
    this.adminSessions.clear();
    this.addAudit('admin', 'admin_password_reset_completed', 'admin_auth', null, {});

    return {
      reset: true,
      env_override: Boolean(process.env.ADMIN_ACCESS_PASSWORD?.trim()),
    };
  }

  verifyAdminSession(token?: string): boolean {
    if (!token) return false;
    const tokenHash = sha256Hex(token);
    const expiresAt = this.adminSessions.get(tokenHash);
    if (!expiresAt) return false;
    if (Date.now() > expiresAt) {
      this.adminSessions.delete(tokenHash);
      return false;
    }
    return true;
  }

  logoutAdminSession(token: string): void {
    this.adminSessions.delete(sha256Hex(token));
    this.persistState();
  }

  getAdminOverview(adminToken?: string): AdminOverviewPayload {
    this.assertAdminAccess(adminToken);

    const allAccounts = pooledStore.listAllAccounts();
    const allFiles = pooledStore.listAllFiles();
    const users: AdminUserSummary[] = Array.from(this.accountsByEmail.values()).map((rec) => {
      const uid = rec.profile.user_id;
      const userAccounts = allAccounts.filter(
        (a) =>
          a.userId === uid &&
          a.provider !== 'starter' &&
          a.provider !== 'skyvault_paid' &&
          a.status !== 'awaiting_credentials',
      );
      const pooledUsed = allAccounts
        .filter((a) => a.userId === uid)
        .reduce((s, a) => s + a.usedBytes, 0);
      const pooledFiles = allFiles.filter((f) => f.userId === uid);
      return {
        user_id: uid,
        email: rec.profile.email,
        full_name: rec.profile.full_name,
        plan_id: rec.profile.plan_id,
        subscription_status:
          uid === this.profile.user_id
            ? this.getEntitlements(uid).subscription_status
            : rec.profile.plan_id === 'free'
              ? 'free'
              : 'active',
        account_status: rec.profile.account_status ?? 'active',
        vault_used_bytes: rec.profile.vault_used_bytes,
        quota_override_bytes: rec.profile.quota_override_bytes ?? null,
        connected_accounts_count: userAccounts.length,
        pooled_used_bytes: pooledUsed,
        pooled_file_count: pooledFiles.length,
        created_at: rec.created_at ?? '2026-12-01T00:00:00.000Z',
        last_active_at: rec.last_active_at ?? '2026-12-01T00:00:00.000Z',
      };
    });

    return {
      admin_identifier: this.adminCredential?.identifier || 'env-admin',
      recovery_email: this.adminCredential?.recovery_email || '',
      claimed_at: this.adminCredential?.claimed_at || null,
      gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      firebase_project_id: firebaseConfig.projectId,
      users,
      plans: this.plans.map((p) => ({ ...p })),
      subscriptions: this.subscriptions.map((s) => ({
        ...s,
        user_id: s.user_id ?? this.profile.user_id,
        user_email: s.user_email ?? this.profile.email,
      })),
      provider_policies: this.getProviderPolicies(),
      system_settings: this.getSystemSettings(),
      audit_log: [...this.auditLog],
    };
  }

  adminUpdateUser(
    userId: string,
    updates: Partial<{
      plan_id: string;
      account_status: 'active' | 'suspended';
      quota_override_bytes: number | null;
    }>,
    adminToken?: string,
  ): ProfileRecord {
    this.assertAdminAccess(adminToken);
    const target = this.findAccountByUserId(userId);
    if (!target) {
      throw new Error('User account not found.');
    }

    if (updates.plan_id !== undefined) {
      const plan = this.plans.find((p) => p.id === updates.plan_id);
      if (!plan) throw new Error('Target plan tier not found.');
      target.profile.plan_id = plan.id;
      if (this.profile.user_id === userId) {
        this.profile.plan_id = plan.id;
        this.subscriptionLifecycleState = plan.id === 'free' ? 'free' : 'active';
      }
    }

    if (updates.account_status !== undefined) {
      target.profile.account_status = updates.account_status;
      if (updates.account_status === 'suspended') {
        for (const [token, sEmail] of this.sessions.entries()) {
          if (sEmail.toLowerCase() === target.profile.email.toLowerCase()) {
            this.sessions.delete(token);
          }
        }
      }
      if (this.profile.user_id === userId) {
        this.profile.account_status = updates.account_status;
      }
    }

    if (updates.quota_override_bytes !== undefined) {
      target.profile.quota_override_bytes =
        updates.quota_override_bytes === null
          ? null
          : Math.max(0, Math.round(Number(updates.quota_override_bytes)));
      if (this.profile.user_id === userId) {
        this.profile.quota_override_bytes = target.profile.quota_override_bytes;
      }
    }

    this.accountsByEmail.set(target.profile.email.toLowerCase(), target);
    this.addAudit(
      'admin',
      'admin_user_updated',
      'profiles',
      userId,
      {
        plan_id: target.profile.plan_id,
        account_status: target.profile.account_status,
        quota_override_bytes: target.profile.quota_override_bytes,
      },
      target.profile.email,
    );
    return { ...target.profile };
  }

  updateTheme(theme: ThemePreference): ProfileRecord {
    this.profile = { ...this.profile, theme_preference: theme };
    this.syncActiveAccountRecord();
    this.addAudit('user', 'theme_preference_updated', 'profiles', this.profile.user_id, { theme }, this.profile.email);
    return this.profile;
  }

  /* ==========================================================================
     EXTERNAL SIMULATED CLOUD ACCOUNT MANAGEMENT & LIMIT ENFORCEMENT
     ========================================================================== */
  registerConnectedAccount(input: {
    provider: CloudProvider;
    account_label: string;
    account_email: string;
    external_account_id: string;
    connection_source: CloudAccountRecord['connection_source'];
    quota_total_bytes: number | null;
    quota_used_bytes: number;
    granted_scopes: string[];
    token_expires_at: string | null;
    credentials: Omit<StoredProviderCredentials, 'account_id' | 'user_id' | 'provider'>;
    initial_files?: Array<{
      remote_file_id: string;
      name: string;
      remote_path: string;
      mime_type: string;
      size_bytes: number;
      modified_at: string;
      drawer_slug: DrawerSlug;
    }>;
  }): CloudAccountRecord {
    const def = getProviderDefinition(input.provider, this.providerPolicies);
    if (!def) throw new Error('Unknown storage provider.');

    const duplicate = this.cloudAccounts.find(
      (a) =>
        a.owner_user_id === this.profile.user_id &&
        a.provider === input.provider &&
        a.external_account_id &&
        a.external_account_id === input.external_account_id,
    );

    if (duplicate && duplicate.status !== 'disconnected') {
      throw new Error(
        `${def.name} account "${input.account_email}" is already connected to Sky Vault.`,
      );
    }

    this.assertAccountLimitAllowsConnection(duplicate?.id);

    const accountId = duplicate?.id ?? `acc-${input.provider}-${crypto.randomBytes(4).toString('hex')}`;
    const isNearFull =
      input.quota_total_bytes !== null &&
      input.quota_total_bytes > 0 &&
      input.quota_used_bytes / input.quota_total_bytes > 0.85;

    const record: CloudAccountRecord = {
      id: accountId,
      owner_user_id: this.profile.user_id,
      provider: input.provider,
      account_label: input.account_label || def.name,
      account_email: input.account_email,
      external_account_id: input.external_account_id,
      connection_source: 'simulated_engine',
      is_simulated: true,
      quota_total_bytes: input.quota_total_bytes,
      quota_used_bytes: input.quota_used_bytes,
      status: isNearFull ? 'warning' : 'connected',
      health_note: isNearFull
        ? 'Cloud Drive · Approaching configured capacity'
        : 'Healthy · Cloud Drive',
      last_sync_at: new Date().toISOString(),
      granted_scopes: input.granted_scopes,
      supported_operations: def.capabilities,
      token_expires_at: null,
    };

    tokenVault.setCredentials(accountId, {
      ...input.credentials,
      account_id: accountId,
      user_id: this.profile.user_id,
      provider: input.provider,
    });

    if (duplicate) {
      const idx = this.cloudAccounts.findIndex(
        (a) => a.id === duplicate.id && a.owner_user_id === this.profile.user_id,
      );
      this.cloudAccounts[idx] = record;
    } else {
      this.cloudAccounts.unshift(record);
    }

    if (input.initial_files && input.initial_files.length > 0) {
      this.mergeRemoteFilesForAccount(record, input.initial_files);
    }

    this.addAudit('user', 'simulated_account_connected', 'cloud_accounts', accountId, {
      provider: input.provider,
      account_email: input.account_email,
    });

    return record;
  }

  private mergeRemoteFilesForAccount(
    account: CloudAccountRecord,
    remoteFiles: Array<{
      remote_file_id: string;
      name: string;
      remote_path: string;
      mime_type: string;
      size_bytes: number;
      modified_at: string;
      drawer_slug: DrawerSlug;
    }>,
  ): void {
    this.files = this.files.filter(
      (f) =>
        !(f.owner_user_id === this.profile.user_id && f.cloud_account_id === account.id && f.is_live_remote),
    );

    const mapped: VaultFileRecord[] = remoteFiles.map((rf) => ({
      id: `live-${account.id}-${sha256Hex(rf.remote_file_id).slice(0, 10)}`,
      owner_user_id: this.profile.user_id,
      drawer_slug: rf.drawer_slug,
      cloud_account_id: account.id,
      account_label: account.account_label,
      account_email: account.account_email,
      provider: account.provider,
      remote_path: rf.remote_path,
      name: rf.name,
      mime_type: rf.mime_type,
      size_bytes: rf.size_bytes,
      sha256_checksum: sha256Hex(`${account.id}:${rf.remote_file_id}:${rf.size_bytes}`),
      backup_status: 'not_backed_up',
      replica_count: 1,
      version_number: 1,
      is_trashed: false,
      trashed_at: null,
      modified_at: rf.modified_at,
      preview_note: `Synced from ${account.account_label}`,
      is_live_remote: true,
      remote_file_id: rf.remote_file_id,
    }));

    this.files.unshift(...mapped);
    this.persistState();
  }

  async syncCloudAccountById(accountId: string): Promise<CloudAccountRecord> {
    const idx = this.cloudAccounts.findIndex(
      (a) => a.id === accountId && a.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('Cloud account not found.');
    const acc = this.cloudAccounts[idx];

    if (acc.status === 'disconnected') {
      this.assertAccountLimitAllowsConnection(acc.id);
    }

    const creds = tokenVault.getCredentials(acc.id, this.profile.user_id) ?? {
      account_id: acc.id,
      user_id: this.profile.user_id,
      provider: acc.provider,
      auth_kind: 'simulation' as const,
      username: acc.account_email,
    };

    const adapter = getProviderAdapter(acc.provider);
    const identity = await adapter.verifyAndFetchIdentity(creds);
    const nearFull =
      identity.quota_total_bytes !== null &&
      identity.quota_total_bytes > 0 &&
      identity.quota_used_bytes / identity.quota_total_bytes > 0.85;

    const updated: CloudAccountRecord = {
      ...acc,
      account_email: identity.account_email,
      quota_total_bytes: identity.quota_total_bytes ?? acc.quota_total_bytes,
      quota_used_bytes: identity.quota_used_bytes,
      status: nearFull ? 'warning' : 'connected',
      health_note: nearFull ? 'Approaching quota limit' : 'Healthy · Sync verified',
      last_sync_at: new Date().toISOString(),
      token_expires_at: null,
    };

    this.cloudAccounts[idx] = updated;
    this.addAudit('user', 'cloud_account_synced', 'cloud_accounts', acc.id, { provider: acc.provider });
    return updated;
  }

  async disconnectCloudAccountById(accountId: string, actor: AuditLogRecord['actor'] = 'user'): Promise<CloudAccountRecord> {
    const idx = this.cloudAccounts.findIndex(
      (a) => a.id === accountId && a.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('Cloud account not found.');
    const acc = this.cloudAccounts[idx];
    tokenVault.deleteCredentials(acc.id);

    const updated: CloudAccountRecord = {
      ...acc,
      status: 'disconnected',
      health_note: 'Disconnected by user',
      token_expires_at: null,
    };
    this.cloudAccounts[idx] = updated;
    this.addAudit(actor, 'cloud_account_disconnected', 'cloud_accounts', acc.id, {
      provider: acc.provider,
      account_email: acc.account_email,
    });
    return updated;
  }

  getDecryptedCredentialsForAccount(accountId: string): {
    account: CloudAccountRecord;
    credentials: StoredProviderCredentials | null;
  } {
    const account = this.cloudAccounts.find(
      (a) => a.id === accountId && a.owner_user_id === this.profile.user_id,
    );
    if (!account) throw new Error('Connected cloud account not found.');
    return {
      account,
      credentials: tokenVault.getCredentials(account.id, this.profile.user_id),
    };
  }

  toggleCloudAccountConnection(provider: CloudProvider, action: 'connect' | 'disconnect'): CloudAccountRecord {
    const def = getProviderDefinition(provider, this.providerPolicies);
    if (!def) throw new Error('Unsupported storage provider.');
    const idx = this.cloudAccounts.findIndex(
      (a) => a.provider === provider && a.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('Cloud account not found');
    const acc = this.cloudAccounts[idx];

    if (action === 'connect') {
      this.assertAccountLimitAllowsConnection(acc.id);
    } else {
      tokenVault.deleteCredentials(acc.id);
    }

    const updated: CloudAccountRecord =
      action === 'connect'
        ? {
            ...acc,
            status:
              acc.quota_total_bytes && acc.quota_used_bytes / Math.max(1, acc.quota_total_bytes) > 0.85
                ? 'warning'
                : 'connected',
            health_note: 'Healthy · Cloud Drive',
            last_sync_at: new Date().toISOString(),
          }
        : {
            ...acc,
            status: 'disconnected',
            health_note: 'Disconnected by user',
          };

    this.cloudAccounts[idx] = updated;
    this.addAudit('user', `cloud_account_${action}`, 'cloud_accounts', updated.id, { provider });
    return updated;
  }

  /* ==========================================================================
     NATIVE SKY VAULT STORAGE
     ========================================================================== */
  createNativeFolder(folderName: string, parentPath = '/'): NativeVaultFolderRecord {
    const ent = this.getEntitlements();
    if (!ent.has_native_vault_access) {
      throw new Error(
        `My Sky Vault Storage is available on paid plans. Upgrade to Premium (${this.plans.find((p) => p.id === 'premium')?.max_cloud_accounts ?? 15} accounts + 100 GB native storage) to create folders and upload files.`,
      );
    }

    const cleanName = folderName.replace(/[/\\]/g, '').trim();
    if (!cleanName) throw new Error('Folder name is required.');
    const normalizedParent = parentPath.startsWith('/') ? parentPath : `/${parentPath}`;
    const fullPath = normalizedParent === '/' ? `/${cleanName}` : `${normalizedParent.replace(/\/$/, '')}/${cleanName}`;

    if (
      this.nativeFolders.some(
        (f) =>
          f.owner_user_id === this.profile.user_id && f.path.toLowerCase() === fullPath.toLowerCase(),
      )
    ) {
      throw new Error(`Folder "${fullPath}" already exists.`);
    }

    const folder: NativeVaultFolderRecord = {
      id: `nf-${crypto.randomBytes(4).toString('hex')}`,
      owner_user_id: this.profile.user_id,
      path: fullPath,
      name: cleanName,
      parent_path: normalizedParent,
      created_at: new Date().toISOString(),
    };
    this.nativeFolders.push(folder);
    this.addAudit('user', 'native_folder_created', 'native_storage', folder.id, { path: fullPath });
    return folder;
  }

  async uploadNativeFile(input: {
    name: string;
    folder_path: string;
    mime_type: string;
    content: Buffer;
  }): Promise<NativeVaultFileRecord> {
    const ent = this.getEntitlements();
    if (ent.subscription_status === 'expired' || ent.subscription_status === 'cancelled') {
      throw new Error(
        'Your subscription has expired. Existing native files are preserved for download during the retention window, but new uploads require renewing your plan.',
      );
    }
    if (!ent.has_native_vault_access || ent.vault_quota_bytes <= 0) {
      throw new Error(
        'Your Free plan does not include native Sky Vault Storage. Upgrade to Premium or Premium Plus in Plans & Billing to unlock Sky Vault Storage.',
      );
    }
    if (ent.vault_used_bytes + input.content.byteLength > ent.vault_quota_bytes) {
      throw new Error(
        'Native Sky Vault Storage quota exceeded. Remove unused native files or upgrade to Premium Plus.',
      );
    }

    const cleanName = path.basename(input.name).replace(/[/\\]/g, '_').trim();
    if (!cleanName) throw new Error('Valid filename is required.');
    const folderPath = input.folder_path.startsWith('/') ? input.folder_path : `/${input.folder_path}`;
    const storageKey = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${cleanName}`;

    const written = await writeNativeFileBytes(this.profile.user_id, storageKey, input.content);
    const now = new Date().toISOString();
    const record: NativeVaultFileRecord & { storage_key: string } = {
      id: `nvf-${crypto.randomBytes(5).toString('hex')}`,
      owner_user_id: this.profile.user_id,
      name: cleanName,
      folder_path: folderPath,
      mime_type: input.mime_type || 'application/octet-stream',
      size_bytes: written.size_bytes,
      sha256_checksum: written.sha256_checksum,
      backup_status: 'verified',
      sync_status: 'synced',
      version_number: 1,
      created_at: now,
      modified_at: now,
      storage_key: storageKey,
    };

    this.nativeFiles.unshift(record);
    this.profile.vault_used_bytes = this.nativeFiles
      .filter((file) => file.owner_user_id === this.profile.user_id)
      .reduce((s, f) => s + f.size_bytes, 0);
    this.syncActiveAccountRecord();
    this.addAudit('user', 'native_file_uploaded', 'native_storage', record.id, {
      name: cleanName,
      folder_path: folderPath,
      size_bytes: written.size_bytes,
      sha256: written.sha256_checksum,
    });

    const { storage_key: _sk, ...publicRecord } = record;
    return publicRecord;
  }

  async readNativeFile(fileId: string): Promise<{ file: NativeVaultFileRecord; buffer: Buffer }> {
    const target = this.nativeFiles.find(
      (f) => f.id === fileId && f.owner_user_id === this.profile.user_id,
    );
    if (!target) throw new Error('Native Sky Vault file not found.');
    const buffer = await readNativeFileBytes(this.profile.user_id, target.storage_key);
    if (!buffer) {
      throw new Error('Stored file payload could not be located on the storage volume.');
    }
    const { storage_key: _sk, ...publicRecord } = target;
    return { file: publicRecord, buffer };
  }

  async deleteNativeFile(fileId: string): Promise<{ deleted_id: string }> {
    const idx = this.nativeFiles.findIndex(
      (f) => f.id === fileId && f.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('Native Sky Vault file not found.');
    const removed = this.nativeFiles[idx];
    await deleteNativeFileBytes(this.profile.user_id, removed.storage_key);
    this.nativeFiles.splice(idx, 1);
    this.profile.vault_used_bytes = this.nativeFiles
      .filter((file) => file.owner_user_id === this.profile.user_id)
      .reduce((s, f) => s + f.size_bytes, 0);
    this.syncActiveAccountRecord();
    this.addAudit('user', 'native_file_deleted', 'native_storage', fileId, { name: removed.name });
    return { deleted_id: fileId };
  }

  /* ==========================================================================
     SUBSCRIPTIONS, BILLING, DOWNGRADE & EXPIRATION LIFECYCLE
     ========================================================================== */
  resolveRequestUser(bearerToken?: string): ProfileRecord {
    if (bearerToken) {
      const verified = this.verifySession(bearerToken);
      if (!verified) {
        const err = new Error('Invalid or expired session token.') as Error & { statusCode?: number };
        err.statusCode = 401;
        throw err;
      }
      this.ensureUserPooledProvisioned(verified.user_id);
      return verified;
    }
    const err = new Error('Authentication required.') as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }

  createPendingCheckout(input: {
    user_id?: string;
    email?: string;
    plan_id: PlanId;
    gateway: Exclude<PaymentGateway, 'free'>;
    billing_cycle: 'monthly' | 'annual';
    simulated?: boolean;
  }): PendingCheckoutRecord {
    const plan = this.plans.find((p) => p.id === input.plan_id);
    if (!plan) throw new Error('Unknown subscription plan.');
    const amount = input.billing_cycle === 'annual' ? plan.price_ngn_annual : plan.price_ngn_monthly;
    if (amount <= 0) throw new Error('Free plan does not require gateway checkout.');

    const prefix = input.simulated ? 'SV-SIM' : `SV-${input.gateway.toUpperCase()}`;
    const reference = `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const record: PendingCheckoutRecord = {
      reference,
      user_id: input.user_id ?? this.profile.user_id,
      email: input.email ?? this.profile.email,
      plan_id: plan.id,
      gateway: input.gateway,
      billing_cycle: input.billing_cycle,
      amount_ngn: amount,
      status: 'pending',
      created_at: new Date().toISOString(),
    };
    this.pendingCheckouts.set(reference, record);
    this.persistState();
    return record;
  }

  getPendingCheckout(reference: string): PendingCheckoutRecord | undefined {
    return this.pendingCheckouts.get(reference);
  }

  getSubscriptionByReference(
    reference: string,
    userId?: string,
  ): (SubscriptionRecord & { user_id?: string }) | undefined {
    return this.subscriptions.find(
      (s) =>
        (!userId || s.user_id === userId) &&
        s.gateway_reference === reference &&
        s.status === 'active',
    );
  }

  markCheckoutFailed(
    reference: string,
    reason: string,
    status: 'failed' | 'abandoned' = 'failed',
  ): void {
    const existing = this.pendingCheckouts.get(reference);
    if (existing && existing.status === 'pending') {
      this.pendingCheckouts.set(reference, {
        ...existing,
        status,
        failure_reason: reason,
      });
    }
    this.addAudit('system', `payment_${status}`, 'subscriptions', reference, { reason });
  }

  claimWebhookEventKey(eventKey: string): boolean {
    if (this.processedWebhookKeys.has(eventKey)) {
      return false;
    }
    this.processedWebhookKeys.add(eventKey);
    if (this.processedWebhookKeys.size > 500) {
      const oldest = this.processedWebhookKeys.values().next().value;
      if (oldest) this.processedWebhookKeys.delete(oldest);
    }
    this.persistState();
    return true;
  }

  activateVerifiedSubscription(input: {
    plan_id: PlanId;
    gateway: PaymentGateway;
    billing_cycle: 'monthly' | 'annual';
    gateway_reference: string;
    amount_ngn: number;
    verification_note: string;
    intended_user_id?: string;
    actor?: AuditLogRecord['actor'];
  }): {
    profile: ProfileRecord;
    subscription: SubscriptionRecord;
    entitlements: EntitlementSummary;
    already_processed: boolean;
  } {
    const plan = this.plans.find((p) => p.id === input.plan_id);
    if (!plan) throw new Error('Unknown plan.');

    if (input.intended_user_id && input.intended_user_id !== this.profile.user_id) {
      const matched = this.findAccountByUserId(input.intended_user_id);
      if (!matched) {
        const err = new Error('Transaction user does not match any registered Sky Vault profile.') as Error & {
          statusCode?: number;
        };
        err.statusCode = 403;
        throw err;
      }
      return this.runWithRequestProfile(matched.profile, () =>
        this.activateVerifiedSubscription({ ...input, intended_user_id: undefined }),
      );
    }

    const alreadyActive = this.subscriptions.find(
      (s) =>
        s.user_id === this.profile.user_id &&
        s.gateway_reference === input.gateway_reference &&
        s.status === 'active',
    );
    if (alreadyActive) {
      return {
        profile: { ...this.profile },
        subscription: alreadyActive,
        entitlements: this.getEntitlements(),
        already_processed: true,
      };
    }

    const durationDays = input.billing_cycle === 'annual' ? 365 : 30;
    const currentActivePaid = this.subscriptions.find(
      (s) =>
        s.user_id === this.profile.user_id &&
        s.plan_id === plan.id &&
        s.status === 'active' &&
        s.expires_at &&
        new Date(s.expires_at).getTime() > Date.now(),
    );
    const renewalAnchorMs =
      currentActivePaid?.expires_at && this.profile.plan_id === plan.id
        ? Math.max(Date.now(), new Date(currentActivePaid.expires_at).getTime())
        : Date.now();

    const subscription: SubscriptionRecord & { user_id?: string; user_email?: string } = {
      id: `sub-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      user_id: this.profile.user_id,
      user_email: this.profile.email,
      plan_id: plan.id,
      gateway: input.gateway,
      gateway_reference: input.gateway_reference,
      amount_ngn: input.amount_ngn,
      billing_cycle: input.billing_cycle,
      status: 'active',
      paid_at: new Date().toISOString(),
      expires_at:
        plan.id === 'free'
          ? null
          : new Date(renewalAnchorMs + durationDays * 86400_000).toISOString(),
      verification_note: input.verification_note,
    };

    this.profile = { ...this.profile, plan_id: plan.id };
    this.subscriptionLifecycleState = plan.id === 'free' ? 'free' : 'active';
    this.gracePeriodEndsAt = null;

    const pending = this.pendingCheckouts.get(input.gateway_reference);
    if (pending) {
      if (pending.user_id !== this.profile.user_id) {
        throw new Error('Checkout reference belongs to a different account.');
      }
      this.pendingCheckouts.set(input.gateway_reference, {
        ...pending,
        status: 'completed',
        completed_at: new Date().toISOString(),
      });
    }

    this.subscriptions.unshift(subscription);
    this.syncActiveAccountRecord();

    const entitlements = this.getEntitlements();
    this.addAudit(
      input.actor ?? 'user',
      'subscription_activated',
      'subscriptions',
      subscription.id,
      {
        plan_id: plan.id,
        gateway: input.gateway,
        reference: input.gateway_reference,
        amount_ngn: input.amount_ngn,
        expires_at: subscription.expires_at,
      },
      this.profile.email,
    );

    return {
      profile: { ...this.profile },
      subscription,
      entitlements,
      already_processed: false,
    };
  }

  downgradeToFree(reason = 'User downgraded to Free plan'): {
    profile: ProfileRecord;
    entitlements: EntitlementSummary;
  } {
    const freePlan = this.plans.find((p) => p.id === 'free') ?? this.plans[0];
    this.profile = { ...this.profile, plan_id: freePlan.id };
    this.subscriptionLifecycleState = 'free';
    this.gracePeriodEndsAt = null;

    const subscription: SubscriptionRecord & { user_id?: string; user_email?: string } = {
      id: `sub-${Date.now()}`,
      user_id: this.profile.user_id,
      user_email: this.profile.email,
      plan_id: freePlan.id,
      gateway: 'free',
      gateway_reference: `SV-DOWNGRADE-${Date.now()}`,
      amount_ngn: 0,
      billing_cycle: 'monthly',
      status: 'active',
      paid_at: new Date().toISOString(),
      expires_at: null,
      verification_note: reason,
    };
    this.subscriptions.unshift(subscription);
    this.syncActiveAccountRecord();

    const entitlements = this.getEntitlements();
    this.addAudit('user', 'subscription_downgraded_free', 'subscriptions', subscription.id, {
      preserved_accounts: entitlements.connected_accounts_count,
      limit_exceeded: entitlements.limit_exceeded,
      native_used_bytes: entitlements.vault_used_bytes,
    }, this.profile.email);

    return { profile: this.profile, entitlements };
  }

  applySubscriptionLifecycle(
    action: 'enter_grace_period' | 'expire_subscription' | 'cancel_subscription' | 'refund_latest' | 'restore_active',
    options?: { isAdmin?: boolean },
  ): EntitlementSummary {
    const currentPlan = this.getActivePlan();
    const latestSubscriptionIndex = this.subscriptions.findIndex(
      (subscription) => subscription.user_id === this.profile.user_id,
    );
    const latestSubscription =
      latestSubscriptionIndex >= 0 ? this.subscriptions[latestSubscriptionIndex] : undefined;
    if (action === 'enter_grace_period') {
      const graceDays = Math.max(7, currentPlan.grace_period_days || 14);
      this.subscriptionLifecycleState = 'grace_period';
      this.gracePeriodEndsAt = new Date(Date.now() + graceDays * 86400_000).toISOString();
      if (latestSubscription) {
        this.subscriptions[latestSubscriptionIndex] = {
          ...latestSubscription,
          status: 'past_due',
          grace_until: this.gracePeriodEndsAt,
        };
      }
      this.addAudit('system', 'subscription_grace_period', 'subscriptions', latestSubscription?.id ?? null, {
        grace_until: this.gracePeriodEndsAt,
      });
    } else if (action === 'expire_subscription') {
      this.subscriptionLifecycleState = 'expired';
      this.gracePeriodEndsAt = null;
      if (latestSubscription) {
        this.subscriptions[latestSubscriptionIndex] = { ...latestSubscription, status: 'expired' };
      }
      this.addAudit('system', 'subscription_expired', 'subscriptions', latestSubscription?.id ?? null, {
        native_files_preserved: this.nativeFiles.length,
        connected_accounts_preserved: this.cloudAccounts.length,
      });
    } else if (action === 'cancel_subscription') {
      this.subscriptionLifecycleState = 'cancelled';
      if (latestSubscription) {
        this.subscriptions[latestSubscriptionIndex] = { ...latestSubscription, status: 'cancelled' };
      }
      this.addAudit('user', 'subscription_cancelled', 'subscriptions', latestSubscription?.id ?? null, {});
    } else if (action === 'refund_latest') {
      this.subscriptionLifecycleState = 'expired';
      if (latestSubscription) {
        this.subscriptions[latestSubscriptionIndex] = {
          ...latestSubscription,
          status: 'refunded',
          verification_note: 'Refunded · Native files preserved under retention policy',
        };
      }
      this.addAudit('system', 'subscription_refunded', 'subscriptions', latestSubscription?.id ?? null, {});
    } else if (action === 'restore_active') {
      if (this.profile.plan_id !== 'free' && !options?.isAdmin) {
        const latestPaid = this.subscriptions.find(
          (s) => s.user_id === this.profile.user_id && s.plan_id === this.profile.plan_id,
        );
        const unexpired =
          latestPaid &&
          latestPaid.status !== 'refunded' &&
          latestPaid.status !== 'cancelled' &&
          latestPaid.expires_at &&
          new Date(latestPaid.expires_at).getTime() > Date.now();
        if (!unexpired) {
          const err = new Error(
            'Paid subscription cannot be restored without an active verified payment or administrator authorization.',
          ) as Error & { statusCode?: number };
          err.statusCode = 403;
          throw err;
        }
      }
      this.subscriptionLifecycleState = this.profile.plan_id === 'free' ? 'free' : 'active';
      this.gracePeriodEndsAt = null;
      if (latestSubscription) {
        this.subscriptions[latestSubscriptionIndex] = { ...latestSubscription, status: 'active' };
      }
      this.addAudit(options?.isAdmin ? 'admin' : 'user', 'subscription_restored', 'subscriptions', latestSubscription?.id ?? null, {});
    }

    this.persistState();
    return this.getEntitlements();
  }

  /* ==========================================================================
     ADMIN SUBSCRIPTION CONFIGURATION
     ========================================================================== */
  assertAdminAccess(adminToken?: string): void {
    if (!this.verifyAdminSession(adminToken)) {
      const err = new Error(
        'Administrator authentication is required to access or modify administrator settings.',
      );
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
  }

  updatePlanConfig(
    planId: string,
    updates: Partial<{
      name: string;
      audience_label: string;
      max_cloud_accounts: number;
      vault_quota_bytes: number;
      price_ngn_monthly: number;
      price_ngn_annual: number;
      grace_period_days: number;
      retention_days: number;
      version_history_days: number;
      duplicate_copy_protection: boolean;
      lossless_dedup_tools: boolean;
      enhanced_recovery: boolean;
      billing_intervals: Array<'monthly' | 'annual'>;
    }>,
    adminToken?: string,
  ): PlanRecord {
    this.assertAdminAccess(adminToken);
    const idx = this.plans.findIndex((p) => p.id === planId);
    if (idx === -1) throw new Error('Plan not found.');
    const current = this.plans[idx];

    const nextMaxAccounts =
      updates.max_cloud_accounts !== undefined
        ? Math.floor(Number(updates.max_cloud_accounts))
        : current.max_cloud_accounts;
    if (!Number.isFinite(nextMaxAccounts) || nextMaxAccounts < 1 || nextMaxAccounts > 500) {
      throw new Error('Connected account limit must be between 1 and 500.');
    }

    const nextQuotaBytes =
      updates.vault_quota_bytes !== undefined
        ? Math.floor(Number(updates.vault_quota_bytes))
        : current.vault_quota_bytes;
    if (!Number.isFinite(nextQuotaBytes) || nextQuotaBytes < 0) {
      throw new Error('Native Sky Vault quota cannot be negative.');
    }

    const nextMonthly =
      updates.price_ngn_monthly !== undefined
        ? Math.floor(Number(updates.price_ngn_monthly))
        : current.price_ngn_monthly;
    const nextAnnual =
      updates.price_ngn_annual !== undefined
        ? Math.floor(Number(updates.price_ngn_annual))
        : current.price_ngn_annual;
    if (nextMonthly < 0 || nextAnnual < 0) {
      throw new Error('Subscription prices cannot be negative.');
    }

    const nextGrace =
      updates.grace_period_days !== undefined
        ? Math.max(0, Math.floor(Number(updates.grace_period_days)))
        : current.grace_period_days;
    const nextRetention =
      updates.retention_days !== undefined
        ? Math.max(0, Math.floor(Number(updates.retention_days)))
        : current.retention_days;

    const updated: PlanRecord = {
      ...current,
      name: updates.name?.trim() || current.name,
      audience_label: updates.audience_label?.trim() || current.audience_label,
      max_cloud_accounts: nextMaxAccounts,
      vault_quota_bytes: nextQuotaBytes,
      price_ngn_monthly: nextMonthly,
      price_ngn_annual: nextAnnual,
      grace_period_days: nextGrace,
      retention_days: nextRetention,
      version_history_days:
        updates.version_history_days !== undefined
          ? Math.max(0, Math.floor(Number(updates.version_history_days)))
          : current.version_history_days,
      duplicate_copy_protection:
        updates.duplicate_copy_protection ?? current.duplicate_copy_protection,
      lossless_dedup_tools: updates.lossless_dedup_tools ?? current.lossless_dedup_tools,
      enhanced_recovery: updates.enhanced_recovery ?? current.enhanced_recovery,
      billing_intervals:
        updates.billing_intervals && updates.billing_intervals.length > 0
          ? updates.billing_intervals
          : current.billing_intervals,
    };

    this.plans[idx] = updated;
    this.addAudit('admin', 'admin_plan_config_updated', 'plans', planId, {
      max_cloud_accounts: updated.max_cloud_accounts,
      vault_quota_bytes: updated.vault_quota_bytes,
      price_ngn_monthly: updated.price_ngn_monthly,
      grace_period_days: updated.grace_period_days,
    });
    return updated;
  }

  createCustomPlan(
    input: {
      id: string;
      name: string;
      tier_code: PlanRecord['tier_code'];
      audience_label: string;
      max_cloud_accounts: number;
      vault_quota_bytes: number;
      price_ngn_monthly: number;
      price_ngn_annual: number;
      grace_period_days: number;
      retention_days: number;
    },
    adminToken?: string,
  ): PlanRecord {
    this.assertAdminAccess(adminToken);
    const cleanId = input.id.toLowerCase().replace(/[^a-z0-9_]/g, '_').trim();
    if (!cleanId || this.plans.some((p) => p.id === cleanId)) {
      throw new Error('Provide a unique alphanumeric plan ID.');
    }
    if (input.max_cloud_accounts < 1 || input.vault_quota_bytes < 0) {
      throw new Error('Account limit must be >= 1 and native storage >= 0.');
    }

    const plan: PlanRecord = {
      id: cleanId,
      tier_code: input.tier_code,
      name: input.name.trim(),
      audience_label: input.audience_label.trim() || 'Custom configured storage tier',
      logo_path:
        input.tier_code === 'diamond'
          ? '/brand/logo-diamond.png'
          : input.tier_code === 'gold'
            ? '/brand/logo-gold.png'
            : '/brand/logo-stone.png',
      logo_alt: `Sky Vault ${input.name.trim()} Tier`,
      vault_quota_bytes: Math.floor(input.vault_quota_bytes),
      max_cloud_accounts: Math.floor(input.max_cloud_accounts),
      price_ngn_monthly: Math.max(0, Math.floor(input.price_ngn_monthly)),
      price_ngn_annual: Math.max(0, Math.floor(input.price_ngn_annual)),
      billing_intervals: ['monthly', 'annual'],
      grace_period_days: Math.max(0, Math.floor(input.grace_period_days)),
      retention_days: Math.max(0, Math.floor(input.retention_days)),
      duplicate_copy_protection: true,
      lossless_dedup_tools: true,
      version_history_days: 90,
      enhanced_recovery: true,
      sort_order: this.plans.length + 1,
    };

    this.plans.push(plan);
    this.addAudit('admin', 'admin_custom_plan_created', 'plans', plan.id, {
      max_cloud_accounts: plan.max_cloud_accounts,
      vault_quota_bytes: plan.vault_quota_bytes,
    });
    return plan;
  }

  /* ==========================================================================
     FILES, BACKUPS, RECOVERY & SVI ACTIONS
     ========================================================================== */
  async uploadFile(input: {
    name: string;
    drawer_slug: DrawerSlug;
    provider: FileLocationProvider;
    cloud_account_id?: string | null;
    mime_type: string;
    content_base64?: string;
    size_bytes?: number;
  }): Promise<{ file: VaultFileRecord; duplicate_skipped: boolean; matched_file?: string }> {
    const cleanName = input.name.replace(/[/\\]/g, '_').trim();
    if (!cleanName) throw new Error('File name is required');

    const rawBytes = input.content_base64
      ? Buffer.from(input.content_base64, 'base64')
      : Buffer.from(`${cleanName}:${input.size_bytes ?? 1024}`);
    const checksum = sha256Hex(rawBytes);
    const sizeBytes = input.content_base64 ? rawBytes.byteLength : Math.max(1, input.size_bytes ?? 1024);
    const plan = this.getActivePlan();

    if (input.provider === 'sky_vault') {
      const nv = await this.uploadNativeFile({
        name: cleanName,
        folder_path: `/${input.drawer_slug}`,
        mime_type: input.mime_type || 'application/octet-stream',
        content: rawBytes,
      });
      const existingDuplicate = this.files.find(
        (f) =>
          f.owner_user_id === this.profile.user_id &&
          !f.is_trashed &&
          f.sha256_checksum === checksum,
      );
      const mirrored: VaultFileRecord = {
        id: nv.id,
        owner_user_id: this.profile.user_id,
        drawer_slug: input.drawer_slug,
        cloud_account_id: null,
        account_label: 'My Sky Vault Storage',
        provider: 'sky_vault',
        remote_path: `${nv.folder_path}/${nv.name}`,
        name: nv.name,
        mime_type: nv.mime_type,
        size_bytes: nv.size_bytes,
        sha256_checksum: nv.sha256_checksum,
        backup_status: 'verified',
        replica_count: existingDuplicate ? existingDuplicate.replica_count + 1 : 1,
        version_number: 1,
        is_trashed: false,
        trashed_at: null,
        modified_at: nv.modified_at,
        preview_note: 'Stored in My Sky Vault Storage · SHA-256 verified',
      };
      this.files.unshift(mirrored);
      this.persistState();
      return {
        file: mirrored,
        duplicate_skipped: Boolean(existingDuplicate && plan.lossless_dedup_tools),
        matched_file: existingDuplicate?.name,
      };
    }

    const account = input.cloud_account_id
      ? this.cloudAccounts.find(
          (a) => a.id === input.cloud_account_id && a.owner_user_id === this.profile.user_id,
        )
      : this.cloudAccounts.find(
          (a) => a.provider === input.provider && a.owner_user_id === this.profile.user_id,
        );

    if (!account) {
      throw new Error(`No connected account found for ${input.provider}. Connect a cloud drive first.`);
    }

    const existingDuplicate = this.files.find(
      (f) =>
        f.owner_user_id === this.profile.user_id &&
        !f.is_trashed &&
        f.sha256_checksum === checksum,
    );
    const newFile: VaultFileRecord = {
      id: `file-${Date.now()}`,
      owner_user_id: this.profile.user_id,
      drawer_slug: input.drawer_slug,
      cloud_account_id: account.id,
      account_label: account.account_label,
      account_email: account.account_email,
      provider: input.provider,
      remote_path: `/SkyVault Uploads/${cleanName}`,
      name: cleanName,
      mime_type: input.mime_type || 'application/octet-stream',
      size_bytes: sizeBytes,
      sha256_checksum: checksum,
      backup_status: 'not_backed_up',
      replica_count: existingDuplicate ? existingDuplicate.replica_count + 1 : 1,
      version_number: 1,
      is_trashed: false,
      trashed_at: null,
      modified_at: new Date().toISOString(),
      preview_note: `Lossless SHA-256 computed${existingDuplicate ? ` · Byte-identical to ${existingDuplicate.name}` : ''}`,
    };

    if (existingDuplicate) {
      this.files = this.files.map((f) =>
        f.owner_user_id === this.profile.user_id && f.sha256_checksum === checksum
          ? { ...f, replica_count: f.replica_count + 1 }
          : f,
      );
    }

    this.files.unshift(newFile);
    this.addAudit('user', 'file_uploaded', 'files', newFile.id, {
      name: cleanName,
      provider: input.provider,
      account_id: account.id,
      sha256: checksum,
      size_bytes: sizeBytes,
    });

    return {
      file: newFile,
      duplicate_skipped: Boolean(existingDuplicate && plan.lossless_dedup_tools),
      matched_file: existingDuplicate?.name,
    };
  }

  renameFile(fileId: string, newName: string, actor: AuditLogRecord['actor'] = 'user'): VaultFileRecord {
    const clean = newName.replace(/[/\\]/g, '_').trim();
    if (!clean) throw new Error('New file name cannot be empty');
    const idx = this.files.findIndex(
      (f) => f.id === fileId && f.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('File not found');
    const current = this.files[idx];
    const parentDir = current.remote_path.slice(0, current.remote_path.lastIndexOf('/') + 1);
    const updated: VaultFileRecord = {
      ...current,
      name: clean,
      remote_path: `${parentDir}${clean}`,
      modified_at: new Date().toISOString(),
    };
    this.files[idx] = updated;
    this.addAudit(actor, 'file_renamed', 'files', fileId, { from: current.name, to: clean });
    return updated;
  }

  moveFile(
    fileId: string,
    targetDrawer: DrawerSlug,
    targetPath?: string,
    actor: AuditLogRecord['actor'] = 'user',
  ): VaultFileRecord {
    const idx = this.files.findIndex(
      (f) => f.id === fileId && f.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('File not found');
    const current = this.files[idx];
    const cleanPath = targetPath?.trim()
      ? targetPath.startsWith('/')
        ? targetPath.trim()
        : `/${targetPath.trim()}`
      : `/${targetDrawer.charAt(0).toUpperCase() + targetDrawer.slice(1)}/${current.name}`;
    const updated: VaultFileRecord = {
      ...current,
      drawer_slug: targetDrawer,
      remote_path: cleanPath,
      modified_at: new Date().toISOString(),
    };
    this.files[idx] = updated;
    this.addAudit(actor, 'file_moved', 'files', fileId, {
      drawer: targetDrawer,
      remote_path: cleanPath,
    });
    return updated;
  }

  trashOrRestoreFile(
    fileId: string,
    trashed: boolean,
    confirmOnlyCopy = false,
    actor: AuditLogRecord['actor'] = 'user',
  ): VaultFileRecord {
    const idx = this.files.findIndex(
      (f) => f.id === fileId && f.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('File not found');
    const current = this.files[idx];

    if (trashed && current.replica_count <= 1 && !confirmOnlyCopy) {
      throw new Error(
        `Single-copy safeguard: "${current.name}" has only 1 known copy (${current.backup_status}). Confirm safeguard override or back it up before trashing.`,
      );
    }

    const updated: VaultFileRecord = {
      ...current,
      is_trashed: trashed,
      trashed_at: trashed ? new Date().toISOString() : null,
    };
    this.files[idx] = updated;
    this.addAudit(actor, trashed ? 'file_trashed' : 'file_restored', 'files', fileId, {
      name: current.name,
    });
    return updated;
  }

  permanentlyDeleteFile(fileId: string, confirmOnlyCopy = false): { deleted_id: string } {
    const idx = this.files.findIndex(
      (f) => f.id === fileId && f.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('File not found');
    const target = this.files[idx];
    if (!target.is_trashed) {
      throw new Error('Move the file to Trash before permanent deletion.');
    }
    if (target.replica_count <= 1 && !confirmOnlyCopy) {
      throw new Error(
        `Cannot permanently delete "${target.name}" because it is the user's only copy without explicit recovery confirmation.`,
      );
    }
    this.files.splice(idx, 1);
    this.addAudit('user', 'file_permanently_deleted', 'files', fileId, { name: target.name });
    return { deleted_id: fileId };
  }

  retryFailedBackup(runId: string): BackupRunRecord {
    const idx = this.backupRuns.findIndex(
      (r) => r.id === runId && r.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('Backup run not found');

    const retried: BackupRunRecord = {
      id: `run-${Date.now()}`,
      owner_user_id: this.profile.user_id,
      device_name: this.backupRuns[idx].device_name,
      window_label: 'Manual Retry',
      status: 'verified',
      files_processed: 1,
      bytes_transferred: this.backupRuns[idx].bytes_transferred || 12_400_000,
      bytes_saved_dedup: 0,
      error_message: null,
      started_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    };
    this.files = this.files.map((f) =>
      f.owner_user_id === this.profile.user_id && f.backup_status === 'failed'
        ? { ...f, backup_status: 'verified' }
        : f,
    );
    this.backupRuns.unshift(retried);
    this.addAudit('user', 'backup_retried', 'backup_runs', retried.id, { original_run_id: runId });
    return retried;
  }

  addBackupExclusion(folderPath: string, reason: string): BackupExclusionRecord {
    const clean = folderPath.trim();
    if (!clean.startsWith('/')) {
      throw new Error('Exclusion path must start with "/" (e.g. /Downloads/Temp).');
    }
    const item: BackupExclusionRecord = {
      id: `excl-${Date.now()}`,
      owner_user_id: this.profile.user_id,
      folder_path: clean,
      reason: reason.trim() || 'User excluded',
      created_at: new Date().toISOString(),
    };
    this.backupExclusions.unshift(item);
    this.addAudit('user', 'backup_exclusion_added', 'backup_exclusions', item.id, { folder_path: clean });
    return item;
  }

  removeBackupExclusion(exclusionId: string): void {
    const idx = this.backupExclusions.findIndex(
      (e) => e.id === exclusionId && e.owner_user_id === this.profile.user_id,
    );
    if (idx === -1) throw new Error('Exclusion rule not found');
    const [removed] = this.backupExclusions.splice(idx, 1);
    this.addAudit('user', 'backup_exclusion_removed', 'backup_exclusions', exclusionId, {
      folder_path: removed.folder_path,
    });
  }

  createRecoveryJob(input: {
    target_type: RecoveryJobRecord['target_type'];
    target_provider: FileLocationProvider | null;
    file_ids: string[];
  }): { job: RecoveryJobRecord; manifest: Array<{ id: string; name: string; sha256_checksum: string; size_bytes: number }> } {
    const selected = this.files.filter(
      (f) =>
        f.owner_user_id === this.profile.user_id &&
        input.file_ids.includes(f.id) &&
        !f.is_trashed,
    );
    if (selected.length === 0) {
      throw new Error('Select at least one active file for recovery.');
    }
    const totalBytes = selected.reduce((sum, f) => sum + f.size_bytes, 0);
    const allVerified = selected.every((f) => /^[a-f0-9]{64}$/i.test(f.sha256_checksum));

    const job: RecoveryJobRecord = {
      id: `rec-${Date.now()}`,
      owner_user_id: this.profile.user_id,
      target_type: input.target_type,
      target_provider: input.target_provider,
      file_ids: selected.map((f) => f.id),
      file_count: selected.length,
      total_bytes: totalBytes,
      checksum_verified: allVerified,
      status: allVerified ? 'completed' : 'failed',
      created_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    };

    if (input.target_type === 'integrity_check' && allVerified) {
      this.files = this.files.map((f) =>
        f.owner_user_id === this.profile.user_id &&
        input.file_ids.includes(f.id) &&
        f.backup_status === 'not_backed_up'
          ? { ...f, backup_status: 'verified', replica_count: Math.max(2, f.replica_count) }
          : f,
      );
    }

    this.recoveryJobs.unshift(job);
    this.addAudit('user', 'recovery_job_executed', 'recovery_jobs', job.id, {
      target_type: input.target_type,
      file_count: job.file_count,
      checksum_verified: job.checksum_verified,
    });

    return {
      job,
      manifest: selected.map((f) => ({
        id: f.id,
        name: f.name,
        sha256_checksum: f.sha256_checksum,
        size_bytes: f.size_bytes,
      })),
    };
  }

  registerPendingSviAction(action: Omit<PendingSviAction, 'action_id'>): PendingSviAction {
    const actionId = `svi-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const full: PendingSviAction = {
      ...action,
      action_id: actionId,
      owner_user_id: this.profile.user_id,
    };
    this.pendingSviActions.set(actionId, full);
    this.persistState();
    return full;
  }

  async confirmSviAction(actionId: string): Promise<{
    action: PendingSviAction;
    result?: unknown;
    navigate_to?: string;
    open_provider_id?: CloudProvider;
    open_registration_url?: string;
  }> {
    const pending = this.pendingSviActions.get(actionId);
    if (!pending || pending.owner_user_id !== this.profile.user_id) {
      throw new Error('Pending action not found or already processed.');
    }
    if (pending.blocked_reason) {
      throw new Error(pending.blocked_reason);
    }

    this.pendingSviActions.delete(actionId);
    this.persistState();

    if (pending.action_type === 'rename_file') {
      if (pending.file_id.startsWith('pfile-')) {
        const result = pooledStore.renamePooledFile(
          pending.file_id,
          this.profile.user_id,
          pending.params.new_name,
        );
        this.addAudit('svi', 'simulated_file_renamed', 'pooled_files', pending.file_id, {
          new_name: pending.params.new_name,
        });
        return { action: pending, result };
      }
      const result = this.renameFile(pending.file_id, pending.params.new_name, 'svi');
      return { action: pending, result };
    }
    if (pending.action_type === 'move_file') {
      if (pending.file_id.startsWith('pfile-')) {
        const result = pooledStore.updatePooledFileLocation(pending.file_id, this.profile.user_id, {
          drawerSlug: pending.params.target_drawer as DrawerSlug,
          remotePath: pending.params.target_path,
        });
        this.addAudit('svi', 'simulated_file_moved', 'pooled_files', pending.file_id, {
          drawer: pending.params.target_drawer,
        });
        return { action: pending, result };
      }
      const result = this.moveFile(
        pending.file_id,
        pending.params.target_drawer as DrawerSlug,
        pending.params.target_path,
        'svi',
      );
      return { action: pending, result };
    }
    if (pending.action_type === 'trash_file') {
      const result = this.trashOrRestoreFile(pending.file_id, true, false, 'svi');
      return { action: pending, result };
    }
    if (pending.action_type === 'disconnect_account') {
      const result = await this.disconnectCloudAccountById(pending.file_id, 'svi');
      return { action: pending, result };
    }
    if (pending.action_type === 'connect_provider' || pending.action_type === 'create_provider_account') {
      const providerId = pending.params.provider_id as CloudProvider;
      this.addAudit('svi', 'svi_connect_workflow_opened', 'providers', providerId, {});
      return {
        action: pending,
        navigate_to: 'discover',
        open_provider_id: providerId,
      };
    }
    if (pending.action_type === 'upgrade_plan') {
      this.addAudit('svi', 'svi_upgrade_guided', 'plans', pending.params.target_plan_id ?? null, {});
      return {
        action: pending,
        navigate_to: 'plans',
      };
    }

    throw new Error('Unsupported SVI action type');
  }

  cancelSviAction(actionId: string): void {
    const pending = this.pendingSviActions.get(actionId);
    if (pending?.owner_user_id === this.profile.user_id) {
      this.addAudit('user', 'svi_action_cancelled', 'svi_actions', pending.file_id, {
        action_type: pending.action_type,
      });
      this.pendingSviActions.delete(actionId);
    }
  }

  recordSviQuery(promptLength: number, toolsUsed: string[]): void {
    this.addAudit('svi', 'svi_query', 'svi_conversations', null, {
      prompt_length: promptLength,
      tools_used: toolsUsed,
    });
  }
}

export const workspaceStore = new WorkspaceStore();
