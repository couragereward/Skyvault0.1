import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { deleteObject, ref, uploadBytes } from 'firebase/storage';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  storage,
} from './firebase';
import type { DrawerSlug, ThemePreference } from '../types/skyvault';

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned || 'default_id';
}

export async function syncFirebaseUserProfile(params: {
  displayName: string;
  email: string;
  planId: string;
  themePreference: ThemePreference;
  vaultUsedBytes: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const uid = sanitizeId(user.uid);
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/profile`;

  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        ownerId: uid,
        displayName: params.displayName.slice(0, 120) || 'Sky Vault User',
        planId: sanitizeId(params.planId || 'free').slice(0, 64),
        themePreference: params.themePreference,
        role: 'user',
        vaultUsedBytes: Math.max(0, Math.round(params.vaultUsedBytes)),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName: params.displayName.slice(0, 120) || 'Sky Vault User',
        themePreference: params.themePreference,
        vaultUsedBytes: Math.max(0, Math.round(params.vaultUsedBytes)),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  try {
    const privRef = doc(db, 'users', uid, 'private', 'profile');
    const privSnap = await getDoc(privRef);
    const normalizedEmail = (params.email || user.email || '').slice(0, 254);
    if (!privSnap.exists()) {
      await setDoc(privRef, {
        ownerId: uid,
        email: normalizedEmail,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (normalizedEmail) {
      await updateDoc(privRef, {
        email: normalizedEmail,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, privatePath);
  }
}

export async function syncSimulatedAccountToFirestore(account: {
  id: string;
  provider: string;
  label: string;
  accountAlias: string;
  quotaBytes: number;
  usedBytes: number;
  status: string;
  priority: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const accountId = sanitizeId(account.id);
  const path = `simulatedAccounts/${accountId}`;
  const validStatus = ['active', 'full', 'disabled', 'rate_limited', 'offline'].includes(account.status)
    ? account.status
    : 'active';
  const validProvider = ['google_drive', 'dropbox', 'onedrive', 'box', 'starter', 'skyvault_paid'].includes(
    account.provider,
  )
    ? account.provider
    : 'google_drive';

  try {
    const refDoc = doc(db, 'simulatedAccounts', accountId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        ownerId: sanitizeId(user.uid),
        provider: validProvider,
        label: account.label.slice(0, 120) || 'Cloud Account',
        accountAlias: account.accountAlias.slice(0, 180) || 'cloud@skyvault.local',
        quotaBytes: Math.max(0, Math.round(account.quotaBytes)),
        usedBytes: Math.max(0, Math.round(account.usedBytes)),
        status: validStatus,
        priority: Math.max(1, Math.min(1000, Math.round(account.priority))),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        label: account.label.slice(0, 120) || 'Cloud Account',
        accountAlias: account.accountAlias.slice(0, 180) || 'cloud@skyvault.local',
        quotaBytes: Math.max(0, Math.round(account.quotaBytes)),
        usedBytes: Math.max(0, Math.round(account.usedBytes)),
        status: validStatus,
        priority: Math.max(1, Math.min(1000, Math.round(account.priority))),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncSimulatedFileToFirestore(file: {
  id: string;
  accountId: string;
  provider: string;
  name: string;
  drawerSlug: DrawerSlug;
  remotePath: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  storageObjectPath?: string;
  isTrashed: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const fileId = sanitizeId(file.id);
  const path = `simulatedFiles/${fileId}`;

  try {
    const refDoc = doc(db, 'simulatedFiles', fileId);
    const snap = await getDoc(refDoc);
    if (!snap.exists()) {
      await setDoc(refDoc, {
        ownerId: sanitizeId(user.uid),
        accountId: sanitizeId(file.accountId),
        provider: file.provider.slice(0, 32),
        name: file.name.slice(0, 255),
        drawerSlug: file.drawerSlug,
        remotePath: file.remotePath.slice(0, 512),
        mimeType: file.mimeType.slice(0, 128) || 'application/octet-stream',
        sizeBytes: Math.max(0, Math.round(file.sizeBytes)),
        checksumSha256: file.checksumSha256.slice(0, 128),
        ...(file.storageObjectPath ? { storageObjectPath: file.storageObjectPath.slice(0, 512) } : {}),
        isTrashed: Boolean(file.isTrashed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(refDoc, {
        accountId: sanitizeId(file.accountId),
        provider: file.provider.slice(0, 32),
        name: file.name.slice(0, 255),
        drawerSlug: file.drawerSlug,
        remotePath: file.remotePath.slice(0, 512),
        isTrashed: Boolean(file.isTrashed),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function uploadSimulatedBlobToFirebaseStorage(params: {
  accountId: string;
  fileName: string;
  blob: Blob;
}): Promise<string | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const safeAccountId = sanitizeId(params.accountId);
  const safeFile = params.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 160) || 'file.bin';
  const objectPath = `skyvault_sim/${sanitizeId(user.uid)}/${safeAccountId}/${Date.now()}_${safeFile}`;
  try {
    const storageRef = ref(storage, objectPath);
    await uploadBytes(storageRef, params.blob);
    return objectPath;
  } catch {
    // Graceful fallback if Firebase Cloud Storage bucket requires Blaze billing activation in Firebase Console
    return null;
  }
}

export async function deleteSimulatedBlobFromFirebaseStorage(objectPath?: string | null): Promise<void> {
  if (!objectPath || !auth.currentUser?.emailVerified) return;
  try {
    await deleteObject(ref(storage, objectPath));
  } catch {
    // Ignore cleanup error if bucket not active
  }
}
