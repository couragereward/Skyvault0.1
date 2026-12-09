import {
  AlertTriangle,
  ArrowDown,
  ArrowRightLeft,
  ArrowUp,
  Compass,
  HardDrive,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Unplug,
} from 'lucide-react';
import { useState } from 'react';
import type { PooledPresetsPayload, PooledStatePayload } from '../../hooks/useWorkspace';
import {
  formatBytes,
  formatDateTime,
  resolvePooledDisplayName,
} from '../../lib/constants';
import type { PooledAccountView, PooledUserSettings, WorkspacePayload } from '../../types/skyvault';
import type { NavSection } from '../AppShell';
import { ProviderLogo } from '../ProviderLogo';
import { StatusBadge } from '../StatusBadge';

const GB = 1024 * 1024 * 1024;

interface CloudAccountsViewProps {
  workspace: WorkspacePayload;
  pooledState: PooledStatePayload | null;
  pooledPresets: PooledPresetsPayload | null;
  onNavigate: (section: NavSection) => void;
  onUpdatePooledAccount: (payload: {
    accountId: string;
    label?: string;
    accountAlias?: string;
    quotaBytes?: number;
    priority?: number;
    disabled?: boolean;
    status?: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled';
    move?: 'up' | 'down';
  }) => Promise<unknown>;
  onTestPooledAccount: (accountId: string) => Promise<{
    result: { ok: boolean; message: string };
  }>;
  onSyncPooledAccount: (accountId: string) => Promise<unknown>;
  onMigratePooledAccount: (accountId: string) => Promise<{
    migratedCount: number;
    failedCount: number;
  }>;
  onDisconnectPooledAccount: (accountId: string) => Promise<{
    filesRemovedFromIndex: number;
  }>;
  onSyncAllPooled: () => Promise<unknown>;
  onUpdatePooledSettings: (payload: Partial<PooledUserSettings>) => Promise<unknown>;
}

