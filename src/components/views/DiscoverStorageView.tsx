import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  Link2,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  PooledPresetsPayload,
  PooledProviderPresetInfo,
  PooledStatePayload,
  SimulatedConnectionInput,
} from '../../hooks/useWorkspace';
import { CAPABILITY_LABELS, CATEGORY_LABELS, formatBytes } from '../../lib/constants';
import type {
  ActiveCloudProvider,
  CloudProvider,
  ProviderCategory,
  SimulatedProviderHealth,
  StorageProviderDefinition,
  WorkspacePayload,
} from '../../types/skyvault';
import type { NavSection } from '../AppShell';
import { ProviderLogo } from '../ProviderLogo';
import { StatusBadge } from '../StatusBadge';

const RECENT_PROVIDERS_KEY = 'skyvault.recent_providers';
const GB = 1024 * 1024 * 1024;

const SEARCH_SUGGESTIONS = ['Google Drive', 'Dropbox', 'OneDrive', 'Box'];

const SIMULATED_STATE_OPTIONS: Array<{ value: SimulatedProviderHealth; label: string }> = [
  { value: 'active', label: 'Active (Healthy Read/Write)' },
  { value: 'rate_limited', label: 'Rate Limited (HTTP 429)' },
  { value: 'offline', label: 'Offline (Unavailable)' },
  { value: 'full', label: 'Full Quota (Overflow Trigger)' },
];

interface DiscoverStorageViewProps {
  workspace: WorkspacePayload;
  pooledState: PooledStatePayload | null;
  pooledPresets: PooledPresetsPayload | null;
  focusedProviderId?: CloudProvider | null;
  onConsumeFocusedProvider?: () => void;
  onNavigate: (section: NavSection) => void;
  onTestPooledConnection: (payload: {
    provider: ActiveCloudProvider;
    accountAlias?: string;
    simulatedState?: SimulatedProviderHealth;
  }) => Promise<{
    ok: boolean;
    message: string;
    detectedUsedBytes?: number;
    detectedTotalBytes?: number;
  }>;
  onConnectPooledAccount: (payload: SimulatedConnectionInput) => Promise<{
    warning: string | null;
    probeMessage: string;
  }>;
}

