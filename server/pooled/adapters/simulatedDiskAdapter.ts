import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import type {
  AdapterConnectionResult,
  AdapterDownloadResult,
  AdapterUploadResult,
  AdapterUsageResult,
  PooledProviderType,
  UnifiedStorageAdapter,
} from '../types.ts';
import {
  deletePersistentObjects,
  downloadPersistentObjectWithMetadata,
  isPersistentObjectStorageEnabled,
  listPersistentObjects,
  uploadPersistentObject,
} from '../../supabaseStorage.ts';

const SIMULATED_ROOT = path.resolve(process.cwd(), '.skyvault-simulated-storage');

export interface SimulatedAdapterContext {
  provider: PooledProviderType;
  namespaceUserId: string;
  accountId: string;
  quotaBytes: number;
  simulatedState?: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled';
}

function sanitizeSegment(raw: string, fallback = 'default'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120);
  return cleaned || fallback;
}

export class SimulatedDiskStorageAdapter implements UnifiedStorageAdapter {
  readonly provider: PooledProviderType;
  private readonly accountDir: string;
  private readonly objectPrefix: string;
  private readonly quotaBytes: number;
  private readonly simulatedState: 'active' | 'rate_limited' | 'offline' | 'full' | 'disabled';

  constructor(ctx: SimulatedAdapterContext) {
    this.provider = ctx.provider;
    const safeUser = sanitizeSegment(ctx.namespaceUserId, 'user');
    const safeAcc = sanitizeSegment(ctx.accountId, 'account');
    this.accountDir = path.resolve(SIMULATED_ROOT, safeUser, safeAcc);
    this.objectPrefix = `simulated/${safeUser}/${safeAcc}`;
    this.quotaBytes = Math.max(0, Math.round(ctx.quotaBytes));
    this.simulatedState = ctx.simulatedState ?? 'active';
  }

  private resolveSafeKeyPath(remoteKey: string): string {
    const safeKey = remoteKey.replace(/^\/+/, '').replace(/\.\./g, '_');
    const target = path.resolve(this.accountDir, safeKey || `obj-${Date.now()}.bin`);
    if (target !== this.accountDir && !target.startsWith(`${this.accountDir}${path.sep}`)) {
      throw new Error('Invalid simulated storage key path.');
    }
    return target;
  }

  private resolveSafeObjectKey(remoteKey: string): string {
    const safeKey = remoteKey
      .replace(/^\/+/, '')
      .split('/')
      .map((segment) => sanitizeSegment(segment, '_'))
      .join('/');
    if (!safeKey || safeKey.split('/').some((segment) => segment === '..')) {
      throw new Error('Invalid simulated storage key.');
    }
    return `${this.objectPrefix}/${safeKey}`;
  }

  private async computeUsage(): Promise<{ usedBytes: number; objectCount: number }> {
    if (!isPersistentObjectStorageEnabled()) return this.computeDiskUsage();
    const objects = await listPersistentObjects(this.objectPrefix);
    return {
      usedBytes: objects.reduce((total, object) => total + object.size, 0),
      objectCount: objects.length,
    };
  }

