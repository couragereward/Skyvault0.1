export type ThemePreference = 'light' | 'dark' | 'system';
export type PlanId = string;
export type TierCode = 'stone' | 'gold' | 'diamond';
export type DrawerSlug = 'photos' | 'videos' | 'music' | 'documents' | 'other';

export type ActiveCloudProvider = 'google_drive' | 'dropbox' | 'onedrive' | 'box';

export type CloudProvider = ActiveCloudProvider;

export type FileLocationProvider = CloudProvider | 'sky_vault' | 'skyvault_paid' | 'starter';
export type BackupStatus = 'verified' | 'waiting_wifi' | 'not_backed_up' | 'failed';
export type AccountStatus = 'connected' | 'warning' | 'disconnected' | 'pending' | 'expired' | 'legacy';
export type PaymentGateway = 'paystack' | 'flutterwave' | 'free';

export type ProviderCategory = 'consumer' | 'enterprise' | 'object_storage' | 'privacy';
export type ProviderIntegrationState = 'ready' | 'disabled_by_admin';
export type ProviderAuthMethod = 'simulation';

export type SimulatedProviderHealth = 'active' | 'rate_limited' | 'offline' | 'full';

export interface SimulatedProviderPolicy {
  provider_id: ActiveCloudProvider;
  display_name: string;
  enabled: boolean;
  default_quota_bytes: number;
  simulated_state: SimulatedProviderHealth;
  updated_at: string;
}

export interface SystemSettingsConfig {
  simulation_mode: boolean;
  simulation_banner_text: string;
  maintenance_mode: boolean;
  starter_storage_enabled: boolean;
  starter_default_quota_bytes: number;
  max_free_accounts_per_provider: number;
  default_replication_enabled: boolean;
  default_overflow_enabled: boolean;
  updated_at: string;
}

export interface ProviderCapabilities {
  list_files: boolean;
  upload_files: boolean;
  download_files: boolean;
  delete_files: boolean;
  create_folders: boolean;
  move_files: boolean;
  share_links: boolean;
  search: boolean;
  sync: boolean;
  storage_quota: boolean;
  multi_account: boolean;
}

export interface StorageProviderDefinition {
  id: ActiveCloudProvider;
  name: string;
  short_name: string;
  is_default: boolean;
  default_order: number;
  category: ProviderCategory;
  description: string;
  integration_state: ProviderIntegrationState;
  status_label: string;
  auth_method: ProviderAuthMethod;
  supports_create_account: boolean;
  enabled: boolean;
  simulated_state: SimulatedProviderHealth;
  registration_url: string;
  registration_steps: string[];
  developer_docs_url: string;
  permission_summary: string;
  requested_scopes: string[];
  required_env_vars: string[];
  missing_env_vars: string[];
  limitation_reason: string | null;
  typical_free_quota_bytes: number;
  typical_free_quota_hint: string;
  default_endpoint_hint?: string;
  default_region?: string;
  capabilities: ProviderCapabilities;
}

export interface PlanRecord {
  id: PlanId;
  tier_code: TierCode;
  name: string;
  audience_label: string;
  logo_path: string;
  logo_alt: string;
  vault_quota_bytes: number;
  max_cloud_accounts: number;
  price_ngn_monthly: number;
  price_ngn_annual: number;
  billing_intervals: Array<'monthly' | 'annual'>;
  grace_period_days: number;
  retention_days: number;
  duplicate_copy_protection: boolean;
  lossless_dedup_tools: boolean;
  version_history_days: number;
  enhanced_recovery: boolean;
  sort_order: number;
}

export interface EntitlementSummary {
  plan_id: PlanId;
  plan_name: string;
  max_cloud_accounts: number;
  connected_accounts_count: number;
  remaining_account_slots: number;
  limit_exceeded: boolean;
  excess_account_count: number;
  vault_quota_bytes: number;
  vault_used_bytes: number;
  vault_remaining_bytes: number;
  vault_usage_percent: number;
  has_native_vault_access: boolean;
  subscription_status: 'active' | 'grace_period' | 'expired' | 'cancelled' | 'free';
  over_vault_quota: boolean;
  renewal_date: string | null;
  grace_period_ends_at: string | null;
  retention_policy_summary: string;
}

export interface ProfileRecord {
  user_id: string;
  email: string;
  full_name: string;
  role: 'user' | 'admin';
  plan_id: PlanId;
  theme_preference: ThemePreference;
  vault_used_bytes: number;
  account_status?: 'active' | 'suspended';
  quota_override_bytes?: number | null;
}

