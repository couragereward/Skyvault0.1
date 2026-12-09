import { pooledStore } from './pooled/pooledStore.ts';
import { tokenVault } from './security/tokenVault.ts';
import { workspaceStore } from './workspaceStore.ts';
import { isPublicDemoMode } from './deploymentMode.ts';
import {
  flushSupabaseStateWrites,
  initializeSupabaseStatePersistence,
  loadSupabaseState,
  persistSupabaseState,
} from './supabaseState.ts';

export async function initializeApplicationPersistence(): Promise<void> {
  if (isPublicDemoMode()) return;

  const enabled = initializeSupabaseStatePersistence();
  if (!enabled) return;

  const [tokenVaultState, pooledState, workspaceState] = await Promise.all([
    loadSupabaseState('token-vault'),
    loadSupabaseState('pooled'),
    loadSupabaseState('workspace'),
  ]);

  if (tokenVaultState !== null) tokenVault.restorePersistedState(tokenVaultState);
  if (pooledState !== null) pooledStore.restorePersistedState(pooledState);
  if (workspaceState !== null) workspaceStore.restorePersistedState(workspaceState);
  else if (process.env.NODE_ENV === 'production') workspaceStore.prepareFreshProductionState();

  if (tokenVaultState === null) {
    persistSupabaseState('token-vault', tokenVault.getPersistedStateSnapshot());
  }
  if (pooledState === null) {
    persistSupabaseState('pooled', pooledStore.getPersistedStateSnapshot());
  }
  if (workspaceState === null) {
    persistSupabaseState('workspace', workspaceStore.getPersistedStateSnapshot());
  }

  await flushSupabaseStateWrites();
}
