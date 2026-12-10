import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isPublicDemoMode } from './deploymentMode.ts';

type StateKey = 'workspace' | 'pooled' | 'token-vault';

interface StoredStateRow {
  payload: unknown;
  revision: number;
}

let client: SupabaseClient | null = null;
const revisions = new Map<StateKey, number>();
let writeQueue: Promise<void> = Promise.resolve();
const writeFailures: Error[] = [];

export function initializeSupabaseStatePersistence(): boolean {
  if (isPublicDemoMode()) return false;

  const url = process.env.SUPABASE_URL?.trim();
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  const configured = Boolean(url && secretKey);

  if (!configured) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY are required in production.');
    }
    return false;
  }
  if (!url || !secretKey) {
    throw new Error('Both SUPABASE_URL and SUPABASE_SECRET_KEY are required.');
  }

  client = createClient(url, secretKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });
  return true;
}

export function isSupabaseStatePersistenceEnabled(): boolean {
  return client !== null;
}

export function getSupabaseClient(): SupabaseClient {
  if (!client) {
    throw new Error('Supabase server client has not been initialized.');
  }
  return client;
}

export async function loadSupabaseState(key: StateKey): Promise<unknown | null> {
  if (!client) return null;

  const { data, error } = await client
    .from('skyvault_app_state')
    .select('payload, revision')
    .eq('state_key', key)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load Supabase state "${key}": ${error.message}`);
  }

  const row = data as StoredStateRow | null;
  revisions.set(key, row?.revision ?? 0);
  return row?.payload ?? null;
}

export function persistSupabaseState(key: StateKey, payload: unknown): void {
  if (!client) return;

  const clientForWrite = client;
  const snapshot = JSON.parse(JSON.stringify(payload)) as unknown;
  writeQueue = writeQueue
    .then(async () => {
      const expectedRevision = revisions.get(key);
      if (expectedRevision === undefined) {
        throw new Error(`Supabase state "${key}" was not loaded before writing.`);
      }

      const { data, error } = await clientForWrite.rpc('skyvault_write_app_state', {
        p_state_key: key,
        p_payload: snapshot,
        p_expected_revision: expectedRevision,
      });

      if (error) {
        throw new Error(`Failed to persist Supabase state "${key}": ${error.message}`);
      }
      if (typeof data !== 'number' || !Number.isInteger(data)) {
        throw new Error(`Supabase state "${key}" returned an invalid revision.`);
      }

      revisions.set(key, data);
    })
    .catch((error: unknown) => {
      writeFailures.push(
        error instanceof Error ? error : new Error(`Supabase state write failed: ${String(error)}`),
      );
    });
}

export async function flushSupabaseStateWrites(): Promise<void> {
  await writeQueue;
  if (writeFailures.length > 0) {
    const errors = writeFailures.splice(0);
    throw new Error(errors.map((error) => error.message).join('; '));
  }
}
