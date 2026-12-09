import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  deletePersistentObjects,
  downloadPersistentObject,
  isPersistentObjectStorageEnabled,
  uploadPersistentObject,
} from './supabaseStorage.ts';

const STORAGE_ROOT = path.resolve(process.cwd(), '.skyvault-native-storage');

function assertConfinedUserDir(userId: string): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (!safeUser) {
    throw new Error('Invalid user storage identifier');
  }
  const dir = path.resolve(STORAGE_ROOT, safeUser);
  if (!dir.startsWith(STORAGE_ROOT + path.sep)) {
    throw new Error('Storage confinement check failed');
  }
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function writeNativeFileBytes(
  userId: string,
  storageKey: string,
  bytes: Buffer,
): Promise<{ sha256_checksum: string; size_bytes: number }> {
  return writeNativeFileBytesAsync(userId, storageKey, bytes);
}

async function writeNativeFileBytesAsync(
  userId: string,
  storageKey: string,
  bytes: Buffer,
): Promise<{ sha256_checksum: string; size_bytes: number }> {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKey = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeUser || !safeKey) {
    throw new Error('Invalid file storage identifier.');
  }
  if (isPersistentObjectStorageEnabled()) {
    await uploadPersistentObject(`native/${safeUser}/${safeKey}`, bytes);
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    return { sha256_checksum: sha256, size_bytes: bytes.byteLength };
  }

  const userDir = assertConfinedUserDir(userId);
  const fullPath = path.resolve(userDir, safeKey);
  if (!fullPath.startsWith(userDir + path.sep)) {
    throw new Error('Invalid file path');
  }
  fs.writeFileSync(fullPath, bytes);
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  return {
    sha256_checksum: sha256,
    size_bytes: bytes.byteLength,
  };
}

export async function readNativeFileBytes(userId: string, storageKey: string): Promise<Buffer | null> {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKey = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeUser || !safeKey) {
    throw new Error('Invalid file storage identifier.');
  }
  if (isPersistentObjectStorageEnabled()) {
    return downloadPersistentObject(`native/${safeUser}/${safeKey}`);
  }

  const userDir = assertConfinedUserDir(userId);
  const fullPath = path.resolve(userDir, safeKey);
  if (!fullPath.startsWith(userDir + path.sep) || !fs.existsSync(fullPath)) {
    return null;
  }
  return fs.readFileSync(fullPath);
}

export async function deleteNativeFileBytes(userId: string, storageKey: string): Promise<void> {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeKey = path.basename(storageKey).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!safeUser || !safeKey) {
    throw new Error('Invalid file storage identifier.');
  }
  if (isPersistentObjectStorageEnabled()) {
    await deletePersistentObjects([`native/${safeUser}/${safeKey}`]);
    return;
  }

  const userDir = assertConfinedUserDir(userId);
  const fullPath = path.resolve(userDir, safeKey);
  if (fullPath.startsWith(userDir + path.sep) && fs.existsSync(fullPath)) {
    fs.unlinkSync(fullPath);
  }
}
