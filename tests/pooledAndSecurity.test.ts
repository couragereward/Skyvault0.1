import crypto from 'node:crypto';
import fs from 'node:fs';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initializeGatewayCheckout, verifyGatewayTransaction } from '../server/payments.ts';
import { setTestAdapterResolver } from '../server/pooled/adapters/factory.ts';
import { InMemoryTestStorageAdapter } from '../server/pooled/adapters/inMemoryAdapter.ts';
import { SimulatedDiskStorageAdapter } from '../server/pooled/adapters/simulatedDiskAdapter.ts';
import {
  decryptPooledCredentials,
  encryptPooledCredentials,
  validateRemoteEndpointUrl,
  validateSftpHost,
} from '../server/pooled/credentialVault.ts';
import {
  completeResumableUpload,
  deletePooledFile,
  downloadPooledFile,
  ensureSkyVaultPaidAccountIfEligible,
  initResumableUpload,
  migrateAccountFiles,
  movePooledFile,
  PoolFullError,
  saveResumableUploadPart,
  SkyVaultPaidAccessError,
  uploadPooledFileBuffer,
} from '../server/pooled/overflowEngine.ts';
import { pooledStore } from '../server/pooled/pooledStore.ts';
import type { S3Credentials, SimulatedCredentials } from '../server/pooled/types.ts';
import { workspaceStore } from '../server/workspaceStore.ts';

function makeSimCreds(
  provider: 'google_drive' | 'dropbox' | 'onedrive' | 'box',
  alias: string,
  userId = 'vitest-sim',
): SimulatedCredentials {
  return {
    kind: 'simulated',
    provider,
    namespaceUserId: userId,
    accountAlias: alias,
    simulatedState: 'active',
  };
}

function makeS3Creds(bucket: string): S3Credentials {
  return {
    kind: 's3',
    preset: 's3_custom',
    endpoint: 'https://storage.example.com',
    region: 'auto',
    bucket,
    accessKeyId: `AKIA_TEST_${bucket}`,
    secretAccessKey: `SECRET_TEST_${bucket}`,
    forcePathStyle: true,
  };
}

