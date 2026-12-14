import {
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  linkWithCredential,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  extractFriendlyErrorMessage,
  formatFriendlyFirestoreError,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  buildSafeDocId,
  computeStockStatus,
  DEFAULT_CHURRASCADA_UNITS,
  DEFAULT_POWERPACK_PRODUCTS,
  DEFAULT_RECIFE_MIN_STOCKS,
  DEFAULT_SETOR_COMPRAS_PRODUCTS,
  DEFAULT_SUPPLIER_COMPRAS,
  DEFAULT_SUPPLIER_POWERPACK,
  RECIFE_UNIT_ID,
  sanitizeUnitCode,
  type ParsedImportProduct,
} from '../lib/stockMath';
import {
  BLUEPRINT_LIMITS,
  BOOTSTRAP_ADMIN_EMAIL,
  type ActivityLog,
  type ConsolidatedOrder,
  type ConsolidatedOrderItemRecord,
  type ManagerInvite,
  type OrderCycle,
  type Product,
  type StockEntry,
  type Supplier,
  type Unit,
  type UnitDirectoryItem,
  type UnitInvite,
  type UnitMember,
  type UnitMinStock,
  type UserProfile,
} from '../types/inventory';

function toDate(value: unknown): Date {
  if (value instanceof Timestamp) {
    return value.toDate();
  }
  if (value instanceof Date) {
    return value;
  }
  return new Date();
}

function clampStr(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function reportListenerError(
  error: unknown,
  operationType: OperationType,
  path: string,
  onError?: (message: string) => void,
): void {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  if (onError) {
    onError(formatFriendlyFirestoreError(errInfo));
  }
}

let firstAccessClaimPromise: Promise<void> | null = null;

export function formatAuthErrorMessage(
  err: unknown,
  context: 'login' | 'first_access' | 'first_access_existing' | 'password_update' = 'login',
): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';

  if (code === 'auth/operation-not-allowed') {
    return 'O login com e-mail e senha ainda não está habilitado no Firebase Authentication. Ative o provedor "E-mail/senha" no Console do Firebase.';
  }
  if (code === 'auth/invalid-email') {
    return 'Informe um endereço de e-mail válido.';
  }
  if (code === 'auth/weak-password') {
    return 'A senha precisa ter pelo menos 6 caracteres.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    if (context === 'first_access_existing') {
      return 'Este e-mail já possui cadastro com outra senha. Use a senha anterior ou acesse pela aba Entrar.';
    }
    return 'E-mail ou senha incorretos. Confira os dados ou, se esta conta usa Google, entre com Google abaixo.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Este e-mail já possui cadastro. Acesse pela aba Entrar ou use a mesma senha cadastrada.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
  }
  if (code === 'auth/requires-recent-login') {
    return 'Por segurança, saia da conta e entre novamente antes de alterar a senha.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Sem conexão com a internet. Verifique sua rede e tente novamente.';
  }
  return extractFriendlyErrorMessage(
    err,
    'Não foi possível concluir a autenticação. Tente novamente.',
  );
}

export async function loginWithEmailPassword(email: string, password: string): Promise<void> {
  const cleanEmail = clampStr(email.toLowerCase(), BLUEPRINT_LIMITS.MAX_EMAIL);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Informe um e-mail válido.');
  }
  if (!password) {
    throw new Error('Informe sua senha.');
  }
  try {
    await signInWithEmailAndPassword(auth, cleanEmail, password);
  } catch (error) {
    throw new Error(formatAuthErrorMessage(error, 'login'));
  }
}

export async function sendUserPasswordReset(email: string): Promise<void> {
  const cleanEmail = clampStr(email.toLowerCase(), BLUEPRINT_LIMITS.MAX_EMAIL);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Digite seu e-mail acima para receber o link de redefinição de senha.');
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
  } catch (error) {
    throw new Error(formatAuthErrorMessage(error, 'login'));
  }
}

export async function setOrUpdateCurrentUserPassword(
  newPassword: string,
): Promise<'linked' | 'updated'> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Você precisa estar conectado para definir uma senha.');
  }
  if (newPassword.length < 6) {
    throw new Error('A senha deve ter pelo menos 6 caracteres.');
  }

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');
  try {
    if (hasPasswordProvider) {
      await updatePassword(user, newPassword);
      return 'updated';
    }
    const credential = EmailAuthProvider.credential(user.email, newPassword);
    await linkWithCredential(user, credential);
    return 'linked';
  } catch (error) {
    throw new Error(formatAuthErrorMessage(error, 'password_update'));
  }
}

export function subscribeAvailableUnitsDirectory(
  onData: (units: UnitDirectoryItem[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'unitDirectory'),
    where('active', '==', true),
    where('claimed', '==', false),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const list: UnitDirectoryItem[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          unitId: String(data.unitId || d.id),
          name: String(data.name || ''),
          code: String(data.code || ''),
          active: Boolean(data.active),
          claimed: Boolean(data.claimed),
          updatedAt: toDate(data.updatedAt),
        };
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'unitDirectory', onError);
    },
  );
}