export function DiscoverStorageView({
  workspace,
  pooledState,
  pooledPresets,
  focusedProviderId,
  onConsumeFocusedProvider,
  onNavigate,
  onTestPooledConnection,
  onConnectPooledAccount,
}: DiscoverStorageViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ProviderCategory>('all');
  const [recentIds, setRecentIds] = useState<ActiveCloudProvider[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_PROVIDERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.slice(0, 4);
      }
    } catch {
      // Ignore storage access restrictions
    }
    return [];
  });

  const [detailProvider, setDetailProvider] = useState<StorageProviderDefinition | null>(null);
  const [detailTab, setDetailTab] = useState<'overview' | 'connect'>('overview');

  const [accountLabel, setAccountLabel] = useState('');
  const [accountAlias, setAccountAlias] = useState('');
  const [quotaGb, setQuotaGb] = useState('15');
  const [simulatedState, setSimulatedState] = useState<SimulatedProviderHealth>('active');

  const [probeBusy, setProbeBusy] = useState(false);
  const [connectBusy, setConnectBusy] = useState(false);
  const [bannerFeedback, setBannerFeedback] = useState<{
    tone: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const { entitlements, providers } = workspace;
  const pooledAccounts = useMemo(() => pooledState?.accounts ?? [], [pooledState?.accounts]);
  const maxFreePerProvider =
    pooledPresets?.maxFreeAccountsPerProvider ??
    pooledState?.summary.maxFreeAccountsPerProvider ??
    2;
  const atAccountLimit = entitlements.connected_accounts_count >= entitlements.max_cloud_accounts;

  const presetById = useMemo(() => {
    const map = new Map<string, PooledProviderPresetInfo>();
    for (const p of pooledPresets?.presets ?? []) {
      map.set(p.id, p);
    }
    return map;
  }, [pooledPresets]);

  function recordRecentView(providerId: ActiveCloudProvider) {
    setRecentIds((prev) => {
      const next = [providerId, ...prev.filter((id) => id !== providerId)].slice(0, 4);
      try {
        window.localStorage.setItem(RECENT_PROVIDERS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  function defaultAliasForProvider(id: ActiveCloudProvider): string {
    const cleanEmail = workspace.profile.email.trim();
    if (cleanEmail.includes('@')) {
      const [local, domain] = cleanEmail.split('@');
      return `${local}+${id.replace(/_/g, '')}@${domain}`;
    }
    return `sim-${id}@skyvault.local`;
  }

  function openProviderModal(
    provider: StorageProviderDefinition,
    initialTab: 'overview' | 'connect' = 'overview',
  ) {
    recordRecentView(provider.id);
    setDetailProvider(provider);
    setDetailTab(initialTab);

    const presetInfo = presetById.get(provider.id);
    const defaultGb = Math.max(
      1,
      Math.round((presetInfo?.typicalFreeQuotaBytes ?? provider.typical_free_quota_bytes) / GB),
    );
    const existingCount = pooledAccounts.filter((a) => a.provider === provider.id).length;

    setAccountLabel(`${provider.short_name} (#${existingCount + 1})`);
    setAccountAlias(defaultAliasForProvider(provider.id));
    setQuotaGb(String(defaultGb));
    setSimulatedState(provider.simulated_state ?? 'active');
    setBannerFeedback(null);
  }

  useEffect(() => {
    if (focusedProviderId) {
      const found = providers.find((p) => p.id === focusedProviderId);
      if (found) {
        openProviderModal(found, 'connect');
      }
      onConsumeFocusedProvider?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedProviderId]);

  const connectedCountByProvider = useMemo(() => {
    const map = new Map<ActiveCloudProvider, number>();
    for (const acc of pooledAccounts) {
      if (
        acc.provider === 'google_drive' ||
        acc.provider === 'dropbox' ||
        acc.provider === 'onedrive' ||
        acc.provider === 'box'
      ) {
        map.set(acc.provider, (map.get(acc.provider) ?? 0) + 1);
      }
    }
    return map;
  }, [pooledAccounts]);

  const filteredProviders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return providers
      .filter((p) => categoryFilter === 'all' || p.category === categoryFilter)
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.short_name.toLowerCase().includes(q) ||
          p.description.toLowerCase().includes(q) ||
          CATEGORY_LABELS[p.category].toLowerCase().includes(q) ||
          p.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.default_order - b.default_order);
  }, [providers, searchQuery, categoryFilter]);

  const recentlyViewedDefs = useMemo(
    () =>
      recentIds
        .map((id) => providers.find((p) => p.id === id))
        .filter((p): p is StorageProviderDefinition => Boolean(p)),
    [recentIds, providers],
  );

  async function handleTestConnection() {
    if (!detailProvider) return;
    setProbeBusy(true);
    setBannerFeedback(null);
    try {
      const res = await onTestPooledConnection({
        provider: detailProvider.id,
        accountAlias: accountAlias.trim() || undefined,
        simulatedState,
      });
      if (res.ok) {
        setBannerFeedback({ tone: 'success', text: res.message });
      } else {
        setBannerFeedback({
          tone: 'warning',
          text: res.message || 'Connection probe reported an inactive state.',
        });
      }
    } catch (err) {
      setBannerFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Connection probe failed.',
      });
    } finally {
      setProbeBusy(false);
    }
  }

  async function handleConnectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!detailProvider) return;
    setConnectBusy(true);
    setBannerFeedback(null);
    try {
      const parsedGb = Math.max(0.1, Number.parseFloat(quotaGb) || 10);
      const quotaBytes = Math.round(parsedGb * GB);
      const result = await onConnectPooledAccount({
        provider: detailProvider.id,
        label: accountLabel.trim() || detailProvider.short_name,
        accountAlias: accountAlias.trim() || defaultAliasForProvider(detailProvider.id),
        quotaBytes,
        simulatedState,
        allowNewSeparate: true,
      });

      setBannerFeedback({
        tone: result.warning ? 'warning' : 'success',
        text: result.warning
          ? `${result.probeMessage} ${result.warning}`
          : `${result.probeMessage} Added to your storage pool.`,
      });
    } catch (err) {
      setBannerFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to link storage account.',
      });
    } finally {
      setConnectBusy(false);
    }
  }

  function renderProviderCard(provider: StorageProviderDefinition) {
    const connectedCount = connectedCountByProvider.get(provider.id) ?? 0;
    const disabledByAdmin = !provider.enabled || provider.integration_state === 'disabled_by_admin';

    return (
      <div
        key={provider.id}
        className="sv-card rounded-xl p-5 flex flex-col justify-between gap-4"
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <ProviderLogo provider={provider.id} size="md" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold font-display text-[var(--sv-heading)] truncate">
                  {provider.name}
                </h3>
                <p className="text-[11px] text-[var(--sv-text-secondary)]">
                  {CATEGORY_LABELS[provider.category]}
                  {connectedCount > 0 ? ` · ${connectedCount} linked` : ''}
                </p>
              </div>
            </div>
            <StatusBadge
              compact
              tone={disabledByAdmin ? 'error' : connectedCount > 0 ? 'success' : 'warning'}
              label={
                disabledByAdmin
                  ? 'Admin Disabled'
                  : connectedCount > 0
                    ? `${connectedCount} Linked`
                    : 'Ready'
              }
            />
          </div>

          <p className="text-xs text-[var(--sv-text-secondary)] leading-relaxed">
            {provider.description}
          </p>

          <div className="text-[11px] text-[var(--sv-text-secondary)] space-y-1 pt-1 border-t border-[var(--sv-border)]">
            <div>
              <span className="font-medium text-[var(--sv-text)]">Operations:</span>{' '}
              Upload · Download · Rename · Move · Delete · Search · Pooled Overflow
            </div>
            <div>
              <span className="font-medium text-[var(--sv-text)]">Default Capacity:</span>{' '}
              {provider.typical_free_quota_hint} (configurable)
            </div>
            <div>
              <span className="font-medium text-[var(--sv-text)]">Credentials Required:</span>{' '}
              None (Built-in Sky Vault Storage Engine — zero external API keys)
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-[var(--sv-border)] flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={disabledByAdmin}
            onClick={() => openProviderModal(provider, 'connect')}
            className="sv-primary-btn flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors disabled:opacity-50"
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{connectedCount > 0 ? 'Add Cloud Drive' : 'Connect Cloud Drive'}</span>
          </button>

          <button
            type="button"
            onClick={() => openProviderModal(provider, 'overview')}
            className="px-3 py-2 rounded-lg text-xs font-medium text-[var(--sv-accent-link)] hover:bg-[var(--sv-surface-muted)]"
          >
            Details
          </button>
        </div>
      </div>
    );
  }

  const existingSameProviderCount = detailProvider
    ? (connectedCountByProvider.get(detailProvider.id) ?? 0)
    : 0;

  return (
    <div className="space-y-6">
      <section className="sv-hero-card rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--sv-accent-link)]" aria-hidden="true" />
            <h2 className="text-base font-semibold font-display text-[var(--sv-heading)]">
              Discover Cloud Storage Providers
            </h2>
          </div>
          <p className="text-xs text-[var(--sv-text-secondary)]">
            Link Google Drive, Dropbox, Microsoft OneDrive, and Box accounts in one click with configurable storage capacities and health states—no third-party API keys or external logins required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] px-3.5 py-2 text-xs">
            <span className="text-[var(--sv-text-secondary)]">Connected Slots: </span>
            <strong className="font-mono tabular-nums text-[var(--sv-heading)]">
              {entitlements.connected_accounts_count} / {entitlements.max_cloud_accounts}
            </strong>
            <span className="ml-2 text-[var(--sv-accent-link)] font-semibold">
              ({entitlements.plan_name})
            </span>
          </div>

          {atAccountLimit && (
            <button
              type="button"
              onClick={() => onNavigate('plans')}
              className="sv-primary-btn inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold"
            >
              <span>Upgrade for More Slots</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {atAccountLimit && (
        <div
          role="status"
          className="rounded-xl border border-[var(--sv-warning-fill)]/40 bg-[var(--sv-warning-bg)] px-4 py-3 text-xs text-[var(--sv-warning)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              You have reached your {entitlements.plan_name} limit of{' '}
              <strong>{entitlements.max_cloud_accounts}</strong> connected storage accounts. Upgrade in Plans & Billing to add more slots.
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('plans')}
            className="font-semibold underline whitespace-nowrap"
          >
            View Plans
          </button>
        </div>
      )}

      {/* Search & Category Filter */}
      <section className="sv-card rounded-xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="flex-1 relative">
            <Search
              className="w-4 h-4 text-[var(--sv-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search providers (Google Drive, Dropbox, OneDrive, Box)..."
              aria-label="Search cloud providers"
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-text-secondary)]"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: 'All (4)' },
                { id: 'consumer', label: 'Consumer Drives' },
                { id: 'enterprise', label: 'Business Drives' },
              ] as const
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={`px-3 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  categoryFilter === cat.id
                    ? 'border-[var(--sv-accent)] bg-[var(--sv-selected-bg)] text-[var(--sv-heading)] font-semibold'
                    : 'border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--sv-text-secondary)]">Quick Filters:</span>
          {SEARCH_SUGGESTIONS.map((term) => (
            <button
              key={term}
              type="button"
              onClick={() => setSearchQuery(term)}
              className="px-2.5 py-1 rounded-md border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-text)] hover:bg-[var(--sv-surface-muted)] transition-colors"
            >
              {term}
            </button>
          ))}
          {(searchQuery || categoryFilter !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCategoryFilter('all');
              }}
              className="text-[var(--sv-accent-link)] font-semibold hover:underline ml-auto"
            >
              Reset
            </button>
          )}
        </div>
      </section>

      {recentlyViewedDefs.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--sv-text-secondary)]">
            Recently Viewed
          </h3>
          <div className="flex flex-wrap gap-2">
            {recentlyViewedDefs.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => openProviderModal(p, 'overview')}
                className="sv-card px-3 py-2 rounded-lg inline-flex items-center gap-2 text-xs font-medium text-[var(--sv-text)] hover:bg-[var(--sv-surface-muted)] transition-colors"
              >
                <ProviderLogo provider={p.id} size="sm" />
                <span>{p.short_name}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Provider Grid */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold font-display text-[var(--sv-heading)]">
              Cloud Storage Providers ({filteredProviders.length})
            </h2>
            <p className="text-xs text-[var(--sv-text-secondary)]">
              All files uploaded to connected providers are genuinely written, hashed, searchable, movable, downloadable, and pooled on the backend.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredProviders.map(renderProviderCard)}
        </div>
      </section>

      {/* Connect / Overview Modal */}
      {detailProvider && (
        <div
          className="fixed inset-0 z-50 backdrop-blur-[2px] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--sv-backdrop)' }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="provider-modal-title"
        >
          <div className="sv-card w-full max-w-xl rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <ProviderLogo provider={detailProvider.id} size="lg" />
                <div className="min-w-0">
                  <h2
                    id="provider-modal-title"
                    className="text-lg font-bold font-display text-[var(--sv-heading)] truncate"
                  >
                    {detailProvider.name}
                  </h2>
                  <p className="text-xs text-[var(--sv-text-secondary)]">
                    {CATEGORY_LABELS[detailProvider.category]} · {detailProvider.typical_free_quota_hint}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setDetailProvider(null)}
                aria-label="Close provider details"
                className="p-1.5 rounded-lg text-[var(--sv-text-secondary)] hover:bg-[var(--sv-surface-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-1.5 p-1 rounded-lg bg-[var(--sv-input-bg)] border border-[var(--sv-border)]">
              <button
                type="button"
                onClick={() => {
                  setDetailTab('overview');
                  setBannerFeedback(null);
                }}
                className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  detailTab === 'overview'
                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-text)] font-semibold'
                    : 'text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]'
                }`}
              >
                Provider Capabilities
              </button>
              <button
                type="button"
                onClick={() => {
                  setDetailTab('connect');
                  setBannerFeedback(null);
                }}
                className={`flex-1 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  detailTab === 'connect'
                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-text)] font-semibold'
                    : 'text-[var(--sv-text-secondary)] hover:text-[var(--sv-text)]'
                }`}
              >
                Connect Account
              </button>
            </div>

            {bannerFeedback && (
              <div
                role="status"
                className={`rounded-lg border px-4 py-3 text-xs font-medium ${
                  bannerFeedback.tone === 'success'
                    ? 'border-[var(--sv-success-fill)]/30 bg-[var(--sv-success-bg)] text-[var(--sv-success)]'
                    : bannerFeedback.tone === 'warning'
                      ? 'border-[var(--sv-warning-fill)]/30 bg-[var(--sv-warning-bg)] text-[var(--sv-warning)]'
                      : 'border-[var(--sv-error-fill)]/30 bg-[var(--sv-error-bg)] text-[var(--sv-error)]'
                }`}
              >
                {bannerFeedback.text}
              </div>
            )}

            {detailTab === 'overview' && (
              <div className="space-y-4">
                <p className="text-xs text-[var(--sv-text)] leading-relaxed">
                  {detailProvider.description}
                </p>

                <div className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-input-bg)] p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--sv-heading)]">
                    <ShieldCheck className="w-4 h-4 text-[var(--sv-accent-link)]" aria-hidden="true" />
                    <span>Storage Sandbox Guarantees</span>
                  </div>
                  <p className="text-xs text-[var(--sv-text-secondary)]">
                    {detailProvider.permission_summary}
                  </p>
                  <div className="text-[11px] text-[var(--sv-text-secondary)]">
                    Default Allocation:{' '}
                    <strong className="text-[var(--sv-text)]">
                      {formatBytes(detailProvider.typical_free_quota_bytes)}
                    </strong>{' '}
                    ({detailProvider.typical_free_quota_hint})
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {Object.entries(detailProvider.capabilities).map(([key, supported]) => (
                    <div
                      key={key}
                      className={`px-3 py-2 rounded-lg border text-xs flex items-center gap-2 ${
                        supported
                          ? 'border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-text)]'
                          : 'border-[var(--sv-border)]/60 bg-[var(--sv-bg)] text-[var(--sv-text-secondary)] opacity-70'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5 text-[var(--sv-success)] shrink-0" aria-hidden="true" />
                      <span className="truncate">{CAPABILITY_LABELS[key] ?? key}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailTab === 'connect' && (
              <form onSubmit={handleConnectSubmit} className="space-y-4">
                {existingSameProviderCount >= maxFreePerProvider && (
                  <div className="rounded-xl border border-[var(--sv-warning-fill)]/40 bg-[var(--sv-warning-bg)] p-3 text-xs text-[var(--sv-warning)] flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      You already have <strong>{existingSameProviderCount}</strong>{' '}
                      {detailProvider.short_name} drive(s) linked (soft policy hint: {maxFreePerProvider}). Additional accounts are still allowed for overflow routing.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--sv-text)] mb-1">
                      Drive Label
                    </label>
                    <input
                      type="text"
                      required
                      value={accountLabel}
                      onChange={(e) => setAccountLabel(e.target.value)}
                      placeholder={detailProvider.short_name}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--sv-text)] mb-1">
                      Account Alias
                    </label>
                    <input
                      type="text"
                      required
                      value={accountAlias}
                      onChange={(e) => setAccountAlias(e.target.value)}
                      placeholder="user+drive@skyvault.local"
                      className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm text-[var(--sv-text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--sv-text)] mb-1">
                      Configurable Capacity (GB)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0.1"
                      required
                      value={quotaGb}
                      onChange={(e) => setQuotaGb(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-sm font-mono text-[var(--sv-text)]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[var(--sv-text)] mb-1">
                      Connection State
                    </label>
                    <select
                      value={simulatedState}
                      onChange={(e) => setSimulatedState(e.target.value as SimulatedProviderHealth)}
                      className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-xs text-[var(--sv-text)]"
                    >
                      {SIMULATED_STATE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <p className="text-[11px] text-[var(--sv-text-secondary)]">
                  This creates an isolated storage namespace under Sky Vault&apos;s storage engine. Files stored here can be uploaded, downloaded, renamed, moved across drawers/accounts, searched, and overflow-split.
                </p>

                <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={probeBusy || connectBusy}
                    onClick={() => void handleTestConnection()}
                    className="px-4 py-2 rounded-lg text-xs font-semibold border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-text)] hover:bg-[var(--sv-surface-muted)] disabled:opacity-60"
                  >
                    {probeBusy ? 'Testing Connection...' : 'Test Connection'}
                  </button>
                  <button
                    type="submit"
                    disabled={connectBusy || probeBusy || atAccountLimit}
                    className="sv-primary-btn px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-60"
                  >
                    {connectBusy ? 'Connecting...' : 'Connect Account'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
