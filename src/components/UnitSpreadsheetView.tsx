import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  Eraser,
  PackagePlus,
  RotateCcw,
  Save,
  Search,
  ShoppingCart,
} from 'lucide-react';
import { extractFriendlyErrorMessage } from '../lib/firebase';
import {
  buildUnitMinStockMap,
  computeStockStatus,
  formatBrNumber,
  formatDateTimeBr,
  formatRelativeTimeBr,
  getEffectiveMinStock,
  isUnitUpdatedInCycle,
} from '../lib/stockMath';
import {
  resetUnitMinStock,
  saveUnitCountsBatch,
  saveUnitMinStock,
  seedPowerpackProducts,
} from '../services/inventoryService';
import type {
  OrderCycle,
  Product,
  StockEntry,
  StockStatus,
  Supplier,
  Unit,
  UnitMinStock,
} from '../types/inventory';

interface UnitSpreadsheetViewProps {
  unit: Unit | null;
  allUnits?: Unit[];
  isManager: boolean;
  products: Product[];
  suppliers?: Supplier[];
  entries: StockEntry[];
  unitMinStocks: UnitMinStock[];
  orderCycle?: OrderCycle | null;
  actor: { uid: string; displayName: string };
  onSelectUnit?: (unitId: string) => void;
  onNavigateToSetup?: () => void;
  onGoToOrder?: () => void;
}

type StatusFilter = 'ALL' | StockStatus;