export interface SubscriptionRecord {
  id: string;
  plan_id: PlanId;
  gateway: PaymentGateway;
  gateway_reference: string;
  amount_ngn: number;
  billing_cycle: 'monthly' | 'annual';
  status: 'active' | 'past_due' | 'cancelled' | 'pending' | 'refunded' | 'expired';
  paid_at: string;
  expires_at: string | null;
  grace_until?: string | null;
  verification_note?: string;
}

export interface CloudAccountRecord {
  id: string;
  owner_user_id?: string;
  provider: CloudProvider;
  account_label: string;
  account_email: string;
  external_account_id?: string;
  connection_source: 'simulated_engine';
  is_simulated: boolean;
  quota_total_bytes: number | null;
  quota_used_bytes: number;
  status: AccountStatus;
  health_note: string;
  last_sync_at: string | null;
  granted_scopes: string[];
  supported_operations: ProviderCapabilities;
  token_expires_at: string | null;
  feature_flag_enabled?: boolean;
  is_legacy?: boolean;
}

export interface NativeVaultFolderRecord {
  id: string;
  owner_user_id?: string;
  path: string;
  name: string;
  parent_path: string;
  created_at: string;
}

export interface NativeVaultFileRecord {
  id: string;
  owner_user_id?: string;
  name: string;
  folder_path: string;
  mime_type: string;
  size_bytes: number;
  sha256_checksum: string;
  backup_status: BackupStatus;
  sync_status: 'synced' | 'queued' | 'error';
  version_number: number;
  created_at: string;
  modified_at: string;
}

export interface NativeStorageState {
  total_quota_bytes: number;
  used_bytes: number;
  remaining_bytes: number;
  usage_percent: number;
  over_quota: boolean;
  subscription_status: EntitlementSummary['subscription_status'];
  grace_period_ends_at: string | null;
  folders: NativeVaultFolderRecord[];
  files: NativeVaultFileRecord[];
  recent_activity: AuditLogRecord[];
}

export interface DrawerRecord {
  slug: DrawerSlug;
  label: string;
  sort_order: number;
}

export interface VaultFileRecord {
  id: string;
  owner_user_id?: string;
  drawer_slug: DrawerSlug;
  cloud_account_id: string | null;
  account_label?: string;
  account_email?: string;
  provider: FileLocationProvider;
  remote_path: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  sha256_checksum: string;
  backup_status: BackupStatus;
  replica_count: number;
  version_number: number;
  is_trashed: boolean;
  trashed_at: string | null;
  modified_at: string;
  preview_note?: string;
  is_live_remote?: boolean;
  remote_file_id?: string;
  is_legacy?: boolean;
}

export interface BackupRunRecord {
  id: string;
  owner_user_id?: string;
  device_name: string;
  window_label: '08:00 AM Window' | '08:00 PM Window' | 'Manual Retry';
  status: 'verified' | 'waiting_wifi' | 'failed' | 'running';
  files_processed: number;
  bytes_transferred: number;
  bytes_saved_dedup: number;
  error_message: string | null;
  started_at: string;
  completed_at: string | null;
}

export interface BackupExclusionRecord {
  id: string;
  owner_user_id?: string;
  folder_path: string;
  reason: string;
  created_at: string;
}

export interface RecoveryJobRecord {
  id: string;
  owner_user_id?: string;
  target_type: 'restore_to_account' | 'download_pc' | 'integrity_check';
  target_provider: FileLocationProvider | null;
  file_ids: string[];
  file_count: number;
  total_bytes: number;
  checksum_verified: boolean;
  status: 'queued' | 'verifying' | 'completed' | 'failed';
  created_at: string;
  completed_at: string | null;
}

export interface AuditLogRecord {
  id: string;
  actor: 'user' | 'svi' | 'system' | 'android_worker' | 'admin';
  action: string;
  resource_type: string;
  resource_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  user_email?: string;
}

export type PendingSviActionType =
  | 'rename_file'
  | 'move_file'
  | 'trash_file'
  | 'connect_provider'
  | 'create_provider_account'
  | 'disconnect_account'
  | 'upgrade_plan';

export interface PendingSviAction {
  action_id: string;
  owner_user_id?: string;
  action_type: PendingSviActionType;
  file_id: string;
  file_name: string;
  summary: string;
  params: Record<string, string>;
  blocked_reason?: string;
}

export interface SviMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tools_used: string[];
  pending_action?: PendingSviAction | null;
  created_at: string;
}

export interface IntegrationStatusItem {
  key: string;
  name: string;
  state: 'IMPLEMENTED' | 'ACTIVE' | 'SANDBOX' | 'SIMULATION' | 'PENDING' | 'ANDROID_APP';
  detail: string;
}

