import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({
  prompt: 'select_account',
});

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
  path: string | null,
): FirestoreErrorInfo {
  const currentUser = auth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function formatFriendlyFirestoreError(errInfo: FirestoreErrorInfo): string {
  const raw = errInfo.error.toLowerCase();
  if (raw.includes('missing or insufficient permissions') || raw.includes('permission-denied')) {
    return `Sem permissão para acessar (${errInfo.path || errInfo.operationType}). Verifique se sua conta está autorizada ou recarregue a sessão.`;
  }
  if (raw.includes('quota exceeded')) {
    return 'Cota diária do banco de dados atingida. Tente novamente mais tarde.';
  }
  if (raw.includes('offline') || raw.includes('network')) {
    return 'Sem conexão com o banco de dados. Verifique sua internet e tente novamente.';
  }
  return `Erro ao sincronizar dados (${errInfo.operationType}): ${errInfo.error}`;
}

export function extractFriendlyErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as FirestoreErrorInfo;
    if (parsed && typeof parsed.error === 'string' && parsed.operationType) {
      return formatFriendlyFirestoreError(parsed);
    }
  } catch {
    // Mensagem simples
  }
  const msg = err.message;
  if (msg.toLowerCase().includes('missing or insufficient permissions')) {
    return 'Falta de permissão para concluir esta ação. Confira se sua conta está vinculada corretamente.';
  }
  return msg || fallback;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Verifique a configuração do Firebase.');
    }
  }
}

void testConnection();
