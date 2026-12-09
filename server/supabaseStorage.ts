import { getSupabaseClient, isSupabaseStatePersistenceEnabled } from './supabaseState.ts';

export const SKYVAULT_STORAGE_BUCKET = 'skyvault-app-data';

export interface PersistentObject {
  key: string;
  size: number;
  contentType: string | null;
}

export async function uploadPersistentObject(
  key: string,
  body: Buffer,
  contentType = 'application/octet-stream',
): Promise<void> {
  const { error } = await getSupabaseClient()
    .storage.from(SKYVAULT_STORAGE_BUCKET)
    .upload(key, body, { contentType, upsert: true });
  if (error) {
    throw new Error(`Failed to upload persistent object: ${error.message}`);
  }
}

export async function downloadPersistentObject(key: string): Promise<Buffer | null> {
  const object = await downloadPersistentObjectWithMetadata(key);
  return object?.body ?? null;
}

export async function downloadPersistentObjectWithMetadata(
  key: string,
): Promise<{ body: Buffer; contentType: string | null } | null> {
  const { data, error } = await getSupabaseClient()
    .storage.from(SKYVAULT_STORAGE_BUCKET)
    .download(key);
  if (error) {
    if ('statusCode' in error && String(error.statusCode) === '404') return null;
    throw new Error(`Failed to download persistent object: ${error.message}`);
  }
  return {
    body: Buffer.from(await data.arrayBuffer()),
    contentType: data.type || null,
  };
}

export async function deletePersistentObjects(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const { error } = await getSupabaseClient()
    .storage.from(SKYVAULT_STORAGE_BUCKET)
    .remove(keys);
  if (error) {
    throw new Error(`Failed to delete persistent objects: ${error.message}`);
  }
}

export async function listPersistentObjects(prefix: string): Promise<PersistentObject[]> {
  const bucket = getSupabaseClient().storage.from(SKYVAULT_STORAGE_BUCKET);
  const objects: PersistentObject[] = [];

  async function visit(directory: string): Promise<void> {
    const limit = 1000;
    let offset = 0;
    while (true) {
      const { data, error } = await bucket.list(directory, {
        limit,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) {
        throw new Error(`Failed to list persistent objects: ${error.message}`);
      }

      for (const entry of data) {
        const key = directory ? `${directory}/${entry.name}` : entry.name;
        if (entry.id === null) {
          await visit(key);
        } else {
          objects.push({
            key,
            size: Number(entry.metadata?.size ?? 0),
            contentType: typeof entry.metadata?.mimetype === 'string' ? entry.metadata.mimetype : null,
          });
        }
      }

      if (data.length < limit) break;
      offset += limit;
    }
  }

  await visit(prefix.replace(/^\/+|\/+$/g, ''));
  return objects;
}

export function isPersistentObjectStorageEnabled(): boolean {
  return isSupabaseStatePersistenceEnabled();
}