export interface GatewayAvailability {
  paystack_configured: boolean;
  paystack_mode?: 'test' | 'live' | 'simulation';
  flutterwave_configured: boolean;
  flutterwave_mode?: 'live' | 'simulation';
  simulation_mode: boolean;
  public_app_url: string;
}

export interface WorkspacePayload {
  mode: 'simulation';
  public_demo_mode: boolean;
  demo_notice: string;
  legacy_migration_notice?: string | null;
  feature_flags: {
    simulation_mode: boolean;
    skyvault_s3_configured: boolean;
    starter_storage_enabled: boolean;
    starter_s3_configured: boolean;
    starter_quota_bytes: number;
    gemini_configured: boolean;
  };
  profile: ProfileRecord;
  entitlements: EntitlementSummary;
  providers: StorageProviderDefinition[];
  plans: PlanRecord[];
  subscriptions: SubscriptionRecord[];
  gateway_availability: GatewayAvailability;
  cloud_accounts: CloudAccountRecord[];
  native_storage: NativeStorageState;
  drawers: DrawerRecord[];
  files: VaultFileRecord[];
  backup_runs: BackupRunRecord[];
  backup_exclusions: BackupExclusionRecord[];
  recovery_jobs: RecoveryJobRecord[];
  audit_log: AuditLogRecord[];
  integrations: IntegrationStatusItem[];
}

/* ==========================================================================
   ADMINISTRATION CONSOLE PAYLOAD TYPES
   ========================================================================== */
export interface AdminUserSummary {
  user_id: string;
  email: string;
  full_name: string;
  plan_id: PlanId;
  subscription_status: EntitlementSummary['subscription_status'];
  account_status: 'active' | 'suspended';
  vault_used_bytes: number;
  quota_override_bytes: number | null;
  connected_accounts_count: number;
  pooled_used_bytes: number;
  pooled_file_count: number;
  created_at: string;
  last_active_at: string;
}

export interface AdminOverviewPayload {
  admin_identifier: string;
  recovery_email: string;
  claimed_at: string | null;
  gemini_configured: boolean;
  firebase_project_id: string;
  users: AdminUserSummary[];
  plans: PlanRecord[];
  subscriptions: Array<SubscriptionRecord & { user_id: string; user_email: string }>;
  provider_policies: SimulatedProviderPolicy[];
  system_settings: SystemSettingsConfig;
  audit_log: AuditLogRecord[];
}

/* ==========================================================================
   POOLED STORAGE ACCOUNTS & COMBINED DRIVE EXTENSION TYPES
   ========================================================================== */
export type PooledProviderId =
  | 'google_drive'
  | 'dropbox'
  | 'onedrive'
  | 'box'
  | 'starter'
  | 'skyvault_paid';

export type PooledS3PresetId = null;
export type PooledAccountStatus =
  | 'awaiting_credentials'
  | 'active'
  | 'full'
  | 'error'
  | 'disabled'
  | 'rate_limited'
  | 'offline'
  | 'unavailable';
export type PooledFileStatus = 'active' | 'unavailable' | 'uploading';

export interface PooledAccountView {
  id: string;
  provider: PooledProviderId;
  preset: PooledS3PresetId;
  label: string;
  accountAlias: string;
  isSimulated: boolean;
  priority: number;
  quotaBytes: number;
  usedBytes: number;
  reservedBytes: number;
  freeBytes: number;
  disabled: boolean;
  status: PooledAccountStatus;
  statusMessage: string | null;
  isDefaultSlot?: boolean;
  suggestedQuotaBytes?: number;
  suggestedQuotaHint?: string;
  credentialHints: Record<string, string>;
  lastSyncedAt: string | null;
  lastCheckedAt?: string | null;
  createdAt: string;
}

export interface PooledFileView {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  drawerSlug: DrawerSlug;
  remotePath: string;
  accountId: string;
  accountLabel: string;
  provider: PooledProviderId;
  preset: PooledS3PresetId;
  isSimulated: boolean;
  hasReplica: boolean;
  replicaAccountLabel: string | null;
  isChunked: boolean;
  chunkCount: number;
  status: PooledFileStatus;
  checksumSha256: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PooledUserSettings {
  replicationEnabled: boolean;
  skyvaultOverflowEnabled: boolean;
}

export interface PooledStorageSummary {
  totalQuotaBytes: number;
  totalUsedBytes: number;
  totalReservedBytes: number;
  totalFreeBytes: number;
  accountCount: number;
  activeAccountCount: number;
  fileCount: number;
  maxFreeAccountsPerProvider: number;
  encryptionConfigured: boolean;
  skyvaultS3Configured: boolean;
  starterStorageEnabled?: boolean;
  starterS3Configured?: boolean;
  starterQuotaBytes?: number;
  simulationMode: boolean;
  settings: PooledUserSettings;
}
