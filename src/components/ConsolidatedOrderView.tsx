import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileDown,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import { extractFriendlyErrorMessage } from '../lib/firebase';
import { downloadConsolidatedOrderPdf } from '../lib/pdfGenerator';
import {
  buildUnitMinStockMap,
  computeStockStatus,
  formatBrNumber,
  formatDateTimeBr,
  getEffectiveMinStock,
  isUnitUpdatedInCycle,
  normalizeWhatsAppDigits,
} from '../lib/stockMath';
import {
  createConsolidatedOrder,
  deleteConsolidatedOrder,
  startNewOrderCycle,
} from '../services/inventoryService';
import type {
  ConsolidatedOrder,
  OrderCycle,
  Product,
  StockEntry,
  Supplier,
  Unit,
  UnitMinStock,
} from '../types/inventory';

interface ConsolidatedOrderViewProps {
  units: Unit[];
  products: Product[];
  suppliers: Supplier[];
  allEntries: StockEntry[];
  unitMinStocks: UnitMinStock[];
  ordersHistory: ConsolidatedOrder[];
  orderCycle: OrderCycle | null;
  actor: { uid: string; displayName: string };
}

interface ConsolidatedRow {
  product: Product;
  calculatedTotal: number;
  finalTotal: number;
  isOverridden: boolean;
  qtyByUnitId: Record<string, number>;
  unitBreakdowns: Array<{
    unitId: string;
    unitName: string;
    unitCode: string;
    qtyToOrder: number;
    currentCount: number | null;
  }>;
  breakdownText: string;
}

