import { initializeApp, type FirebaseOptions } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { PUBLIC_FIREBASE_CONFIG } from './publicConfig';

interface FirebaseAppletConfig extends FirebaseOptions {
  firestoreDatabaseId?: string;
}

const configModules = import.meta.glob<{ default: FirebaseAppletConfig }>(
  '../../firebase-applet-config.json',
  { eager: true }
);
const embeddedConfig = Object.values(configModules)[0]?.default;

const envConfig: FirebaseAppletConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID,
  firestoreDatabaseId: import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
};

const hasEmbeddedConfig = Boolean(
  embeddedConfig?.projectId?.trim() && embeddedConfig?.apiKey?.trim()
);

const hasEnvConfig = Boolean(
  envConfig.projectId?.trim() && envConfig.apiKey?.trim()
);

const firebaseConfig: FirebaseAppletConfig = hasEmbeddedConfig
  ? embeddedConfig!
  : hasEnvConfig
    ? {
        apiKey: envConfig.apiKey!.trim(),
        projectId: envConfig.projectId!.trim(),
        ...(envConfig.authDomain?.trim() ? { authDomain: envConfig.authDomain.trim() } : {}),
        ...(envConfig.storageBucket?.trim()
          ? { storageBucket: envConfig.storageBucket.trim() }
          : {}),
        ...(envConfig.messagingSenderId?.trim()
          ? { messagingSenderId: envConfig.messagingSenderId.trim() }
          : {}),
        ...(envConfig.appId?.trim() ? { appId: envConfig.appId.trim() } : {}),
        ...(envConfig.measurementId?.trim()
          ? { measurementId: envConfig.measurementId.trim() }
          : {}),
        ...(envConfig.firestoreDatabaseId?.trim()
          ? { firestoreDatabaseId: envConfig.firestoreDatabaseId.trim() }
          : {}),
      }
    : PUBLIC_FIREBASE_CONFIG;

export const isFirebaseConfigured = Boolean(
  firebaseConfig.projectId?.trim() && firebaseConfig.apiKey?.trim()
);

export const firebaseConfigError = isFirebaseConfigured
  ? null
  : 'Firebase is not configured. Provide firebase-applet-config.json or set VITE_FIREBASE_PROJECT_ID and VITE_FIREBASE_API_KEY in your build environment.';

const app = isFirebaseConfigured ? initializeApp(firebaseConfig) : null;

export const db: Firestore | null =
  app && firebaseConfig.firestoreDatabaseId
    ? getFirestore(app, firebaseConfig.firestoreDatabaseId)
    : app
      ? getFirestore(app)
      : null;

export const auth: Auth | null = app ? getAuth(app) : null;
export const googleProvider: GoogleAuthProvider | null = app ? new GoogleAuthProvider() : null;

export function requireDb(): Firestore {
  if (!db) {
    throw new Error(firebaseConfigError ?? 'Firebase Firestore is not configured.');
  }
  return db;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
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
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