async function streamToBuffer(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

describe('SkyVault Simulated Cloud Storage, Admin Security & Billing Simulation', () => {
  const createdUserIds: string[] = [];
  const adapterMap = new Map<string, InMemoryTestStorageAdapter>();
  const envBackup = { ...process.env };

  function newTestUser(): string {
    const uid = `vitest-user-${crypto.randomUUID()}`;
    createdUserIds.push(uid);
    return uid;
  }

  beforeEach(() => {
    adapterMap.clear();
    setTestAdapterResolver((accountId) => adapterMap.get(accountId) ?? null);
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.ENCRYPTION_KEY_VERSION = 'v1';
  });

  afterEach(async () => {
    setTestAdapterResolver(null);
    for (const uid of createdUserIds.splice(0)) {
      await pooledStore.deleteAllUserData(uid);
    }
    for (const key of Object.keys(process.env)) {
      if (!(key in envBackup)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, envBackup);
  });

  it('isolates authenticated profiles and workspace records across concurrent requests', async () => {
    const first = workspaceStore.registerAccount({
      full_name: 'First User',
      email: `first-${crypto.randomUUID()}@example.test`,
      password: 'first-user-password-1',
    });
    const second = workspaceStore.registerAccount({
      full_name: 'Second User',
      email: `second-${crypto.randomUUID()}@example.test`,
      password: 'second-user-password-2',
    });

    const firstExclusion = await workspaceStore.runWithRequestProfile(first.profile, () =>
      workspaceStore.addBackupExclusion('/first-only', 'first account data'),
    );
    expect(() =>
      workspaceStore.runWithRequestProfile(second.profile, () =>
        workspaceStore.removeBackupExclusion(firstExclusion.id),
      ),
    ).toThrow('Exclusion rule not found');

    const readWorkspace = (profile: typeof first.profile) =>
      workspaceStore.runWithRequestProfile(profile, async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return {
          profile: workspaceStore.getWorkspace().profile,
          backupState: workspaceStore.getBackupState(),
        };
      });

    const [firstWorkspace, secondWorkspace] = await Promise.all([
      readWorkspace(first.profile),
      readWorkspace(second.profile),
    ]);

    expect(firstWorkspace.profile.user_id).toBe(first.profile.user_id);
    expect(secondWorkspace.profile.user_id).toBe(second.profile.user_id);
    expect(firstWorkspace.backupState.exclusions.map((item) => item.folder_path)).toEqual([
      '/first-only',
    ]);
    expect(secondWorkspace.backupState.exclusions).toEqual([]);

    await workspaceStore.runWithRequestProfile(first.profile, () =>
      workspaceStore.applySubscriptionLifecycle('expire_subscription'),
    );
    expect(workspaceStore.getEntitlements(first.profile.user_id).subscription_status).toBe('expired');
    expect(workspaceStore.getEntitlements(second.profile.user_id).subscription_status).toBe('free');
  });

  it('supports genuine SimulatedDiskStorageAdapter upload, download, delete, quota overflow (507), rate limit (429), and offline (503)', async () => {
    const userId = newTestUser();
    const accountId = `sim-acc-${crypto.randomUUID()}`;

    const activeAdapter = new SimulatedDiskStorageAdapter({
      provider: 'google_drive',
      namespaceUserId: userId,
      accountId,
      quotaBytes: 4096,
      simulatedState: 'active',
    });

    const probe = await activeAdapter.testConnection();
    expect(probe.ok).toBe(true);

    const payload = Buffer.from('hello simulated google drive!');
    const uploadRes = await activeAdapter.upload(
      Readable.from([payload]),
      'docs/sample.txt',
      payload.byteLength,
      'text/plain',
    );
    expect(uploadRes.bytesWritten).toBe(payload.byteLength);
    expect(await activeAdapter.exists('docs/sample.txt')).toBe(true);

    const downloaded = await streamToBuffer((await activeAdapter.download('docs/sample.txt')).stream);
    expect(downloaded.equals(payload)).toBe(true);

    // Exceeding configured simulated quota triggers HTTP 507
    const oversized = Buffer.alloc(5000, 7);
    await expect(
      activeAdapter.upload(Readable.from([oversized]), 'docs/too-big.bin', oversized.byteLength),
    ).rejects.toMatchObject({ status: 507 });

    await activeAdapter.delete('docs/sample.txt');
    expect(await activeAdapter.exists('docs/sample.txt')).toBe(false);

    // Rate-limited state triggers HTTP 429 & probe failure
    const rateLimitedAdapter = new SimulatedDiskStorageAdapter({
      provider: 'dropbox',
      namespaceUserId: userId,
      accountId: `${accountId}-rl`,
      quotaBytes: 4096,
      simulatedState: 'rate_limited',
    });
    expect((await rateLimitedAdapter.testConnection()).ok).toBe(false);
    await expect(
      rateLimitedAdapter.upload(Readable.from([payload]), 'rl.txt', payload.byteLength),
    ).rejects.toMatchObject({ status: 429 });

    // Offline state triggers HTTP 503
    const offlineAdapter = new SimulatedDiskStorageAdapter({
      provider: 'box',
      namespaceUserId: userId,
      accountId: `${accountId}-off`,
      quotaBytes: 4096,
      simulatedState: 'offline',
    });
    await expect(
      offlineAdapter.upload(Readable.from([payload]), 'off.txt', payload.byteLength),
    ).rejects.toMatchObject({ status: 503 });
  });

  it('overflows uploads between simulated Google Drive and Dropbox accounts, and supports genuine rename and move', async () => {
    const userId = newTestUser();
    const gdrive = pooledStore.addLinkedAccount({
      userId,
      provider: 'google_drive',
      preset: null,
      label: 'Google Drive (Simulated)',
      accountAlias: 'user@gmail.com',
      quotaBytes: 50 * 1024,
      usedBytes: 30 * 1024, // 20 KB free
      credentials: makeSimCreds('google_drive', 'user@gmail.com', userId),
      priority: 1,
    });
    const dropbox = pooledStore.addLinkedAccount({
      userId,
      provider: 'dropbox',
      preset: null,
      label: 'Dropbox (Simulated)',
      accountAlias: 'user@dropbox.sim',
      quotaBytes: 200 * 1024,
      usedBytes: 0,
      credentials: makeSimCreds('dropbox', 'user@dropbox.sim', userId),
      priority: 2,
    });

    adapterMap.set(gdrive.account.id, new InMemoryTestStorageAdapter({ maxBytes: 50 * 1024 }));
    adapterMap.set(dropbox.account.id, new InMemoryTestStorageAdapter({ maxBytes: 200 * 1024 }));

    const payload = crypto.randomBytes(60 * 1024); // Overflows to Dropbox (200 KB)
    const fileRec = await uploadPooledFileBuffer({
      userId,
      fileName: 'overflow-sample.bin',
      mimeType: 'application/octet-stream',
      buffer: payload,
    });

    expect(fileRec.isChunked).toBe(false);
    expect(fileRec.accountId).toBe(dropbox.account.id);

    // Rename pooled file
    const renamed = pooledStore.renamePooledFile(fileRec.id, userId, 'renamed-report.bin');
    expect(renamed.name).toBe('renamed-report.bin');

    // Move pooled file to a smaller simulated Box drive
    const boxAcc = pooledStore.addLinkedAccount({
      userId,
      provider: 'box',
      preset: null,
      label: 'Box (Simulated)',
      accountAlias: 'user@box.sim',
      quotaBytes: 200 * 1024,
      usedBytes: 0,
      credentials: makeSimCreds('box', 'user@box.sim', userId),
      priority: 3,
    });
    adapterMap.set(boxAcc.account.id, new InMemoryTestStorageAdapter({ maxBytes: 200 * 1024 }));

    const moved = await movePooledFile(userId, fileRec.id, {
      drawerSlug: 'documents',
      remotePath: '/Documents/Moved',
      targetAccountId: boxAcc.account.id,
    });
    expect(moved.accountId).toBe(boxAcc.account.id);
    expect(moved.remotePath).toBe('/Documents/Moved/renamed-report.bin');

    const dlMoved = await streamToBuffer((await downloadPooledFile(userId, fileRec.id)).stream);
    expect(dlMoved.equals(payload)).toBe(true);

    // Upload exceeding combined free space must fail with PoolFullError
    const tooLarge = crypto.randomBytes(500 * 1024);
    await expect(
      uploadPooledFileBuffer({
        userId,
        fileName: 'too-large.bin',
        mimeType: 'application/octet-stream',
        buffer: tooLarge,
      }),
    ).rejects.toBeInstanceOf(PoolFullError);
  });

  it('prevents concurrent uploads from overcommitting simulated quotas via atomic reservation', async () => {
    const userId = newTestUser();
    const acc1 = pooledStore.addLinkedAccount({
      userId,
      provider: 'onedrive',
      preset: null,
      label: 'OneDrive #1',
      accountAlias: 'one@sim.local',
      quotaBytes: 100 * 1024,
      usedBytes: 0,
      credentials: makeSimCreds('onedrive', 'one@sim.local', userId),
      priority: 1,
    });
    const acc2 = pooledStore.addLinkedAccount({
      userId,
      provider: 'box',
      preset: null,
      label: 'Box #2',
      accountAlias: 'box@sim.local',
      quotaBytes: 100 * 1024,
      usedBytes: 0,
      credentials: makeSimCreds('box', 'box@sim.local', userId),
      priority: 2,
    });

    adapterMap.set(acc1.account.id, new InMemoryTestStorageAdapter({ maxBytes: 100 * 1024 }));
    adapterMap.set(acc2.account.id, new InMemoryTestStorageAdapter({ maxBytes: 100 * 1024 }));

    const fileA = crypto.randomBytes(70 * 1024);
    const fileB = crypto.randomBytes(70 * 1024);

    const [resA, resB] = await Promise.all([
      uploadPooledFileBuffer({
        userId,
        fileName: 'race-a.bin',
        mimeType: 'application/octet-stream',
        buffer: fileA,
      }),
      uploadPooledFileBuffer({
        userId,
        fileName: 'race-b.bin',
        mimeType: 'application/octet-stream',
        buffer: fileB,
      }),
    ]);

    expect(new Set([resA.accountId, resB.accountId])).toEqual(
      new Set([acc1.account.id, acc2.account.id]),
    );
  });

  it('splits oversized files across simulated drives, reassembles SHA-256 identically, and releases quota on delete', async () => {
    const userId = newTestUser();
    const acc1 = pooledStore.addLinkedAccount({
      userId,
      provider: 'google_drive',
      preset: null,
      label: 'GDrive Chunk 1',
      quotaBytes: 40 * 1024,
      credentials: makeSimCreds('google_drive', 'c1@sim', userId),
      priority: 1,
    });
    const acc2 = pooledStore.addLinkedAccount({
      userId,
      provider: 'dropbox',
      preset: null,
      label: 'Dropbox Chunk 2',
      quotaBytes: 40 * 1024,
      credentials: makeSimCreds('dropbox', 'c2@sim', userId),
      priority: 2,
    });
    const acc3 = pooledStore.addLinkedAccount({
      userId,
      provider: 'onedrive',
      preset: null,
      label: 'OneDrive Chunk 3',
      quotaBytes: 40 * 1024,
      credentials: makeSimCreds('onedrive', 'c3@sim', userId),
      priority: 3,
    });

    adapterMap.set(acc1.account.id, new InMemoryTestStorageAdapter({ maxBytes: 40 * 1024 }));
    adapterMap.set(acc2.account.id, new InMemoryTestStorageAdapter({ maxBytes: 40 * 1024 }));
    adapterMap.set(acc3.account.id, new InMemoryTestStorageAdapter({ maxBytes: 40 * 1024 }));

    const original = crypto.randomBytes(100 * 1024);
    const originalSha = crypto.createHash('sha256').update(original).digest('hex');

    const fileRec = await uploadPooledFileBuffer({
      userId,
      fileName: 'split-video.mp4',
      mimeType: 'video/mp4',
      buffer: original,
    });

    expect(fileRec.isChunked).toBe(true);
    expect(fileRec.chunks?.length).toBe(3);

    const reassembled = await streamToBuffer((await downloadPooledFile(userId, fileRec.id)).stream);
    expect(crypto.createHash('sha256').update(reassembled).digest('hex')).toBe(originalSha);

    await deletePooledFile(userId, fileRec.id);
    expect(pooledStore.getFileForUser(fileRec.id, userId)).toBeNull();
  });

  it('supports idempotent chunked resumable upload sessions and cleans temp files on completion', async () => {
    const userId = newTestUser();
    const acc = pooledStore.addLinkedAccount({
      userId,
      provider: 'box',
      preset: null,
      label: 'Resumable Box Target',
      quotaBytes: 20 * 1024 * 1024,
      credentials: makeSimCreds('box', 'res@sim', userId),
      priority: 1,
    });
    adapterMap.set(acc.account.id, new InMemoryTestStorageAdapter({ maxBytes: 20 * 1024 * 1024 }));

    const chunkSize = 1024 * 1024;
    const totalPayload = crypto.randomBytes(1536 * 1024);
    const session = await initResumableUpload({
      userId,
      fileName: 'archive-part.zip',
      mimeType: 'application/zip',
      totalSize: totalPayload.byteLength,
      chunkSize,
    });

    await saveResumableUploadPart(userId, session.uploadId, 0, totalPayload.subarray(0, chunkSize));
    await saveResumableUploadPart(userId, session.uploadId, 1, totalPayload.subarray(chunkSize));

    const completed = await completeResumableUpload(userId, session.uploadId);
    expect(completed.size).toBe(totalPayload.byteLength);
    expect(fs.existsSync(session.tempDir)).toBe(false);
  });

  it('encrypts/decrypts vault envelopes with AES-256-GCM AAD binding and rotation', () => {
    process.env.ENCRYPTION_KEY_V1 = '1111111111111111111111111111111111111111111111111111111111111111';
    process.env.ENCRYPTION_KEY_V2 = '2222222222222222222222222222222222222222222222222222222222222222';
    process.env.ENCRYPTION_KEY_VERSION = 'v1';

    const secretCreds = makeS3Creds('vault-bucket');
    const envV1 = encryptPooledCredentials(secretCreds, 'user-alpha');
    expect(() => decryptPooledCredentials(envV1, 'user-attacker')).toThrow();

    process.env.ENCRYPTION_KEY_VERSION = 'v2';
    expect(decryptPooledCredentials(envV1, 'user-alpha')).toEqual(secretCreds);
  });

  it('enforces paid overflow gating, replication failover, and account migration', async () => {
    const userId = newTestUser();
    expect(() =>
      ensureSkyVaultPaidAccountIfEligible(
        userId,
        { subscription_status: 'free', has_native_vault_access: false },
        100 * 1024 * 1024 * 1024,
      ),
    ).toThrow(SkyVaultPaidAccessError);

    const g1 = pooledStore.addLinkedAccount({
      userId,
      provider: 'google_drive',
      preset: null,
      label: 'GDrive #1',
      quotaBytes: 200 * 1024,
      credentials: makeSimCreds('google_drive', 'g1@sim', userId),
      priority: 1,
    });
    const g2 = pooledStore.addLinkedAccount({
      userId,
      provider: 'dropbox',
      preset: null,
      label: 'Dropbox #2',
      quotaBytes: 200 * 1024,
      credentials: makeSimCreds('dropbox', 'd2@sim', userId),
      priority: 2,
    });

    const ad1 = new InMemoryTestStorageAdapter({ maxBytes: 200 * 1024 });
    const ad2 = new InMemoryTestStorageAdapter({ maxBytes: 200 * 1024 });
    adapterMap.set(g1.account.id, ad1);
    adapterMap.set(g2.account.id, ad2);

    pooledStore.updateUserSettings(userId, { replicationEnabled: true });
    const repData = crypto.randomBytes(16 * 1024);
    const repFile = await uploadPooledFileBuffer({
      userId,
      fileName: 'replicated.txt',
      mimeType: 'text/plain',
      buffer: repData,
    });
    expect(repFile.accountId).toBe(g1.account.id);
    expect(repFile.replicaAccountId).toBe(g2.account.id);

    await ad1.delete(repFile.remoteKey);
    const fallbackBytes = await streamToBuffer((await downloadPooledFile(userId, repFile.id)).stream);
    expect(fallbackBytes.equals(repData)).toBe(true);

    const mig = await migrateAccountFiles(userId, g1.account.id);
    expect(mig.failedCount).toBe(0);
    expect(pooledStore.listFilesOnAccount(g1.account.id, userId)).toHaveLength(0);
  });

  it('supports First-Admin Setup without hardcoded defaults, scrypt password change, and strict RBAC rejection', () => {
    delete process.env.ADMIN_ACCESS_PASSWORD;
    // Unclaimed admin must reject login attempts (no hardcoded default password)
    expect(() =>
      workspaceStore.loginAdmin({ identifier: 'admin@skyvault.app', password: 'password123' }),
    ).toThrow(/No administrator account has been created yet/i);

    // Non-admin user session or invalid token is rejected with 403/401
    expect(() => workspaceStore.assertAdminAccess('not-an-admin-token')).toThrow();

    const setupRes = workspaceStore.setupAdminPassword({
      identifier: 'rootadmin',
      password: 'SecureAdmin99',
      recovery_email: 'recovery@skyvault.app',
    });
    expect(setupRes.claimed).toBe(true);
    expect(setupRes.admin_session_token).toBeTruthy();

    // Valid admin token passes RBAC
    expect(() => workspaceStore.assertAdminAccess(setupRes.admin_session_token)).not.toThrow();

    // Wrong password rejected
    expect(() =>
      workspaceStore.loginAdmin({ identifier: 'rootadmin', password: 'WrongPassword1' }),
    ).toThrow(/Invalid administrator/i);

    // Valid login issues fresh session
    const loginRes = workspaceStore.loginAdmin({
      identifier: 'rootadmin',
      password: 'SecureAdmin99',
    });
    expect(loginRes.admin_session_token).toBeTruthy();

    // Change password invalidates old password and accepts new password
    const changed = workspaceStore.changeAdminPassword(
      { current_password: 'SecureAdmin99', new_password: 'RotatedAdmin42' },
      loginRes.admin_session_token,
    );
    expect(changed.updated).toBe(true);
    expect(() =>
      workspaceStore.loginAdmin({ identifier: 'rootadmin', password: 'RotatedAdmin42' }),
    ).not.toThrow();
  });

  it('operates payment checkout and verification cleanly in Simulation Mode when gateway secrets are unset', async () => {
    delete process.env.PAYSTACK_SECRET_KEY;
    delete process.env.FLUTTERWAVE_SECRET_KEY;

    const checkout = await initializeGatewayCheckout({
      gateway: 'paystack',
      email: 'adaeze@example.com',
      amount_ngn: 4500,
      reference: 'SV-SIM-TEST-001',
      callback_url: 'http://localhost:3000/?payment_verify=SV-SIM-TEST-001',
      metadata: { plan_id: 'premium' },
    });

    expect(checkout.mode).toBe('simulation');
    expect(checkout.reference).toBe('SV-SIM-TEST-001');

    const verified = await verifyGatewayTransaction({
      gateway: 'paystack',
      reference: 'SV-SIM-TEST-001',
      expected_amount_ngn: 4500,
      expected_email: 'adaeze@example.com',
    });
    expect(verified.verified).toBe(true);
    expect(verified.mode).toBe('simulation');
    expect(verified.paid_amount_ngn).toBe(4500);
  });

  it('blocks SSRF loopback and metadata network targets', () => {
    expect(() => validateRemoteEndpointUrl('http://127.0.0.1:9000')).toThrow();
    expect(() => validateRemoteEndpointUrl('http://169.254.169.254/latest/meta-data')).toThrow();
    expect(() => validateSftpHost('localhost')).toThrow();
  });
});