export function CloudAccountsView({
  workspace,
  pooledState,
  pooledPresets,
  onNavigate,
  onUpdatePooledAccount,
  onTestPooledAccount,
  onSyncPooledAccount,
  onMigratePooledAccount,
  onDisconnectPooledAccount,
  onSyncAllPooled,
  onUpdatePooledSettings,
}: CloudAccountsViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncAllBusy, setSyncAllBusy] = useState(false);
  const [editingQuotaId, setEditingQuotaId] = useState<string | null>(null);
  const [quotaInputGb, setQuotaInputGb] = useState('10');
  const [confirmDisconnect, setConfirmDisconnect] = useState<PooledAccountView | null>(null);
  const [message, setMessage] = useState<{
    tone: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const { entitlements } = workspace;
  const pooledAccounts = pooledState?.accounts ?? [];
  const summary = pooledState?.summary;
  const maxFreePerProvider =
    pooledPresets?.maxFreeAccountsPerProvider ?? summary?.maxFreeAccountsPerProvider ?? 2;
  const hasPaidPlan =
    entitlements.has_native_vault_access &&
    (entitlements.subscription_status === 'active' ||
      entitlements.subscription_status === 'grace_period');

  async function handleTest(acc: PooledAccountView) {
    setBusyId(acc.id);
    setMessage(null);
    try {
      const res = await onTestPooledAccount(acc.id);
      setMessage({
        tone: res.result.ok ? 'success' : 'warning',
        text: res.result.message,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Connection probe failed',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSync(acc: PooledAccountView) {
    setBusyId(acc.id);
    setMessage(null);
    try {
      await onSyncPooledAccount(acc.id);
      setMessage({
        tone: 'success',
        text: `Synced storage metrics for ${acc.label}.`,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Sync failed',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSaveQuota(acc: PooledAccountView) {
    const gb = Number.parseFloat(quotaInputGb);
    if (!Number.isFinite(gb) || gb <= 0) {
      setMessage({ tone: 'error', text: 'Enter a positive storage capacity in GB.' });
      return;
    }
    setBusyId(acc.id);
    setMessage(null);
    try {
      await onUpdatePooledAccount({
        accountId: acc.id,
        quotaBytes: Math.round(gb * GB),
      });
      setEditingQuotaId(null);
      setMessage({
        tone: 'success',
        text: `Updated storage capacity for ${acc.label} to ${gb} GB.`,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update quota',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleChangeHealthState(
    acc: PooledAccountView,
    nextStatus: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled',
  ) {
    setBusyId(acc.id);
    setMessage(null);
    try {
      await onUpdatePooledAccount({
        accountId: acc.id,
        status: nextStatus,
        disabled: nextStatus === 'disabled',
      });
      setMessage({
        tone: nextStatus === 'active' ? 'success' : 'warning',
        text: `Connection state for ${acc.label} set to ${nextStatus.replace(/_/g, ' ')}.`,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update connection state',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleMigrateAndDisconnect(acc: PooledAccountView) {
    setBusyId(acc.id);
    setMessage(null);
    try {
      const mig = await onMigratePooledAccount(acc.id);
      if (mig.failedCount > 0) {
        setMessage({
          tone: 'warning',
          text: `Migrated ${mig.migratedCount} file(s), but ${mig.failedCount} file(s) could not migrate (other accounts may be full). Account kept connected.`,
        });
        return;
      }
      await onDisconnectPooledAccount(acc.id);
      setMessage({
        tone: 'success',
        text: `Migrated ${mig.migratedCount} file(s) to remaining pool accounts and disconnected ${acc.label}.`,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Migration failed',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDisconnect(acc: PooledAccountView) {
    setBusyId(acc.id);
    setMessage(null);
    try {
      const res = await onDisconnectPooledAccount(acc.id);
      setConfirmDisconnect(null);
      setMessage({
        tone: 'success',
        text: `Disconnected drive ${acc.label} (${res.filesRemovedFromIndex} index entries removed).`,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Disconnect failed',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleSyncAll() {
    setSyncAllBusy(true);
    setMessage(null);
    try {
      await onSyncAllPooled();
      setMessage({
        tone: 'success',
        text: 'Completed quota sync across all linked accounts.',
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Sync all failed',
      });
    } finally {
      setSyncAllBusy(false);
    }
  }

  async function handleToggleSetting(key: keyof PooledUserSettings, value: boolean) {
    setMessage(null);
    try {
      await onUpdatePooledSettings({ [key]: value });
      setMessage({
        tone: 'success',
        text:
          key === 'replicationEnabled'
            ? `Cross-provider file replication ${value ? 'enabled' : 'disabled'}.`
            : `Sky Vault Paid Overflow ${value ? 'enabled' : 'disabled'}.`,
      });
    } catch (err) {
      setMessage({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update pool settings',
      });
    }
  }

  return (
    <div className="space-y-6">
      {/* Unified Pool Header */}
      <div className="sv-hero-card rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold font-display text-[var(--sv-heading)]">
              Connected Cloud Accounts ({entitlements.connected_accounts_count} / {entitlements.max_cloud_accounts})
            </h2>
            <StatusBadge compact tone="success" label="Pool Active" />
          </div>
          <p className="text-xs text-[var(--sv-text-secondary)]">
            Files upload to the highest-priority drive (Google Drive, Dropbox, OneDrive, or Box) with available capacity and automatically overflow down the priority list. Default soft limit hint: {maxFreePerProvider} per provider on {entitlements.plan_name}.
          </p>
          {summary && (
            <div className="pt-1 text-xs font-medium text-[var(--sv-heading)] tabular-nums">
              Combined Storage Pool: {formatBytes(summary.totalFreeBytes)} free ·{' '}
              {formatBytes(summary.totalUsedBytes)} used of {formatBytes(summary.totalQuotaBytes)}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {pooledAccounts.length > 0 && (
            <button
              type="button"
              disabled={syncAllBusy}
              onClick={() => void handleSyncAll()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)] disabled:opacity-60"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[var(--sv-accent-link)]" aria-hidden="true" />
              <span>{syncAllBusy ? 'Syncing...' : 'Sync All Quotas'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className="sv-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Cloud Provider</span>
          </button>
        </div>
      </div>

      {/* Replication & Overflow Controls */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="sv-card rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--sv-heading)]">
              <Sliders className="w-4 h-4 text-[var(--sv-accent-link)]" aria-hidden="true" />
              <span>Cross-Provider Replication</span>
            </div>
            <p className="text-xs text-[var(--sv-text-secondary)]">
              Stores an automatic secondary replica on another drive so downloads survive rate limits or offline states.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void handleToggleSetting(
                'replicationEnabled',
                !(summary?.settings.replicationEnabled ?? false),
              )
            }
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
              summary?.settings.replicationEnabled
                ? 'sv-primary-btn'
                : 'border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-text)]'
            }`}
          >
            {summary?.settings.replicationEnabled ? 'Enabled' : 'Disabled'}
          </button>
        </div>

        <div className="sv-card rounded-xl p-4 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--sv-heading)]">
              <HardDrive className="w-4 h-4 text-[var(--sv-accent-link)]" aria-hidden="true" />
              <span>Sky Vault Paid Overflow</span>
            </div>
            <p className="text-xs text-[var(--sv-text-secondary)]">
              {hasPaidPlan
                ? 'Routes excess uploads into your Sky Vault Paid overflow pool when free linked drives fill up.'
                : 'Available on Premium and Premium Plus plans when linked drives fill up.'}
            </p>
          </div>
          {hasPaidPlan ? (
            <button
              type="button"
              onClick={() =>
                void handleToggleSetting(
                  'skyvaultOverflowEnabled',
                  !(summary?.settings.skyvaultOverflowEnabled ?? false),
                )
              }
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap ${
                summary?.settings.skyvaultOverflowEnabled
                  ? 'sv-primary-btn'
                  : 'border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-text)]'
              }`}
            >
              {summary?.settings.skyvaultOverflowEnabled ? 'Active' : 'Enable'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('plans')}
              className="px-3.5 py-2 rounded-lg text-xs font-semibold border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-[var(--sv-accent-link)] whitespace-nowrap"
            >
              Upgrade Plan
            </button>
          )}
        </div>
      </section>

      {entitlements.limit_exceeded && (
        <div
          role="status"
          className="rounded-xl border border-[var(--sv-warning-fill)]/40 bg-[var(--sv-warning-bg)] p-4 text-xs text-[var(--sv-warning)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2 max-w-2xl">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              You have <strong>{entitlements.connected_accounts_count}</strong> connected accounts while your{' '}
              {entitlements.plan_name} tier permits <strong>{entitlements.max_cloud_accounts}</strong>. Existing accounts remain accessible; new additions require upgrading or disconnecting {entitlements.excess_account_count} account(s).
            </span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('plans')}
            className="sv-primary-btn px-3.5 py-2 rounded-lg text-xs font-semibold whitespace-nowrap"
          >
            Upgrade Plan
          </button>
        </div>
      )}

      {message && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs font-medium ${
            message.tone === 'success'
              ? 'border-[var(--sv-success-fill)]/30 bg-[var(--sv-success-bg)] text-[var(--sv-success)]'
              : message.tone === 'warning'
                ? 'border-[var(--sv-warning-fill)]/30 bg-[var(--sv-warning-bg)] text-[var(--sv-warning)]'
                : 'border-[var(--sv-error-fill)]/30 bg-[var(--sv-error-bg)] text-[var(--sv-error)]'
          }`}
        >
          {message.text}
        </div>
      )}

      {pooledAccounts.length === 0 ? (
        <div className="sv-card rounded-xl p-8 text-center space-y-3">
          <h3 className="text-base font-semibold font-display text-[var(--sv-heading)]">
            No storage accounts linked yet
          </h3>
          <p className="text-xs text-[var(--sv-text-secondary)] max-w-lg mx-auto">
            Connect Google Drive, Dropbox, Microsoft OneDrive, or Box accounts to pool capacity into one unified drive.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('discover')}
            className="sv-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Connect First Drive</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {pooledAccounts.map((acc, idx) => {
            const pct =
              acc.quotaBytes > 0
                ? Math.min(100, Math.round(((acc.usedBytes + acc.reservedBytes) / acc.quotaBytes) * 100))
                : 0;
            const tone =
              acc.status === 'active'
                ? 'success'
                : acc.status === 'full' || acc.status === 'disabled' || acc.status === 'rate_limited'
                  ? 'warning'
                  : 'error';
            const statusLabel =
              acc.status === 'active'
                ? 'Active'
                : acc.status === 'full'
                  ? 'Full'
                  : acc.status === 'rate_limited'
                    ? 'Rate Limited'
                    : acc.status === 'offline'
                      ? 'Offline'
                      : acc.status === 'disabled'
                        ? 'Paused'
                        : 'Attention';
            const displayProvider = resolvePooledDisplayName(acc.provider, acc.preset);
            const logoKey = acc.preset ?? acc.provider;

            return (
              <div key={acc.id} className="sv-card rounded-xl p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <ProviderLogo provider={logoKey} size="md" />
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-[var(--sv-heading)] truncate">
                          #{acc.priority} · {acc.label}
                        </div>
                        <div className="text-xs text-[var(--sv-text-secondary)] truncate">
                          {displayProvider} · {acc.accountAlias}
                        </div>
                      </div>
                    </div>
                    <StatusBadge compact tone={tone} label={statusLabel} />
                  </div>

                  <div className="space-y-1.5">
                    <div className="h-2 w-full rounded-full bg-[var(--sv-input-bg)] overflow-hidden">
                      <div
                        className={`h-full ${
                          tone === 'error'
                            ? 'bg-[var(--sv-error-fill)]'
                            : tone === 'warning'
                              ? 'bg-[var(--sv-warning-fill)]'
                              : 'bg-[var(--sv-success-fill)]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap justify-between gap-2 text-xs text-[var(--sv-text-secondary)] tabular-nums">
                      <span>Used: {formatBytes(acc.usedBytes)}</span>
                      <span>Free: {formatBytes(acc.freeBytes)}</span>
                      <span>Capacity: {formatBytes(acc.quotaBytes)}</span>
                    </div>
                  </div>

                  {editingQuotaId === acc.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        type="number"
                        step="0.5"
                        min="0.1"
                        value={quotaInputGb}
                        onChange={(e) => setQuotaInputGb(e.target.value)}
                        aria-label="Storage capacity in GB"
                        className="w-28 px-2.5 py-1 rounded border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-xs font-mono"
                      />
                      <span className="text-xs text-[var(--sv-text-secondary)]">GB</span>
                      <button
                        type="button"
                        disabled={busyId === acc.id}
                        onClick={() => void handleSaveQuota(acc)}
                        className="sv-primary-btn px-3 py-1 rounded text-xs font-semibold"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingQuotaId(null)}
                        className="px-2.5 py-1 rounded text-xs border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}

                  {acc.provider !== 'skyvault_paid' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
                      <label className="text-[var(--sv-text-secondary)]">
                        Connection Health:
                      </label>
                      <select
                        disabled={busyId === acc.id}
                        value={acc.status}
                        onChange={(e) =>
                          void handleChangeHealthState(
                            acc,
                            e.target.value as 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled',
                          )
                        }
                        aria-label={`Health state for ${acc.label}`}
                        className="px-2.5 py-1 rounded-md border border-[var(--sv-border)] bg-[var(--sv-input-bg)] text-xs text-[var(--sv-text)]"
                      >
                        <option value="active">Active</option>
                        <option value="rate_limited">Rate Limited (429)</option>
                        <option value="offline">Offline (503)</option>
                        <option value="full">Full (507)</option>
                        <option value="disabled">Paused</option>
                      </select>
                    </div>
                  )}

                  {acc.statusMessage && (
                    <div className="text-xs text-[var(--sv-warning)]">{acc.statusMessage}</div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--sv-text-secondary)] tabular-nums">
                    <span>
                      <span className="font-medium text-[var(--sv-text)]">Last Sync:</span>{' '}
                      {formatDateTime(acc.lastSyncedAt)}
                    </span>
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono">
                      <ShieldCheck className="w-3.5 h-3.5 text-[var(--sv-accent-link)]" aria-hidden="true" />
                      Priority #{acc.priority}
                    </span>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--sv-border)] flex flex-wrap items-center gap-2">
                  {acc.provider !== 'skyvault_paid' && (
                    <>
                      <button
                        type="button"
                        disabled={busyId === acc.id || idx === 0}
                        onClick={() =>
                          void onUpdatePooledAccount({ accountId: acc.id, move: 'up' })
                        }
                        title="Move priority up"
                        aria-label={`Move ${acc.label} priority up`}
                        className="p-1.5 rounded-md border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)] disabled:opacity-40"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busyId === acc.id || idx === pooledAccounts.length - 1}
                        onClick={() =>
                          void onUpdatePooledAccount({ accountId: acc.id, move: 'down' })
                        }
                        title="Move priority down"
                        aria-label={`Move ${acc.label} priority down`}
                        className="p-1.5 rounded-md border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)] disabled:opacity-40"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() => void handleTest(acc)}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)]"
                  >
                    Test
                  </button>

                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() => void handleSync(acc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)]"
                  >
                    <RefreshCw className="w-3 h-3 text-[var(--sv-accent-link)]" aria-hidden="true" />
                    <span>Sync</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingQuotaId(acc.id);
                      setQuotaInputGb(String(Math.max(1, Math.round(acc.quotaBytes / GB))));
                    }}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)]"
                  >
                    Edit Capacity
                  </button>

                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() =>
                      void onUpdatePooledAccount({ accountId: acc.id, disabled: !acc.disabled })
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)]"
                  >
                    {acc.disabled ? (
                      <>
                        <PlayCircle className="w-3.5 h-3.5 text-[var(--sv-success)]" aria-hidden="true" />
                        <span>Enable</span>
                      </>
                    ) : (
                      <>
                        <PauseCircle className="w-3.5 h-3.5 text-[var(--sv-warning)]" aria-hidden="true" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>

                  {acc.provider !== 'skyvault_paid' && pooledAccounts.length > 1 && (
                    <button
                      type="button"
                      disabled={busyId === acc.id}
                      onClick={() => void handleMigrateAndDisconnect(acc)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)] hover:bg-[var(--sv-surface-muted)]"
                    >
                      <ArrowRightLeft className="w-3 h-3 text-[var(--sv-accent-link)]" aria-hidden="true" />
                      <span>Migrate & Disconnect</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busyId === acc.id}
                    onClick={() => setConfirmDisconnect(acc)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--sv-error)] border border-[var(--sv-error)]/30 hover:bg-[var(--sv-error-bg)] ml-auto"
                  >
                    <Unplug className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Disconnect</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmDisconnect && (
        <div
          className="fixed inset-0 z-50 backdrop-blur-[2px] flex items-center justify-center p-4"
          style={{ backgroundColor: 'var(--sv-backdrop)' }}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="disconnect-modal-title"
        >
          <div className="sv-card w-full max-w-md rounded-2xl p-6 space-y-4">
            <h3
              id="disconnect-modal-title"
              className="text-base font-bold font-display text-[var(--sv-heading)]"
            >
              Disconnect {confirmDisconnect.label}?
            </h3>
            <p className="text-xs text-[var(--sv-text-secondary)] leading-relaxed">
              Removes this {resolvePooledDisplayName(confirmDisconnect.provider, confirmDisconnect.preset)} drive and its indexed entries from your active pool.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmDisconnect(null)}
                className="px-4 py-2 rounded-lg text-xs font-medium border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
              >
                Keep Connected
              </button>
              <button
                type="button"
                disabled={busyId === confirmDisconnect.id}
                onClick={() => void handleConfirmDisconnect(confirmDisconnect)}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[var(--sv-error-fill)] text-white"
              >
                {busyId === confirmDisconnect.id ? 'Disconnecting...' : 'Confirm Disconnect'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
