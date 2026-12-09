import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { CloudProvider } from '../../src/types/skyvault.ts';
import { isSupabaseStatePersistenceEnabled, persistSupabaseState } from '../supabaseState.ts';
import { isPublicDemoMode } from '../deploymentMode.ts';

export interface StoredProviderCredentials {
  account_id: string;
  user_id: string;
  provider: CloudProvider;
  auth_kind: 'simulation' | 's3_keys' | 'email_password' | 'webdav_auth' | 'sftp_auth';
  account_alias?: string;
  key_id?: string;
  secret_key?: string;
  bucket?: string;
  region?: string;
  endpoint_url?: string;
  instance_url?: string;
  username?: string;
}

interface EncryptedEnvelope {
  v: 1;
  keyVersion?: string;
  iv: string;
  tag: string;
  data: string;
}

const DATA_DIR = path.resolve(process.cwd(), '.skyvault-data');
const VAULT_FILE = path.join(DATA_DIR, 'token-vault.enc.json');
const RUNTIME_KEY_FILE = path.join(DATA_DIR, '.runtime-master.key');

function parseKeyMaterial(raw: string): Buffer {
  if (/^[0-9a-f]{64}$/i.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  const b64 = Buffer.from(raw, 'base64');
  if (b64.length === 32) {
    return b64;
  }
  return crypto.scryptSync(raw, 'sky-vault-token-vault-salt-v1', 32);
}

function getCurrentKeyVersion(): string {
  return process.env.ENCRYPTION_KEY_VERSION?.trim() || 'v1';
}

function resolveMasterKey(keyVersion?: string): Buffer {
  const version = keyVersion?.trim() || getCurrentKeyVersion();
  const normalizedVersionSuffix = version.toUpperCase().replace(/[^A-Z0-9_]/g, '_');
  const versionedEnv =
    process.env[`ENCRYPTION_KEY_${normalizedVersionSuffix}`]?.trim() ||
    process.env[`TOKEN_ENCRYPTION_KEY_${normalizedVersionSuffix}`]?.trim();
  if (versionedEnv) {
    return parseKeyMaterial(versionedEnv);
  }

  const configured =
    process.env.ENCRYPTION_KEY?.trim() || process.env.TOKEN_ENCRYPTION_KEY?.trim();
  if (configured) {
    return parseKeyMaterial(configured);
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('ENCRYPTION_KEY or TOKEN_ENCRYPTION_KEY is required in production.');
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(RUNTIME_KEY_FILE)) {
    const raw = fs.readFileSync(RUNTIME_KEY_FILE, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(RUNTIME_KEY_FILE, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

class EncryptedTokenVault {
  private entries: Map<string, EncryptedEnvelope>;

  constructor() {
    this.entries = new Map();
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (process.env.NODE_ENV === 'test' || isPublicDemoMode()) return;
    try {
      if (!fs.existsSync(VAULT_FILE)) return;
      const parsed = JSON.parse(fs.readFileSync(VAULT_FILE, 'utf8')) as Record<string, EncryptedEnvelope>;
      for (const [k, v] of Object.entries(parsed)) {
        if (v && v.v === 1 && v.iv && v.tag && v.data) {
          this.entries.set(k, v);
        }
      }
    } catch {
      this.entries = new Map();
    }
  }

  private saveToDisk(): void {
    if (process.env.NODE_ENV === 'test' || isPublicDemoMode()) return;
    const snapshot = this.getPersistedStateSnapshot();
    if (isSupabaseStatePersistenceEnabled()) {
      persistSupabaseState('token-vault', snapshot);
      return;
    }

    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(VAULT_FILE, JSON.stringify(snapshot, null, 2), { mode: 0o600 });
  }

  getPersistedStateSnapshot(): Record<string, EncryptedEnvelope> {
    return Object.fromEntries(this.entries.entries());
  }

  restorePersistedState(value: unknown): void {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Invalid persisted token vault state.');
    }
    this.entries.clear();
    for (const [key, envelope] of Object.entries(value as Record<string, EncryptedEnvelope>)) {
      if (envelope && envelope.v === 1 && envelope.iv && envelope.tag && envelope.data) {
        this.entries.set(key, envelope);
      }
    }
  }

  private encrypt(payload: StoredProviderCredentials): EncryptedEnvelope {
    const keyVersion = getCurrentKeyVersion();
    const key = resolveMasterKey(keyVersion);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(payload.user_id, 'utf8'));
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      v: 1,
      keyVersion,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: ciphertext.toString('base64'),
    };
  }

  private decrypt(envelope: EncryptedEnvelope, expectedUserId: string): StoredProviderCredentials | null {
    try {
      const key = resolveMasterKey(envelope.keyVersion || 'v1');
      const iv = Buffer.from(envelope.iv, 'base64');
      const tag = Buffer.from(envelope.tag, 'base64');
      const ciphertext = Buffer.from(envelope.data, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      if (envelope.keyVersion) {
        decipher.setAAD(Buffer.from(expectedUserId, 'utf8'));
      }
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      return JSON.parse(plaintext) as StoredProviderCredentials;
    } catch {
      return null;
    }
  }

  setCredentials(accountId: string, creds: StoredProviderCredentials): void {
    const envelope = this.encrypt(creds);
    this.entries.set(accountId, envelope);
    this.saveToDisk();
  }

  getCredentials(accountId: string, expectedUserId: string): StoredProviderCredentials | null {
    const envelope = this.entries.get(accountId);
    if (!envelope) return null;
    const decoded = this.decrypt(envelope, expectedUserId);
    if (!decoded || decoded.user_id !== expectedUserId) {
      return null;
    }
    return decoded;
  }

  hasCredentials(accountId: string): boolean {
    return this.entries.has(accountId);
  }

  deleteCredentials(accountId: string): void {
    if (this.entries.delete(accountId)) {
      this.saveToDisk();
    }
  }

  deleteUserCredentials(userId: string): void {
    let changed = false;
    for (const [accountId, envelope] of this.entries.entries()) {
      const decoded = this.decrypt(envelope, userId);
      if (decoded && decoded.user_id === userId) {
        this.entries.delete(accountId);
        changed = true;
      }
    }
    if (changed) {
      this.saveToDisk();
    }
  }
}

export const tokenVault = new EncryptedTokenVault();
