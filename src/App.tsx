import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User as FirebaseUser } from 'firebase/auth';
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  RefreshCw,
  ShoppingCart,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { CatalogAndUnitsView } from './components/CatalogAndUnitsView';
import { ConsolidatedOrderView } from './components/ConsolidatedOrderView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ManagerOverviewView } from './components/ManagerOverviewView';
import { UnitSpreadsheetView } from './components/UnitSpreadsheetView';
import { auth, extractFriendlyErrorMessage, googleProvider } from './lib/firebase';
import {
  claimUnitFirstAccess,
  ensureChurrascadaBootstrap,
  loginWithEmailPassword,
  resolveUserSession,
  sendUserPasswordReset,
  subscribeActivityLogs,
  subscribeAllUnitEntries,
  subscribeAllUnitMinStocks,
  subscribeAllUnits,
  subscribeAllUsers,
  subscribeAvailableUnitsDirectory,
  subscribeConsolidatedOrders,
  subscribeOrderCycle,
  subscribeProducts,
  subscribeSingleUnit,
  subscribeSuppliers,
  subscribeUnitEntries,
  subscribeUnitInvites,
  subscribeUnitMinStocks,
} from './services/inventoryService';
import type {
  ActivityLog,
  ConsolidatedOrder,
  OrderCycle,
  Product,
  StockEntry,
  Supplier,
  Unit,
  UnitDirectoryItem,
  UnitInvite,
  UnitMinStock,
  UserProfile,
} from './types/inventory';

type ManagerTab = 'overview' | 'order' | 'sheet' | 'setup';