export function UnitSpreadsheetView({
  unit,
  allUnits = [],
  isManager,
  products,
  suppliers = [],
  entries,
  unitMinStocks,
  orderCycle = null,
  actor,
  onSelectUnit,
  onNavigateToSetup,
  onGoToOrder,
}: UnitSpreadsheetViewProps) {
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [supplierFilter, setSupplierFilter] = useState<string>('ALL');
  const [isSaving, setIsSaving] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  // Edição inline do estoque mínimo por unidade (somente gerente)
  const [editingMinProductId, setEditingMinProductId] = useState<string | null>(null);
  const [editingMinValue, setEditingMinValue] = useState<string>('');
  const [isSavingMin, setIsSavingMin] = useState(false);

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const prevUnitIdRef = useRef<string | null>(null);
  const dirtyProductIdsRef = useRef<Set<string>>(new Set());
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastActivityLogAtRef = useRef<number>(0);

  const activeProducts = useMemo(
    () => products.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [products],
  );

  const minStockMap = useMemo(
    () => buildUnitMinStockMap(unitMinStocks),
    [unitMinStocks],
  );

  const availableSuppliers = useMemo(() => {
    const names = new Map<string, string>();
    for (const s of suppliers) {
      if (s.active) names.set(s.id, s.name);
    }
    for (const p of activeProducts) {
      if (p.supplierId && !names.has(p.supplierId)) {
        names.set(p.supplierId, p.supplierName || p.supplierId);
      }
    }
    return Array.from(names.entries()).map(([id, name]) => ({ id, name }));
  }, [suppliers, activeProducts]);

  const entryByProduct = useMemo(() => {
    const map = new Map<string, StockEntry>();
    for (const entry of entries) {
      map.set(entry.productId, entry);
    }
    return map;
  }, [entries]);

  // Sincroniza rascunhos sem apagar o que o operador está digitando no momento
  useEffect(() => {
    const currentUnitId = unit?.id ?? null;
    const switchedUnit = prevUnitIdRef.current !== currentUnitId;

    if (switchedUnit) {
      prevUnitIdRef.current = currentUnitId;
      dirtyProductIdsRef.current.clear();
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      setConfirmClear(false);
      setEditingMinProductId(null);
      setSaveFeedback(null);
      setErrorFeedback(null);

      const fresh: Record<string, string> = {};
      for (const p of activeProducts) {
        const e = entryByProduct.get(p.id);
        fresh[p.id] = e && e.hasCount ? String(e.currentCount) : '';
      }
      setDraftValues(fresh);
      return;
    }

    setDraftValues((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const p of activeProducts) {
        if (dirtyProductIdsRef.current.has(p.id)) {
          continue;
        }
        const e = entryByProduct.get(p.id);
        const serverText = e && e.hasCount ? String(e.currentCount) : '';
        if (next[p.id] !== serverText) {
          next[p.id] = serverText;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [unit?.id, activeProducts, entryByProduct]);

  useEffect(() => {
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
      }
    };
  }, []);

  const computedRows = useMemo(() => {
    const unitId = unit?.id ?? '';
    return activeProducts.map((product) => {
      const effectiveMinStock = unitId
        ? getEffectiveMinStock(unitId, product, minStockMap)
        : product.minStock;
      const hasCustomMin =
        Boolean(unitId) && minStockMap.has(`${unitId}__${product.id}`);

      const rawText = (draftValues[product.id] ?? '').trim();
      const parsed = rawText === '' ? null : Number(rawText.replace(/[^\d]/g, ''));
      const validNumber = parsed !== null && !Number.isNaN(parsed) ? parsed : null;
      const calc = computeStockStatus(effectiveMinStock, validNumber);
      const savedEntry = entryByProduct.get(product.id);
      const savedText = savedEntry && savedEntry.hasCount ? String(savedEntry.currentCount) : '';
      const minMismatchWithSaved =
        Boolean(savedEntry) && savedEntry?.minStock !== effectiveMinStock;
      const isDirty = rawText !== savedText || (Boolean(savedEntry) && minMismatchWithSaved);

      return {
        product,
        effectiveMinStock,
        hasCustomMin,
        rawText,
        parsedCount: validNumber,
        ...calc,
        isDirty,
      };
    });
  }, [unit?.id, activeProducts, minStockMap, draftValues, entryByProduct]);

  const updatedInCycle = useMemo(
    () => (unit ? isUnitUpdatedInCycle(unit, entries, orderCycle) : false),
    [unit, entries, orderCycle],
  );

  const metrics = useMemo(() => {
    const total = computedRows.length;
    const counted = computedRows.filter((r) => r.hasCount).length;
    const toOrder = computedRows.filter((r) => r.status === 'PEDIR').length;
    const totalQtyToOrder = computedRows.reduce((acc, r) => acc + r.qtyToOrder, 0);
    const dirtyCount = computedRows.filter((r) => r.isDirty).length;
    const itemsToOrderList = computedRows.filter((r) => r.qtyToOrder > 0);
    return { total, counted, toOrder, totalQtyToOrder, dirtyCount, itemsToOrderList };
  }, [computedRows]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return computedRows.filter((row) => {
      const matchesSearch =
        !q ||
        row.product.name.toLowerCase().includes(q) ||
        row.product.supplierName.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'ALL' || row.status === statusFilter;
      const matchesSupplier =
        supplierFilter === 'ALL' || row.product.supplierId === supplierFilter;
      return matchesSearch && matchesStatus && matchesSupplier;
    });
  }, [computedRows, searchTerm, statusFilter, supplierFilter]);

  const persistRows = useCallback(
    async (options: { isAutoSave: boolean }) => {
      if (!unit || activeProducts.length === 0) return;

      const dirtyRows = computedRows.filter((r) => r.isDirty);
      if (dirtyRows.length === 0 && options.isAutoSave) {
        return;
      }

      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      setIsSaving(true);
      setErrorFeedback(null);

      const now = Date.now();
      const shouldLogActivity =
        !options.isAutoSave || now - lastActivityLogAtRef.current >= 45_000;

      try {
        const result = await saveUnitCountsBatch({
          unit,
          rows: computedRows.map((r) => ({
            product: r.product,
            effectiveMinStock: r.effectiveMinStock,
            rawCount: r.parsedCount,
            changed: r.isDirty || !entryByProduct.has(r.product.id),
          })),
          actor,
          logActivity: shouldLogActivity,
        });

        for (const r of dirtyRows) {
          dirtyProductIdsRef.current.delete(r.product.id);
        }

        if (shouldLogActivity) {
          lastActivityLogAtRef.current = now;
        }

        const timeLabel = new Intl.DateTimeFormat('pt-BR', {
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date());

        setSaveFeedback(
          `${options.isAutoSave ? 'Salvo automaticamente' : 'Contagem salva'} às ${timeLabel} (${result.countedItems}/${result.totalItems} contados · ${result.itemsToOrder} a pedir).`,
        );
      } catch (err) {
        setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao salvar contagem.'));
      } finally {
        setIsSaving(false);
      }
    },
    [unit, activeProducts.length, computedRows, entryByProduct, actor],
  );

  // Salvamento automático com debounce de 1,2s após digitação
  const dirtySignature = useMemo(
    () =>
      computedRows
        .filter((r) => r.isDirty)
        .map((r) => `${r.product.id}:${r.rawText}`)
        .join('|'),
    [computedRows],
  );

  useEffect(() => {
    if (!unit || !dirtySignature) return;

    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
    }

    autoSaveTimerRef.current = setTimeout(() => {
      void persistRows({ isAutoSave: true });
    }, 1200);

    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [unit, dirtySignature, persistRows]);

  const handleInputChange = (productId: string, raw: string) => {
    const digitsOnly = raw.replace(/[^\d]/g, '').slice(0, 7);
    dirtyProductIdsRef.current.add(productId);
    setDraftValues((prev) => ({ ...prev, [productId]: digitsOnly }));
    setSaveFeedback(null);
    setErrorFeedback(null);
  };

  const handleKeyDown = (productId: string, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      const currentIdx = filteredRows.findIndex((r) => r.product.id === productId);
      const nextRow = filteredRows[currentIdx + 1];
      if (nextRow) {
        inputRefs.current[nextRow.product.id]?.focus();
        inputRefs.current[nextRow.product.id]?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const currentIdx = filteredRows.findIndex((r) => r.product.id === productId);
      const prevRow = filteredRows[currentIdx - 1];
      if (prevRow) {
        inputRefs.current[prevRow.product.id]?.focus();
        inputRefs.current[prevRow.product.id]?.select();
      }
    }
  };

  const handleDiscard = () => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    dirtyProductIdsRef.current.clear();
    const reset: Record<string, string> = {};
    for (const p of activeProducts) {
      const e = entryByProduct.get(p.id);
      reset[p.id] = e && e.hasCount ? String(e.currentCount) : '';
    }
    setDraftValues(reset);
    setConfirmClear(false);
    setSaveFeedback(null);
    setErrorFeedback(null);
  };

  const handleClearAllInputs = () => {
    const cleared: Record<string, string> = {};
    for (const p of activeProducts) {
      dirtyProductIdsRef.current.add(p.id);
      cleared[p.id] = '';
    }
    setDraftValues(cleared);
    setConfirmClear(false);
    setSaveFeedback(null);
  };

  const handleSaveNow = async () => {
    await persistRows({ isAutoSave: false });
  };

  const handleSeedProducts = async () => {
    setIsSeeding(true);
    setErrorFeedback(null);
    try {
      await seedPowerpackProducts(actor.uid);
      setSaveFeedback('Itens padrão e unidades carregados.');
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao carregar produtos.'));
    } finally {
      setIsSeeding(false);
    }
  };

  const handleStartEditMin = (productId: string, currentMin: number) => {
    setEditingMinProductId(productId);
    setEditingMinValue(String(currentMin));
  };

  const handleSaveMinOverride = async (productId: string) => {
    if (!unit) return;
    const parsed = Math.max(0, Math.min(100000, Math.floor(Number(editingMinValue) || 0)));
    setIsSavingMin(true);
    setErrorFeedback(null);
    try {
      await saveUnitMinStock({
        unitId: unit.id,
        productId,
        minStock: parsed,
        actorUid: actor.uid,
      });
      setEditingMinProductId(null);
      setSaveFeedback(`Estoque mínimo da loja ${unit.code} atualizado para ${formatBrNumber(parsed)}.`);
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao salvar estoque mínimo da unidade.'));
    } finally {
      setIsSavingMin(false);
    }
  };

  const handleResetMinOverride = async (productId: string) => {
    if (!unit) return;
    setIsSavingMin(true);
    setErrorFeedback(null);
    try {
      await resetUnitMinStock(unit.id, productId);
      setEditingMinProductId(null);
      setSaveFeedback('Estoque mínimo restaurado para o padrão do catálogo.');
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao restaurar estoque mínimo.'));
    } finally {
      setIsSavingMin(false);
    }
  };

  if (!unit) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">Nenhuma unidade cadastrada ainda</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Cadastre as unidades ou restaure as 7 lojas padrão para começar a lançar as contagens de estoque.
        </p>
        {isManager && onNavigateToSetup && (
          <button
            type="button"
            onClick={onNavigateToSetup}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
          >
            <PackagePlus className="w-4 h-4" />
            Cadastrar Unidades e Produtos
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{unit.code}</span>
              <span aria-hidden="true">·</span>
              <span className={updatedInCycle ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                {orderCycle
                  ? `Ciclo #${orderCycle.cycleNumber}: ${updatedInCycle ? 'Atualizada' : 'Aguardando confirmação'}`
                  : updatedInCycle
                    ? 'Atualizada para pedido'
                    : 'Aguardando contagem'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {unit.lastCountByName
                  ? `Última atualização por ${unit.lastCountByName} (${formatRelativeTimeBr(unit.lastCountAt)})`
                  : 'Aguardando primeira contagem'}
              </span>
              {unit.lastCountByName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{formatDateTimeBr(unit.lastCountAt)}</span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              CONTAGEM DE ESTOQUE — {unit.name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Preencha a coluna amarela (Contagem Atual). O cálculo de pedido é imediato e o salvamento acontece automaticamente para atualizar o Pedido Único.
            </p>
            {orderCycle && !updatedInCycle && metrics.counted > 0 && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Novo ciclo aberto (#{orderCycle.cycleNumber}). As contagens anteriores foram mantidas como referência — altere os itens necessários ou clique em Confirmar Contagem no Ciclo para incluir esta loja no próximo pedido.
              </p>
            )}
          </div>

          {isManager && allUnits.length > 0 && onSelectUnit && (
            <div className="flex items-center gap-2 shrink-0">
              <label htmlFor="unit-switcher" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                Unidade:
              </label>
              <select
                id="unit-switcher"
                value={unit.id}
                onChange={(e) => onSelectUnit(e.target.value)}
                className="px-3 py-2 text-sm font-medium text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {allUnits.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name} ({u.code})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/70">
          <div className="px-5 py-3.5 flex items-center justify-between sm:block">
            <div className="text-xs font-medium text-slate-500">TOTAL DE ITENS</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-0.5">
              {formatBrNumber(metrics.total)}
            </div>
          </div>
          <div className="px-5 py-3.5 flex items-center justify-between sm:block">
            <div className="text-xs font-medium text-slate-500">ITENS CONTADOS</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-blue-700 mt-0.5">
              {formatBrNumber(metrics.counted)}
            </div>
          </div>
          <div className="px-5 py-3.5 flex items-center justify-between sm:block">
            <div className="text-xs font-medium text-slate-500">ITENS A PEDIR</div>
            <div className="flex items-baseline gap-2 mt-0.5">
              <span
                className={`text-2xl font-bold font-mono tabular-nums ${
                  metrics.toOrder > 0 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {formatBrNumber(metrics.toOrder)}
              </span>
              {metrics.totalQtyToOrder > 0 && (
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  ({formatBrNumber(metrics.totalQtyToOrder)} unid.)
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {activeProducts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-8 text-center space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Nenhum produto ativo no catálogo</h2>
          <p className="text-sm text-slate-600 max-w-lg mx-auto">
            Carregue os itens da planilha Powerpack e Setor de Compras ou importe novos itens em Unidades e Itens.
          </p>
          {isManager && (
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleSeedProducts}
                disabled={isSeeding}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors"
              >
                <PackagePlus className="w-4 h-4" />
                {isSeeding ? 'Carregando...' : 'Importar itens padrão e 7 unidades'}
              </button>
              {onNavigateToSetup && (
                <button
                  type="button"
                  onClick={onNavigateToSetup}
                  className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
                >
                  Gerenciar Catálogo
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:w-60">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Filtrar produto ou fornecedor..."
                  className="w-full pl-9 pr-3 py-2 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {availableSuppliers.length > 1 && (
                <select
                  aria-label="Filtrar por fornecedor"
                  value={supplierFilter}
                  onChange={(e) => setSupplierFilter(e.target.value)}
                  className="px-3 py-2 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="ALL">Todos os fornecedores</option>
                  {availableSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                {(
                  [
                    { key: 'ALL', label: 'Todos' },
                    { key: 'PEDIR', label: 'Pedir' },
                    { key: 'SEM CONTAGEM', label: 'Sem contagem' },
                    { key: 'OK', label: 'OK' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      statusFilter === tab.key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Eraser className="w-3.5 h-3.5" />
                  Zerar campos
                </button>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleClearAllInputs}
                    className="px-3 py-2 text-xs font-semibold text-white bg-red-600 rounded-lg hover:bg-red-700 whitespace-nowrap shrink-0"
                  >
                    Confirmar limpeza
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap shrink-0"
                  >
                    Cancelar
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-semibold text-slate-700">
                  <th className="py-3 px-4">Produto</th>
                  <th className="py-3 px-3 w-20 text-center">UND</th>
                  <th className="py-3 px-4 w-40 text-right">Estoque Mínimo</th>
                  <th className="py-3 px-4 w-44 text-right bg-amber-100/70 border-x border-amber-200/80">
                    Contagem Atual
                  </th>
                  <th className="py-3 px-4 w-36">Status</th>
                  <th className="py-3 px-4 w-32 text-right">Qtd a Pedir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                      Nenhum produto encontrado para o filtro selecionado.
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row) => {
                    const statusColor =
                      row.status === 'OK'
                        ? 'text-emerald-700'
                        : row.status === 'PEDIR'
                          ? 'text-red-600'
                          : 'text-amber-700';

                    const isEditingMin = editingMinProductId === row.product.id;

                    return (
                      <tr
                        key={row.product.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span>{row.product.name}</span>
                            {row.isDirty && (
                              <span className="text-xs text-blue-600 font-normal">
                                (salvando...)
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500 font-normal">
                            {row.product.supplierName || 'Powerpack'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center text-xs font-mono text-slate-600">
                          {row.product.unitMeasure}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                          {isManager && isEditingMin ? (
                            <div className="inline-flex items-center justify-end gap-1">
                              <input
                                type="number"
                                min={0}
                                max={100000}
                                value={editingMinValue}
                                onChange={(e) => setEditingMinValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    void handleSaveMinOverride(row.product.id);
                                  } else if (e.key === 'Escape') {
                                    setEditingMinProductId(null);
                                  }
                                }}
                                aria-label={`Estoque mínimo de ${row.product.name} para ${unit.name}`}
                                className="w-20 px-2 py-1 text-right text-xs font-mono text-slate-900 bg-white border border-blue-400 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                              />
                              <button
                                type="button"
                                disabled={isSavingMin}
                                onClick={() => void handleSaveMinOverride(row.product.id)}
                                className="px-2 py-1 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 disabled:opacity-60"
                              >
                                OK
                              </button>
                              {row.hasCustomMin && (
                                <button
                                  type="button"
                                  title="Restaurar padrão do catálogo"
                                  disabled={isSavingMin}
                                  onClick={() => void handleResetMinOverride(row.product.id)}
                                  className="p-1 text-slate-500 hover:text-slate-900"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          ) : (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span>{formatBrNumber(row.effectiveMinStock)}</span>
                              {row.hasCustomMin && (
                                <span
                                  className="text-[11px] font-sans text-blue-700 font-medium"
                                  title="Mínimo específico desta unidade"
                                >
                                  loja
                                </span>
                              )}
                              {isManager && (
                                <button
                                  type="button"
                                  aria-label={`Editar mínimo de ${row.product.name} nesta unidade`}
                                  onClick={() =>
                                    handleStartEditMin(row.product.id, row.effectiveMinStock)
                                  }
                                  className="p-1 text-slate-400 hover:text-blue-700 transition-colors"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="p-1.5 bg-[#FEF9C3]/85 border-x border-amber-200/80">
                          <input
                            ref={(el) => {
                              inputRefs.current[row.product.id] = el;
                            }}
                            type="text"
                            inputMode="numeric"
                            aria-label={`Contagem atual de ${row.product.name}`}
                            value={row.rawText}
                            placeholder="—"
                            onChange={(e) => handleInputChange(row.product.id, e.target.value)}
                            onKeyDown={(e) => handleKeyDown(row.product.id, e)}
                            className="w-full px-3 py-1.5 text-right font-mono tabular-nums text-sm font-semibold text-slate-900 bg-transparent border border-transparent rounded-md placeholder:text-slate-400 focus:bg-white focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                          />
                        </td>
                        <td className={`py-2.5 px-4 text-xs font-bold tracking-wide ${statusColor}`}>
                          {row.status}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums ${
                            row.qtyToOrder > 0
                              ? 'font-bold text-red-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatBrNumber(row.qtyToOrder)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs sm:text-sm">
              {errorFeedback ? (
                <span className="text-red-600 font-medium">{errorFeedback}</span>
              ) : isSaving ? (
                <span className="text-blue-700 font-medium">
                  Salvando alterações automaticamente...
                </span>
              ) : metrics.dirtyCount > 0 ? (
                <span className="text-blue-700 font-medium">
                  {metrics.dirtyCount} {metrics.dirtyCount === 1 ? 'item alterado' : 'itens alterados'} — salvando automaticamente em instantes...
                </span>
              ) : saveFeedback ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium">
                  <Check className="w-4 h-4" />
                  {saveFeedback}
                </span>
              ) : (
                <span className="text-slate-500">
                  Salvamento automático ativo. Use Enter ou as setas para navegar entre as linhas.
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              {metrics.dirtyCount > 0 && (
                <button
                  type="button"
                  onClick={handleDiscard}
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Descartar
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveNow}
                disabled={isSaving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                {isSaving
                  ? 'Salvando...'
                  : orderCycle && !updatedInCycle
                    ? 'Confirmar Contagem no Ciclo'
                    : 'Salvar Agora'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Resumo imediato do pedido gerado por esta unidade */}
      {metrics.itemsToOrderList.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Pedido calculado automaticamente para {unit.name}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-semibold text-red-600">
                {metrics.toOrder} {metrics.toOrder === 1 ? 'item' : 'itens'} ({formatBrNumber(metrics.totalQtyToOrder)} unid.)
              </span>
            </div>
            <div className="text-xs sm:text-sm text-slate-800 flex flex-wrap gap-x-3 gap-y-1">
              {metrics.itemsToOrderList.map((item, idx) => (
                <span key={item.product.id} className="inline-flex items-center gap-1">
                  {idx > 0 && <span aria-hidden="true" className="text-slate-300">·</span>}
                  <span className="font-medium">{item.product.name}:</span>
                  <span className="font-mono tabular-nums font-bold text-red-600">
                    {formatBrNumber(item.qtyToOrder)} {item.product.unitMeasure}
                  </span>
                </span>
              ))}
            </div>
          </div>

          {isManager && onGoToOrder && (
            <button
              type="button"
              onClick={onGoToOrder}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingCart className="w-4 h-4" />
              Abrir Pedido Único Pronto
            </button>
          )}
        </div>
      )}
    </div>
  );
}
