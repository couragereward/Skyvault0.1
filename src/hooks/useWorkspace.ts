import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { auth } from '../lib/firebase';
import {
  syncFirebaseUserProfile,
  syncSimulatedAccountToFirestore,
} from '../lib/firebaseSync';
import type {
  ActiveCloudProvider,
  AdminOverviewPayload,
  CloudProvider,
  DrawerSlug,
  FileLocationProvider,
  PaymentGateway,
  PendingSviAction,
  PlanId,
  PooledAccountView,
  PooledFileView,
  PooledProviderId,
  PooledS3PresetId,
  PooledStorageSummary,
  PooledUserSettings,
  ProfileRecord,
  RecoveryJobRecord,
  SimulatedProviderHealth,
  SimulatedProviderPolicy,
  SystemSettingsConfig,
  ThemePreference,
  TierCode,
  WorkspacePayload,
} from '../types/skyvault';

const THEME_STORAGE_KEY = 'skyvault.theme';

function readStoredTheme(): ThemePreference | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark' || val === 'system') {
      return val;
    }
  } catch {
    // Ignore storage access restrictions
  }
  return null;
}

function writeStoredTheme(theme: ThemePreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage access restrictions
  }
}

// Get the API base URL from environment, defaulting to relative paths
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '') || '';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const fullUrl = url.startsWith('/') ? `${API_BASE_URL}${url}` : url;
  const res = await fetch(fullUrl, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  const data = await res.json();
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`) as Error & {
      code?: string;
      status?: number;
      payload?: Record<string, unknown>;
    };
    err.code = data?.code;
    err.status = res.status;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export interface BootstrapStatus {
  mode: 'simulation';
  public_demo_mode: boolean;
  firebase_configured: boolean;
  firebase_project_id?: string;
}

export interface AdminAuthStatus {
  env_configured: boolean;
  claimed: boolean;
  has_recovery_email?: boolean;
}

export interface PooledProviderPresetInfo {
  id: string;
  provider: PooledProviderId;
  preset: PooledS3PresetId | null;
  name: string;
  typicalFreeQuotaBytes: number;
  typicalFreeQuotaHint: string;
  defaultEndpointHint: string;
  defaultRegion: string;
  disclaimer: string;
  enabled: boolean;
}

export interface PooledStatePayload {
  summary: PooledStorageSummary;
  accounts: PooledAccountView[];
  files: PooledFileView[];
}

export interface PooledPresetsPayload {
  presets: PooledProviderPresetInfo[];
  skyvaultS3Configured: boolean;
  maxFreeAccountsPerProvider: number;
}

export interface SimulatedConnectionInput {
  provider: ActiveCloudProvider;
  label: string;
  accountAlias?: string;
  quotaBytes: number;
  simulatedState?: SimulatedProviderHealth;
  slotAccountId?: string;
  allowNewSeparate?: boolean;
}

export function useWorkspace() {
  const queryClient = useQueryClient();

  const [localTheme, setLocalTheme] = useState<ThemePreference | null>(() => readStoredTheme());
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [adminSessionToken, setAdminSessionToken] = useState<string | null>(null);

  const activeToken = sessionToken ?? adminSessionToken;

  const authHeaders = useCallback(
    (tokenOverride?: string | null): Record<string, string> => {
      const tok = tokenOverride ?? sessionToken ?? adminSessionToken;
      return tok ? { Authorization: `Bearer ${tok}` } : {};
    },
    [sessionToken, adminSessionToken],
  );

  const bootstrapQuery = useQuery<BootstrapStatus>({
    queryKey: ['auth-bootstrap'],
    queryFn: () => apiJson<BootstrapStatus>('/api/auth/bootstrap'),
    staleTime: 60_000,
  });

  const workspaceQuery = useQuery<WorkspacePayload>({
    queryKey: ['workspace', activeToken],
    queryFn: () =>
      apiJson<WorkspacePayload>('/api/workspace', {
        headers: authHeaders(activeToken),
      }),
    enabled: Boolean(activeToken),
    staleTime: 10_000,
  });

  const pooledStateQuery = useQuery<PooledStatePayload>({
    queryKey: ['pooled-state', sessionToken],
    queryFn: () =>
      apiJson<PooledStatePayload>('/api/pooled/state', {
        headers: authHeaders(sessionToken),
      }),
    enabled: Boolean(sessionToken),
    staleTime: 10_000,
  });

  const pooledPresetsQuery = useQuery<PooledPresetsPayload>({
    queryKey: ['pooled-presets', sessionToken],
    queryFn: () =>
      apiJson<PooledPresetsPayload>('/api/pooled/presets', {
        headers: authHeaders(sessionToken),
      }),
    enabled: Boolean(sessionToken),
    staleTime: 60_000,
  });

  const adminAuthStatusQuery = useQuery<AdminAuthStatus>({
    queryKey: ['admin-auth-status'],
    queryFn: () => apiJson<AdminAuthStatus>('/api/admin/auth/status'),
    staleTime: 15_000,
  });

  const adminOverviewQuery = useQuery<AdminOverviewPayload>({
    queryKey: ['admin-overview', adminSessionToken],
    queryFn: () =>
      apiJson<AdminOverviewPayload>('/api/admin/overview', {
        headers: authHeaders(adminSessionToken),
      }),
    enabled: Boolean(adminSessionToken),
    staleTime: 10_000,
  });

  const themePreference: ThemePreference =
    localTheme ?? workspaceQuery.data?.profile.theme_preference ?? 'system';

  const activeTheme: 'light' | 'dark' | 'aura' =
    themePreference === 'dark' ? 'dark' : themePreference === 'light' ? 'light' : 'aura';

  const resolvedTheme: 'light' | 'dark' = activeTheme === 'dark' ? 'dark' : 'light';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'aura');
    let bgHex = '#F8FAF7';
    if (activeTheme === 'dark') {
      root.classList.add('dark');
      root.style.colorScheme = 'dark';
      bgHex = '#071C17';
    } else if (activeTheme === 'aura') {
      root.classList.add('aura');
      root.style.colorScheme = 'light';
      bgHex = '#E5E9DC';
    } else {
      root.style.colorScheme = 'light';
    }
    root.style.backgroundColor = bgHex;
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      themeMeta.setAttribute('content', bgHex);
    }
  }, [activeTheme]);

  useEffect(() => {
    const serverTheme = workspaceQuery.data?.profile.theme_preference;
    if (!serverTheme || !sessionToken) return;
    if (localTheme === null) {
      setLocalTheme(serverTheme);
      writeStoredTheme(serverTheme);
    } else if (localTheme !== serverTheme) {
      void apiJson('/api/profile/theme', {
        method: 'PATCH',
        headers: authHeaders(sessionToken),
        body: JSON.stringify({ theme_preference: localTheme }),
      })
        .then(() => queryClient.invalidateQueries({ queryKey: ['workspace'] }))
        .catch(() => undefined);
    }
  }, [workspaceQuery.data?.profile.theme_preference, localTheme, sessionToken, authHeaders, queryClient]);

  // Non-blocking Firestore mirror sync when user is authenticated with verified Firebase Auth
  useEffect(() => {
    const profile = workspaceQuery.data?.profile;
    const fbUser = auth.currentUser;
    if (!profile || !fbUser || !fbUser.emailVerified) return;
    void syncFirebaseUserProfile({
      displayName: profile.full_name,
      email: profile.email,
      planId: profile.plan_id,
      themePreference: profile.theme_preference,
      vaultUsedBytes: profile.vault_used_bytes,
    }).catch(() => undefined);
  }, [
    workspaceQuery.data?.profile.user_id,
    workspaceQuery.data?.profile.plan_id,
    workspaceQuery.data?.profile.theme_preference,
    workspaceQuery.data?.profile.vault_used_bytes,
  ]);

  useEffect(() => {
    const accounts = pooledStateQuery.data?.accounts;
    const fbUser = auth.currentUser;
    if (!accounts || !fbUser || !fbUser.emailVerified) return;
    for (const acc of accounts) {
      if (acc.status !== 'awaiting_credentials') {
        void syncSimulatedAccountToFirestore({
          id: acc.id,
          provider: acc.provider,
          label: acc.label,
          accountAlias: acc.accountAlias,
          quotaBytes: acc.quotaBytes,
          usedBytes: acc.usedBytes,
          status: acc.status,
          priority: acc.priority,
        }).catch(() => undefined);
      }
    }
  }, [pooledStateQuery.data?.accounts]);

  const invalidateAll = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workspace'] }),
      queryClient.invalidateQueries({ queryKey: ['pooled-state'] }),
      queryClient.invalidateQueries({ queryKey: ['pooled-presets'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-overview'] }),
    ]);
  }, [queryClient]);

  const registerAccount = useMutation({
    mutationFn: async (payload: {
      full_name: string;
      email: string;
      password: string;
    }) => {
      const res = await apiJson<{ profile: ProfileRecord; session_token: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({
            ...payload,
            theme_preference: themePreference,
          }),
        },
      );
      setSessionToken(res.session_token);
      return res;
    },
    onSuccess: invalidateAll,
  });

  const loginAccount = useMutation({
    mutationFn: async (payload: { email: string; password: string }) => {
      const res = await apiJson<{ profile: ProfileRecord; session_token: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      setSessionToken(res.session_token);
      return res;
    },
    onSuccess: invalidateAll,
  });

  const syncFirebaseSession = useMutation({
    mutationFn: async (payload: {
      user_id: string;
      email: string;
      full_name?: string;
      email_verified: boolean;
    }) => {
      const res = await apiJson<{ profile: ProfileRecord; session_token: string }>(
        '/api/auth/firebase-session',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      setSessionToken(res.session_token);
      return res;
    },
    onSuccess: invalidateAll,
  });

  const logoutAccount = useMutation({
    mutationFn: async () => {
      const token = sessionToken;
      setSessionToken(null);
      return apiJson<{ signed_out: boolean }>('/api/auth/logout', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['workspace'] });
      queryClient.removeQueries({ queryKey: ['pooled-state'] });
    },
  });

  const deleteAccount = useMutation({
    mutationFn: async () => {
      const token = sessionToken;
      const res = await apiJson<{ deleted: boolean }>('/api/auth/account', {
        method: 'DELETE',
        headers: authHeaders(token),
      });
      setSessionToken(null);
      return res;
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['workspace'] });
      queryClient.removeQueries({ queryKey: ['pooled-state'] });
    },
  });

  const setupAdminPassword = useMutation({
    mutationFn: async (payload: {
      identifier: string;
      password: string;
      recovery_email?: string;
    }) => {
      const res = await apiJson<{ admin_session_token: string; claimed: boolean; identifier: string }>(
        '/api/admin/setup-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      setAdminSessionToken(res.admin_session_token);
      return res;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-auth-status'] });
      await invalidateAll();
    },
  });

  const loginAdmin = useMutation({
    mutationFn: async (payload: { identifier: string; password: string }) => {
      const res = await apiJson<{ admin_session_token: string }>('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setAdminSessionToken(res.admin_session_token);
      return res;
    },
    onSuccess: invalidateAll,
  });

  const changeAdminPassword = useMutation({
    mutationFn: async (payload: {
      current_password: string;
      new_password: string;
      recovery_email?: string;
    }) => {
      const res = await apiJson<{ admin_session_token: string; updated: boolean }>(
        '/api/admin/change-password',
        {
          method: 'POST',
          headers: authHeaders(adminSessionToken),
          body: JSON.stringify(payload),
        },
      );
      setAdminSessionToken(res.admin_session_token);
      return res;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-auth-status'] });
      await invalidateAll();
    },
  });

  const logoutAdmin = useMutation({
    mutationFn: async () => {
      const token = adminSessionToken;
      setAdminSessionToken(null);
      return apiJson<{ signed_out: boolean }>('/api/admin/logout', {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ['workspace'] });
      queryClient.removeQueries({ queryKey: ['admin-overview'] });
    },
  });

  const requestUserForgotPassword = useMutation({
    mutationFn: (email: string) =>
      apiJson<{ accepted: boolean; email_configured: boolean; message: string }>(
        '/api/auth/forgot-password',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        },
      ),
  });

  const confirmUserResetPassword = useMutation({
    mutationFn: (payload: { email: string; reset_code: string; new_password: string }) =>
      apiJson<{ reset: boolean }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const requestAdminForgotPassword = useMutation({
    mutationFn: (email: string) =>
      apiJson<{
        accepted: boolean;
        email_configured: boolean;
        env_override: boolean;
        message: string;
      }>('/api/admin/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
  });

  const confirmAdminResetPassword = useMutation({
    mutationFn: (payload: { email: string; reset_code: string; new_password: string }) =>
      apiJson<{ reset: boolean; env_override: boolean }>('/api/admin/reset-password', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const updateTheme = useMutation({
    mutationFn: async (theme: ThemePreference) => {
      setLocalTheme(theme);
      writeStoredTheme(theme);
      if (!sessionToken) {
        return { localOnly: true };
      }
      return apiJson('/api/profile/theme', {
        method: 'PATCH',
        headers: authHeaders(sessionToken),
        body: JSON.stringify({ theme_preference: theme }),
      });
    },
    onSuccess: async () => {
      if (sessionToken) {
        await queryClient.invalidateQueries({ queryKey: ['workspace'] });
      }
    },
  });

  const dismissLegacyNotice = useMutation({
    mutationFn: () =>
      apiJson<{ dismissed: boolean }>('/api/workspace/dismiss-legacy-notice', {
        method: 'POST',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  /* ========================================================================
     SIMULATED POOLED STORAGE MUTATIONS
     ======================================================================== */
  const testPooledConnection = useMutation({
    mutationFn: (payload: {
      provider: ActiveCloudProvider;
      accountAlias?: string;
      simulatedState?: SimulatedProviderHealth;
    }) =>
      apiJson<{
        ok: boolean;
        message: string;
        detectedUsedBytes?: number;
        detectedTotalBytes?: number;
      }>('/api/pooled/test', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
  });

  const connectPooledAccount = useMutation({
    mutationFn: (payload: SimulatedConnectionInput) =>
      apiJson<{
        account: PooledAccountView;
        exceedsFreeProviderLimit: boolean;
        warning: string | null;
        probeMessage: string;
        summary: PooledStorageSummary;
      }>('/api/pooled/accounts', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const updatePooledAccount = useMutation({
    mutationFn: (payload: {
      accountId: string;
      label?: string;
      accountAlias?: string;
      quotaBytes?: number;
      priority?: number;
      disabled?: boolean;
      status?: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled';
      move?: 'up' | 'down';
    }) => {
      const { accountId, ...updates } = payload;
      return apiJson<{ accounts: PooledAccountView[]; summary: PooledStorageSummary }>(
        `/api/pooled/accounts/${encodeURIComponent(accountId)}`,
        {
          method: 'PATCH',
          headers: authHeaders(sessionToken),
          body: JSON.stringify(updates),
        },
      );
    },
    onSuccess: invalidateAll,
  });

  const testExistingPooledAccount = useMutation({
    mutationFn: (accountId: string) =>
      apiJson<{
        result: { ok: boolean; message: string };
        accounts: PooledAccountView[];
        summary: PooledStorageSummary;
      }>(`/api/pooled/accounts/${encodeURIComponent(accountId)}/test`, {
        method: 'POST',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const syncPooledAccount = useMutation({
    mutationFn: (accountId: string) =>
      apiJson<{ account: PooledAccountView; summary: PooledStorageSummary }>(
        `/api/pooled/accounts/${encodeURIComponent(accountId)}/sync`,
        {
          method: 'POST',
          headers: authHeaders(sessionToken),
        },
      ),
    onSuccess: invalidateAll,
  });

  const migratePooledAccount = useMutation({
    mutationFn: (accountId: string) =>
      apiJson<{
        migratedCount: number;
        failedCount: number;
        accounts: PooledAccountView[];
        files: PooledFileView[];
        summary: PooledStorageSummary;
      }>(`/api/pooled/accounts/${encodeURIComponent(accountId)}/migrate`, {
        method: 'POST',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const disconnectPooledAccount = useMutation({
    mutationFn: (accountId: string) =>
      apiJson<{
        removedAccountId: string;
        filesRemovedFromIndex: number;
        accounts: PooledAccountView[];
        files: PooledFileView[];
        summary: PooledStorageSummary;
      }>(`/api/pooled/accounts/${encodeURIComponent(accountId)}`, {
        method: 'DELETE',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const syncAllPooledAccounts = useMutation({
    mutationFn: () =>
      apiJson<{ accounts: PooledAccountView[]; summary: PooledStorageSummary }>(
        '/api/pooled/sync-all',
        {
          method: 'POST',
          headers: authHeaders(sessionToken),
        },
      ),
    onSuccess: invalidateAll,
  });

  const updatePooledSettings = useMutation({
    mutationFn: (payload: Partial<PooledUserSettings>) =>
      apiJson<{
        settings: PooledUserSettings;
        accounts: PooledAccountView[];
        summary: PooledStorageSummary;
      }>('/api/pooled/settings', {
        method: 'PATCH',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const mutatePooledFile = useMutation({
    mutationFn: (payload: {
      fileId: string;
      action: 'rename' | 'move';
      name?: string;
      drawerSlug?: DrawerSlug;
      remotePath?: string;
      targetAccountId?: string | null;
    }) => {
      const { fileId, ...body } = payload;
      return apiJson<{
        file: PooledFileView;
        accounts: PooledAccountView[];
        files: PooledFileView[];
        summary: PooledStorageSummary;
      }>(`/api/pooled/files/${encodeURIComponent(fileId)}`, {
        method: 'PATCH',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(body),
      });
    },
    onSuccess: invalidateAll,
  });

  const deletePooledFile = useMutation({
    mutationFn: (fileId: string) =>
      apiJson<{
        deleted: boolean;
        accounts: PooledAccountView[];
        files: PooledFileView[];
        summary: PooledStorageSummary;
      }>(`/api/pooled/files/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const uploadPooledFileChunked = useCallback(
    async (params: {
      file: File | null;
      fallbackName?: string;
      drawerSlug: DrawerSlug;
      targetAccountId?: string | null;
      remotePath?: string;
      onProgress?: (percent: number) => void;
    }) => {
      const headers = authHeaders(sessionToken);
      if (!params.file) {
        const name = (params.fallbackName ?? '').trim();
        if (!name) throw new Error('Select a file or provide a filename to upload.');
        params.onProgress?.(40);
        const res = await apiJson<{
          file: PooledFileView;
          accounts: PooledAccountView[];
          files: PooledFileView[];
          summary: PooledStorageSummary;
        }>('/api/pooled/upload', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            name,
            drawerSlug: params.drawerSlug,
            targetAccountId: params.targetAccountId || null,
            remotePath: params.remotePath,
            mimeType: 'application/octet-stream',
          }),
        });
        params.onProgress?.(100);
        await invalidateAll();
        return res;
      }

      const file = params.file;
      const initRes = await apiJson<{
        uploadId: string;
        chunkSize: number;
        expiresAt: string;
      }>('/api/pooled/uploads/init', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          fileName: file.name,
          mimeType: file.type || 'application/octet-stream',
          drawerSlug: params.drawerSlug,
          targetAccountId: params.targetAccountId || null,
          remotePath: params.remotePath,
          totalSize: file.size,
        }),
      });

      const { uploadId, chunkSize } = initRes;
      const totalParts = Math.max(1, Math.ceil(file.size / chunkSize));

      try {
        for (let partIndex = 0; partIndex < totalParts; partIndex++) {
          const start = partIndex * chunkSize;
          const end = Math.min(file.size, start + chunkSize);
          const slice = file.slice(start, end);

          let uploaded = false;
          let lastErr: Error | null = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              const partRes = await fetch(
                `/api/pooled/uploads/${encodeURIComponent(uploadId)}/part/${partIndex}`,
                {
                  method: 'PUT',
                  headers: {
                    ...headers,
                    'Content-Type': 'application/octet-stream',
                  },
                  body: slice,
                },
              );
              if (!partRes.ok) {
                const errPayload = await partRes.json().catch(() => ({}));
                throw new Error(errPayload?.error || `Chunk upload failed (${partRes.status})`);
              }
              uploaded = true;
              break;
            } catch (err) {
              lastErr = err instanceof Error ? err : new Error('Chunk upload failed');
              await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
            }
          }
          if (!uploaded) {
            throw lastErr ?? new Error('Chunk upload failed after retries');
          }
          params.onProgress?.(Math.min(95, Math.round(((partIndex + 1) / totalParts) * 95)));
        }

        const completeRes = await apiJson<{
          file: PooledFileView;
          accounts: PooledAccountView[];
          files: PooledFileView[];
          summary: PooledStorageSummary;
        }>(`/api/pooled/uploads/${encodeURIComponent(uploadId)}/complete`, {
          method: 'POST',
          headers,
        });
        params.onProgress?.(100);
        await invalidateAll();
        return completeRes;
      } catch (err) {
        await fetch(`/api/pooled/uploads/${encodeURIComponent(uploadId)}`, {
          method: 'DELETE',
          headers,
        }).catch(() => undefined);
        throw err;
      }
    },
    [authHeaders, sessionToken, invalidateAll],
  );

  const downloadAuthenticatedBlob = useCallback(
    async (url: string, fallbackFileName: string) => {
      const res = await fetch(url, {
        headers: authHeaders(sessionToken),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.error || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objectUrl;
      a.download = fallbackFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
    },
    [authHeaders, sessionToken],
  );

  /* ========================================================================
     VAULT / BILLING / BACKUP / ADMIN MUTATIONS
     ======================================================================== */
  const createNativeFolder = useMutation({
    mutationFn: (payload: { name: string; parent_path: string }) =>
      apiJson('/api/native-storage/folders', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const uploadNativeFile = useMutation({
    mutationFn: (payload: {
      name: string;
      folder_path: string;
      mime_type: string;
      content_base64?: string;
    }) =>
      apiJson('/api/native-storage/upload', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const deleteNativeFile = useMutation({
    mutationFn: (fileId: string) =>
      apiJson(`/api/native-storage/files/${encodeURIComponent(fileId)}`, {
        method: 'DELETE',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const startCheckout = useMutation({
    mutationFn: async (payload: {
      plan_id: PlanId;
      gateway: PaymentGateway;
      billing_cycle: 'monthly' | 'annual';
    }) => {
      const data = await apiJson<{
        status: string;
        mode?: 'live' | 'test' | 'simulation';
        simulated?: boolean;
        authorization_url?: string;
        reference?: string;
        access_code?: string;
        plan_id?: PlanId;
        gateway?: PaymentGateway;
        billing_cycle?: 'monthly' | 'annual';
        amount_ngn?: number;
      }>('/api/subscriptions/checkout', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      });
      await invalidateAll();
      return data;
    },
  });

  const verifyCheckout = useMutation({
    mutationFn: (payload: { reference: string; transaction_id?: string }) =>
      apiJson('/api/subscriptions/verify', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const downgradeToFree = useMutation({
    mutationFn: () =>
      apiJson('/api/subscriptions/downgrade', {
        method: 'POST',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const runSubscriptionLifecycle = useMutation({
    mutationFn: (
      action:
        | 'enter_grace_period'
        | 'expire_subscription'
        | 'cancel_subscription'
        | 'refund_latest'
        | 'restore_active',
    ) =>
      apiJson('/api/subscriptions/lifecycle', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify({ action }),
      }),
    onSuccess: invalidateAll,
  });

  const updateAdminPlanConfig = useMutation({
    mutationFn: (payload: { planId: string; updates: Record<string, unknown> }) =>
      apiJson(`/api/admin/plans/${encodeURIComponent(payload.planId)}`, {
        method: 'PATCH',
        headers: authHeaders(adminSessionToken),
        body: JSON.stringify(payload.updates),
      }),
    onSuccess: invalidateAll,
  });

  const createAdminCustomPlan = useMutation({
    mutationFn: (payload: {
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
    }) =>
      apiJson('/api/admin/plans', {
        method: 'POST',
        headers: authHeaders(adminSessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const adminUpdateUser = useMutation({
    mutationFn: (payload: {
      userId: string;
      plan_id?: string;
      account_status?: 'active' | 'suspended';
      quota_override_bytes?: number | null;
    }) => {
      const { userId, ...body } = payload;
      return apiJson<{ profile: ProfileRecord }>(
        `/api/admin/users/${encodeURIComponent(userId)}`,
        {
          method: 'PATCH',
          headers: authHeaders(adminSessionToken),
          body: JSON.stringify(body),
        },
      );
    },
    onSuccess: invalidateAll,
  });

  const adminUpdateProviderPolicy = useMutation({
    mutationFn: (payload: {
      providerId: ActiveCloudProvider;
      enabled?: boolean;
      default_quota_bytes?: number;
      simulated_state?: SimulatedProviderHealth;
    }) => {
      const { providerId, ...body } = payload;
      return apiJson<{ policy: SimulatedProviderPolicy }>(
        `/api/admin/providers/${encodeURIComponent(providerId)}`,
        {
          method: 'PATCH',
          headers: authHeaders(adminSessionToken),
          body: JSON.stringify(body),
        },
      );
    },
    onSuccess: invalidateAll,
  });

  const adminUpdateSystemSettings = useMutation({
    mutationFn: (payload: Partial<SystemSettingsConfig>) =>
      apiJson<{ settings: SystemSettingsConfig }>('/api/admin/system-settings', {
        method: 'PATCH',
        headers: authHeaders(adminSessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const uploadFile = useMutation({
    mutationFn: (payload: {
      name: string;
      drawer_slug: DrawerSlug;
      provider: FileLocationProvider;
      cloud_account_id?: string | null;
      mime_type: string;
      content_base64?: string;
      size_bytes?: number;
    }) =>
      apiJson('/api/files/upload', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const mutateFile = useMutation({
    mutationFn: (payload: {
      id: string;
      action: 'rename' | 'move' | 'trash' | 'restore';
      name?: string;
      drawer_slug?: DrawerSlug;
      remote_path?: string;
      confirm_only_copy?: boolean;
    }) =>
      apiJson(`/api/files/${payload.id}`, {
        method: 'PATCH',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const deleteFilePermanent = useMutation({
    mutationFn: (payload: { id: string; confirm_only_copy: boolean }) =>
      apiJson(`/api/files/${payload.id}?confirm_only_copy=${payload.confirm_only_copy}`, {
        method: 'DELETE',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const retryBackup = useMutation({
    mutationFn: (runId: string) =>
      apiJson(`/api/backups/retry/${runId}`, {
        method: 'POST',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const addExclusion = useMutation({
    mutationFn: (payload: { folder_path: string; reason: string }) =>
      apiJson('/api/backups/exclusions', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const removeExclusion = useMutation({
    mutationFn: (id: string) =>
      apiJson(`/api/backups/exclusions/${id}`, {
        method: 'DELETE',
        headers: authHeaders(sessionToken),
      }),
    onSuccess: invalidateAll,
  });

  const runRecoveryJob = useMutation({
    mutationFn: (payload: {
      target_type: RecoveryJobRecord['target_type'];
      target_provider: FileLocationProvider | null;
      file_ids: string[];
    }) =>
      apiJson<{
        job: RecoveryJobRecord;
        manifest: Array<{ id: string; name: string; sha256_checksum: string; size_bytes: number }>;
      }>('/api/recovery/jobs', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    onSuccess: invalidateAll,
  });

  const sendSviMessage = useCallback(
    (payload: {
      message: string;
      history: Array<{ role: 'user' | 'assistant'; content: string }>;
    }) =>
      apiJson<{
        reply: string;
        tools_used?: string[];
        pending_action?: PendingSviAction | null;
      }>('/api/svi/chat', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      }),
    [authHeaders, sessionToken],
  );

  const confirmSviAction = useCallback(
    async (payload: { action_id: string; decision: 'confirm' | 'cancel' }) => {
      const res = await apiJson<{
        confirmed?: boolean;
        cancelled?: boolean;
        navigate_to?: string;
        open_provider_id?: CloudProvider;
      }>('/api/svi/confirm', {
        method: 'POST',
        headers: authHeaders(sessionToken),
        body: JSON.stringify(payload),
      });
      if (payload.decision === 'confirm') {
        await invalidateAll();
      }
      return res;
    },
    [authHeaders, sessionToken, invalidateAll],
  );

  return {
    bootstrapQuery,
    workspaceQuery,
    pooledStateQuery,
    pooledPresetsQuery,
    adminAuthStatusQuery,
    adminOverviewQuery,
    sessionToken,
    adminSessionToken,
    activeTheme,
    resolvedTheme,
    themePreference,
    registerAccount,
    loginAccount,
    syncFirebaseSession,
    logoutAccount,
    deleteAccount,
    setupAdminPassword,
    loginAdmin,
    changeAdminPassword,
    logoutAdmin,
    requestUserForgotPassword,
    confirmUserResetPassword,
    requestAdminForgotPassword,
    confirmAdminResetPassword,
    updateTheme,
    dismissLegacyNotice,
    testPooledConnection,
    connectPooledAccount,
    updatePooledAccount,
    testExistingPooledAccount,
    syncPooledAccount,
    migratePooledAccount,
    disconnectPooledAccount,
    syncAllPooledAccounts,
    updatePooledSettings,
    mutatePooledFile,
    uploadPooledFileChunked,
    deletePooledFile,
    downloadAuthenticatedBlob,
    createNativeFolder,
    uploadNativeFile,
    deleteNativeFile,
    startCheckout,
    verifyCheckout,
    downgradeToFree,
    runSubscriptionLifecycle,
    updateAdminPlanConfig,
    createAdminCustomPlan,
    adminUpdateUser,
    adminUpdateProviderPolicy,
    adminUpdateSystemSettings,
    uploadFile,
    mutateFile,
    deleteFilePermanent,
    retryBackup,
    addExclusion,
    removeExclusion,
    runRecoveryJob,
    sendSviMessage,
    confirmSviAction,
    invalidate: invalidateAll,
  };
}
