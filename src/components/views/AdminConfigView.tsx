import {
  Activity,
  Cloud,
  CreditCard,
  HardDrive,
  KeyRound,
  Plus,
  Save,
  Search,
  Settings,
  Shield,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { formatBytes, formatDateTime, formatNaira } from '../../lib/constants';
import type {
  ActiveCloudProvider,
  AdminOverviewPayload,
  PlanRecord,
  SimulatedProviderHealth,
  SystemSettingsConfig,
  TierCode,
  WorkspacePayload,
} from '../../types/skyvault';
import { ProviderLogo } from '../ProviderLogo';
import { StatusBadge } from '../StatusBadge';

const GB = 1024 * 1024 * 1024;

type AdminTab =
  | 'users'
  | 'subscriptions'
  | 'providers'
  | 'limits'
  | 'settings'
  | 'logs'
  | 'security';

interface AdminConfigViewProps {
  workspace: WorkspacePayload;
  overview: AdminOverviewPayload | null;
  isAdminAuthenticated: boolean;
  onUpdatePlanConfig: (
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
  ) => Promise<unknown>;
  onCreateCustomPlan: (payload: {
    id: string;
    name: string;
    tier_code: TierCode;
    audience_label: string;
    max_cloud_accounts: number;
    vault_quota_bytes: number;
    price_ngn_monthly: number;
    price_ngn_annual: number;
    grace_period_days: number;
    retention_days: number;
  }) => Promise<unknown>;
  onUpdateUser: (payload: {
    userId: string;
    plan_id?: string;
    account_status?: 'active' | 'suspended';
    quota_override_bytes?: number | null;
  }) => Promise<unknown>;
  onUpdateProviderPolicy: (payload: {
    providerId: ActiveCloudProvider;
    enabled?: boolean;
    default_quota_bytes?: number;
    simulated_state?: SimulatedProviderHealth;
  }) => Promise<unknown>;
  onUpdateSystemSettings: (payload: Partial<SystemSettingsConfig>) => Promise<unknown>;
  onChangeAdminPassword: (payload: {
    current_password: string;
    new_password: string;
    recovery_email?: string;
  }) => Promise<unknown>;
}

interface PlanDraft {
  name: string;
  audience_label: string;
  max_cloud_accounts: number;
  vault_quota_gb: number;
  price_ngn_monthly: number;
  price_ngn_annual: number;
  grace_period_days: number;
  retention_days: number;
  version_history_days: number;
  duplicate_copy_protection: boolean;
  lossless_dedup_tools: boolean;
  enhanced_recovery: boolean;
}

function toDraft(plan: PlanRecord): PlanDraft {
  return {
    name: plan.name,
    audience_label: plan.audience_label,
    max_cloud_accounts: plan.max_cloud_accounts,
    vault_quota_gb: Math.round(plan.vault_quota_bytes / GB),
    price_ngn_monthly: plan.price_ngn_monthly,
    price_ngn_annual: plan.price_ngn_annual,
    grace_period_days: plan.grace_period_days,
    retention_days: plan.retention_days,
    version_history_days: plan.version_history_days,
    duplicate_copy_protection: plan.duplicate_copy_protection,
    lossless_dedup_tools: plan.lossless_dedup_tools,
    enhanced_recovery: plan.enhanced_recovery,
  };
}

export function AdminConfigView({
  workspace,
  overview,
  isAdminAuthenticated,
  onUpdatePlanConfig,
  onCreateCustomPlan,
  onUpdateUser,
  onUpdateProviderPolicy,
  onUpdateSystemSettings,
  onChangeAdminPassword,
}: AdminConfigViewProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('users');
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const plans = overview?.plans ?? workspace.plans;
  const [drafts, setDrafts] = useState<Record<string, PlanDraft>>(() =>
    Object.fromEntries(plans.map((p) => [p.id, toDraft(p)])),
  );

  // Custom Plan modal/panel
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [newPlanId, setNewPlanId] = useState('');
  const [newPlanName, setNewPlanName] = useState('');
  const [newTierCode, setNewTierCode] = useState<TierCode>('gold');
  const [newAudience, setNewAudience] = useState('Custom team storage plan');
  const [newMaxAccounts, setNewMaxAccounts] = useState(20);
  const [newQuotaGb, setNewQuotaGb] = useState(250);
  const [newMonthlyPrice, setNewMonthlyPrice] = useState(9500);
  const [newAnnualPrice, setNewAnnualPrice] = useState(95000);
  const [newGraceDays, setNewGraceDays] = useState(14);
  const [newRetentionDays, setNewRetentionDays] = useState(60);

  // Provider policies draft state
  const [providerDrafts, setProviderDrafts] = useState<
    Record<
      ActiveCloudProvider,
      { enabled: boolean; default_quota_gb: number; simulated_state: SimulatedProviderHealth }
    >
  >({
    google_drive: { enabled: true, default_quota_gb: 15, simulated_state: 'active' },
    dropbox: { enabled: true, default_quota_gb: 2, simulated_state: 'active' },
    onedrive: { enabled: true, default_quota_gb: 5, simulated_state: 'active' },
    box: { enabled: true, default_quota_gb: 10, simulated_state: 'active' },
  });

  // System settings & storage limits draft
  const [bannerText, setBannerText] = useState('');
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [starterEnabled, setStarterEnabled] = useState(true);
  const [starterQuotaGb, setStarterQuotaGb] = useState(2);
  const [maxFreePerProvider, setMaxFreePerProvider] = useState(2);
  const [defaultReplication, setDefaultReplication] = useState(false);
  const [defaultOverflow, setDefaultOverflow] = useState(false);

  // User quota override inline edits
  const [userQuotaDrafts, setUserQuotaDrafts] = useState<Record<string, string>>({});

  // Activity log filters
  const [logActorFilter, setLogActorFilter] = useState<string>('all');
  const [logQuery, setLogQuery] = useState('');

  // Admin password change
  const [currentAdminPassword, setCurrentAdminPassword] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [confirmAdminPassword, setConfirmAdminPassword] = useState('');
  const [recoveryEmailDraft, setRecoveryEmailDraft] = useState('');

  useEffect(() => {
    if (!overview) return;
    setDrafts(Object.fromEntries(overview.plans.map((p) => [p.id, toDraft(p)])));

    const nextProviders = { ...providerDrafts };
    for (const pol of overview.provider_policies) {
      nextProviders[pol.provider_id] = {
        enabled: pol.enabled,
        default_quota_gb: Math.max(1, Math.round(pol.default_quota_bytes / GB)),
        simulated_state: pol.simulated_state,
      };
    }
    setProviderDrafts(nextProviders);

    setBannerText(overview.system_settings.simulation_banner_text);
    setMaintenanceMode(overview.system_settings.maintenance_mode);
    setStarterEnabled(overview.system_settings.starter_storage_enabled);
    setStarterQuotaGb(Math.max(1, Math.round(overview.system_settings.starter_default_quota_bytes / GB)));
    setMaxFreePerProvider(overview.system_settings.max_free_accounts_per_provider);
    setDefaultReplication(overview.system_settings.default_replication_enabled);
    setDefaultOverflow(overview.system_settings.default_overflow_enabled);
    setRecoveryEmailDraft(overview.recovery_email || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overview]);

  if (!isAdminAuthenticated) {
    return (
      <div className="sv-card rounded-xl p-6 space-y-2">
        <h2 className="text-base font-bold font-display text-[var(--sv-heading)]">
          Administrator Access Required
        </h2>
        <p className="text-xs text-[var(--sv-text-secondary)]">
          Sign in from the Admin tab on the Login Page with your administrator email or username and password.
        </p>
      </div>
    );
  }

  function updateField<K extends keyof PlanDraft>(planId: string, field: K, value: PlanDraft[K]) {
    setDrafts((prev) => {
      const base = prev[planId] ?? toDraft(plans.find((p) => p.id === planId)!);
      return { ...prev, [planId]: { ...base, [field]: value } };
    });
  }

  async function savePlan(planId: string) {
    const draft = drafts[planId];
    if (!draft) return;
    setBusyId(planId);
    setFeedback(null);
    try {
      await onUpdatePlanConfig(planId, {
        name: draft.name,
        audience_label: draft.audience_label,
        max_cloud_accounts: Number(draft.max_cloud_accounts),
        vault_quota_bytes: Math.max(0, Number(draft.vault_quota_gb)) * GB,
        price_ngn_monthly: Number(draft.price_ngn_monthly),
        price_ngn_annual: Number(draft.price_ngn_annual),
        grace_period_days: Number(draft.grace_period_days),
        retention_days: Number(draft.retention_days),
        version_history_days: Number(draft.version_history_days),
        duplicate_copy_protection: draft.duplicate_copy_protection,
        lossless_dedup_tools: draft.lossless_dedup_tools,
        enhanced_recovery: draft.enhanced_recovery,
      });
      setFeedback({ tone: 'success', text: `Saved "${draft.name}" subscription rules.` });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to save plan configuration',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCreateCustom(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('__new__');
    setFeedback(null);
    try {
      await onCreateCustomPlan({
        id: newPlanId,
        name: newPlanName,
        tier_code: newTierCode,
        audience_label: newAudience,
        max_cloud_accounts: Number(newMaxAccounts),
        vault_quota_bytes: Math.max(0, Number(newQuotaGb)) * GB,
        price_ngn_monthly: Number(newMonthlyPrice),
        price_ngn_annual: Number(newAnnualPrice),
        grace_period_days: Number(newGraceDays),
        retention_days: Number(newRetentionDays),
      });
      setShowNewPlan(false);
      setNewPlanId('');
      setNewPlanName('');
      setFeedback({ tone: 'success', text: `Created custom subscription tier "${newPlanName}".` });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to create custom plan',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function saveProvider(providerId: ActiveCloudProvider) {
    const draft = providerDrafts[providerId];
    setBusyId(`prov:${providerId}`);
    setFeedback(null);
    try {
      await onUpdateProviderPolicy({
        providerId,
        enabled: draft.enabled,
        default_quota_bytes: Math.max(1, draft.default_quota_gb) * GB,
        simulated_state: draft.simulated_state,
      });
      setFeedback({
        tone: 'success',
        text: `Updated policy for ${providerId.replace('_', ' ')}.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update provider policy',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function saveLimitsOrSettings(scope: 'limits' | 'settings') {
    setBusyId(`sys:${scope}`);
    setFeedback(null);
    try {
      await onUpdateSystemSettings(
        scope === 'limits'
          ? {
              starter_storage_enabled: starterEnabled,
              starter_default_quota_bytes: Math.max(1, starterQuotaGb) * GB,
              max_free_accounts_per_provider: maxFreePerProvider,
              default_replication_enabled: defaultReplication,
              default_overflow_enabled: defaultOverflow,
            }
          : {
              simulation_banner_text: bannerText,
              maintenance_mode: maintenanceMode,
            },
      );
      setFeedback({
        tone: 'success',
        text:
          scope === 'limits'
            ? 'Global storage limits updated across Sky Vault.'
            : 'System settings saved.',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to update system configuration',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handlePasswordChange(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (newAdminPassword !== confirmAdminPassword) {
      setFeedback({ tone: 'error', text: 'New administrator passwords do not match.' });
      return;
    }
    setBusyId('__adm_pw__');
    try {
      await onChangeAdminPassword({
        current_password: currentAdminPassword,
        new_password: newAdminPassword,
        recovery_email: recoveryEmailDraft.trim(),
      });
      setCurrentAdminPassword('');
      setNewAdminPassword('');
      setConfirmAdminPassword('');
      setFeedback({ tone: 'success', text: 'Administrator password and recovery email updated.' });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to change administrator password',
      });
    } finally {
      setBusyId(null);
    }
  }

  const users = overview?.users ?? [];
  const subscriptions = overview?.subscriptions ?? [];
  const providerPolicies = overview?.provider_policies ?? [];
  const auditEntries = (overview?.audit_log ?? workspace.audit_log).filter((entry) => {
    if (logActorFilter !== 'all' && entry.actor !== logActorFilter) return false;
    const q = logQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      entry.action.toLowerCase().includes(q) ||
      entry.resource_type.toLowerCase().includes(q) ||
      (entry.user_email ?? '').toLowerCase().includes(q) ||
      (entry.resource_id ?? '').toLowerCase().includes(q)
    );
  });

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof Users }> = [
    { id: 'users', label: `Users (${users.length})`, icon: Users },
    { id: 'subscriptions', label: 'Subscriptions', icon: CreditCard },
    { id: 'providers', label: 'Cloud Providers', icon: Cloud },
    { id: 'limits', label: 'Storage Limits', icon: HardDrive },
    { id: 'settings', label: 'System Settings', icon: Settings },
    { id: 'logs', label: 'Activity Logs', icon: Activity },
    { id: 'security', label: 'Admin Security', icon: KeyRound },
  ];

  return (
    <div className="space-y-6">
      <section className="sv-hero-card rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-[var(--sv-accent-link)]" aria-hidden="true" />
            <h2 className="text-base font-semibold font-display text-[var(--sv-heading)]">
              Administrator Control Console
            </h2>
          </div>
          <p className="text-xs text-[var(--sv-text-secondary)]">
            Signed in as <strong className="text-[var(--sv-text)]">{overview?.admin_identifier ?? 'Administrator'}</strong>. Manage users, cloud storage providers, storage limits, subscriptions, system settings, and security logs separately from ordinary user sessions.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <StatusBadge
            tone="success"
            label={`Firebase: ${overview?.firebase_project_id ?? 'configured'}`}
          />
          <StatusBadge
            tone={overview?.gemini_configured ? 'success' : 'warning'}
            label={overview?.gemini_configured ? 'Gemini AI Ready' : 'GEMINI_API_KEY Unset'}
          />
        </div>
      </section>

      <div className="flex flex-wrap gap-1.5 border-b border-[var(--sv-border)] pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                active
                  ? 'sv-primary-btn'
                  : 'bg-[var(--sv-surface)] border border-[var(--sv-border)] text-[var(--sv-text-secondary)] hover:text-[var(--sv-heading)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {feedback && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-xs font-medium ${
            feedback.tone === 'success'
              ? 'border-[var(--sv-success-fill)]/30 bg-[var(--sv-success-bg)] text-[var(--sv-success)]'
              : 'border-[var(--sv-error-fill)]/30 bg-[var(--sv-error-bg)] text-[var(--sv-error)]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* ==================== TAB 1: USERS ==================== */}
      {activeTab === 'users' && (
        <section className="sv-card rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--sv-border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
                Registered Sky Vault Users
              </h3>
              <p className="text-xs text-[var(--sv-text-secondary)]">
                Inspect account usage, adjust subscription plans, suspend access, or set custom storage quota overrides.
              </p>
            </div>
          </div>

          <div className="divide-y divide-[var(--sv-border)]">
            {users.map((u) => {
              const quotaInput =
                userQuotaDrafts[u.user_id] ??
                (u.quota_override_bytes !== null && u.quota_override_bytes !== undefined
                  ? String(Math.round(u.quota_override_bytes / GB))
                  : '');
              return (
                <div
                  key={u.user_id}
                  className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-[var(--sv-heading)]">
                        {u.full_name}
                      </span>
                      <StatusBadge
                        compact
                        tone={u.account_status === 'suspended' ? 'error' : 'success'}
                        label={u.account_status === 'suspended' ? 'Suspended' : 'Active'}
                      />
                      <StatusBadge compact tone="warning" label={`${u.plan_id} tier`} />
                    </div>
                    <div className="text-[var(--sv-text-secondary)] font-mono truncate">
                      {u.email} · id: {u.user_id}
                    </div>
                    <div className="text-[var(--sv-text-secondary)]">
                      {u.connected_accounts_count} linked drives · {u.pooled_file_count} pooled files ({formatBytes(u.pooled_used_bytes)}) · Vault used {formatBytes(u.vault_used_bytes)}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Plan for ${u.email}`}
                      value={u.plan_id}
                      disabled={busyId === `usr:${u.user_id}`}
                      onChange={async (e) => {
                        setBusyId(`usr:${u.user_id}`);
                        setFeedback(null);
                        try {
                          await onUpdateUser({ userId: u.user_id, plan_id: e.target.value });
                          setFeedback({ tone: 'success', text: `Updated plan for ${u.email}.` });
                        } catch (err) {
                          setFeedback({
                            tone: 'error',
                            text: err instanceof Error ? err.message : 'Unable to update user plan',
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className="px-2.5 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        placeholder="Override GB"
                        value={quotaInput}
                        onChange={(e) =>
                          setUserQuotaDrafts((prev) => ({ ...prev, [u.user_id]: e.target.value }))
                        }
                        className="w-24 px-2 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                      />
                      <button
                        type="button"
                        disabled={busyId === `usr:${u.user_id}`}
                        onClick={async () => {
                          setBusyId(`usr:${u.user_id}`);
                          setFeedback(null);
                          try {
                            const trimmed = quotaInput.trim();
                            await onUpdateUser({
                              userId: u.user_id,
                              quota_override_bytes: trimmed === '' ? null : Math.max(0, Number(trimmed)) * GB,
                            });
                            setFeedback({
                              tone: 'success',
                              text: trimmed === '' ? `Cleared quota override for ${u.email}.` : `Set ${trimmed} GB quota override for ${u.email}.`,
                            });
                          } catch (err) {
                            setFeedback({
                              tone: 'error',
                              text: err instanceof Error ? err.message : 'Unable to update quota override',
                            });
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className="px-2.5 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] hover:bg-[var(--sv-input-bg)] font-semibold"
                      >
                        Set GB
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={busyId === `usr:${u.user_id}`}
                      onClick={async () => {
                        setBusyId(`usr:${u.user_id}`);
                        setFeedback(null);
                        const nextStatus = u.account_status === 'suspended' ? 'active' : 'suspended';
                        try {
                          await onUpdateUser({ userId: u.user_id, account_status: nextStatus });
                          setFeedback({
                            tone: 'success',
                            text: `${u.email} is now ${nextStatus}.`,
                          });
                        } catch (err) {
                          setFeedback({
                            tone: 'error',
                            text: err instanceof Error ? err.message : 'Unable to change user status',
                          });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold border ${
                        u.account_status === 'suspended'
                          ? 'border-[var(--sv-success-fill)]/40 text-[var(--sv-success)] bg-[var(--sv-success-bg)]'
                          : 'border-[var(--sv-error-fill)]/40 text-[var(--sv-error)] bg-[var(--sv-error-bg)]'
                      }`}
                    >
                      {u.account_status === 'suspended' ? 'Activate' : 'Suspend'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* ==================== TAB 2: SUBSCRIPTIONS & PLANS ==================== */}
      {activeTab === 'subscriptions' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
                Subscription Tiers & NGN Billing Rules
              </h3>
              <p className="text-xs text-[var(--sv-text-secondary)]">
                Adjust account limits, vault storage quotas, pricing, and create custom tiers.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowNewPlan((v) => !v)}
              className="sv-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{showNewPlan ? 'Close Custom Tier Form' : 'Create Custom Plan Tier'}</span>
            </button>
          </div>

          {showNewPlan && (
            <form onSubmit={handleCreateCustom} className="sv-card rounded-xl p-5 space-y-4">
              <h4 className="text-sm font-bold font-display text-[var(--sv-heading)]">
                New Custom Subscription Plan
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Plan ID (slug)</label>
                  <input
                    type="text"
                    required
                    value={newPlanId}
                    onChange={(e) => setNewPlanId(e.target.value)}
                    placeholder="enterprise_2tb"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Display Name</label>
                  <input
                    type="text"
                    required
                    value={newPlanName}
                    onChange={(e) => setNewPlanName(e.target.value)}
                    placeholder="Enterprise Studio"
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Emblem Tier</label>
                  <select
                    value={newTierCode}
                    onChange={(e) => setNewTierCode(e.target.value as TierCode)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                  >
                    <option value="stone">Silver / Stone</option>
                    <option value="gold">Gold</option>
                    <option value="diamond">Diamond</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Max Cloud Accounts</label>
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={newMaxAccounts}
                    onChange={(e) => setNewMaxAccounts(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">My Sky Vault Storage (GB)</label>
                  <input
                    type="number"
                    min={0}
                    value={newQuotaGb}
                    onChange={(e) => setNewQuotaGb(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Monthly Price (NGN)</label>
                  <input
                    type="number"
                    min={0}
                    value={newMonthlyPrice}
                    onChange={(e) => setNewMonthlyPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Annual Price (NGN)</label>
                  <input
                    type="number"
                    min={0}
                    value={newAnnualPrice}
                    onChange={(e) => setNewAnnualPrice(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Grace Period (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={newGraceDays}
                    onChange={(e) => setNewGraceDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Retention Window (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={newRetentionDays}
                    onChange={(e) => setNewRetentionDays(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block font-medium mb-1">Audience Description</label>
                  <input
                    type="text"
                    value={newAudience}
                    onChange={(e) => setNewAudience(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busyId === '__new__'}
                  className="sv-primary-btn px-4 py-2 rounded-lg text-xs font-semibold"
                >
                  {busyId === '__new__' ? 'Creating Plan...' : 'Create Plan Tier'}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {plans.map((plan) => {
              const draft = drafts[plan.id] ?? toDraft(plan);
              return (
                <div key={plan.id} className="sv-card rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-base font-bold font-display text-[var(--sv-heading)]">
                        {plan.name}
                      </h4>
                      <div className="text-[11px] font-mono text-[var(--sv-text-secondary)]">
                        id: {plan.id} · {plan.max_cloud_accounts} accounts ·{' '}
                        {plan.vault_quota_bytes > 0 ? formatBytes(plan.vault_quota_bytes) : '0 GB'}
                      </div>
                    </div>
                    <StatusBadge
                      compact
                      tone="success"
                      label={plan.price_ngn_monthly === 0 ? 'Free' : formatNaira(plan.price_ngn_monthly)}
                    />
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <label className="block font-medium mb-1">Plan Name</label>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) => updateField(plan.id, 'name', e.target.value)}
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium mb-1">Max Accounts</label>
                        <input
                          type="number"
                          min={1}
                          max={500}
                          value={draft.max_cloud_accounts}
                          onChange={(e) =>
                            updateField(plan.id, 'max_cloud_accounts', Number(e.target.value))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Native Storage (GB)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.vault_quota_gb}
                          onChange={(e) =>
                            updateField(plan.id, 'vault_quota_gb', Number(e.target.value))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block font-medium mb-1">Monthly (₦)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.price_ngn_monthly}
                          onChange={(e) =>
                            updateField(plan.id, 'price_ngn_monthly', Number(e.target.value))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block font-medium mb-1">Annual (₦)</label>
                        <input
                          type="number"
                          min={0}
                          value={draft.price_ngn_annual}
                          onChange={(e) =>
                            updateField(plan.id, 'price_ngn_annual', Number(e.target.value))
                          }
                          className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busyId === plan.id}
                    onClick={() => void savePlan(plan.id)}
                    className="w-full sv-primary-btn inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg text-xs font-semibold disabled:opacity-60"
                  >
                    <Save className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{busyId === plan.id ? 'Saving...' : 'Save Plan Rules'}</span>
                  </button>
                </div>
              );
            })}
          </div>

          <section className="sv-card rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--sv-border)]">
              <h4 className="text-sm font-semibold font-display text-[var(--sv-heading)]">
                Subscription & Billing History ({subscriptions.length})
              </h4>
            </div>
            <div className="divide-y divide-[var(--sv-border)] text-xs">
              {subscriptions.slice(0, 15).map((sub) => (
                <div key={sub.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-[var(--sv-heading)]">
                      {sub.user_email}
                    </span>{' '}
                    · <span className="font-mono">{sub.plan_id}</span> ({sub.gateway} / {sub.billing_cycle})
                    <div className="text-[11px] text-[var(--sv-text-secondary)]">
                      ref: {sub.gateway_reference} · {sub.verification_note}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold tabular-nums">{formatNaira(sub.amount_ngn)}</span>
                    <StatusBadge
                      compact
                      tone={sub.status === 'active' ? 'success' : 'warning'}
                      label={sub.status}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ==================== TAB 3: SIMULATED STORAGE PROVIDERS ==================== */}
      {activeTab === 'providers' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providerPolicies.map((pol) => {
            const draft = providerDrafts[pol.provider_id];
            return (
              <div key={pol.provider_id} className="sv-card rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <ProviderLogo provider={pol.provider_id} size="md" />
                    <div>
                      <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
                        {pol.display_name}
                      </h3>
                      <p className="text-[11px] text-[var(--sv-text-secondary)] font-mono">
                        Storage Engine · id: {pol.provider_id}
                      </p>
                    </div>
                  </div>
                  <StatusBadge
                    compact
                    tone={draft.enabled && draft.simulated_state === 'active' ? 'success' : 'warning'}
                    label={draft.enabled ? draft.simulated_state : 'Disabled'}
                  />
                </div>

                <div className="space-y-3 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer font-medium">
                    <input
                      type="checkbox"
                      checked={draft.enabled}
                      onChange={(e) =>
                        setProviderDrafts((prev) => ({
                          ...prev,
                          [pol.provider_id]: { ...prev[pol.provider_id], enabled: e.target.checked },
                        }))
                      }
                    />
                    <span>Enable provider in Storage Pool</span>
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium mb-1">Default Capacity (GB)</label>
                      <input
                        type="number"
                        min={1}
                        max={10000}
                        value={draft.default_quota_gb}
                        onChange={(e) =>
                          setProviderDrafts((prev) => ({
                            ...prev,
                            [pol.provider_id]: {
                              ...prev[pol.provider_id],
                              default_quota_gb: Number(e.target.value),
                            },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block font-medium mb-1">Connection Health State</label>
                      <select
                        value={draft.simulated_state}
                        onChange={(e) =>
                          setProviderDrafts((prev) => ({
                            ...prev,
                            [pol.provider_id]: {
                              ...prev[pol.provider_id],
                              simulated_state: e.target.value as SimulatedProviderHealth,
                            },
                          }))
                        }
                        className="w-full px-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                      >
                        <option value="active">Active (Healthy)</option>
                        <option value="rate_limited">Rate Limited (HTTP 429)</option>
                        <option value="offline">Offline (HTTP 503)</option>
                        <option value="full">Quota Full (HTTP 507)</option>
                      </select>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyId === `prov:${pol.provider_id}`}
                  onClick={() => void saveProvider(pol.provider_id)}
                  className="w-full sv-primary-btn inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-lg text-xs font-semibold"
                >
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Save Provider Policy</span>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== TAB 4: STORAGE LIMITS ==================== */}
      {activeTab === 'limits' && (
        <section className="sv-card rounded-xl p-5 space-y-4 max-w-2xl text-xs">
          <div>
            <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
              Global Storage Pool & Quota Policies
            </h3>
            <p className="text-[var(--sv-text-secondary)]">
              Configure the built-in Sky Vault Starter Pool, per-provider account caps, and default overflow toggles.
            </p>
          </div>

          <label className="flex items-center gap-2 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={starterEnabled}
              onChange={(e) => setStarterEnabled(e.target.checked)}
            />
            <span>Enable Sky Vault Starter Pool (Priority 0 starter capacity for new users)</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-medium mb-1">Starter Pool Default Quota (GB)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={starterQuotaGb}
                onChange={(e) => setStarterQuotaGb(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Soft Warn Limit Per Provider</label>
              <input
                type="number"
                min={1}
                max={25}
                value={maxFreePerProvider}
                onChange={(e) => setMaxFreePerProvider(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)] tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--sv-border)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={defaultReplication}
                onChange={(e) => setDefaultReplication(e.target.checked)}
              />
              <span>Default cross-provider replication enabled for new uploads</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={defaultOverflow}
                onChange={(e) => setDefaultOverflow(e.target.checked)}
              />
              <span>Default paid overflow failover enabled when eligible</span>
            </label>
          </div>

          <button
            type="button"
            disabled={busyId === 'sys:limits'}
            onClick={() => void saveLimitsOrSettings('limits')}
            className="sv-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busyId === 'sys:limits' ? 'Saving...' : 'Save Storage Limits'}</span>
          </button>
        </section>
      )}

      {/* ==================== TAB 5: SYSTEM SETTINGS ==================== */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <section className="sv-card rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
              Platform Banner & Maintenance
            </h3>
            <div>
              <label className="block font-medium mb-1">Workspace Notice Banner Copy</label>
              <textarea
                rows={3}
                value={bannerText}
                onChange={(e) => setBannerText(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
              />
            </div>
            <label className="flex items-center gap-2 font-medium cursor-pointer">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
              />
              <span>Enable Maintenance Mode notice flag</span>
            </label>
            <button
              type="button"
              disabled={busyId === 'sys:settings'}
              onClick={() => void saveLimitsOrSettings('settings')}
              className="sv-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Save System Settings</span>
            </button>
          </section>

          <section className="sv-card rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
              Server Integration & Credential Policy Status
            </h3>
            <div className="p-3 rounded-lg bg-[var(--sv-input-bg)] border border-[var(--sv-border)] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Gemini AI (Sky Vault Intelligence)</span>
                <StatusBadge
                  compact
                  tone={overview?.gemini_configured ? 'success' : 'warning'}
                  label={overview?.gemini_configured ? 'Ready' : 'Env Var Needed'}
                />
              </div>
              <p className="text-[var(--sv-text-secondary)]">
                {overview?.gemini_configured
                  ? 'Server-side GEMINI_API_KEY is active via @google/genai.'
                  : 'Set GEMINI_API_KEY in server environment variables and restart the server to activate Sky Vault Intelligence.'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-[var(--sv-input-bg)] border border-[var(--sv-border)] space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-semibold">Cloud Storage Credential Policy</span>
                <StatusBadge compact tone="success" label="Built-in Engine" />
              </div>
              <p className="text-[var(--sv-text-secondary)]">
                Third-party provider API credentials (Google Drive, Dropbox, OneDrive, Box) and live payment secrets are disabled in this development environment.
              </p>
            </div>
          </section>
        </div>
      )}

      {/* ==================== TAB 6: ACTIVITY LOGS ==================== */}
      {activeTab === 'logs' && (
        <section className="sv-card rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--sv-border)] flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
              System & Administrator Activity Log ({auditEntries.length})
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--sv-text-secondary)]" />
                <input
                  type="text"
                  value={logQuery}
                  onChange={(e) => setLogQuery(e.target.value)}
                  placeholder="Filter actions or emails..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
                />
              </div>
              <select
                value={logActorFilter}
                onChange={(e) => setLogActorFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
              >
                <option value="all">All Actors</option>
                <option value="admin">Admin</option>
                <option value="user">Users</option>
                <option value="svi">SVI Assistant</option>
                <option value="system">System</option>
              </select>
            </div>
          </div>

          <div className="divide-y divide-[var(--sv-border)] text-xs max-h-[520px] overflow-y-auto">
            {auditEntries.map((entry) => (
              <div key={entry.id} className="px-5 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <StatusBadge
                      compact
                      tone={entry.actor === 'admin' ? 'warning' : 'success'}
                      label={entry.actor}
                    />
                    <span className="font-semibold text-[var(--sv-heading)]">{entry.action}</span>
                    {entry.resource_id && (
                      <span className="font-mono text-[var(--sv-text-secondary)]">
                        ({entry.resource_id})
                      </span>
                    )}
                  </div>
                  {entry.user_email && (
                    <div className="text-[11px] text-[var(--sv-text-secondary)]">
                      Actor email: {entry.user_email}
                    </div>
                  )}
                </div>
                <span className="text-[var(--sv-text-secondary)] tabular-nums">
                  {formatDateTime(entry.created_at)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* ==================== TAB 7: ADMIN SECURITY ==================== */}
      {activeTab === 'security' && (
        <form onSubmit={handlePasswordChange} className="sv-card rounded-xl p-5 space-y-4 max-w-lg text-xs">
          <div>
            <h3 className="text-sm font-bold font-display text-[var(--sv-heading)]">
              Change Administrator Password & Recovery Email
            </h3>
            <p className="text-[var(--sv-text-secondary)]">
              Passwords are salted & hashed with scrypt server-side. Rotating your admin password rotates your active admin session token immediately.
            </p>
          </div>
          <div>
            <label className="block font-medium mb-1">Current Administrator Password</label>
            <input
              type="password"
              required
              value={currentAdminPassword}
              onChange={(e) => setCurrentAdminPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">New Administrator Password</label>
            <input
              type="password"
              required
              value={newAdminPassword}
              onChange={(e) => setNewAdminPassword(e.target.value)}
              placeholder="Minimum 8 chars (letter + number)"
              className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Confirm New Password</label>
            <input
              type="password"
              required
              value={confirmAdminPassword}
              onChange={(e) => setConfirmAdminPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Administrator Recovery Email</label>
            <input
              type="email"
              value={recoveryEmailDraft}
              onChange={(e) => setRecoveryEmailDraft(e.target.value)}
              placeholder="security-admin@yourdomain.com"
              className="w-full px-3 py-2 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-input-bg)]"
            />
          </div>
          <button
            type="submit"
            disabled={busyId === '__adm_pw__'}
            className="sv-primary-btn inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{busyId === '__adm_pw__' ? 'Updating...' : 'Update Admin Password'}</span>
          </button>
        </form>
      )}
    </div>
  );
}
