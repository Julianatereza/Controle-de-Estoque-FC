import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import type { UnitDirectoryItem, UserProfile } from '../types/inventory';

interface AuthGateProps {
  mode: 'login' | 'loading' | 'pending';
  profile?: UserProfile | null;
  availableUnits?: UnitDirectoryItem[];
  availableUnitsLoading?: boolean;
  authError?: string | null;
  isSigningIn?: boolean;
  isRechecking?: boolean;
  onEmailLogin?: (email: string, password: string) => Promise<void>;
  onFirstAccess?: (params: {
    unitId: string;
    unitName: string;
    displayName: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onSendPasswordReset?: (email: string) => Promise<void>;
  onGoogleLogin?: () => void;
  onRecheckAccess?: () => void;
  onSignOut?: () => void;
}

export function AuthGate({
  mode,
  profile,
  availableUnits = [],
  availableUnitsLoading = false,
  authError,
  isSigningIn = false,
  isRechecking = false,
  onEmailLogin,
  onFirstAccess,
  onSendPasswordReset,
  onGoogleLogin,
  onRecheckAccess,
  onSignOut,
}: AuthGateProps) {
  const [authTab, setAuthTab] = useState<'login' | 'first_access'>('login');

  // Login tab state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [isSendingReset, setIsSendingReset] = useState(false);

  // First access tab state
  const [selectedUnitId, setSelectedUnitId] = useState('');
  const [firstName, setFirstName] = useState('');
  const [firstEmail, setFirstEmail] = useState('');
  const [firstPassword, setFirstPassword] = useState('');
  const [firstPasswordConfirm, setFirstPasswordConfirm] = useState('');
  const [showFirstPassword, setShowFirstPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (availableUnits.length === 0) {
      setSelectedUnitId('');
      return;
    }
    if (!selectedUnitId || !availableUnits.some((u) => u.unitId === selectedUnitId)) {
      setSelectedUnitId(availableUnits[0].unitId);
    }
  }, [availableUnits, selectedUnitId]);

  if (mode === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-xl p-8 space-y-4">
          <div className="h-5 w-44 bg-slate-200 rounded animate-pulse" />
          <div className="h-4 w-64 bg-slate-100 rounded animate-pulse" />
          <div className="pt-2 space-y-2">
            <div className="h-10 w-full bg-slate-100 rounded animate-pulse" />
            <div className="h-10 w-full bg-slate-100 rounded animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'pending' && profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-8 space-y-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-amber-700">Acesso sem unidade vinculada</p>
              <h1 className="text-xl font-bold text-slate-900">
                Esta conta não está vinculada a nenhuma loja no momento
              </h1>
            </div>
            <Clock className="w-6 h-6 text-amber-600 shrink-0" />
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-1">
            <div className="text-xs text-slate-500">Conta conectada</div>
            <div className="text-sm font-semibold text-slate-900">{profile.displayName}</div>
            <div className="text-sm font-mono text-slate-700">{profile.email}</div>
          </div>

          <div className="space-y-2 text-sm text-slate-600 leading-relaxed">
            <p>
              Se o responsável desta unidade foi desvinculado ou alterado pela gerência, saia desta
              sessão para vincular uma loja disponível na aba{' '}
              <strong className="font-semibold text-slate-800">Primeiro Acesso</strong>.
            </p>
            <p>
              Caso seu vínculo já tenha sido atualizado, clique em verificar novamente.
            </p>
          </div>

          {authError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700">
              {authError}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onRecheckAccess}
              disabled={isRechecking}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${isRechecking ? 'animate-spin' : ''}`} />
              {isRechecking ? 'Verificando...' : 'Verificar vínculo novamente'}
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-4 h-4" />
              Sair / Trocar conta
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayedError = localError || authError;

  const handleTabChange = (nextTab: 'login' | 'first_access') => {
    setAuthTab(nextTab);
    setLocalError(null);
    setResetNotice(null);
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetNotice(null);
    if (!onEmailLogin) return;
    await onEmailLogin(loginEmail, loginPassword);
  };

  const handleResetPassword = async () => {
    if (!onSendPasswordReset) return;
    setLocalError(null);
    setResetNotice(null);
    if (!loginEmail.trim() || !loginEmail.includes('@')) {
      setLocalError('Digite seu e-mail no campo acima para receber o link de redefinição.');
      return;
    }
    setIsSendingReset(true);
    try {
      await onSendPasswordReset(loginEmail);
      setResetNotice(
        `Enviamos um e-mail de redefinição de senha para ${loginEmail.trim().toLowerCase()}.`,
      );
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Não foi possível enviar o e-mail de redefinição.',
      );
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleFirstAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    setResetNotice(null);
    if (!onFirstAccess) return;

    const unit = availableUnits.find((u) => u.unitId === selectedUnitId);
    if (!unit) {
      setLocalError('Selecione uma unidade disponível para continuar.');
      return;
    }
    if (!firstEmail.trim() || !firstEmail.includes('@')) {
      setLocalError('Informe um e-mail válido.');
      return;
    }
    if (firstPassword.length < 6) {
      setLocalError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (firstPassword !== firstPasswordConfirm) {
      setLocalError('As senhas digitadas não conferem.');
      return;
    }

    await onFirstAccess({
      unitId: unit.unitId,
      unitName: unit.name,
      displayName: firstName.trim(),
      email: firstEmail.trim(),
      password: firstPassword,
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-between space-y-6">
          <div className="space-y-5">
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-blue-700">Churrascada · Controle de Estoque</p>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight [text-wrap:balance]">
                Acesso às planilhas das lojas e Pedido Único
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Cada unidade acessa exclusivamente a sua planilha com e-mail e senha. Se é o seu primeiro acesso, selecione sua loja na aba ao lado.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => handleTabChange('login')}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                  authTab === 'login'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Entrar
              </button>
              <button
                type="button"
                onClick={() => handleTabChange('first_access')}
                className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs sm:text-sm font-semibold rounded-md transition-colors whitespace-nowrap ${
                  authTab === 'first_access'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                Primeiro Acesso
              </button>
            </div>

            {displayedError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-700 leading-relaxed">
                {displayedError}
              </div>
            )}

            {resetNotice && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800 leading-relaxed">
                {resetNotice}
              </div>
            )}

            {authTab === 'login' ? (
              <div className="space-y-4">
                <form onSubmit={handleLoginSubmit} className="space-y-3.5">
                  <div className="space-y-1">
                    <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
                      E-mail
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="unidade@churrascada.com"
                      className="w-full px-3 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700">
                        Senha
                      </label>
                      <button
                        type="button"
                        onClick={handleResetPassword}
                        disabled={isSendingReset || isSigningIn}
                        className="text-xs font-medium text-blue-700 hover:underline disabled:opacity-50"
                      >
                        {isSendingReset ? 'Enviando...' : 'Esqueci minha senha'}
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showLoginPassword ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="Digite sua senha"
                        className="w-full pl-3 pr-10 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        aria-label={showLoginPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        onClick={() => setShowLoginPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-700"
                      >
                        {showLoginPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={isSigningIn}
                    className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                  >
                    <KeyRound className="w-4 h-4" />
                    {isSigningIn ? 'Entrando...' : 'Entrar com E-mail e Senha'}
                  </button>
                </form>

                {onGoogleLogin && (
                  <>
                    <div className="relative flex items-center py-1">
                      <div className="flex-grow border-t border-slate-200" />
                      <span className="shrink mx-3 text-xs text-slate-400">ou</span>
                      <div className="flex-grow border-t border-slate-200" />
                    </div>

                    <button
                      type="button"
                      onClick={onGoogleLogin}
                      disabled={isSigningIn}
                      className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs sm:text-sm font-semibold text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap"
                    >
                      <ShieldCheck className="w-4 h-4 text-slate-600" />
                      Entrar com Google
                    </button>
                  </>
                )}
              </div>
            ) : (
              <form onSubmit={handleFirstAccessSubmit} className="space-y-3.5">
                <div className="space-y-1">
                  <label htmlFor="first-unit" className="block text-xs font-semibold text-slate-700">
                    Escolha sua Unidade
                  </label>
                  {availableUnitsLoading ? (
                    <div className="h-10 w-full bg-slate-100 rounded-lg animate-pulse" />
                  ) : availableUnits.length === 0 ? (
                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-800 leading-relaxed">
                      Nenhuma unidade disponível para primeiro acesso no momento. Todas as lojas já possuem responsável cadastrado ou aguarde a liberação pela gerência.
                    </div>
                  ) : (
                    <select
                      id="first-unit"
                      required
                      value={selectedUnitId}
                      onChange={(e) => setSelectedUnitId(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    >
                      {availableUnits.map((unit) => (
                        <option key={unit.unitId} value={unit.unitId}>
                          {unit.name} ({unit.code})
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div className="space-y-1">
                  <label htmlFor="first-name" className="block text-xs font-semibold text-slate-700">
                    Nome do responsável (opcional)
                  </label>
                  <input
                    id="first-name"
                    type="text"
                    maxLength={100}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Ex.: Carlos · Estoque Morumbi"
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="first-email" className="block text-xs font-semibold text-slate-700">
                    E-mail oficial da unidade
                  </label>
                  <input
                    id="first-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={firstEmail}
                    onChange={(e) => setFirstEmail(e.target.value)}
                    placeholder="estoque.loja@empresa.com"
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="first-password" className="block text-xs font-semibold text-slate-700">
                      Criar senha
                    </label>
                    <div className="relative">
                      <input
                        id="first-password"
                        type={showFirstPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="new-password"
                        value={firstPassword}
                        onChange={(e) => setFirstPassword(e.target.value)}
                        placeholder="Mín. 6 caracteres"
                        className="w-full pl-3 pr-9 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <button
                        type="button"
                        aria-label={showFirstPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        onClick={() => setShowFirstPassword((v) => !v)}
                        className="absolute inset-y-0 right-0 px-2.5 flex items-center text-slate-400 hover:text-slate-700"
                      >
                        {showFirstPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="first-password-confirm"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Confirmar senha
                    </label>
                    <input
                      id="first-password-confirm"
                      type={showFirstPassword ? 'text' : 'password'}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={firstPasswordConfirm}
                      onChange={(e) => setFirstPasswordConfirm(e.target.value)}
                      placeholder="Repita a senha"
                      className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSigningIn || availableUnits.length === 0}
                  className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <UserPlus className="w-4 h-4" />
                  {isSigningIn ? 'Vinculando unidade...' : 'Confirmar e Acessar Planilha'}
                </button>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Ao confirmar, este e-mail fica salvo como responsável oficial da unidade e acessará somente a planilha desta loja.
                </p>
              </form>
            )}
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span className="text-xs text-slate-600">
                Cada unidade visualiza e preenche apenas a própria planilha de contagem.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 mt-0.5 shrink-0" />
              <span className="text-xs text-slate-600">
                Salvamento automático com cálculo imediato e envio consolidado no Pedido Único.
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  CONTAGEM DE ESTOQUE — POWERPACK
                </h2>
                <p className="text-xs text-slate-500">
                  Pré-visualização do formato da planilha operacional
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">8 itens</span>
            </div>

            <div className="overflow-hidden border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                    <th className="py-2 px-3 font-semibold">Produto</th>
                    <th className="py-2 px-2 font-semibold text-right">Mín.</th>
                    <th className="py-2 px-2 font-semibold text-right bg-amber-100/80">Contagem</th>
                    <th className="py-2 px-2 font-semibold">Status</th>
                    <th className="py-2 px-3 font-semibold text-right">Pedir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">BB1 (PEQUENA - ACOMPANHAMENTOS)</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">100</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums bg-[#FEF9C3] font-medium text-slate-900">400</td>
                    <td className="py-2 px-2 font-semibold text-emerald-700">OK</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">0</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">BB2 (GRANDE - SALADAS)</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">100</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums bg-[#FEF9C3] font-medium text-slate-900">50</td>
                    <td className="py-2 px-2 font-semibold text-red-600">PEDIR</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-red-600">50</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">BB3 (PEQUENA - EXECUTIVO)</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">100</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums bg-[#FEF9C3] text-slate-400">—</td>
                    <td className="py-2 px-2 font-semibold text-amber-700">SEM CONTAGEM</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">0</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">BB4 (FURADA - FRITURAS E COMBOS)</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">100</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums bg-[#FEF9C3] font-medium text-slate-900">1.400</td>
                    <td className="py-2 px-2 font-semibold text-emerald-700">OK</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">0</td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-slate-900">CAIXA BURGER</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-600">50</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums bg-[#FEF9C3] font-medium text-slate-900">200</td>
                    <td className="py-2 px-2 font-semibold text-emerald-700">OK</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">0</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Pedido único consolidado</span>
            <span className="font-mono">WhatsApp · CSV · PDF</span>
          </div>
        </div>
      </div>
    </div>
  );
}