export async function claimUnitFirstAccess(params: {
  unitId: string;
  unitName: string;
  displayName: string;
  email: string;
  password: string;
}): Promise<void> {
  const cleanEmail = clampStr(params.email.toLowerCase(), BLUEPRINT_LIMITS.MAX_EMAIL);
  if (!params.unitId) {
    throw new Error('Escolha a sua unidade para continuar.');
  }
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Informe um endereço de e-mail válido.');
  }
  if (cleanEmail === BOOTSTRAP_ADMIN_EMAIL) {
    throw new Error('Este e-mail é exclusivo da gerência geral. Use a aba Entrar.');
  }
  if (params.password.length < 6) {
    throw new Error('A senha deve ter pelo menos 6 caracteres.');
  }

  const runClaim = async () => {
    let user: FirebaseUser;
    let newlyCreated = false;

    try {
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
      user = cred.user;
      newlyCreated = true;
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/email-already-in-use') {
        try {
          const cred = await signInWithEmailAndPassword(auth, cleanEmail, params.password);
          user = cred.user;
        } catch (signInErr) {
          throw new Error(formatAuthErrorMessage(signInErr, 'first_access_existing'));
        }
      } else {
        throw new Error(formatAuthErrorMessage(err, 'first_access'));
      }
    }

    const resolvedDisplayName = clampStr(
      params.displayName || user.displayName || cleanEmail.split('@')[0] || 'Responsável',
      BLUEPRINT_LIMITS.MAX_DISPLAY_NAME,
    );

    if (params.displayName.trim() && user.displayName !== resolvedDisplayName) {
      await updateProfile(user, { displayName: resolvedDisplayName }).catch(() => undefined);
    }

    await user.getIdToken(true);

    const userRef = doc(db, 'users', user.uid);
    const dirRef = doc(db, 'unitDirectory', params.unitId);
    const [existingUserSnap, dirSnap] = await Promise.all([getDoc(userRef), getDoc(dirRef)]);

    if (!dirSnap.exists() || !dirSnap.data().active || dirSnap.data().claimed === true) {
      if (newlyCreated || !existingUserSnap.exists() || existingUserSnap.data().role !== 'operator') {
        await signOut(auth).catch(() => undefined);
      }
      throw new Error(
        'Esta unidade já está vinculada a outro responsável ou não está mais disponível.',
      );
    }

    if (existingUserSnap.exists()) {
      const uData = existingUserSnap.data();
      if (
        uData.role === 'operator' &&
        typeof uData.assignedUnitId === 'string' &&
        uData.assignedUnitId &&
        uData.assignedUnitId !== params.unitId
      ) {
        await signOut(auth).catch(() => undefined);
        throw new Error(
          'Este e-mail já está vinculado a outra unidade. Use a aba Entrar ou peça à gerência para desvincular primeiro.',
        );
      }
    }

    const cleanUnitName = clampStr(
      params.unitName || String(dirSnap.data().name || ''),
      BLUEPRINT_LIMITS.MAX_UNIT_NAME,
    );

    const batch = writeBatch(db);
    batch.set(doc(db, 'units', params.unitId, 'members', user.uid), {
      uid: user.uid,
      displayName: resolvedDisplayName,
      email: cleanEmail,
      unitId: params.unitId,
      inviteId: 'first_access',
      joinedAt: serverTimestamp(),
    });
    batch.update(dirRef, {
      claimed: true,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'units', params.unitId), {
      operatorUid: user.uid,
      operatorEmail: cleanEmail,
      updatedAt: serverTimestamp(),
    });

    if (existingUserSnap.exists()) {
      batch.update(userRef, {
        displayName: resolvedDisplayName,
        role: 'operator',
        assignedUnitId: params.unitId,
        assignedUnitName: cleanUnitName,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(userRef, {
        uid: user.uid,
        displayName: resolvedDisplayName,
        email: cleanEmail,
        photoURL: '',
        role: 'operator',
        assignedUnitId: params.unitId,
        assignedUnitName: cleanUnitName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
    } catch (error) {
      await signOut(auth).catch(() => undefined);
      handleFirestoreError(error, OperationType.WRITE, `units/${params.unitId}`);
    }
  };

  const promise = runClaim();
  firstAccessClaimPromise = promise;
  try {
    await promise;
  } finally {
    if (firstAccessClaimPromise === promise) {
      firstAccessClaimPromise = null;
    }
  }
}

export async function resolveUserSession(firebaseUser: FirebaseUser): Promise<{
  profile: UserProfile;
  isManager: boolean;
}> {
  if (firstAccessClaimPromise) {
    await firstAccessClaimPromise.catch(() => undefined);
  }

  // Garante que o SDK do Firestore receba o token verificado mais recente antes das leituras iniciais
  await firebaseUser.getIdToken();

  const hasPasswordProvider = firebaseUser.providerData.some(
    (provider) => provider.providerId === 'password',
  );
  if (!firebaseUser.emailVerified && !hasPasswordProvider) {
    throw new Error('Sua conta precisa ter um e-mail verificado para acessar o sistema.');
  }

  const uid = firebaseUser.uid;
  const email = clampStr((firebaseUser.email || '').toLowerCase(), BLUEPRINT_LIMITS.MAX_EMAIL);
  const displayName = clampStr(
    firebaseUser.displayName || email.split('@')[0] || 'Usuário',
    BLUEPRINT_LIMITS.MAX_DISPLAY_NAME,
  );
  const photoURL = clampStr(firebaseUser.photoURL || '', BLUEPRINT_LIMITS.MAX_PHOTO_URL);

  // Apenas julianamteixeira01@gmail.com possui acesso total gerencial
  const isAdminUser = email === BOOTSTRAP_ADMIN_EMAIL;

  const userRef = doc(db, 'users', uid);
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  if (!userSnap.exists()) {
    const initialRole = isAdminUser ? 'manager' : 'pending';
    try {
      await setDoc(userRef, {
        uid,
        displayName,
        email,
        photoURL,
        role: initialRole,
        assignedUnitId: '',
        assignedUnitName: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
    }
  } else {
    const existingData = userSnap.data();
    const needsRoleUpgrade = isAdminUser && existingData.role !== 'manager';
    const hasAllRequiredFields =
      typeof existingData.uid === 'string' &&
      typeof existingData.displayName === 'string' &&
      typeof existingData.email === 'string' &&
      typeof existingData.photoURL === 'string' &&
      typeof existingData.role === 'string' &&
      typeof existingData.assignedUnitId === 'string' &&
      typeof existingData.assignedUnitName === 'string' &&
      Boolean(existingData.createdAt);

    if (!hasAllRequiredFields) {
      try {
        await setDoc(userRef, {
          uid,
          displayName,
          email,
          photoURL,
          role: isAdminUser
            ? 'manager'
            : ((existingData.role as UserProfile['role']) || 'pending'),
          assignedUnitId: String(existingData.assignedUnitId || ''),
          assignedUnitName: String(existingData.assignedUnitName || ''),
          createdAt: existingData.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
      }
    } else if (
      needsRoleUpgrade ||
      existingData.displayName !== displayName ||
      existingData.photoURL !== photoURL
    ) {
      try {
        await updateDoc(userRef, {
          displayName,
          photoURL,
          ...(needsRoleUpgrade ? { role: 'manager' } : {}),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
      }
    }
  }

  if (!isAdminUser && email) {
    let inviteMatch: UnitInvite | null = null;
    try {
      const inviteQuery = query(
        collection(db, 'unitInvites'),
        where('email', '==', email),
        limit(5),
      );
      const inviteSnap = await getDocs(inviteQuery);
      if (!inviteSnap.empty) {
        const firstDoc = inviteSnap.docs[0];
        const data = firstDoc.data();
        inviteMatch = {
          id: firstDoc.id,
          unitId: String(data.unitId || ''),
          unitName: String(data.unitName || ''),
          email: String(data.email || ''),
          createdByUid: String(data.createdByUid || ''),
          createdAt: toDate(data.createdAt),
        };
      }
    } catch {
      // Convite legado opcional; o fluxo principal usa Primeiro Acesso
    }

    if (inviteMatch && inviteMatch.unitId) {
      const memberRef = doc(db, 'units', inviteMatch.unitId, 'members', uid);
      let memberExists = false;
      try {
        const memberSnap = await getDoc(memberRef);
        memberExists = memberSnap.exists();
      } catch {
        memberExists = false;
      }

      if (!memberExists) {
        try {
          await setDoc(memberRef, {
            uid,
            displayName,
            email,
            unitId: inviteMatch.unitId,
            inviteId: inviteMatch.id,
            joinedAt: serverTimestamp(),
          });
          memberExists = true;
        } catch {
          memberExists = false;
        }
      }

      if (memberExists) {
        try {
          const freshUserSnap = await getDoc(userRef);
          const currentUserData = freshUserSnap.data();
          if (
            currentUserData &&
            (currentUserData.role !== 'operator' ||
              currentUserData.assignedUnitId !== inviteMatch.unitId)
          ) {
            await updateDoc(userRef, {
              role: 'operator',
              assignedUnitId: inviteMatch.unitId,
              assignedUnitName: clampStr(inviteMatch.unitName, BLUEPRINT_LIMITS.MAX_UNIT_NAME),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (error) {
          handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
        }
      }
    }
  }

  let finalSnap;
  try {
    finalSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `users/${uid}`);
  }

  const finalData = finalSnap.data() || {};
  let effectiveRole: UserProfile['role'] = isAdminUser
    ? 'manager'
    : finalData.role === 'operator'
      ? 'operator'
      : 'pending';
  let assignedUnitId = isAdminUser ? '' : String(finalData.assignedUnitId || '');
  let assignedUnitName = isAdminUser ? '' : String(finalData.assignedUnitName || '');

  if (!isAdminUser && effectiveRole === 'operator' && assignedUnitId) {
    try {
      const memberCheck = await getDoc(doc(db, 'units', assignedUnitId, 'members', uid));
      if (!memberCheck.exists()) {
        effectiveRole = 'pending';
        assignedUnitId = '';
        assignedUnitName = '';
      }
    } catch {
      effectiveRole = 'pending';
      assignedUnitId = '';
      assignedUnitName = '';
    }
  }

  return {
    isManager: isAdminUser,
    profile: {
      uid,
      displayName: String(finalData.displayName || displayName),
      email: String(finalData.email || email),
      photoURL: String(finalData.photoURL || photoURL),
      role: effectiveRole,
      assignedUnitId,
      assignedUnitName,
      createdAt: toDate(finalData.createdAt),
      updatedAt: toDate(finalData.updatedAt),
    },
  };
}

let bootstrapInFlight: Promise<boolean> | null = null;
const BOOTSTRAP_SENTINEL_ID = 'churrascada_v5';

export async function ensureChurrascadaBootstrap(uid: string): Promise<boolean> {
  if (bootstrapInFlight) {
    return bootstrapInFlight;
  }

  bootstrapInFlight = (async () => {
    const sentinelRef = doc(db, 'appMeta', BOOTSTRAP_SENTINEL_ID);
    try {
      const sentinelSnap = await getDoc(sentinelRef);
      if (sentinelSnap.exists()) {
        return false;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `appMeta/${BOOTSTRAP_SENTINEL_ID}`);
    }

    await seedDefaultsIdempotent(uid, true);
    return true;
  })();

  try {
    return await bootstrapInFlight;
  } finally {
    bootstrapInFlight = null;
  }
}

export async function seedDefaultsIdempotent(
  uid: string,
  writeSentinel = false,
): Promise<{ unitsAdded: number; productsAdded: number; suppliersAdded: number }> {
  let existingUnitIds = new Set<string>();
  const existingUnitIdByName = new Map<string, string>();
  const existingUnitsById = new Map<string, Record<string, unknown>>();
  let existingDirectoryById = new Map<string, Record<string, unknown>>();
  let existingProductIds = new Set<string>();
  const existingProductIdByName = new Map<string, string>();
  let existingProductsById = new Map<string, Record<string, unknown>>();
  let existingSupplierIds = new Set<string>();

  try {
    const [unitsSnap, unitDirectorySnap, productsSnap, suppliersSnap] = await Promise.all([
      getDocs(query(collection(db, 'units'), limit(150))),
      getDocs(query(collection(db, 'unitDirectory'), limit(150))),
      getDocs(query(collection(db, 'products'), limit(250))),
      getDocs(query(collection(db, 'suppliers'), limit(150))),
    ]);

    existingUnitIds = new Set(unitsSnap.docs.map((d) => d.id));
    for (const d of unitsSnap.docs) {
      existingUnitsById.set(d.id, d.data());
      const normalized = String(d.data().name || '').trim().toLowerCase();
      if (normalized) existingUnitIdByName.set(normalized, d.id);
    }
    existingDirectoryById = new Map(unitDirectorySnap.docs.map((d) => [d.id, d.data()]));
    existingProductIds = new Set(productsSnap.docs.map((d) => d.id));
    existingProductsById = new Map(productsSnap.docs.map((d) => [d.id, d.data()]));
    for (const d of productsSnap.docs) {
      const normalized = String(d.data().name || '').trim().toLowerCase();
      if (normalized) existingProductIdByName.set(normalized, d.id);
    }
    existingSupplierIds = new Set(suppliersSnap.docs.map((d) => d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'units/products/suppliers');
  }

  const resolvedRecifeUnitId = existingUnitIds.has(RECIFE_UNIT_ID)
    ? RECIFE_UNIT_ID
    : existingUnitIdByName.get('fazenda churrascada recife') || RECIFE_UNIT_ID;

  let existingRecifeMinIds = new Set<string>();
  try {
    const recifeMinsSnap = await getDocs(
      query(collection(db, 'units', resolvedRecifeUnitId, 'minStocks'), limit(250)),
    );
    existingRecifeMinIds = new Set(recifeMinsSnap.docs.map((d) => d.id));
  } catch {
    existingRecifeMinIds = new Set<string>();
  }

  const batch = writeBatch(db);
  let unitsAdded = 0;
  let productsAdded = 0;
  let suppliersAdded = 0;
  let opsCount = 0;

  if (!existingSupplierIds.has(DEFAULT_SUPPLIER_POWERPACK.id)) {
    batch.set(doc(db, 'suppliers', DEFAULT_SUPPLIER_POWERPACK.id), {
      name: DEFAULT_SUPPLIER_POWERPACK.name,
      whatsapp: DEFAULT_SUPPLIER_POWERPACK.whatsapp,
      notes: DEFAULT_SUPPLIER_POWERPACK.notes,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    suppliersAdded += 1;
    opsCount += 1;
  }

  if (!existingSupplierIds.has(DEFAULT_SUPPLIER_COMPRAS.id)) {
    batch.set(doc(db, 'suppliers', DEFAULT_SUPPLIER_COMPRAS.id), {
      name: DEFAULT_SUPPLIER_COMPRAS.name,
      whatsapp: DEFAULT_SUPPLIER_COMPRAS.whatsapp,
      notes: DEFAULT_SUPPLIER_COMPRAS.notes,
      active: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    suppliersAdded += 1;
    opsCount += 1;
  }

  const allDefaultProducts = [
    ...DEFAULT_POWERPACK_PRODUCTS,
    ...DEFAULT_SETOR_COMPRAS_PRODUCTS,
  ];

  const totalProductsEstimate = Math.max(
    existingProductIds.size,
    allDefaultProducts.length,
  );

  let recifeExistsAfter =
    existingUnitIds.has(resolvedRecifeUnitId) ||
    existingUnitIdByName.has('fazenda churrascada recife');
  const resolvedProductIdMap = new Map<string, string>();

  for (const unitSeed of DEFAULT_CHURRASCADA_UNITS) {
    const normalizedName = unitSeed.name.trim().toLowerCase();
    const alreadyExists =
      existingUnitIds.has(unitSeed.id) || existingUnitIdByName.has(normalizedName);
    if (!alreadyExists) {
      batch.set(doc(db, 'units', unitSeed.id), {
        name: unitSeed.name,
        code: unitSeed.code,
        active: true,
        operatorUid: '',
        operatorEmail: '',
        countedItems: 0,
        totalItems: totalProductsEstimate,
        itemsToOrder: 0,
        lastCountByName: '',
        lastCountByUid: '',
        lastCountAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'unitDirectory', unitSeed.id), {
        unitId: unitSeed.id,
        name: unitSeed.name,
        code: unitSeed.code,
        active: true,
        claimed: false,
        updatedAt: serverTimestamp(),
      });
      unitsAdded += 1;
      opsCount += 2;
      if (unitSeed.id === RECIFE_UNIT_ID) {
        recifeExistsAfter = true;
      }
    }
  }

  // Sincroniza o diretório público (unitDirectory) de todas as unidades já existentes
  for (const [unitId, unitData] of existingUnitsById.entries()) {
    const unitName = clampStr(String(unitData.name || ''), BLUEPRINT_LIMITS.MAX_UNIT_NAME);
    const unitCode = clampStr(String(unitData.code || ''), BLUEPRINT_LIMITS.MAX_UNIT_CODE);
    const unitActive = Boolean(unitData.active);
    const hasOperator = Boolean(String(unitData.operatorUid || '').trim());
    const dirData = existingDirectoryById.get(unitId);

    if (
      !dirData ||
      String(dirData.name || '') !== unitName ||
      String(dirData.code || '') !== unitCode ||
      Boolean(dirData.active) !== unitActive ||
      Boolean(dirData.claimed) !== hasOperator
    ) {
      batch.set(doc(db, 'unitDirectory', unitId), {
        unitId,
        name: unitName,
        code: unitCode,
        active: unitActive,
        claimed: hasOperator,
        updatedAt: serverTimestamp(),
      });
      opsCount += 1;
    }
  }

  for (const prodSeed of allDefaultProducts) {
    const normalizedName = prodSeed.name.trim().toLowerCase();
    const existsById = existingProductIds.has(prodSeed.id);
    const matchedByNameId = existingProductIdByName.get(normalizedName);
    if (!existsById && !matchedByNameId) {
      batch.set(doc(db, 'products', prodSeed.id), {
        name: prodSeed.name,
        unitMeasure: prodSeed.unitMeasure,
        minStock: prodSeed.minStock,
        sortOrder: prodSeed.sortOrder,
        active: true,
        supplierId: prodSeed.supplierId,
        supplierName: prodSeed.supplierName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      productsAdded += 1;
      opsCount += 1;
      resolvedProductIdMap.set(prodSeed.id, prodSeed.id);
    } else {
      const actualId = existsById ? prodSeed.id : (matchedByNameId as string);
      resolvedProductIdMap.set(prodSeed.id, actualId);
      const prev = existingProductsById.get(actualId);
      if (prev && !prev.supplierId) {
        batch.update(doc(db, 'products', actualId), {
          supplierId: prodSeed.supplierId,
          supplierName: prodSeed.supplierName,
          updatedAt: serverTimestamp(),
        });
        opsCount += 1;
      }
    }
  }

  // Semeia estoques mínimos personalizados do Recife apenas se ainda não existirem
  const effectiveActorUid = uid && uid !== 'manual' ? uid : auth.currentUser?.uid || '';
  if (recifeExistsAfter && effectiveActorUid) {
    for (const [seedProductId, minStock] of Object.entries(DEFAULT_RECIFE_MIN_STOCKS)) {
      const targetProductId = resolvedProductIdMap.get(seedProductId);
      if (targetProductId && !existingRecifeMinIds.has(targetProductId)) {
        batch.set(doc(db, 'units', resolvedRecifeUnitId, 'minStocks', targetProductId), {
          unitId: resolvedRecifeUnitId,
          productId: targetProductId,
          minStock,
          updatedByUid: effectiveActorUid,
          updatedAt: serverTimestamp(),
        });
        opsCount += 1;
      }
    }
  }

  if (writeSentinel) {
    batch.set(doc(db, 'appMeta', BOOTSTRAP_SENTINEL_ID), {
      seededByUid: uid,
      seededAt: serverTimestamp(),
    });
    opsCount += 1;
  }

  if (opsCount === 0) {
    return { unitsAdded: 0, productsAdded: 0, suppliersAdded: 0 };
  }

  try {
    await batch.commit();
    return { unitsAdded, productsAdded, suppliersAdded };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `appMeta/${BOOTSTRAP_SENTINEL_ID}`);
  }
}

export function subscribeSuppliers(
  isManager: boolean,
  onData: (suppliers: Supplier[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const baseRef = collection(db, 'suppliers');
  const q = isManager
    ? query(baseRef, orderBy('name', 'asc'), limit(100))
    : query(baseRef, where('active', '==', true), limit(100));

  return onSnapshot(
    q,
    (snapshot) => {
      const list: Supplier[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          whatsapp: String(data.whatsapp || ''),
          notes: String(data.notes || ''),
          active: Boolean(data.active),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      list.sort((a, b) => a.name.localeCompare(b.name));
      onData(list);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'suppliers', onError);
    },
  );
}

export async function saveSupplier(
  supplierId: string | null,
  input: {
    name: string;
    whatsapp: string;
    notes: string;
    active: boolean;
  },
): Promise<string> {
  const name = clampStr(input.name, BLUEPRINT_LIMITS.MAX_SUPPLIER_NAME);
  const whatsapp = clampStr(input.whatsapp, BLUEPRINT_LIMITS.MAX_SUPPLIER_WHATSAPP);
  const notes = clampStr(input.notes, BLUEPRINT_LIMITS.MAX_SUPPLIER_NOTES);

  if (!name) {
    throw new Error('O nome do fornecedor é obrigatório.');
  }

  if (supplierId) {
    try {
      await updateDoc(doc(db, 'suppliers', supplierId), {
        name,
        whatsapp,
        notes,
        active: Boolean(input.active),
        updatedAt: serverTimestamp(),
      });
      return supplierId;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `suppliers/${supplierId}`);
    }
  } else {
    const newId = buildSafeDocId(name);
    try {
      await setDoc(doc(db, 'suppliers', newId), {
        name,
        whatsapp,
        notes,
        active: Boolean(input.active),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return newId;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `suppliers/${newId}`);
    }
  }
}

export async function deleteSupplier(supplierId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'suppliers', supplierId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `suppliers/${supplierId}`);
  }
}

export function subscribeProducts(
  isManager: boolean,
  onData: (products: Product[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const baseRef = collection(db, 'products');
  const q = isManager
    ? query(baseRef, orderBy('sortOrder', 'asc'), limit(250))
    : query(baseRef, where('active', '==', true), limit(250));

  return onSnapshot(
    q,
    (snapshot) => {
      const items: Product[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          unitMeasure: String(data.unitMeasure || 'UND'),
          minStock: Number(data.minStock ?? 0),
          sortOrder: Number(data.sortOrder ?? 0),
          active: Boolean(data.active),
          supplierId: String(data.supplierId || DEFAULT_SUPPLIER_POWERPACK.id),
          supplierName: String(data.supplierName || DEFAULT_SUPPLIER_POWERPACK.name),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      items.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
      onData(items);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'products', onError);
    },
  );
}

export function subscribeAllUnits(
  onData: (units: Unit[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collection(db, 'units'), orderBy('name', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const units: Unit[] = snapshot.docs.map((d) => mapUnitDoc(d.id, d.data()));
      onData(units);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'units', onError);
    },
  );
}

export function subscribeSingleUnit(
  unitId: string,
  onData: (unit: Unit | null) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const ref = doc(db, 'units', unitId);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapUnitDoc(snap.id, snap.data()));
    },
    (error) => {
      reportListenerError(error, OperationType.GET, `units/${unitId}`, onError);
    },
  );
}

function mapUnitDoc(id: string, data: Record<string, unknown>): Unit {
  return {
    id,
    name: String(data.name || ''),
    code: String(data.code || ''),
    active: Boolean(data.active),
    operatorUid: String(data.operatorUid || ''),
    operatorEmail: String(data.operatorEmail || ''),
    countedItems: Number(data.countedItems ?? 0),
    totalItems: Number(data.totalItems ?? 0),
    itemsToOrder: Number(data.itemsToOrder ?? 0),
    lastCountByName: String(data.lastCountByName || ''),
    lastCountByUid: String(data.lastCountByUid || ''),
    lastCountAt: toDate(data.lastCountAt),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export function subscribeUnitEntries(
  unitId: string,
  onData: (entries: StockEntry[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'units', unitId, 'entries'),
    where('unitId', '==', unitId),
    limit(250),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapStockEntryDoc(d.id, d.data())));
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, `units/${unitId}/entries`, onError);
    },
  );
}

export function subscribeAllUnitEntries(
  onData: (entries: StockEntry[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collectionGroup(db, 'entries'), limit(1500));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapStockEntryDoc(d.id, d.data())));
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'entries', onError);
    },
  );
}

function mapStockEntryDoc(id: string, data: Record<string, unknown>): StockEntry {
  return {
    id,
    unitId: String(data.unitId || ''),
    productId: String(data.productId || id),
    productName: String(data.productName || ''),
    unitMeasure: String(data.unitMeasure || 'UND'),
    minStock: Number(data.minStock ?? 0),
    currentCount: Number(data.currentCount ?? 0),
    hasCount: Boolean(data.hasCount),
    status: (data.status as StockEntry['status']) || 'SEM CONTAGEM',
    qtyToOrder: Number(data.qtyToOrder ?? 0),
    updatedByUid: String(data.updatedByUid || ''),
    updatedByName: String(data.updatedByName || ''),
    updatedAt: toDate(data.updatedAt),
  };
}

export function subscribeUnitMinStocks(
  unitId: string,
  onData: (items: UnitMinStock[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'units', unitId, 'minStocks'),
    where('unitId', '==', unitId),
    limit(250),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapUnitMinStockDoc(d.id, d.data())));
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, `units/${unitId}/minStocks`, onError);
    },
  );
}

export function subscribeAllUnitMinStocks(
  onData: (items: UnitMinStock[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collectionGroup(db, 'minStocks'), limit(1500));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map((d) => mapUnitMinStockDoc(d.id, d.data())));
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'minStocks', onError);
    },
  );
}

function mapUnitMinStockDoc(id: string, data: Record<string, unknown>): UnitMinStock {
  return {
    id,
    unitId: String(data.unitId || ''),
    productId: String(data.productId || id),
    minStock: Number(data.minStock ?? 0),
    updatedByUid: String(data.updatedByUid || ''),
    updatedAt: toDate(data.updatedAt),
  };
}

export async function saveUnitMinStock(params: {
  unitId: string;
  productId: string;
  minStock: number;
  actorUid: string;
}): Promise<void> {
  const minStock = Math.min(
    BLUEPRINT_LIMITS.MAX_MIN_STOCK,
    Math.max(0, Math.floor(params.minStock)),
  );
  const ref = doc(db, 'units', params.unitId, 'minStocks', params.productId);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        minStock,
        updatedByUid: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        unitId: params.unitId,
        productId: params.productId,
        minStock,
        updatedByUid: params.actorUid,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `units/${params.unitId}/minStocks/${params.productId}`,
    );
  }
}

export async function resetUnitMinStock(unitId: string, productId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'units', unitId, 'minStocks', productId));
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `units/${unitId}/minStocks/${productId}`,
    );
  }
}

