import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  User
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

import { formatGoogleAuthError } from './utils/sheets';

export const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'] as const;

const SHEETS_TOKEN_TTL_MS = 55 * 60 * 1000;

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

function createSignInProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function createSheetsProvider(loginHint?: string | null): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  SHEETS_SCOPES.forEach(scope => provider.addScope(scope));
  const params: Record<string, string> = {
    prompt: 'consent select_account',
    include_granted_scopes: 'true'
  };
  if (loginHint) {
    params.login_hint = loginHint;
  }
  provider.setCustomParameters(params);
  return provider;
}

// Keep legacy exports available for compatibility while building fresh providers per request.
export const googleProvider = createSignInProvider();
export const sheetsGoogleProvider = createSheetsProvider();

// Strict in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedSheetsToken: string | null = null;
let cachedSheetsTokenExpiresAt = 0;

if (typeof window !== 'undefined') {
  onAuthStateChanged(auth, user => {
    if (!user) {
      cachedSheetsToken = null;
      cachedSheetsTokenExpiresAt = 0;
    }
  });
}

function storeSheetsToken(token: string): string {
  cachedSheetsToken = token;
  cachedSheetsTokenExpiresAt = Date.now() + SHEETS_TOKEN_TTL_MS;
  return token;
}

export function getSheetsAccessToken(): string | null {
  if (!cachedSheetsToken) return null;
  if (cachedSheetsTokenExpiresAt > 0 && Date.now() >= cachedSheetsTokenExpiresAt) {
    cachedSheetsToken = null;
    cachedSheetsTokenExpiresAt = 0;
    return null;
  }
  return cachedSheetsToken;
}

export function clearSheetsAccessToken(): void {
  cachedSheetsToken = null;
  cachedSheetsTokenExpiresAt = 0;
}

export function hasSheetsAccessToken(): boolean {
  return Boolean(getSheetsAccessToken());
}

/**
 * Standard Google Sign-In without sensitive Drive/Sheets scopes.
 * Prevents "Error 403: access_denied" for school users who are not listed as
 * OAuth test users on the unverified Google Cloud consent screen.
 */
export async function googleSignIn(): Promise<{ user: User }> {
  try {
    const result = await signInWithPopup(auth, createSignInProvider());
    return { user: result.user };
  } catch (error) {
    throw new Error(formatGoogleAuthError(error, 'Gagal masuk dengan akun Google.'));
  }
}

/**
 * Incremental authorization for Google Sheets backup/failover (Admin only).
 */
export async function googleSignInWithSheets(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  try {
    const result = await signInWithPopup(auth, createSheetsProvider());
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken ? storeSheetsToken(credential.accessToken) : null;
    return { user: result.user, accessToken };
  } catch (error) {
    throw new Error(formatGoogleAuthError(error, 'Gagal menghubungkan izin Google Sheets.'));
  }
}

export async function connectSheetsAccess(): Promise<string> {
  if (auth.currentUser) {
    const currentEmail = auth.currentUser.email;
    try {
      const result = await reauthenticateWithPopup(
        auth.currentUser,
        createSheetsProvider(currentEmail)
      );
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error(
          'Tidak memperoleh izin akses Google Sheets. Pastikan kotak izin akses spreadsheet dicentang.'
        );
      }
      return storeSheetsToken(credential.accessToken);
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code === 'auth/user-mismatch') {
        throw new Error(
          `Pilih akun Google yang sama dengan akun login aktif (${currentEmail || 'akun saat ini'}) untuk menghubungkan Google Sheets.`
        );
      }
      throw new Error(formatGoogleAuthError(error, 'Gagal menghubungkan izin Google Sheets.'));
    }
  }
  const { accessToken } = await googleSignInWithSheets();
  if (!accessToken) {
    throw new Error(
      'Tidak memperoleh izin akses Google Sheets. Pastikan kotak izin akses spreadsheet dicentang.'
    );
  }
  return accessToken;
}

export async function logoutFirebase(): Promise<void> {
  clearSheetsAccessToken();
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write'
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map(provider => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