  private computeDiskUsage(): { usedBytes: number; objectCount: number } {
    if (!fs.existsSync(this.accountDir)) {
      return { usedBytes: 0, objectCount: 0 };
    }
    let usedBytes = 0;
    let objectCount = 0;
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile() && !entry.name.endsWith('.meta.json')) {
          usedBytes += fs.statSync(full).size;
          objectCount += 1;
        }
      }
    };
    walk(this.accountDir);
    return { usedBytes, objectCount };
  }

  private assertWriteOperational(): void {
    if (this.simulatedState === 'offline' || this.simulatedState === 'disabled') {
      const err = new Error('Storage provider is currently offline.') as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    if (this.simulatedState === 'rate_limited') {
      const err = new Error('Storage provider rate limit reached (429).') as Error & { status?: number };
      err.status = 429;
      throw err;
    }
    if (this.simulatedState === 'full') {
      const err = new Error('Storage provider quota full (507).') as Error & { status?: number };
      err.status = 507;
      throw err;
    }
  }

  async testConnection(): Promise<AdapterConnectionResult> {
    if (this.simulatedState === 'offline') {
      return {
        ok: false,
        message: 'Provider health is currently set to Offline.',
      };
    }
    if (this.simulatedState === 'rate_limited') {
      return {
        ok: false,
        message: 'Provider is currently rate-limited (HTTP 429).',
      };
    }
    if (!isPersistentObjectStorageEnabled()) {
      fs.mkdirSync(this.accountDir, { recursive: true, mode: 0o700 });
    }
    const usage = await this.computeUsage();
    return {
      ok: true,
      message: `${this.provider} environment verified and ready.`,
      detectedUsedBytes: usage.usedBytes,
      detectedTotalBytes: this.quotaBytes,
    };
  }

  async upload(
    stream: Readable,
    key: string,
    _size: number,
    mimeType = 'application/octet-stream',
  ): Promise<AdapterUploadResult> {
    this.assertWriteOperational();

    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const body = Buffer.concat(chunks);

    const filePath = this.resolveSafeKeyPath(key);
    let existingSize = 0;
    let current: { usedBytes: number; objectCount: number };
    if (isPersistentObjectStorageEnabled()) {
      const objectKey = this.resolveSafeObjectKey(key);
      const objects = await listPersistentObjects(this.objectPrefix);
      existingSize = objects.find((object) => object.key === objectKey)?.size ?? 0;
      current = {
        usedBytes: objects.reduce((total, object) => total + object.size, 0),
        objectCount: objects.length,
      };
      if (this.quotaBytes > 0 && current.usedBytes - existingSize + body.byteLength > this.quotaBytes) {
        const err = new Error('Storage provider quota exceeded.') as Error & { status?: number };
        err.status = 507;
        throw err;
      }
      await uploadPersistentObject(objectKey, body, mimeType);
      return {
        remoteKey: key,
        bytesWritten: body.byteLength,
        etag: crypto.createHash('sha256').update(body).digest('hex'),
      };
    }
    const existing = fs.existsSync(filePath) ? fs.statSync(filePath).size : 0;
    current = this.computeDiskUsage();

    if (this.quotaBytes > 0 && current.usedBytes - existing + body.byteLength > this.quotaBytes) {
      const err = new Error('Storage provider quota exceeded.') as Error & { status?: number };
      err.status = 507;
      throw err;
    }

    fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
    fs.writeFileSync(filePath, body, { mode: 0o600 });
    fs.writeFileSync(
      `${filePath}.meta.json`,
      JSON.stringify({ mimeType, size: body.byteLength, updatedAt: new Date().toISOString() }),
      { mode: 0o600 },
    );

    const etag = crypto.createHash('sha256').update(body).digest('hex');
    return {
      remoteKey: key,
      bytesWritten: body.byteLength,
      etag,
    };
  }

  async download(key: string): Promise<AdapterDownloadResult> {
    if (this.simulatedState === 'offline') {
      const err = new Error('Storage provider is currently offline.') as Error & { status?: number };
      err.status = 503;
      throw err;
    }
    if (isPersistentObjectStorageEnabled()) {
      const object = await downloadPersistentObjectWithMetadata(this.resolveSafeObjectKey(key));
      if (!object) throw new Error(`Storage object not found: ${key}`);
      return {
        stream: Readable.from([object.body]),
        contentLength: object.body.byteLength,
        contentType: object.contentType || 'application/octet-stream',
      };
    }
    const filePath = this.resolveSafeKeyPath(key);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Storage object not found: ${key}`);
    }
    const stat = fs.statSync(filePath);
    let contentType = 'application/octet-stream';
    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as { mimeType?: string };
        if (meta.mimeType) contentType = meta.mimeType;
      } catch {
        // ignore invalid metadata
      }
    }
    return {
      stream: fs.createReadStream(filePath),
      contentLength: stat.size,
      contentType,
    };
  }

  async delete(key: string): Promise<void> {
    if (isPersistentObjectStorageEnabled()) {
      await deletePersistentObjects([this.resolveSafeObjectKey(key)]);
      return;
    }
    const filePath = this.resolveSafeKeyPath(key);
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
    const metaPath = `${filePath}.meta.json`;
    if (fs.existsSync(metaPath)) {
      fs.rmSync(metaPath, { force: true });
    }
  }

  async exists(key: string): Promise<boolean> {
    if (isPersistentObjectStorageEnabled()) {
      const objectKey = this.resolveSafeObjectKey(key);
      const objects = await listPersistentObjects(this.objectPrefix);
      return objects.some((object) => object.key === objectKey);
    }
    return fs.existsSync(this.resolveSafeKeyPath(key));
  }

  async getUsage(): Promise<AdapterUsageResult> {
    const usage = await this.computeUsage();
    return {
      usedBytes: usage.usedBytes,
      totalBytes: this.quotaBytes,
      objectCount: usage.objectCount,
      exact: true,
    };
  }
}
