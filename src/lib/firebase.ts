import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function initResilientFirestore(): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  const baseSettings = {
    experimentalForceLongPolling: true,
    experimentalLongPollingOptions: {
      timeoutSeconds: 20,
    },
    ignoreUndefinedProperties: true,
  };

  try {
    const canUseIndexedDb =
      typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
    return initializeFirestore(
      app,
      {
        ...baseSettings,
        localCache: canUseIndexedDb
          ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
          : memoryLocalCache(),
      },
      databaseId
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const db = initResilientFirestore();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export async function reconnectFirestore(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // Ignore transient errors when network is still offline
  }
}

let connectionTestRan = false;
export async function testFirestoreConnection(): Promise<boolean> {
  if (connectionTestRan) return true;
  connectionTestRan = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('permission-denied') || msg.includes('Missing or insufficient permissions')) {
      // Backend responded cleanly (rules denied the probe doc as expected)
      return true;
    }
    if (msg.includes('the client is offline') || msg.includes('unavailable')) {
      console.warn('Firestore backend temporarily unreachable; operating with local cache until reconnected.');
    }
    return false;
  }
}

export const ADMIN_BOOTSTRAP_EMAIL = 'eslam0155120@gmail.com';

// Blueprint validation constants (synchronized with firebase-blueprint.json & firestore.rules)
export const FIELD_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  URL_PATTERN: /^https:\/\/.*/,
  FULL_NAME_MIN: 2,
  FULL_NAME_MAX: 100,
  EMAIL_MAX: 150,
  PHONE_MAX: 30,
  STUDENT_CODE_MAX: 40,
  VIDEO_TITLE_MIN: 2,
  VIDEO_TITLE_MAX: 150,
  VIDEO_DESC_MAX: 1000,
  VIDEO_URL_MAX: 500,
  MATERIAL_TITLE_MIN: 2,
  MATERIAL_TITLE_MAX: 150,
  MATERIAL_DESC_MAX: 1000,
  MATERIAL_URL_MAX: 500,
  BOOK_TITLE_MIN: 2,
  BOOK_TITLE_MAX: 150,
  BOOK_SUBJECT_MIN: 2,
  BOOK_SUBJECT_MAX: 120,
  BOOK_DESC_MAX: 1000,
  BOOK_AUTHOR_MAX: 120,
  BOOK_EDITION_MAX: 20,
  BOOK_URL_MAX: 500,
  DURATION_MAX: 30,
  INSTRUCTOR_MAX: 100,
  EXAM_TITLE_MIN: 2,
  EXAM_TITLE_MAX: 150,
  EXAM_SUBTITLE_MAX: 300,
  EXAM_INSTRUCTIONS_MAX: 500,
  CURRICULUM_SUBJECT_ID_MAX: 80,
  EXAM_TIME_MIN: 1,
  EXAM_TIME_MAX: 240,
  EXAM_QUESTIONS_MIN: 1,
  EXAM_QUESTIONS_MAX: 100,
  SUPPORT_SUBJECT_MIN: 2,
  SUPPORT_SUBJECT_MAX: 150,
  SUPPORT_MESSAGE_MIN: 2,
  SUPPORT_MESSAGE_MAX: 2000,
  SUPPORT_REPLY_MAX: 2000,
  CHAT_TEXT_MIN: 1,
  CHAT_TEXT_MAX: 1000,
  CHAT_LOCK_MESSAGE_MAX: 300,
  DEVICE_LABEL_MAX: 60,
  PAGE_LABEL_MAX: 40,
} as const;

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

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

export function getFriendlyFirestoreErrorMessage(
  error: unknown,
  fallback = 'تعذر إتمام العملية مع قاعدة البيانات. يرجى المحاولة مرة أخرى.'
): string {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('Missing or insufficient permissions') || msg.includes('permission-denied')) {
    return 'لا تملك صلاحية تنفيذ هذه العملية. تأكد من تفعيل بريدك الإلكتروني وصلاحية حسابك.';
  }
  if (msg.includes('Quota exceeded') || msg.includes('resource-exhausted')) {
    return 'تم الوصول للحد اليومي المجاني لقاعدة البيانات، يرجى المحاولة لاحقاً.';
  }
  if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
    return 'تعذر الاتصال بالإنترنت أو قاعدة البيانات. تحقق من الشبكة وأعد المحاولة.';
  }
  return fallback;
}