export function subscribeActivityLogs(
  onData: (logs: ActivityLog[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'activityLogs'),
    orderBy('createdAt', 'desc'),
    limit(60),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const logs: ActivityLog[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          unitId: String(data.unitId || ''),
          unitName: String(data.unitName || ''),
          actorUid: String(data.actorUid || ''),
          actorName: String(data.actorName || ''),
          countedItems: Number(data.countedItems ?? 0),
          totalItems: Number(data.totalItems ?? 0),
          itemsToOrder: Number(data.itemsToOrder ?? 0),
          summary: String(data.summary || ''),
          createdAt: toDate(data.createdAt),
        };
      });
      onData(logs);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'activityLogs', onError);
    },
  );
}

export function subscribeConsolidatedOrders(
  onData: (orders: ConsolidatedOrder[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(
    collection(db, 'consolidatedOrders'),
    orderBy('createdAt', 'desc'),
    limit(30),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const orders: ConsolidatedOrder[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          supplierName: String(data.supplierName || ''),
          status: (data.status as ConsolidatedOrder['status']) || 'sent',
          notes: String(data.notes || ''),
          totalUnits: Number(data.totalUnits ?? 0),
          totalProducts: Number(data.totalProducts ?? 0),
          totalQuantity: Number(data.totalQuantity ?? 0),
          items: Array.isArray(data.items) ? (data.items as ConsolidatedOrderItemRecord[]) : [],
          createdByUid: String(data.createdByUid || ''),
          createdByName: String(data.createdByName || ''),
          createdAt: toDate(data.createdAt),
        };
      });
      onData(orders);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'consolidatedOrders', onError);
    },
  );
}