export function ConsolidatedOrderView({
  units,
  products,
  suppliers,
  allEntries,
  unitMinStocks,
  ordersHistory,
  orderCycle,
  actor,
}: ConsolidatedOrderViewProps) {
  const activeUnits = useMemo(() => units.filter((u) => u.active), [units]);
  const activeProducts = useMemo(
    () => products.filter((p) => p.active).sort((a, b) => a.sortOrder - b.sortOrder),
    [products],
  );

  const minStockMap = useMemo(
    () => buildUnitMinStockMap(unitMinStocks),
    [unitMinStocks],
  );

  const entriesByUnitId = useMemo(() => {
    const map = new Map<string, StockEntry[]>();
    for (const e of allEntries) {
      const arr = map.get(e.unitId);
      if (arr) {
        arr.push(e);
      } else {
        map.set(e.unitId, [e]);
      }
    }
    return map;
  }, [allEntries]);

  const { updatedUnits, pendingUnits } = useMemo(() => {
    const updated: Unit[] = [];
    const pending: Unit[] = [];
    for (const u of activeUnits) {
      const unitEntries = entriesByUnitId.get(u.id) ?? [];
      if (isUnitUpdatedInCycle(u, unitEntries, orderCycle)) {
        updated.push(u);
      } else {
        pending.push(u);
      }
    }
    return { updatedUnits: updated, pendingUnits: pending };
  }, [activeUnits, entriesByUnitId, orderCycle]);

  const availableSuppliers = useMemo(() => {
    const map = new Map<string, { id: string; name: string; whatsapp: string }>();
    for (const s of suppliers) {
      if (s.active) {
        map.set(s.id, { id: s.id, name: s.name, whatsapp: s.whatsapp });
      }
    }
    for (const p of activeProducts) {
      if (p.supplierId && !map.has(p.supplierId)) {
        map.set(p.supplierId, {
          id: p.supplierId,
          name: p.supplierName || p.supplierId,
          whatsapp: '',
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [suppliers, activeProducts]);

  const [selectedSupplierId, setSelectedSupplierId] = useState<string>('ALL');
  const [selectedUnitIds, setSelectedUnitIds] = useState<string[]>([]);
  const [supplierName, setSupplierName] = useState('Todos os Fornecedores');
  const [notes, setNotes] = useState('');
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [showZeroOrderRows, setShowZeroOrderRows] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSavingOrder, setIsSavingOrder] = useState(false);
  const [isStartingCycle, setIsStartingCycle] = useState(false);
  const [confirmNewCycle, setConfirmNewCycle] = useState(false);
  const [orderFeedback, setOrderFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);

  const knownUpdatedUnitIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (availableSuppliers.length === 1) {
      setSelectedSupplierId(availableSuppliers[0].id);
      setSupplierName(availableSuppliers[0].name);
    }
  }, [availableSuppliers]);

  // Mantém selecionadas apenas unidades atualizadas, adicionando novas lojas automaticamente assim que atualizam
  useEffect(() => {
    const updatedSet = new Set(updatedUnits.map((u) => u.id));
    setSelectedUnitIds((prev) => {
      const kept = prev.filter((id) => updatedSet.has(id));
      const newlyUpdated = updatedUnits
        .filter((u) => !knownUpdatedUnitIdsRef.current.has(u.id))
        .map((u) => u.id);

      knownUpdatedUnitIdsRef.current = updatedSet;

      if (kept.length === 0 && newlyUpdated.length === 0) {
        return updatedUnits.map((u) => u.id);
      }

      const merged = new Set([...kept, ...newlyUpdated]);
      return updatedUnits.filter((u) => merged.has(u.id)).map((u) => u.id);
    });
  }, [updatedUnits]);

  const selectedSupplier = useMemo(
    () => availableSuppliers.find((s) => s.id === selectedSupplierId) ?? null,
    [availableSuppliers, selectedSupplierId],
  );

  const handleSelectSupplier = (id: string) => {
    setSelectedSupplierId(id);
    if (id === 'ALL') {
      setSupplierName('Todos os Fornecedores');
    } else {
      const found = availableSuppliers.find((s) => s.id === id);
      if (found) setSupplierName(found.name);
    }
  };

  const includedUnits = useMemo(() => {
    const set = new Set(selectedUnitIds);
    return updatedUnits.filter((u) => set.has(u.id));
  }, [updatedUnits, selectedUnitIds]);

  const filteredProducts = useMemo(() => {
    if (selectedSupplierId === 'ALL') return activeProducts;
    return activeProducts.filter((p) => p.supplierId === selectedSupplierId);
  }, [activeProducts, selectedSupplierId]);

  const entryMap = useMemo(() => {
    const map = new Map<string, StockEntry>();
    for (const e of allEntries) {
      map.set(`${e.unitId}__${e.productId}`, e);
    }
    return map;
  }, [allEntries]);

  const allProductRows = useMemo<ConsolidatedRow[]>(() => {
    const rows: ConsolidatedRow[] = [];

    for (const product of filteredProducts) {
      const unitBreakdowns: ConsolidatedRow['unitBreakdowns'] = [];
      const qtyByUnitId: Record<string, number> = {};
      let calculatedTotal = 0;

      for (const unit of includedUnits) {
        const entry = entryMap.get(`${unit.id}__${product.id}`);
        const effectiveMin = getEffectiveMinStock(unit.id, product, minStockMap);
        const calc = computeStockStatus(
          effectiveMin,
          entry?.hasCount ? entry.currentCount : null,
        );
        const qty = calc.qtyToOrder;
        qtyByUnitId[unit.id] = qty;
        if (qty > 0) {
          calculatedTotal += qty;
          unitBreakdowns.push({
            unitId: unit.id,
            unitName: unit.name,
            unitCode: unit.code,
            qtyToOrder: qty,
            currentCount: entry?.hasCount ? entry.currentCount : null,
          });
        }
      }

      const override = qtyOverrides[product.id];
      const finalTotal = override !== undefined ? override : calculatedTotal;
      const breakdownText =
        unitBreakdowns.length > 0
          ? unitBreakdowns
              .map((b) => `${b.unitName}: ${formatBrNumber(b.qtyToOrder)}`)
              .join(' · ')
          : override !== undefined
            ? 'Ajuste manual'
            : 'Estoque OK nas lojas atualizadas';

      rows.push({
        product,
        calculatedTotal,
        finalTotal,
        isOverridden: override !== undefined && override !== calculatedTotal,
        qtyByUnitId,
        unitBreakdowns,
        breakdownText,
      });
    }

    return rows;
  }, [filteredProducts, includedUnits, entryMap, minStockMap, qtyOverrides]);

  const consolidatedRows = useMemo(() => {
    if (showZeroOrderRows && includedUnits.length > 0) {
      return allProductRows;
    }
    return allProductRows.filter(
      (r) => r.calculatedTotal > 0 || qtyOverrides[r.product.id] !== undefined,
    );
  }, [allProductRows, showZeroOrderRows, includedUnits.length, qtyOverrides]);

  const orderItemsToSend = useMemo(
    () => allProductRows.filter((r) => r.finalTotal > 0),
    [allProductRows],
  );

  const totals = useMemo(() => {
    const totalPieces = orderItemsToSend.reduce((acc, r) => acc + r.finalTotal, 0);
    const byUnitId: Record<string, number> = {};
    for (const u of includedUnits) {
      byUnitId[u.id] = orderItemsToSend.reduce(
        (acc, r) => acc + (r.qtyByUnitId[u.id] ?? 0),
        0,
      );
    }
    return {
      productCount: orderItemsToSend.length,
      totalPieces,
      unitCount: includedUnits.length,
      byUnitId,
    };
  }, [orderItemsToSend, includedUnits]);

  const whatsappMessage = useMemo(() => {
    const today = new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date());

    const lines: string[] = [
      `*PEDIDO CONSOLIDADO — ${supplierName.toUpperCase()}*`,
      `Data: ${today}${orderCycle ? ` · Ciclo #${orderCycle.cycleNumber}` : ''}`,
      `Unidades atualizadas (${includedUnits.length}): ${includedUnits.map((u) => u.name).join(', ')}`,
      '',
      '*ITENS DO PEDIDO:*',
    ];

    if (orderItemsToSend.length === 0) {
      lines.push('Nenhum item pendente de reposição nas unidades atualizadas.');
    } else {
      for (const row of orderItemsToSend) {
        const supplierLabel =
          selectedSupplierId === 'ALL' && row.product.supplierName
            ? ` [${row.product.supplierName}]`
            : '';
        lines.push(
          `• *${row.product.name}*${supplierLabel}: *${formatBrNumber(row.finalTotal)} ${row.product.unitMeasure}*`,
        );
        lines.push(`   _${row.breakdownText}_`);
      }
    }

    if (notes.trim()) {
      lines.push('');
      lines.push(`*Observações:* ${notes.trim()}`);
    }

    return lines.join('\n');
  }, [supplierName, orderCycle, includedUnits, orderItemsToSend, notes, selectedSupplierId]);

  const whatsappUrl = useMemo(() => {
    const phone = selectedSupplier ? normalizeWhatsAppDigits(selectedSupplier.whatsapp) : '';
    const base = phone ? `https://wa.me/${phone}` : 'https://wa.me/';
    return `${base}?text=${encodeURIComponent(whatsappMessage)}`;
  }, [whatsappMessage, selectedSupplier]);

  const toggleUnit = (unitId: string) => {
    setSelectedUnitIds((prev) =>
      prev.includes(unitId) ? prev.filter((id) => id !== unitId) : [...prev, unitId],
    );
  };

  const handleOverrideChange = (productId: string, val: string) => {
    const digits = val.replace(/[^\d]/g, '').slice(0, 7);
    if (digits === '') {
      setQtyOverrides((prev) => {
        const next = { ...prev };
        delete next[productId];
        return next;
      });
      return;
    }
    setQtyOverrides((prev) => ({
      ...prev,
      [productId]: Math.max(0, Number(digits)),
    }));
  };

  const handleCopyWhatsApp = async (text: string, id = 'current') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 2500);
    } catch {
      setErrorFeedback('Não foi possível copiar automaticamente. Use o botão Abrir WhatsApp.');
    }
  };

  const handleDownloadCsv = () => {
    if (orderItemsToSend.length === 0 || includedUnits.length === 0) return;

    const unitHeaders = includedUnits.map((u) => `"${u.name.replace(/"/g, '""')}"`);
    const header = [
      '"Fornecedor"',
      '"Produto"',
      '"UND"',
      ...unitHeaders,
      '"Qtd Total Pedida"',
    ].join(';');

    const lines = orderItemsToSend.map((row) => {
      const unitCols = includedUnits.map((u) => String(row.qtyByUnitId[u.id] ?? 0));
      return [
        `"${(row.product.supplierName || supplierName).replace(/"/g, '""')}"`,
        `"${row.product.name.replace(/"/g, '""')}"`,
        `"${row.product.unitMeasure}"`,
        ...unitCols,
        String(row.finalTotal),
      ].join(';');
    });

    const csvContent = '\uFEFF' + [header, ...lines].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateSlug = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `pedido_consolidado_${dateSlug}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadPdf = () => {
    if (orderItemsToSend.length === 0 || includedUnits.length === 0) return;
    setErrorFeedback(null);
    try {
      downloadConsolidatedOrderPdf({
        supplierName,
        includeSupplierColumn: selectedSupplierId === 'ALL',
        includedUnits,
        pendingUnits,
        rows: orderItemsToSend,
        notes,
        orderCycle,
      });
      setOrderFeedback('Planilha PDF baixada com sucesso, pronta para enviar ao fornecedor.');
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Não foi possível gerar o arquivo PDF.'));
    }
  };

  const handleRegisterSentOrder = async () => {
    if (orderItemsToSend.length === 0 || includedUnits.length === 0) return;

    setIsSavingOrder(true);
    setOrderFeedback(null);
    setErrorFeedback(null);

    try {
      await createConsolidatedOrder({
        supplierName,
        notes,
        totalUnits: includedUnits.length,
        items: orderItemsToSend.map((r) => ({
          productId: r.product.id,
          productName: r.product.name,
          unitMeasure: r.product.unitMeasure,
          totalQty: r.finalTotal,
          breakdownText: r.breakdownText,
        })),
        actor,
      });
      setOrderFeedback(
        'Pedido único registrado no histórico. As contagens das lojas foram mantidas como referência.',
      );
      setQtyOverrides({});
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao registrar pedido.'));
    } finally {
      setIsSavingOrder(false);
    }
  };

  const handleStartNewCycle = async () => {
    setIsStartingCycle(true);
    setOrderFeedback(null);
    setErrorFeedback(null);
    try {
      const cycleNum = await startNewOrderCycle({
        actor,
        currentCycle: orderCycle,
      });
      setConfirmNewCycle(false);
      setQtyOverrides({});
      setOrderFeedback(
        `Ciclo #${cycleNum} iniciado. As últimas contagens permanecem visíveis nas lojas e apenas quem confirmar ou atualizar entrará no próximo pedido.`,
      );
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao iniciar novo ciclo.'));
    } finally {
      setIsStartingCycle(false);
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    try {
      await deleteConsolidatedOrder(orderId);
      setConfirmDeleteOrderId(null);
    } catch (err) {
      setErrorFeedback(extractFriendlyErrorMessage(err, 'Erro ao excluir pedido.'));
    }
  };

  const formatHistoricalOrderWhatsApp = (order: ConsolidatedOrder): string => {
    const lines = [
      `*PEDIDO CONSOLIDADO — ${order.supplierName.toUpperCase()}*`,
      `Registrado em: ${formatDateTimeBr(order.createdAt)} (${order.totalUnits} unidades)`,
      '',
      '*ITENS DO PEDIDO:*',
      ...order.items.map(
        (item) =>
          `• *${item.productName}*: *${formatBrNumber(item.totalQty)} ${item.unitMeasure}*\n   _${item.breakdownText}_`,
      ),
    ];
    if (order.notes) {
      lines.push('', `*Observações:* ${order.notes}`);
    }
    return lines.join('\n');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span>{orderCycle ? `Ciclo #${orderCycle.cycleNumber}` : 'Ciclo Atual'}</span>
              <span aria-hidden="true">·</span>
              <span>
                {updatedUnits.length} de {activeUnits.length} unidades atualizadas
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {totals.productCount} {totals.productCount === 1 ? 'produto' : 'produtos'} ({formatBrNumber(totals.totalPieces)} unid.)
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Pedido Consolidado — {supplierName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600">
              Apenas unidades com contagem atualizada entram neste pedido e na planilha PDF. Lojas pendentes ficam de fora automaticamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={totals.productCount === 0 || includedUnits.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <FileDown className="w-4 h-4" />
              Baixar Planilha PDF
            </button>

            <button
              type="button"
              onClick={() => handleCopyWhatsApp(whatsappMessage, 'current')}
              disabled={totals.productCount === 0 || includedUnits.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {copiedId === 'current' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copiedId === 'current' ? 'Copiado!' : 'Copiar WhatsApp'}
            </button>

            <a
              href={totals.productCount > 0 && includedUnits.length > 0 ? whatsappUrl : undefined}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={totals.productCount === 0 || includedUnits.length === 0}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                totals.productCount > 0 && includedUnits.length > 0
                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200 hover:bg-emerald-100'
                  : 'text-slate-400 bg-slate-50 border-slate-200 pointer-events-none'
              }`}
            >
              <ExternalLink className="w-4 h-4" />
              Abrir WhatsApp
            </a>

            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={totals.productCount === 0 || includedUnits.length === 0}
              className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
          </div>
        </div>

        {/* Seleção de Fornecedor e Unidades Atualizadas vs Pendentes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-4 border-t border-slate-200">
          <div className="lg:col-span-3 space-y-1.5">
            <label htmlFor="supplier-filter" className="block text-xs font-semibold text-slate-700">
              Fornecedor
            </label>
            <select
              id="supplier-filter"
              value={selectedSupplierId}
              onChange={(e) => handleSelectSupplier(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="ALL">Todos os fornecedores</option>
              {availableSuppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-3 space-y-1.5">
            <label htmlFor="supplier-name" className="block text-xs font-semibold text-slate-700">
              Título no PDF / WhatsApp
            </label>
            <input
              id="supplier-name"
              type="text"
              maxLength={80}
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="lg:col-span-6 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-700">
                Unidades atualizadas neste ciclo ({updatedUnits.length})
              </span>
              {pendingUnits.length > 0 && (
                <span className="text-xs text-amber-700">
                  Omitidas por falta de atualização: {pendingUnits.map((u) => u.code).join(', ')}
                </span>
              )}
            </div>

            {updatedUnits.length === 0 ? (
              <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                Nenhuma unidade enviou ou confirmou contagem neste ciclo ainda. Assim que uma loja salvar sua planilha, ela entrará automaticamente aqui.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {updatedUnits.map((u) => {
                  const checked = selectedUnitIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                        checked
                          ? 'bg-blue-50 border-blue-200 text-blue-900'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUnit(u.id)}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span>{u.name}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Barra de Ciclo & Visualização */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showZeroOrderRows}
              onChange={(e) => setShowZeroOrderRows(e.target.checked)}
              className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            Mostrar também itens com estoque OK (0 a pedir)
          </label>

          <div className="flex items-center gap-2">
            {!confirmNewCycle ? (
              <button
                type="button"
                onClick={() => setConfirmNewCycle(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Iniciar Novo Ciclo
              </button>
            ) : (
              <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                <span className="text-xs text-amber-900">
                  Mantém as contagens atuais nas lojas e abre nova rodada:
                </span>
                <button
                  type="button"
                  disabled={isStartingCycle}
                  onClick={() => void handleStartNewCycle()}
                  className="px-2.5 py-1 text-xs font-semibold text-white bg-blue-600 rounded hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
                >
                  {isStartingCycle ? 'Abrindo...' : 'Confirmar Novo Ciclo'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmNewCycle(false)}
                  className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900"
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Tabela Planilha Matricial (idêntica ao PDF exportado) */}
        <div className="border border-slate-200 rounded-lg overflow-hidden">
          {includedUnits.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-900">
                Nenhuma unidade atualizada selecionada para este pedido
              </p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Peça para as lojas preencherem ou confirmarem a contagem na planilha delas (ou preencha diretamente em Planilha por Loja). Assim que salvarem, o pedido aparece aqui pronto para baixar em PDF.
              </p>
            </div>
          ) : consolidatedRows.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-slate-900">
                Nenhum item precisa ser pedido nas {includedUnits.length} unidade(s) atualizada(s)
              </p>
              <p className="text-xs text-slate-500 max-w-lg mx-auto">
                Todas as contagens salvas nas lojas atualizadas estão iguais ou acima do estoque mínimo configurado.
              </p>
              <button
                type="button"
                onClick={() => setShowZeroOrderRows(true)}
                className="px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100"
              >
                Ver itens com estoque OK
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    <th className="py-3 px-4 min-w-[220px]">Produto</th>
                    <th className="py-3 px-3 w-16 text-center">UND</th>
                    {includedUnits.map((u) => (
                      <th key={u.id} className="py-3 px-3 text-right min-w-[92px]">
                        <div className="font-mono text-[11px] text-slate-500">{u.code}</div>
                        <div className="truncate max-w-[110px]" title={u.name}>
                          {u.name
                            .replace(/^Fazenda Churrascada\s+/i, '')
                            .replace(/^Patio Churrascada\s+/i, '')
                            .replace(/^Jardim Churrascada\s+/i, '')
                            .replace(/^Armaz[eé]m Churrascada\s+/i, '')}
                        </div>
                      </th>
                    ))}
                    <th className="py-3 px-3 w-24 text-right">Calculado</th>
                    <th className="py-3 px-4 w-36 text-right bg-blue-50/80 text-blue-900">
                      Total Pedido
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {consolidatedRows.map((row) => (
                    <tr key={row.product.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{row.product.name}</div>
                        {selectedSupplierId === 'ALL' && (
                          <div className="text-xs text-slate-500">
                            {row.product.supplierName || 'Powerpack'}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center text-xs font-mono text-slate-600">
                        {row.product.unitMeasure}
                      </td>
                      {includedUnits.map((u) => {
                        const qty = row.qtyByUnitId[u.id] ?? 0;
                        return (
                          <td
                            key={u.id}
                            className={`py-2.5 px-3 text-right font-mono tabular-nums text-xs ${
                              qty > 0 ? 'font-semibold text-slate-900' : 'text-slate-400'
                            }`}
                          >
                            {qty > 0 ? formatBrNumber(qty) : '—'}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                        {formatBrNumber(row.calculatedTotal)}
                      </td>
                      <td className="p-2 bg-blue-50/40 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Quantidade final de ${row.product.name}`}
                            value={row.finalTotal}
                            onChange={(e) => handleOverrideChange(row.product.id, e.target.value)}
                            className="w-24 px-2.5 py-1.5 text-right font-mono tabular-nums font-bold text-slate-900 bg-white border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          {row.isOverridden && (
                            <button
                              type="button"
                              title="Restaurar soma calculada"
                              onClick={() => handleOverrideChange(row.product.id, '')}
                              className="p-1 text-slate-500 hover:text-slate-800"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 border-t border-slate-200 text-xs font-bold text-slate-900">
                    <td colSpan={2} className="py-3 px-4">
                      TOTAL GERAL ({totals.productCount} itens)
                    </td>
                    {includedUnits.map((u) => {
                      const unitTotal = totals.byUnitId[u.id] ?? 0;
                      return (
                        <td key={u.id} className="py-3 px-3 text-right font-mono tabular-nums">
                          {unitTotal > 0 ? formatBrNumber(unitTotal) : '—'}
                        </td>
                      );
                    })}
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                      {formatBrNumber(
                        orderItemsToSend.reduce((acc, r) => acc + r.calculatedTotal, 0),
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-900 bg-blue-50/80">
                      {formatBrNumber(totals.totalPieces)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>

        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pt-2">
          <div className="flex-1 space-y-1.5">
            <label htmlFor="order-notes" className="block text-xs font-semibold text-slate-700">
              Observações para o fornecedor (aparecem no PDF e no WhatsApp)
            </label>
            <input
              id="order-notes"
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ex.: Entregar até sexta-feira pela manhã, notas fiscais separadas por unidade..."
              className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <button
            type="button"
            onClick={handleRegisterSentOrder}
            disabled={isSavingOrder || totals.productCount === 0 || includedUnits.length === 0}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            {isSavingOrder ? 'Registrando...' : 'Registrar Pedido Enviado'}
          </button>
        </div>

        {errorFeedback && (
          <div className="text-xs font-medium text-red-600">{errorFeedback}</div>
        )}
        {orderFeedback && (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
            <Check className="w-4 h-4" />
            {orderFeedback}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">Prévia da Mensagem (WhatsApp)</h2>
            <button
              type="button"
              onClick={() => handleCopyWhatsApp(whatsappMessage, 'preview')}
              disabled={totals.productCount === 0 || includedUnits.length === 0}
              className="text-xs font-semibold text-blue-700 hover:underline disabled:opacity-40"
            >
              {copiedId === 'preview' ? 'Copiado!' : 'Copiar texto'}
            </button>
          </div>
          <pre className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed max-h-80 overflow-y-auto">
            {whatsappMessage}
          </pre>
        </div>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900">
              Histórico de Pedidos Únicos ({ordersHistory.length})
            </h2>
          </div>

          {ordersHistory.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              Nenhum pedido único registrado ainda. Após baixar o PDF ou enviar pelo WhatsApp, clique em "Registrar Pedido Enviado" para guardar o histórico aqui.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
              {ordersHistory.map((order) => (
                <div
                  key={order.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-semibold text-slate-900">{order.supplierName}</span>
                      <span aria-hidden="true" className="text-slate-400">·</span>
                      <span className="font-mono text-xs text-slate-600">
                        {formatDateTimeBr(order.createdAt)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600">
                      {order.totalProducts} itens · {formatBrNumber(order.totalQuantity)} unidades totais · {order.totalUnits} lojas
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyWhatsApp(formatHistoricalOrderWhatsApp(order), order.id)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      {copiedId === order.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedId === order.id ? 'Copiado' : 'Copiar'}
                    </button>

                    {confirmDeleteOrderId === order.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(order.id)}
                          className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700"
                        >
                          Excluir
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteOrderId(null)}
                          className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                        >
                          Não
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        aria-label="Excluir pedido do histórico"
                        onClick={() => setConfirmDeleteOrderId(order.id)}
                        className="p-1.5 text-slate-400 hover:text-red-600 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