function formatGoogleLoginError(err: unknown): string | null {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const message = err instanceof Error ? err.message : '';

  if (code === 'auth/popup-closed-by-user' || message.includes('popup-closed-by-user')) {
    return null;
  }
  if (code === 'auth/popup-blocked' || message.includes('popup-blocked')) {
    return 'O navegador bloqueou a janela do Google. Permita pop-ups para este site e tente novamente.';
  }
  if (code === 'auth/unauthorized-domain' || message.includes('unauthorized-domain')) {
    return 'Este endereço ainda não está autorizado para Login Google no projeto Firebase.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Falha de conexão ao tentar entrar com Google. Verifique sua internet e tente novamente.';
  }
  return extractFriendlyErrorMessage(
    err,
    'Não foi possível concluir o login com Google. Tente novamente.',
  );
}

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [isManager, setIsManager] = useState(false);

  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isRechecking, setIsRechecking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [managerTab, setManagerTab] = useState<ManagerTab>('overview');
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [operatorUnit, setOperatorUnit] = useState<Unit | null>(null);
  const [operatorEntries, setOperatorEntries] = useState<StockEntry[]>([]);
  const [operatorMinStocks, setOperatorMinStocks] = useState<UnitMinStock[]>([]);
  const [allEntries, setAllEntries] = useState<StockEntry[]>([]);
  const [allUnitMinStocks, setAllUnitMinStocks] = useState<UnitMinStock[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [ordersHistory, setOrdersHistory] = useState<ConsolidatedOrder[]>([]);
  const [invites, setInvites] = useState<UnitInvite[]>([]);
  const [availableUnits, setAvailableUnits] = useState<UnitDirectoryItem[]>([]);
  const [availableUnitsLoading, setAvailableUnitsLoading] = useState(true);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [orderCycle, setOrderCycle] = useState<OrderCycle | null>(null);

  const loadSession = useCallback(async (user: FirebaseUser) => {
    try {
      const resolved = await resolveUserSession(user);
      setProfile(resolved.profile);
      setIsManager(resolved.isManager);
      setAuthError(null);
      setSyncError(null);

      if (resolved.isManager) {
        try {
          await ensureChurrascadaBootstrap(resolved.profile.uid);
        } catch (bootstrapErr) {
          setSyncError(
            extractFriendlyErrorMessage(
              bootstrapErr,
              'Erro ao sincronizar configurações padrão das unidades.',
            ),
          );
        }
      }
    } catch (err) {
      setAuthError(
        extractFriendlyErrorMessage(err, 'Erro ao validar sessão e permissões de acesso.'),
      );
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (user) {
        await loadSession(user);
      } else {
        setProfile(null);
        setIsManager(false);
        setSyncError(null);
        setSuppliers([]);
        setProducts([]);
        setUnits([]);
        setOperatorUnit(null);
        setOperatorEntries([]);
        setOperatorMinStocks([]);
        setAllEntries([]);
        setAllUnitMinStocks([]);
        setActivityLogs([]);
        setOrdersHistory([]);
        setInvites([]);
        setAllUsers([]);
        setOrderCycle(null);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadSession]);

  // Diretório público (sem PII) de unidades disponíveis para o Primeiro Acesso
  useEffect(() => {
    if (!authReady || firebaseUser) return;
    setAvailableUnitsLoading(true);
    const unsub = subscribeAvailableUnitsDirectory(
      (list) => {
        setAvailableUnits(list);
        setAvailableUnitsLoading(false);
      },
      () => {
        setAvailableUnits([]);
        setAvailableUnitsLoading(false);
      },
    );
    return unsub;
  }, [authReady, firebaseUser]);

  // Listeners para Gerente
  useEffect(() => {
    if (!authReady || !firebaseUser || !isManager) return;

    const handleListenerError = (msg: string) => {
      setSyncError(msg);
    };

    const unsubs = [
      subscribeSuppliers(true, setSuppliers, handleListenerError),
      subscribeProducts(true, setProducts, handleListenerError),
      subscribeAllUnits(setUnits, handleListenerError),
      subscribeAllUnitEntries(setAllEntries, handleListenerError),
      subscribeAllUnitMinStocks(setAllUnitMinStocks, handleListenerError),
      subscribeActivityLogs(setActivityLogs, handleListenerError),
      subscribeConsolidatedOrders(setOrdersHistory, handleListenerError),
      subscribeUnitInvites(setInvites, handleListenerError),
      subscribeAllUsers(setAllUsers, handleListenerError),
      subscribeOrderCycle(setOrderCycle, handleListenerError),
    ];

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser, isManager]);

  useEffect(() => {
    if (!isManager || units.length === 0) return;
    if (!selectedUnitId || !units.some((u) => u.id === selectedUnitId)) {
      const firstActive = units.find((u) => u.active) ?? units[0];
      if (firstActive) {
        setSelectedUnitId(firstActive.id);
      }
    }
  }, [isManager, units, selectedUnitId]);

  // Listeners para Operador de Unidade
  useEffect(() => {
    if (!authReady || !firebaseUser || isManager) return;
    if (profile?.role !== 'operator' || !profile.assignedUnitId) return;

    const unitId = profile.assignedUnitId;
    const handleListenerError = (msg: string) => {
      setSyncError(msg);
    };

    const unsubs = [
      subscribeSuppliers(false, setSuppliers, handleListenerError),
      subscribeProducts(false, setProducts, handleListenerError),
      subscribeSingleUnit(unitId, setOperatorUnit, handleListenerError),
      subscribeUnitEntries(unitId, setOperatorEntries, handleListenerError),
      subscribeUnitMinStocks(unitId, setOperatorMinStocks, handleListenerError),
      subscribeOrderCycle(setOrderCycle, handleListenerError),
    ];

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser, isManager, profile?.role, profile?.assignedUnitId]);

  const handleEmailLogin = async (email: string, password: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await loginWithEmailPassword(email, password);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Não foi possível entrar com e-mail e senha. Tente novamente.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleFirstAccess = async (params: {
    unitId: string;
    unitName: string;
    displayName: string;
    email: string;
    password: string;
  }) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await claimUnitFirstAccess(params);
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Não foi possível concluir o primeiro acesso da unidade.',
      );
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSendPasswordReset = async (email: string) => {
    await sendUserPasswordReset(email);
  };

  const handleGoogleLogin = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const friendly = formatGoogleLoginError(err);
      if (friendly) {
        setAuthError(friendly);
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRecheckAccess = async () => {
    if (!firebaseUser) return;
    setIsRechecking(true);
    await loadSession(firebaseUser);
    setIsRechecking(false);
  };

  const handleSignOut = async () => {
    setAuthError(null);
    await signOut(auth);
  };

  const selectedManagerUnit = useMemo(
    () => units.find((u) => u.id === selectedUnitId) ?? null,
    [units, selectedUnitId],
  );

  const selectedManagerUnitEntries = useMemo(
    () => allEntries.filter((e) => e.unitId === selectedUnitId),
    [allEntries, selectedUnitId],
  );

  const selectedManagerUnitMinStocks = useMemo(
    () => allUnitMinStocks.filter((m) => m.unitId === selectedUnitId),
    [allUnitMinStocks, selectedUnitId],
  );

  if (!authReady) {
    return <AuthGate mode="loading" />;
  }

  if (!firebaseUser || !profile) {
    return (
      <AuthGate
        mode="login"
        availableUnits={availableUnits}
        availableUnitsLoading={availableUnitsLoading}
        authError={authError}
        isSigningIn={isSigningIn}
        onEmailLogin={handleEmailLogin}
        onFirstAccess={handleFirstAccess}
        onSendPasswordReset={handleSendPasswordReset}
        onGoogleLogin={handleGoogleLogin}
      />
    );
  }

  if (!isManager && profile.role !== 'operator') {
    return (
      <AuthGate
        mode="pending"
        profile={profile}
        authError={authError}
        isRechecking={isRechecking}
        onRecheckAccess={handleRecheckAccess}
        onSignOut={handleSignOut}
      />
    );
  }

  const actor = {
    uid: profile.uid,
    displayName: profile.displayName,
  };

  if (!isManager) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-4 no-print">
          <div className="font-display font-bold text-base sm:text-lg text-slate-900 whitespace-nowrap shrink-0">
            Churrascada Estoque
          </div>

          <div className="flex items-center gap-4 min-w-0">
            <span className="hidden sm:inline text-xs text-slate-600 truncate">
              {profile.displayName} · {profile.assignedUnitName}
            </span>
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sair
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
          {syncError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{syncError}</span>
              </div>
              <button
                type="button"
                onClick={handleRecheckAccess}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-white border border-red-200 rounded-lg hover:bg-red-100 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tentar novamente
              </button>
            </div>
          )}

          <UnitSpreadsheetView
            unit={operatorUnit}
            isManager={false}
            products={products}
            suppliers={suppliers}
            entries={operatorEntries}
            unitMinStocks={operatorMinStocks}
            orderCycle={orderCycle}
            actor={actor}
          />
        </main>
      </div>
    );
  }

  const navItems: Array<{
    key: ManagerTab;
    label: string;
    icon: typeof LayoutDashboard;
  }> = [
    { key: 'overview', label: 'Todas as Unidades', icon: LayoutDashboard },
    { key: 'order', label: 'Pedido Único', icon: ShoppingCart },
    { key: 'sheet', label: 'Planilha por Loja', icon: ClipboardCheck },
    { key: 'setup', label: 'Unidades e Itens', icon: Building2 },
  ];

  const handleOpenUnitSheet = (unitId: string) => {
    setSelectedUnitId(unitId);
    setManagerTab('sheet');
    setMobileMenuOpen(false);
  };

  const tabTitles: Record<ManagerTab, string> = {
    overview: 'Painel Geral / Todas as Unidades',
    order: 'Fornecedor / Pedido Único Consolidado',
    sheet: 'Unidades / Planilha de Contagem',
    setup: 'Configurações / Unidades, Fornecedores e Itens',
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 bg-white border-r border-slate-200 no-print">
        <div className="px-6 py-5 border-b border-slate-200">
          <div className="font-display font-bold text-lg text-slate-900 tracking-tight whitespace-nowrap">
            Churrascada Estoque
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = managerTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setManagerTab(item.key)}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-900 truncate">
              {profile.displayName}
            </div>
            <div className="text-xs text-slate-500 truncate">{profile.email}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair da conta
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3.5 flex items-center justify-between gap-8 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Abrir menu"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <span className="text-xs sm:text-sm font-medium text-slate-600 truncate">
              {tabTitles[managerTab]}
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {managerTab !== 'order' && (
              <button
                type="button"
                onClick={() => setManagerTab('order')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Pedido Único
              </button>
            )}
          </div>
        </header>

        {mobileMenuOpen && (
          <div className="lg:hidden bg-white border-b border-slate-200 p-4 space-y-2 no-print">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = managerTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setManagerTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg ${
                    active ? 'bg-blue-50 text-blue-700 font-semibold' : 'text-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
            <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
              <span className="text-xs text-slate-600 truncate">{profile.email}</span>
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 rounded-md"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-6 space-y-4">
          {syncError && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{syncError}</span>
              </div>
              <button
                type="button"
                onClick={handleRecheckAccess}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-800 bg-white border border-red-200 rounded-lg hover:bg-red-100 shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Tentar novamente
              </button>
            </div>
          )}

          {managerTab === 'overview' && (
            <ManagerOverviewView
              units={units}
              products={products}
              allEntries={allEntries}
              unitMinStocks={allUnitMinStocks}
              activityLogs={activityLogs}
              orderCycle={orderCycle}
              actorUid={profile.uid}
              onOpenUnitSheet={handleOpenUnitSheet}
              onGoToOrder={() => setManagerTab('order')}
              onGoToSetup={() => setManagerTab('setup')}
            />
          )}

          {managerTab === 'order' && (
            <ConsolidatedOrderView
              units={units}
              products={products}
              suppliers={suppliers}
              allEntries={allEntries}
              unitMinStocks={allUnitMinStocks}
              ordersHistory={ordersHistory}
              orderCycle={orderCycle}
              actor={actor}
            />
          )}

          {managerTab === 'sheet' && (
            <UnitSpreadsheetView
              unit={selectedManagerUnit}
              allUnits={units}
              isManager={true}
              products={products}
              suppliers={suppliers}
              entries={selectedManagerUnitEntries}
              unitMinStocks={selectedManagerUnitMinStocks}
              orderCycle={orderCycle}
              actor={actor}
              onSelectUnit={setSelectedUnitId}
              onNavigateToSetup={() => setManagerTab('setup')}
              onGoToOrder={() => setManagerTab('order')}
            />
          )}

          {managerTab === 'setup' && (
            <CatalogAndUnitsView
              units={units}
              products={products}
              suppliers={suppliers}
              invites={invites}
              unitMinStocks={allUnitMinStocks}
              allUsers={allUsers}
              currentUid={profile.uid}
            />
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