export function subscribeUnitInvites(
  onData: (invites: UnitInvite[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collection(db, 'unitInvites'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const invites: UnitInvite[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          unitId: String(data.unitId || ''),
          unitName: String(data.unitName || ''),
          email: String(data.email || ''),
          createdByUid: String(data.createdByUid || ''),
          createdAt: toDate(data.createdAt),
        };
      });
      onData(invites);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'unitInvites', onError);
    },
  );
}

export function subscribeManagerInvites(
  onData: (invites: ManagerInvite[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collection(db, 'managerInvites'), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const invites: ManagerInvite[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          email: String(data.email || ''),
          createdByUid: String(data.createdByUid || ''),
          createdAt: toDate(data.createdAt),
        };
      });
      onData(invites);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'managerInvites', onError);
    },
  );
}

export function subscribeAllUsers(
  onData: (users: UserProfile[]) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const q = query(collection(db, 'users'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      const users: UserProfile[] = snapshot.docs.map((d) => {
        const data = d.data();
        return {
          uid: d.id,
          displayName: String(data.displayName || ''),
          email: String(data.email || ''),
          photoURL: String(data.photoURL || ''),
          role: (data.role as UserProfile['role']) || 'pending',
          assignedUnitId: String(data.assignedUnitId || ''),
          assignedUnitName: String(data.assignedUnitName || ''),
          createdAt: toDate(data.createdAt),
          updatedAt: toDate(data.updatedAt),
        };
      });
      onData(users);
    },
    (error) => {
      reportListenerError(error, OperationType.LIST, 'users', onError);
    },
  );
}

