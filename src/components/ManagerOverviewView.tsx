import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  PackagePlus,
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
import { seedPowerpackProducts } from '../services/inventoryService';
import type {
  ActivityLog,
  OrderCycle,
  Product,
  StockEntry,
  Unit,
  UnitMinStock,
} from '../types/inventory';

interface ManagerOverviewViewProps {
  units: Unit[];
  products: Product[];
  allEntries: StockEntry[];
  unitMinStocks: UnitMinStock[];
  activityLogs: ActivityLog[];
  orderCycle: OrderCycle | null;
  actorUid: string;
  onOpenUnitSheet: (unitId: string) => void;
  onGoToOrder: () => void;
  onGoToSetup: () => void;
}

export function ManagerOverviewView({
  units,
  products,
  allEntries,
  unitMinStocks,
  activityLogs,
  orderCycle,
  actorUid,
  onOpenUnitSheet,
  onGoToOrder,
  onGoToSetup,
}: ManagerOverviewViewProps) {
  const [subTab, setSubTab] = useState<'matrix' | 'timeline'>('matrix');
  const [searchTerm, setSearchTerm] = useState('');
  const [onlyNeedOrder, setOnlyNeedOrder] = useState(false);
  const [isSeeding, setIsSeeding] = useState(false);
  const [seedError, setSeedError] = useState<string | null>(null);

  const activeUnits = useMemo(() => units.filter((u) => u.active), [units]);
  const activeProducts = useMemo(
    () => products.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [products],
  );

  const minStockMap = useMemo(
    () => buildUnitMinStockMap(unitMinStocks),
    [unitMinStocks],
  );

  // Mapa rápido: `${unitId}__${productId}` -> StockEntry
  const entryMap = useMemo(() => {
    const map = new Map<string, StockEntry>();
    for (const e of allEntries) {
      map.set(`${e.unitId}__${e.productId}`, e);
    }
    return map;
  }, [allEntries]);

  const entriesByUnitId = useMemo(() => {
    const map = new Map<string, StockEntry[]>();
    for (const e of allEntries) {
      const list = map.get(e.unitId);
      if (list) {
        list.push(e);
      } else {
        map.set(e.unitId, [e]);
      }
    }
    return map;
  }, [allEntries]);

  const summary = useMemo(() => {
    let totalEntriesToOrder = 0;
    let totalPiecesToOrder = 0;
    let unitsUpdatedInCycle = 0;

    for (const u of activeUnits) {
      const uEntries = entriesByUnitId.get(u.id) ?? [];
      const isUpdated = isUnitUpdatedInCycle(u, uEntries, orderCycle);
      if (!isUpdated) continue;

      unitsUpdatedInCycle += 1;
      for (const p of activeProducts) {
        const entry = entryMap.get(`${u.id}__${p.id}`);
        const effectiveMin = getEffectiveMinStock(u.id, p, minStockMap);
        const calc = computeStockStatus(
          effectiveMin,
          entry?.hasCount ? entry.currentCount : null,
        );
        if (calc.qtyToOrder > 0) {
          totalEntriesToOrder += 1;
          totalPiecesToOrder += calc.qtyToOrder;
        }
      }
    }

    return {
      totalUnits: activeUnits.length,
      unitsWithCounts: unitsUpdatedInCycle,
      totalEntriesToOrder,
      totalPiecesToOrder,
    };
  }, [activeUnits, activeProducts, entriesByUnitId, entryMap, minStockMap, orderCycle]);

  const matrixRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeProducts
      .map((product) => {
        let totalToOrder = 0;
        const unitCells = activeUnits.map((unit) => {
          const entry = entryMap.get(`${unit.id}__${product.id}`);
          const effectiveMin = getEffectiveMinStock(unit.id, product, minStockMap);
          const hasCustomMin = minStockMap.has(`${unit.id}__${product.id}`);
          const calc = computeStockStatus(
            effectiveMin,
            entry?.hasCount ? entry.currentCount : null,
          );
          totalToOrder += calc.qtyToOrder;
          return {
            unitId: unit.id,
            entry,
            effectiveMin,
            hasCustomMin,
            status: calc.status,
            qtyToOrder: calc.qtyToOrder,
          };
        });
        return {
          product,
          unitCells,
          totalToOrder,
        };
      })
      .filter((row) => {
        const matchesSearch = !q || row.product.name.toLowerCase().includes(q);
        const matchesNeed = !onlyNeedOrder || row.totalToOrder > 0;
        return matchesSearch && matchesNeed;
      });
  }, [activeProducts, activeUnits, entryMap, minStockMap, searchTerm, onlyNeedOrder]);

  const handleSeedProducts = async () => {
    setIsSeeding(true);
    setSeedError(null);
    try {
      await seedPowerpackProducts(actorUid);
    } catch (err) {
      setSeedError(extractFriendlyErrorMessage(err, 'Erro ao importar itens padrão.'));
    } finally {
      setIsSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho Gerencial */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Painel Gerencial</span>
            <span aria-hidden="true">·</span>
            <span>{orderCycle ? `Ciclo #${orderCycle.cycleNumber}` : 'Ciclo Atual'}</span>
            <span aria-hidden="true">·</span>
            <span>{summary.unitsWithCounts} de {summary.totalUnits} unidades atualizadas neste ciclo</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Acompanhamento de Todas as Unidades
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Confira as contagens enviadas por cada unidade em tempo real e consolide tudo em um único pedido.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onGoToSetup}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            Gerenciar Unidades e Itens
          </button>
          <button
            type="button"
            onClick={onGoToOrder}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
          >
            <ShoppingCart className="w-4 h-4" />
            Gerar Pedido Único ({formatBrNumber(summary.totalPiecesToOrder)})
          </button>
        </div>
      </div>

      {/* Onboarding rápido se faltar catálogo ou unidades */}
      {(activeProducts.length === 0 || activeUnits.length === 0) && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-900">
              Configure o catálogo Powerpack e suas unidades
            </h2>
            <p className="text-sm text-slate-600">
              {activeProducts.length === 0
                ? 'Importe os 8 itens da planilha Powerpack com 1 clique e cadastre as lojas participantes.'
                : 'Cadastre suas unidades (ex.: Unidade Centro, Unidade Sul) para receber as contagens.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {activeProducts.length === 0 && (
              <button
                type="button"
                onClick={handleSeedProducts}
                disabled={isSeeding}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
              >
                <PackagePlus className="w-4 h-4" />
                {isSeeding ? 'Importando...' : 'Importar 8 itens Powerpack'}
              </button>
            )}
            <button
              type="button"
              onClick={onGoToSetup}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Abrir Cadastros
            </button>
          </div>
          {seedError && (
            <div className="text-xs font-medium text-red-600">{seedError}</div>
          )}
        </div>
      )}

      {/* Cards de Status por Unidade */}
      {activeUnits.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {activeUnits.map((unit) => {
            const totalItems = activeProducts.length;
            const unitEntries = entriesByUnitId.get(unit.id) ?? [];
            const isUpdated = isUnitUpdatedInCycle(unit, unitEntries, orderCycle);
            let counted = 0;
            let needOrderCount = 0;
            let totalQty = 0;
            for (const p of activeProducts) {
              const entry = entryMap.get(`${unit.id}__${p.id}`);
              const effectiveMin = getEffectiveMinStock(unit.id, p, minStockMap);
              const calc = computeStockStatus(
                effectiveMin,
                entry?.hasCount ? entry.currentCount : null,
              );
              if (calc.hasCount) counted += 1;
              if (calc.status === 'PEDIR') needOrderCount += 1;
              totalQty += calc.qtyToOrder;
            }
            const pct = totalItems > 0 ? Math.round((counted / totalItems) * 100) : 0;

            return (
              <div
                key={unit.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono">{unit.code}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            isUpdated ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'
                          }
                        >
                          {isUpdated ? 'Atualizada no ciclo' : 'Aguardando atualização'}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900">{unit.name}</h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenUnitSheet(unit.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
                    >
                      Planilha
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600">Progresso da contagem</span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {counted}/{totalItems} ({pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          pct === 100 ? 'bg-emerald-600' : 'bg-blue-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                  <span
                    className={`font-semibold ${
                      !isUpdated
                        ? 'text-amber-700'
                        : needOrderCount > 0
                          ? 'text-red-600'
                          : 'text-emerald-700'
                    }`}
                  >
                    {!isUpdated
                      ? 'Não entra no pedido até atualizar'
                      : needOrderCount > 0
                        ? `${needOrderCount} ${needOrderCount === 1 ? 'item' : 'itens'} a pedir (${formatBrNumber(totalQty)})`
                        : 'Estoque OK'}
                  </span>
                  <span className="text-slate-500 truncate">
                    {unit.lastCountByName
                      ? `${unit.lastCountByName} · ${formatRelativeTimeBr(unit.lastCountAt)}`
                      : 'Aguardando envio'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Visão Detalhada: Matriz Multiunidades vs Histórico de Atualizações */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setSubTab('matrix')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'matrix'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Matriz Comparativa por Unidade
            </button>
            <button
              type="button"
              onClick={() => setSubTab('timeline')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                subTab === 'timeline'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              Atualizações Recentes ({activityLogs.length})
            </button>
          </div>

          {subTab === 'matrix' && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:w-60">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar produto..."
                  className="w-full pl-9 pr-3 py-1.5 text-sm text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyNeedOrder}
                  onChange={(e) => setOnlyNeedOrder(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                Somente itens com pedido
              </label>
            </div>
          )}
        </div>

        {subTab === 'matrix' ? (
          activeUnits.length === 0 || activeProducts.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Cadastre ao menos uma unidade e produtos para visualizar a matriz comparativa.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    <th className="py-3 px-4 min-w-[240px]">Produto</th>
                    <th className="py-3 px-3 text-right w-24">Mínimo</th>
                    {activeUnits.map((unit) => (
                      <th key={unit.id} className="py-3 px-4 text-right min-w-[140px]">
                        <button
                          type="button"
                          onClick={() => onOpenUnitSheet(unit.id)}
                          className="hover:text-blue-700 hover:underline text-right"
                        >
                          {unit.name}
                        </button>
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right w-32 bg-blue-50/80 text-blue-900">
                      Total Pedir
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {matrixRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={activeUnits.length + 3}
                        className="py-8 px-4 text-center text-sm text-slate-500"
                      >
                        Nenhum item encontrado com os filtros atuais.
                      </td>
                    </tr>
                  ) : (
                    matrixRows.map((row) => (
                      <tr key={row.product.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-medium text-slate-900">
                          <div>{row.product.name}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {row.product.unitMeasure}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                          {formatBrNumber(row.product.minStock)}
                        </td>
                        {row.unitCells.map((cell) => {
                          const entry = cell.entry;
                          if (!entry || !entry.hasCount) {
                            return (
                              <td
                                key={cell.unitId}
                                className="py-2.5 px-4 text-right text-xs text-amber-700 font-medium"
                              >
                                <div>SEM CONTAGEM</div>
                                {cell.hasCustomMin && (
                                  <div className="text-[11px] font-mono text-blue-700">
                                    Mín: {formatBrNumber(cell.effectiveMin)}
                                  </div>
                                )}
                              </td>
                            );
                          }
                          return (
                            <td key={cell.unitId} className="py-2.5 px-4 text-right">
                              <div className="font-mono tabular-nums font-semibold text-slate-900">
                                {formatBrNumber(entry.currentCount)}
                              </div>
                              <div
                                className={`text-xs font-mono tabular-nums ${
                                  cell.status === 'PEDIR'
                                    ? 'text-red-600 font-semibold'
                                    : 'text-emerald-700'
                                }`}
                              >
                                {cell.status === 'PEDIR'
                                  ? `Pedir ${formatBrNumber(cell.qtyToOrder)}`
                                  : 'OK'}
                              </div>
                              {cell.hasCustomMin && (
                                <div className="text-[11px] font-mono text-blue-700">
                                  Mín: {formatBrNumber(cell.effectiveMin)}
                                </div>
                              )}
                            </td>
                          );
                        })}
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums bg-blue-50/40 ${
                            row.totalToOrder > 0
                              ? 'font-bold text-red-600'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatBrNumber(row.totalToOrder)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )
        ) : activityLogs.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <ClipboardList className="w-6 h-6 text-slate-400 mx-auto" />
            <p className="text-sm text-slate-600">
              Nenhuma atualização registrada ainda. Assim que uma unidade salvar a contagem, o histórico aparecerá aqui.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {activityLogs.map((log) => (
              <div
                key={log.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-slate-50/70"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-semibold text-slate-900">{log.unitName}</span>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span className="text-slate-700">{log.actorName}</span>
                  </div>
                  <div className="text-xs text-slate-600">{log.summary}</div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {formatDateTimeBr(log.createdAt)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onOpenUnitSheet(log.unitId)}
                    className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap"
                  >
                    Ver planilha
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
