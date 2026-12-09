import type {
  ActiveCloudProvider,
  CloudProvider,
  SimulatedProviderPolicy,
  StorageProviderDefinition,
} from '../../src/types/skyvault.ts';
import { POOLED_ALL_PROVIDER_PRESETS } from '../pooled/types.ts';

function specFromPreset(
  id: ActiveCloudProvider,
  opts: {
    short_name: string;
    default_order: number;
    category: StorageProviderDefinition['category'];
    description: string;
    developer_docs_url: string;
    permission_summary: string;
    requested_scopes: string[];
    policy?: SimulatedProviderPolicy;
  },
): StorageProviderDefinition {
  const preset = POOLED_ALL_PROVIDER_PRESETS.find((p) => p.id === id);
  const enabled = opts.policy ? opts.policy.enabled : true;
  const simulatedState = opts.policy ? opts.policy.simulated_state : 'active';
  const defaultQuota = opts.policy?.default_quota_bytes ?? preset?.typicalFreeQuotaBytes ?? 10 * 1024 * 1024 * 1024;
  const gbLabel = Math.max(1, Math.round(defaultQuota / (1024 * 1024 * 1024)));

  return {
    id,
    name: preset?.name ?? opts.short_name,
    short_name: opts.short_name,
    is_default: true,
    default_order: opts.default_order,
    category: opts.category,
    description: opts.description,
    integration_state: enabled ? 'ready' : 'disabled_by_admin',
    status_label: !enabled
      ? 'Disabled by Administrator'
      : simulatedState === 'active'
        ? 'Cloud Pool · Ready'
        : `Cloud Pool · ${simulatedState.replace('_', ' ')}`,
    auth_method: 'simulation',
    supports_create_account: true,
    enabled,
    simulated_state: simulatedState,
    registration_url: '',
    registration_steps: [
      `Select ${opts.short_name} to provision a Firebase-backed storage drive.`,
      'Choose an account label, display alias, and configurable storage capacity.',
      'Upload, download, rename, move, delete, and search real files immediately without third-party API keys.',
    ],
    developer_docs_url: opts.developer_docs_url,
    permission_summary: opts.permission_summary,
    requested_scopes: opts.requested_scopes,
    required_env_vars: [],
    missing_env_vars: [],
    limitation_reason: enabled ? null : 'Temporarily disabled in Administrator Console.',
    typical_free_quota_bytes: defaultQuota,
    typical_free_quota_hint: `${gbLabel} GB quota (configurable)`,
    default_endpoint_hint: preset?.defaultEndpointHint,
    default_region: 'default',
    capabilities: {
      list_files: true,
      upload_files: true,
      download_files: true,
      delete_files: true,
      create_folders: true,
      move_files: true,
      share_links: true,
      search: true,
      sync: true,
      storage_quota: true,
      multi_account: true,
    },
  };
}

export function listProviderDefinitions(
  policies?: SimulatedProviderPolicy[],
): StorageProviderDefinition[] {
  const byId = new Map((policies ?? []).map((p) => [p.provider_id, p]));
  const defs: StorageProviderDefinition[] = [
    specFromPreset('google_drive', {
      short_name: 'Google Drive',
      default_order: 1,
      category: 'consumer',
      description:
        'Google Drive storage environment backed by Sky Vault development storage. Supports full file upload, download, rename, move, delete, search, and folder organization without external OAuth credentials.',
      developer_docs_url: '',
      permission_summary:
        'Operates within Sky Vault Storage Engine with isolated per-account storage namespaces.',
      requested_scopes: ['drive.read', 'drive.write', 'drive.organize'],
      policy: byId.get('google_drive'),
    }),
    specFromPreset('dropbox', {
      short_name: 'Dropbox',
      default_order: 2,
      category: 'consumer',
      description:
        'Dropbox cloud drive environment with configurable storage capacity and connection state controls for overflow and failover.',
      developer_docs_url: '',
      permission_summary:
        'Operates within Sky Vault Storage Engine without Dropbox API tokens.',
      requested_scopes: ['dropbox.files', 'dropbox.quota'],
      policy: byId.get('dropbox'),
    }),
    specFromPreset('onedrive', {
      short_name: 'Microsoft OneDrive',
      default_order: 3,
      category: 'consumer',
      description:
        'Microsoft OneDrive environment supporting real byte persistence, SHA-256 verification, drawer categorization, and pooled overflow.',
      developer_docs_url: '',
      permission_summary:
        'Operates within Sky Vault Storage Engine without Microsoft Entra / OneDrive client secrets.',
      requested_scopes: ['onedrive.readwrite', 'onedrive.sync'],
      policy: byId.get('onedrive'),
    }),
    specFromPreset('box', {
      short_name: 'Box',
      default_order: 4,
      category: 'enterprise',
      description:
        'Box enterprise drive workspace for cross-provider replication, chunked upload splitting, and seamless file movement.',
      developer_docs_url: '',
      permission_summary:
        'Operates within Sky Vault Storage Engine without Box developer credentials.',
      requested_scopes: ['box.files', 'box.folders'],
      policy: byId.get('box'),
    }),
  ];

  return defs;
}

export function getProviderDefinition(
  providerId: CloudProvider,
  policies?: SimulatedProviderPolicy[],
): StorageProviderDefinition | undefined {
  return listProviderDefinitions(policies).find((p) => p.id === providerId);
}