export async function addManagerInvite(params: {
  email: string;
  createdByUid: string;
  existingUser?: UserProfile;
}): Promise<void> {
  const cleanEmail = clampStr(params.email.toLowerCase(), BLUEPRINT_LIMITS.MAX_EMAIL);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Informe um e-mail Google válido.');
  }
  const inviteId = buildSafeDocId('mgr');
  try {
    await setDoc(doc(db, 'managerInvites', inviteId), {
      email: cleanEmail,
      createdByUid: params.createdByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `managerInvites/${inviteId}`);
  }

  if (params.existingUser) {
    const u = params.existingUser;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', u.uid));
      if (!adminSnap.exists()) {
        await setDoc(doc(db, 'admins', u.uid), {
          uid: u.uid,
          email: cleanEmail,
          displayName: clampStr(u.displayName, BLUEPRINT_LIMITS.MAX_DISPLAY_NAME),
          inviteId,
          createdAt: serverTimestamp(),
        });
      }
      if (u.role !== 'manager') {
        await updateDoc(doc(db, 'users', u.uid), {
          role: 'manager',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `admins/${u.uid}`);
    }
  }
}

export async function removeManagerInvite(params: {
  invite: ManagerInvite;
  matchedUser?: UserProfile;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'managerInvites', params.invite.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `managerInvites/${params.invite.id}`);
  }

  if (
    params.matchedUser &&
    params.matchedUser.email.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL
  ) {
    const u = params.matchedUser;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', u.uid));
      if (adminSnap.exists()) {
        await deleteDoc(doc(db, 'admins', u.uid));
      }
      if (u.role === 'manager') {
        await updateDoc(doc(db, 'users', u.uid), {
          role: u.assignedUnitId ? 'operator' : 'pending',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `admins/${u.uid}`);
    }
  }
}

export async function seedPowerpackProducts(actorUid = 'manual'): Promise<void> {
  await seedDefaultsIdempotent(actorUid, false);
}

export async function saveProduct(
  productId: string | null,
  input: {
    name: string;
    unitMeasure: string;
    minStock: number;
    sortOrder: number;
    active: boolean;
    supplierId: string;
    supplierName: string;
  },
): Promise<void> {
  const name = clampStr(input.name, BLUEPRINT_LIMITS.MAX_PRODUCT_NAME);
  const unitMeasure = clampStr(input.unitMeasure || 'UND', BLUEPRINT_LIMITS.MAX_UNIT_MEASURE);
  const minStock = Math.min(BLUEPRINT_LIMITS.MAX_MIN_STOCK, Math.max(0, Math.floor(input.minStock)));
  const sortOrder = Math.min(BLUEPRINT_LIMITS.MAX_SORT_ORDER, Math.max(0, Math.floor(input.sortOrder)));
  const supplierId = clampStr(
    input.supplierId || DEFAULT_SUPPLIER_POWERPACK.id,
    BLUEPRINT_LIMITS.MAX_ID_LEN,
  );
  const supplierName = clampStr(
    input.supplierName || DEFAULT_SUPPLIER_POWERPACK.name,
    BLUEPRINT_LIMITS.MAX_SUPPLIER_NAME,
  );

  if (!name) {
    throw new Error('O nome do produto é obrigatório.');
  }

  if (productId) {
    try {
      await updateDoc(doc(db, 'products', productId), {
        name,
        unitMeasure,
        minStock,
        sortOrder,
        active: Boolean(input.active),
        supplierId,
        supplierName,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `products/${productId}`);
    }
  } else {
    const newId = buildSafeDocId(name);
    try {
      await setDoc(doc(db, 'products', newId), {
        name,
        unitMeasure,
        minStock,
        sortOrder,
        active: Boolean(input.active),
        supplierId,
        supplierName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `products/${newId}`);
    }
  }
}

export async function importProductsBatch(params: {
  rows: ParsedImportProduct[];
  supplierId: string;
  supplierName: string;
  startSortOrder: number;
}): Promise<number> {
  const batch = writeBatch(db);
  const limitedRows = params.rows.slice(0, 100);
  const supplierId = clampStr(params.supplierId, BLUEPRINT_LIMITS.MAX_ID_LEN);
  const supplierName = clampStr(params.supplierName, BLUEPRINT_LIMITS.MAX_SUPPLIER_NAME);

  limitedRows.forEach((row, index) => {
    const newId = buildSafeDocId(row.name);
    batch.set(doc(db, 'products', newId), {
      name: clampStr(row.name, BLUEPRINT_LIMITS.MAX_PRODUCT_NAME),
      unitMeasure: clampStr(row.unitMeasure || 'UND', BLUEPRINT_LIMITS.MAX_UNIT_MEASURE),
      minStock: Math.min(BLUEPRINT_LIMITS.MAX_MIN_STOCK, Math.max(0, Math.floor(row.minStock))),
      sortOrder: Math.min(BLUEPRINT_LIMITS.MAX_SORT_ORDER, params.startSortOrder + index),
      active: true,
      supplierId,
      supplierName,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  try {
    await batch.commit();
    return limitedRows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'products');
  }
}

export async function deleteProduct(productId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'products', productId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function createUnit(input: {
  name: string;
  code: string;
  totalItems: number;
}): Promise<string> {
  const name = clampStr(input.name, BLUEPRINT_LIMITS.MAX_UNIT_NAME);
  const code = clampStr(
    input.code || sanitizeUnitCode(name),
    BLUEPRINT_LIMITS.MAX_UNIT_CODE,
  ).toUpperCase();
  if (!name) {
    throw new Error('O nome da unidade é obrigatório.');
  }
  const unitId = buildSafeDocId(name);
  const batch = writeBatch(db);
  batch.set(doc(db, 'units', unitId), {
    name,
    code,
    active: true,
    operatorUid: '',
    operatorEmail: '',
    countedItems: 0,
    totalItems: Math.max(0, Math.floor(input.totalItems)),
    itemsToOrder: 0,
    lastCountByName: '',
    lastCountByUid: '',
    lastCountAt: serverTimestamp(),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'unitDirectory', unitId), {
    unitId,
    name,
    code,
    active: true,
    claimed: false,
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
    return unitId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `units/${unitId}`);
  }
}

export async function updateUnit(
  unitId: string,
  input: { name: string; code: string; active: boolean },
): Promise<void> {
  const name = clampStr(input.name, BLUEPRINT_LIMITS.MAX_UNIT_NAME);
  const code = clampStr(input.code, BLUEPRINT_LIMITS.MAX_UNIT_CODE).toUpperCase();
  if (!name || !code) {
    throw new Error('Nome e código da unidade são obrigatórios.');
  }
  try {
    const unitSnap = await getDoc(doc(db, 'units', unitId));
    const claimed = unitSnap.exists()
      ? Boolean(String(unitSnap.data().operatorUid || '').trim())
      : false;
    const batch = writeBatch(db);
    batch.update(doc(db, 'units', unitId), {
      name,
      code,
      active: Boolean(input.active),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'unitDirectory', unitId), {
      unitId,
      name,
      code,
      active: Boolean(input.active),
      claimed,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `units/${unitId}`);
  }
}

export async function deleteUnit(unitId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'units', unitId));
    batch.delete(doc(db, 'unitDirectory', unitId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `units/${unitId}`);
  }
}

export async function unlinkUnitResponsible(params: {
  unit: Unit;
  allUsers?: UserProfile[];
}): Promise<void> {
  const { unit, allUsers = [] } = params;
  try {
    const [membersSnap, invitesSnap] = await Promise.all([
      getDocs(query(collection(db, 'units', unit.id, 'members'), limit(50))),
      getDocs(query(collection(db, 'unitInvites'), where('unitId', '==', unit.id), limit(50))),
    ]);

    const affectedUids = new Set<string>();
    if (unit.operatorUid) {
      affectedUids.add(unit.operatorUid);
    }
    for (const m of membersSnap.docs) {
      affectedUids.add(m.id);
    }
    for (const u of allUsers) {
      if (u.assignedUnitId === unit.id && u.role !== 'manager') {
        affectedUids.add(u.uid);
      }
    }

    const userSnaps = await Promise.all(
      Array.from(affectedUids).map((uid) => getDoc(doc(db, 'users', uid))),
    );

    const batch = writeBatch(db);
    batch.update(doc(db, 'units', unit.id), {
      operatorUid: '',
      operatorEmail: '',
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'unitDirectory', unit.id), {
      unitId: unit.id,
      name: clampStr(unit.name, BLUEPRINT_LIMITS.MAX_UNIT_NAME),
      code: clampStr(unit.code, BLUEPRINT_LIMITS.MAX_UNIT_CODE),
      active: Boolean(unit.active),
      claimed: false,
      updatedAt: serverTimestamp(),
    });

    for (const m of membersSnap.docs) {
      batch.delete(m.ref);
    }
    for (const inv of invitesSnap.docs) {
      batch.delete(inv.ref);
    }
    for (const uSnap of userSnaps) {
      if (uSnap.exists()) {
        const uData = uSnap.data();
        const uEmail = String(uData.email || '').toLowerCase();
        if (uData.role !== 'manager' && uEmail !== BOOTSTRAP_ADMIN_EMAIL) {
          batch.update(uSnap.ref, {
            role: 'pending',
            assignedUnitId: '',
            assignedUnitName: '',
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `units/${unit.id}`);
  }
}

export async function addUnitOperatorInvite(params: {
  unit: Unit;
  email: string;
  createdByUid: string;
  existingUser?: UserProfile;
}): Promise<void> {
  const cleanEmail = clampStr(params.email.toLowerCase(), BLUEPRINT_LIMITS.MAX_EMAIL);
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Informe um e-mail Google válido.');
  }

  const inviteId = buildSafeDocId(`inv_${params.unit.code}`);
  try {
    await setDoc(doc(db, 'unitInvites', inviteId), {
      unitId: params.unit.id,
      unitName: clampStr(params.unit.name, BLUEPRINT_LIMITS.MAX_UNIT_NAME),
      email: cleanEmail,
      createdByUid: params.createdByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `unitInvites/${inviteId}`);
  }

  if (params.existingUser) {
    const u = params.existingUser;
    try {
      await setDoc(doc(db, 'units', params.unit.id, 'members', u.uid), {
        uid: u.uid,
        displayName: clampStr(u.displayName, BLUEPRINT_LIMITS.MAX_DISPLAY_NAME),
        unitId: params.unit.id,
        inviteId,
        joinedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', u.uid), {
        role: u.role === 'manager' ? 'manager' : 'operator',
        assignedUnitId: params.unit.id,
        assignedUnitName: clampStr(params.unit.name, BLUEPRINT_LIMITS.MAX_UNIT_NAME),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `units/${params.unit.id}/members/${u.uid}`);
    }
  }
}

export async function removeUnitOperatorInvite(params: {
  invite: UnitInvite;
  matchedUser?: UserProfile;
}): Promise<void> {
  try {
    await deleteDoc(doc(db, 'unitInvites', params.invite.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `unitInvites/${params.invite.id}`);
  }

  if (params.matchedUser) {
    const u = params.matchedUser;
    try {
      const memberRef = doc(db, 'units', params.invite.unitId, 'members', u.uid);
      const memberSnap = await getDoc(memberRef);
      if (memberSnap.exists()) {
        await deleteDoc(memberRef);
      }
      if (u.role !== 'manager' && u.assignedUnitId === params.invite.unitId) {
        await updateDoc(doc(db, 'users', u.uid), {
          role: 'pending',
          assignedUnitId: '',
          assignedUnitName: '',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.DELETE,
        `units/${params.invite.unitId}/members/${u.uid}`,
      );
    }
  }
}

export async function getUnitMembers(unitId: string): Promise<UnitMember[]> {
  try {
    const snap = await getDocs(query(collection(db, 'units', unitId, 'members'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        uid: String(data.uid || d.id),
        displayName: String(data.displayName || ''),
        unitId: String(data.unitId || unitId),
        inviteId: String(data.inviteId || ''),
        joinedAt: toDate(data.joinedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `units/${unitId}/members`);
  }
}

export async function saveUnitCountsBatch(params: {
  unit: Unit;
  rows: Array<{
    product: Product;
    effectiveMinStock: number;
    rawCount: number | null;
    changed?: boolean;
  }>;
  actor: { uid: string; displayName: string };
  logActivity?: boolean;
}): Promise<{ countedItems: number; totalItems: number; itemsToOrder: number }> {
  const actorName = clampStr(params.actor.displayName || 'Operador', BLUEPRINT_LIMITS.MAX_DISPLAY_NAME);
  const batch = writeBatch(db);

  let countedItems = 0;
  let itemsToOrder = 0;
  let wroteAnyRow = false;

  for (const row of params.rows) {
    const minStock = Math.min(
      BLUEPRINT_LIMITS.MAX_MIN_STOCK,
      Math.max(0, Math.floor(row.effectiveMinStock)),
    );
    const computed = computeStockStatus(minStock, row.rawCount);
    if (computed.hasCount) {
      countedItems += 1;
    }
    if (computed.status === 'PEDIR') {
      itemsToOrder += 1;
    }

    if (row.changed !== false) {
      wroteAnyRow = true;
      const entryRef = doc(db, 'units', params.unit.id, 'entries', row.product.id);
      batch.set(entryRef, {
        unitId: params.unit.id,
        productId: row.product.id,
        productName: clampStr(row.product.name, BLUEPRINT_LIMITS.MAX_PRODUCT_NAME),
        unitMeasure: clampStr(row.product.unitMeasure, BLUEPRINT_LIMITS.MAX_UNIT_MEASURE),
        minStock,
        currentCount: Math.min(BLUEPRINT_LIMITS.MAX_CURRENT_COUNT, computed.currentCount),
        hasCount: computed.hasCount,
        status: computed.status,
        qtyToOrder: Math.min(BLUEPRINT_LIMITS.MAX_CURRENT_COUNT, computed.qtyToOrder),
        updatedByUid: params.actor.uid,
        updatedByName: actorName,
        updatedAt: serverTimestamp(),
      });
    }
  }

  const totalItems = params.rows.length;

  if (!wroteAnyRow && params.logActivity === false) {
    return { countedItems, totalItems, itemsToOrder };
  }

  batch.update(doc(db, 'units', params.unit.id), {
    countedItems,
    totalItems,
    itemsToOrder,
    lastCountByName: actorName,
    lastCountByUid: params.actor.uid,
    lastCountAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (params.logActivity !== false) {
    const logId = buildSafeDocId(`log_${params.unit.code}`);
    const summaryText = clampStr(
      `${countedItems} de ${totalItems} itens contados · ${itemsToOrder} ${
        itemsToOrder === 1 ? 'item a pedir' : 'itens a pedir'
      }`,
      BLUEPRINT_LIMITS.MAX_SUMMARY_LEN,
    );

    batch.set(doc(db, 'activityLogs', logId), {
      unitId: params.unit.id,
      unitName: clampStr(params.unit.name, BLUEPRINT_LIMITS.MAX_UNIT_NAME),
      actorUid: params.actor.uid,
      actorName,
      countedItems,
      totalItems,
      itemsToOrder,
      summary: summaryText,
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { countedItems, totalItems, itemsToOrder };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `units/${params.unit.id}/entries`);
  }
}

export async function createConsolidatedOrder(params: {
  supplierName: string;
  notes: string;
  totalUnits: number;
  items: ConsolidatedOrderItemRecord[];
  actor: { uid: string; displayName: string };
}): Promise<string> {
  const orderId = buildSafeDocId('pedido');
  const boundedItems = params.items.slice(0, BLUEPRINT_LIMITS.MAX_ORDER_ITEMS).map((item) => ({
    productId: clampStr(item.productId, BLUEPRINT_LIMITS.MAX_ID_LEN),
    productName: clampStr(item.productName, BLUEPRINT_LIMITS.MAX_PRODUCT_NAME),
    unitMeasure: clampStr(item.unitMeasure, BLUEPRINT_LIMITS.MAX_UNIT_MEASURE),
    totalQty: Math.max(0, Math.floor(item.totalQty)),
    breakdownText: clampStr(item.breakdownText, 400),
  }));

  const totalQuantity = boundedItems.reduce((acc, item) => acc + item.totalQty, 0);

  try {
    await setDoc(doc(db, 'consolidatedOrders', orderId), {
      supplierName: clampStr(
        params.supplierName || 'Powerpack',
        BLUEPRINT_LIMITS.MAX_SUPPLIER_NAME,
      ),
      status: 'sent',
      notes: clampStr(params.notes || '', BLUEPRINT_LIMITS.MAX_NOTES_LEN),
      totalUnits: Math.max(1, Math.floor(params.totalUnits)),
      totalProducts: boundedItems.length,
      totalQuantity,
      items: boundedItems,
      createdByUid: params.actor.uid,
      createdByName: clampStr(params.actor.displayName || 'Gerente', BLUEPRINT_LIMITS.MAX_DISPLAY_NAME),
      createdAt: serverTimestamp(),
    });
    return orderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `consolidatedOrders/${orderId}`);
  }
}

export async function deleteConsolidatedOrder(orderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'consolidatedOrders', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `consolidatedOrders/${orderId}`);
  }
}

const CURRENT_ORDER_CYCLE_ID = 'current';

export function subscribeOrderCycle(
  onData: (cycle: OrderCycle | null) => void,
  onError?: (message: string) => void,
): Unsubscribe {
  const ref = doc(db, 'orderCycles', CURRENT_ORDER_CYCLE_ID);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const data = snap.data();
      onData({
        id: snap.id,
        cycleNumber: Number(data.cycleNumber ?? 1),
        startedAt: toDate(data.startedAt),
        updatedByUid: String(data.updatedByUid || ''),
        updatedByName: String(data.updatedByName || ''),
      });
    },
    (error) => {
      reportListenerError(error, OperationType.GET, `orderCycles/${CURRENT_ORDER_CYCLE_ID}`, onError);
    },
  );
}

export async function startNewOrderCycle(params: {
  actor: { uid: string; displayName: string };
  currentCycle: OrderCycle | null;
}): Promise<number> {
  const nextNumber = params.currentCycle ? params.currentCycle.cycleNumber + 1 : 2;
  const actorName = clampStr(
    params.actor.displayName || 'Gerente',
    BLUEPRINT_LIMITS.MAX_DISPLAY_NAME,
  );
  const ref = doc(db, 'orderCycles', CURRENT_ORDER_CYCLE_ID);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        cycleNumber: nextNumber,
        startedAt: serverTimestamp(),
        updatedByUid: params.actor.uid,
        updatedByName: actorName,
      });
    } else {
      await setDoc(ref, {
        cycleNumber: nextNumber,
        startedAt: serverTimestamp(),
        updatedByUid: params.actor.uid,
        updatedByName: actorName,
      });
    }
    return nextNumber;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `orderCycles/${CURRENT_ORDER_CYCLE_ID}`);
  }
}

