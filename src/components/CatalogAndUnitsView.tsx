import { useMemo, useState } from 'react';
import {
  Building2,
  Check,
  Edit3,
  FileUp,
  KeyRound,
  Mail,
  PackagePlus,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Truck,
  Unlink,
  X,
} from 'lucide-react';
import { extractFriendlyErrorMessage } from '../lib/firebase';
import {
  DEFAULT_SUPPLIER_COMPRAS,
  DEFAULT_SUPPLIER_POWERPACK,
  formatBrNumber,
  parseSpreadsheetImportRows,
  sanitizeUnitCode,
} from '../lib/stockMath';
import {
  createUnit,
  deleteProduct,
  deleteSupplier,
  deleteUnit,
  importProductsBatch,
  saveProduct,
  saveSupplier,
  seedDefaultsIdempotent,
  setOrUpdateCurrentUserPassword,
  unlinkUnitResponsible,
  updateUnit,
} from '../services/inventoryService';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  type Product,
  type Supplier,
  type Unit,
  type UnitInvite,
  type UnitMinStock,
  type UserProfile,
} from '../types/inventory';

interface CatalogAndUnitsViewProps {
  units: Unit[];
  products: Product[];
  suppliers: Supplier[];
  invites: UnitInvite[];
  unitMinStocks: UnitMinStock[];
  allUsers: UserProfile[];
  currentUid: string;
}

export function CatalogAndUnitsView({
  units,
  products,
  suppliers,
  invites,
  unitMinStocks,
  allUsers,
  currentUid,
}: CatalogAndUnitsViewProps) {
  const [activeTab, setActiveTab] = useState<'units' | 'suppliers' | 'products'>('units');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Senha da gerência exclusiva
  const [managerNewPassword, setManagerNewPassword] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Unidades
  const [newUnitName, setNewUnitName] = useState('');
  const [newUnitCode, setNewUnitCode] = useState('');
  const [isCreatingUnit, setIsCreatingUnit] = useState(false);
  const [editingUnitId, setEditingUnitId] = useState<string | null>(null);
  const [editUnitName, setEditUnitName] = useState('');
  const [editUnitCode, setEditUnitCode] = useState('');
  const [confirmDeleteUnitId, setConfirmDeleteUnitId] = useState<string | null>(null);
  const [confirmUnlinkUnitId, setConfirmUnlinkUnitId] = useState<string | null>(null);
  const [unlinkingUnitId, setUnlinkingUnitId] = useState<string | null>(null);

  // Fornecedores
  const [supplierName, setSupplierName] = useState('');
  const [supplierWhatsapp, setSupplierWhatsapp] = useState('');
  const [supplierNotes, setSupplierNotes] = useState('');
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [isSavingSupplier, setIsSavingSupplier] = useState(false);
  const [confirmDeleteSupplierId, setConfirmDeleteSupplierId] = useState<string | null>(null);

  // Produtos
  const [productName, setProductName] = useState('');
  const [productMeasure, setProductMeasure] = useState('UND');
  const [productMinStock, setProductMinStock] = useState('100');
  const [productSortOrder, setProductSortOrder] = useState('1');
  const [productSupplierId, setProductSupplierId] = useState(DEFAULT_SUPPLIER_POWERPACK.id);
  const [productFilterSupplierId, setProductFilterSupplierId] = useState<string>('ALL');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [isRestoringDefaults, setIsRestoringDefaults] = useState(false);
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);

  // Importação CSV / Colar Planilha
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importSupplierId, setImportSupplierId] = useState(DEFAULT_SUPPLIER_POWERPACK.id);
  const [isImporting, setIsImporting] = useState(false);

  const sortedProducts = useMemo(
    () => [...products].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)),
    [products],
  );

  const filteredProducts = useMemo(() => {
    if (productFilterSupplierId === 'ALL') return sortedProducts;
    return sortedProducts.filter((p) => p.supplierId === productFilterSupplierId);
  }, [sortedProducts, productFilterSupplierId]);

  const parsedImportPreview = useMemo(
    () => parseSpreadsheetImportRows(importText),
    [importText],
  );

  const userByEmail = useMemo(() => {
    const map = new Map<string, UserProfile>();
    for (const u of allUsers) {
      map.set(u.email.toLowerCase(), u);
    }
    return map;
  }, [allUsers]);

  const supplierOptions = useMemo(() => {
    if (suppliers.length > 0) return suppliers;
    return [
      {
        id: DEFAULT_SUPPLIER_POWERPACK.id,
        name: DEFAULT_SUPPLIER_POWERPACK.name,
        whatsapp: '',
        notes: '',
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: DEFAULT_SUPPLIER_COMPRAS.id,
        name: DEFAULT_SUPPLIER_COMPRAS.name,
        whatsapp: '',
        notes: '',
        active: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
  }, [suppliers]);

  const comprasHasItems = useMemo(
    () => products.some((p) => p.supplierId === DEFAULT_SUPPLIER_COMPRAS.id),
    [products],
  );

  const showFeedback = (msg: string) => {
    setErrorMsg(null);
    setFeedback(msg);
    setTimeout(() => setFeedback((curr) => (curr === msg ? null : curr)), 3500);
  };

  const handleRestoreDefaults = async () => {
    setIsRestoringDefaults(true);
    setErrorMsg(null);
    try {
      const res = await seedDefaultsIdempotent(currentUid, false);
      showFeedback(
        `Verificação concluída: ${res.unitsAdded} unidades e ${res.productsAdded} produtos adicionados.`,
      );
    } catch (err) {
      setErrorMsg(extractFriendlyErrorMessage(err, 'Erro ao restaurar padrões.'));
    } finally {
      setIsRestoringDefaults(false);
    }
  };

  const handleCreateUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUnitName.trim()) return;
    setIsCreatingUnit(true);
    setErrorMsg(null);
    try {
      await createUnit({
        name: newUnitName,
        code: newUnitCode || sanitizeUnitCode(newUnitName),
        totalItems: products.filter((p) => p.active).length,
      });
      setNewUnitName('');
      setNewUnitCode('');
      showFeedback('Unidade criada com sucesso.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar unidade.');
    } finally {
      setIsCreatingUnit(false);
    }
  };

  const handleSaveUnitEdit = async (unit: Unit) => {
    setErrorMsg(null);
    try {
      await updateUnit(unit.id, {
        name: editUnitName,
        code: editUnitCode,
        active: unit.active,
      });
      setEditingUnitId(null);
      showFeedback('Unidade atualizada.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar unidade.');
    }
  };

  const handleToggleUnitActive = async (unit: Unit) => {
    setErrorMsg(null);
    try {
      await updateUnit(unit.id, {
        name: unit.name,
        code: unit.code,
        active: !unit.active,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao alterar status da unidade.');
    }
  };

  const handleDeleteUnit = async (unitId: string) => {
    setErrorMsg(null);
    try {
      await deleteUnit(unitId);
      setConfirmDeleteUnitId(null);
      showFeedback('Unidade removida.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao excluir unidade.');
    }
  };

  const handleUnlinkUnitResponsible = async (unit: Unit) => {
    setUnlinkingUnitId(unit.id);
    setErrorMsg(null);
    try {
      await unlinkUnitResponsible({ unit, allUsers });
      setConfirmUnlinkUnitId(null);
      showFeedback(
        `Responsável desvinculado de ${unit.name}. A unidade já está disponível novamente no Primeiro Acesso.`,
      );
    } catch (err) {
      setErrorMsg(
        extractFriendlyErrorMessage(err, 'Erro ao desvincular o responsável da unidade.'),
      );
    } finally {
      setUnlinkingUnitId(null);
    }
  };

  const handleSaveManagerPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (managerNewPassword.length < 6) {
      setErrorMsg('A senha da gerência deve ter pelo menos 6 caracteres.');
      return;
    }
    setIsUpdatingPassword(true);
    setErrorMsg(null);
    try {
      const action = await setOrUpdateCurrentUserPassword(managerNewPassword);
      setManagerNewPassword('');
      showFeedback(
        action === 'linked'
          ? `Senha vinculada à conta ${BOOTSTRAP_ADMIN_EMAIL}. Agora você também pode entrar com e-mail e senha.`
          : `Senha da conta ${BOOTSTRAP_ADMIN_EMAIL} atualizada com sucesso.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível definir a senha de acesso.',
      );
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierName.trim()) return;
    setIsSavingSupplier(true);
    setErrorMsg(null);
    try {
      const existing = suppliers.find((s) => s.id === editingSupplierId);
      await saveSupplier(editingSupplierId, {
        name: supplierName,
        whatsapp: supplierWhatsapp,
        notes: supplierNotes,
        active: existing ? existing.active : true,
      });
      setEditingSupplierId(null);
      setSupplierName('');
      setSupplierWhatsapp('');
      setSupplierNotes('');
      showFeedback(editingSupplierId ? 'Fornecedor atualizado.' : 'Fornecedor cadastrado.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar fornecedor.');
    } finally {
      setIsSavingSupplier(false);
    }
  };

  const handleStartEditSupplier = (s: Supplier) => {
    setEditingSupplierId(s.id);
    setSupplierName(s.name);
    setSupplierWhatsapp(s.whatsapp);
    setSupplierNotes(s.notes);
  };

  const handleToggleSupplierActive = async (s: Supplier) => {
    await saveSupplier(s.id, {
      name: s.name,
      whatsapp: s.whatsapp,
      notes: s.notes,
      active: !s.active,
    });
  };

  const handleDeleteSupplier = async (id: string) => {
    await deleteSupplier(id);
    setConfirmDeleteSupplierId(null);
    showFeedback('Fornecedor removido.');
  };

  const handleStartEditProduct = (product: Product) => {
    setEditingProductId(product.id);
    setProductName(product.name);
    setProductMeasure(product.unitMeasure);
    setProductMinStock(String(product.minStock));
    setProductSortOrder(String(product.sortOrder));
    setProductSupplierId(product.supplierId || DEFAULT_SUPPLIER_POWERPACK.id);
  };

  const handleCancelProductEdit = () => {
    setEditingProductId(null);
    setProductName('');
    setProductMeasure('UND');
    setProductMinStock('100');
    setProductSortOrder(String(sortedProducts.length + 1));
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productName.trim()) return;
    setIsSavingProduct(true);
    setErrorMsg(null);
    try {
      const existing = sortedProducts.find((p) => p.id === editingProductId);
      const selectedSupp = supplierOptions.find((s) => s.id === productSupplierId);
      await saveProduct(editingProductId, {
        name: productName,
        unitMeasure: productMeasure,
        minStock: Number(productMinStock) || 0,
        sortOrder: Number(productSortOrder) || sortedProducts.length + 1,
        active: existing ? existing.active : true,
        supplierId: selectedSupp?.id || DEFAULT_SUPPLIER_POWERPACK.id,
        supplierName: selectedSupp?.name || DEFAULT_SUPPLIER_POWERPACK.name,
      });
      handleCancelProductEdit();
      showFeedback(editingProductId ? 'Produto atualizado.' : 'Produto adicionado ao catálogo.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar produto.');
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleToggleProductActive = async (product: Product) => {
    setErrorMsg(null);
    try {
      await saveProduct(product.id, {
        name: product.name,
        unitMeasure: product.unitMeasure,
        minStock: product.minStock,
        sortOrder: product.sortOrder,
        active: !product.active,
        supplierId: product.supplierId || DEFAULT_SUPPLIER_POWERPACK.id,
        supplierName: product.supplierName || DEFAULT_SUPPLIER_POWERPACK.name,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao atualizar produto.');
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    setErrorMsg(null);
    try {
      await deleteProduct(productId);
      setConfirmDeleteProductId(null);
      showFeedback('Produto removido.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao remover produto.');
    }
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
      }
    };
    reader.readAsText(file, 'UTF-8');
    e.target.value = '';
  };

  const handleConfirmBulkImport = async () => {
    if (parsedImportPreview.length === 0) return;
    const targetSupplier =
      supplierOptions.find((s) => s.id === importSupplierId) ?? supplierOptions[0];
    setIsImporting(true);
    setErrorMsg(null);
    try {
      const count = await importProductsBatch({
        rows: parsedImportPreview,
        supplierId: targetSupplier.id,
        supplierName: targetSupplier.name,
        startSortOrder: sortedProducts.length + 1,
      });
      setImportText('');
      setShowBulkImport(false);
      showFeedback(`${count} produtos importados para ${targetSupplier.name}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao importar produtos.');
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Unidades, Fornecedores e Produtos
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Gerencie as 7 unidades da Churrascada, seus fornecedores e o catálogo de itens contados nas planilhas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleRestoreDefaults}
            disabled={isRestoringDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRestoringDefaults ? 'animate-spin' : ''}`} />
            Sincronizar unidades e itens padrão
          </button>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('units')}
              className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'units'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Unidades ({units.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('suppliers')}
              className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'suppliers'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Truck className="w-3.5 h-3.5" />
              Fornecedores ({suppliers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('products')}
              className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'products'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PackagePlus className="w-3.5 h-3.5" />
              Produtos ({products.length})
            </button>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3.5 bg-red-50 border border-red-200 rounded-lg text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs font-medium text-emerald-800 inline-flex items-center gap-2">
          <Check className="w-4 h-4" />
          {feedback}
        </div>
      )}

      {activeTab === 'units' && (
        <div className="space-y-6">
          <form
            onSubmit={handleCreateUnit}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-end gap-3"
          >
            <div className="flex-1 space-y-1">
              <label htmlFor="new-unit-name" className="block text-xs font-semibold text-slate-700">
                Adicionar outra unidade
              </label>
              <input
                id="new-unit-name"
                type="text"
                maxLength={80}
                required
                value={newUnitName}
                onChange={(e) => setNewUnitName(e.target.value)}
                placeholder="Ex.: Fazenda Churrascada Campinas"
                className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="w-full sm:w-40 space-y-1">
              <label htmlFor="new-unit-code" className="block text-xs font-semibold text-slate-700">
                Código curto
              </label>
              <input
                id="new-unit-code"
                type="text"
                maxLength={20}
                value={newUnitCode}
                onChange={(e) => setNewUnitCode(e.target.value.toUpperCase())}
                placeholder="Ex.: FCC"
                className="w-full px-3 py-2 text-sm font-mono uppercase text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <button
              type="submit"
              disabled={isCreatingUnit}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              {isCreatingUnit ? 'Criando...' : 'Adicionar Unidade'}
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
                Acesso Gerencial Exclusivo
              </div>
              <p className="text-xs text-slate-600">
                Somente <span className="font-mono font-semibold text-slate-800">{BOOTSTRAP_ADMIN_EMAIL}</span> acessa todas as unidades, pedidos únicos e configurações.
              </p>
            </div>

            <form
              onSubmit={handleSaveManagerPassword}
              className="flex flex-wrap items-center gap-2 shrink-0"
            >
              <input
                type="password"
                minLength={6}
                required
                value={managerNewPassword}
                onChange={(e) => setManagerNewPassword(e.target.value)}
                placeholder="Definir ou alterar senha (mín. 6)"
                className="w-60 px-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
              />
              <button
                type="submit"
                disabled={isUpdatingPassword}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                {isUpdatingPassword ? 'Salvando...' : 'Salvar senha'}
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {units.map((unit) => {
              const unitInvites = invites.filter((inv) => inv.unitId === unit.id);
              const assignedUser = allUsers.find(
                (u) => u.role === 'operator' && u.assignedUnitId === unit.id,
              );
              const registeredEmail =
                unit.operatorEmail ||
                assignedUser?.email ||
                unitInvites[0]?.email ||
                '';
              const linkedUser = registeredEmail
                ? userByEmail.get(registeredEmail.toLowerCase()) || assignedUser
                : assignedUser;
              const hasResponsible = Boolean(
                registeredEmail || unit.operatorUid || unitInvites.length > 0,
              );
              const customMinCount = unitMinStocks.filter((m) => m.unitId === unit.id).length;
              const isEditing = editingUnitId === unit.id;
              const isUnlinking = unlinkingUnitId === unit.id;

              return (
                <div
                  key={unit.id}
                  className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    {isEditing ? (
                      <div className="flex-1 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={editUnitName}
                          onChange={(e) => setEditUnitName(e.target.value)}
                          className="flex-1 min-w-[140px] px-2.5 py-1.5 text-sm border border-slate-300 rounded-md"
                        />
                        <input
                          type="text"
                          value={editUnitCode}
                          onChange={(e) => setEditUnitCode(e.target.value.toUpperCase())}
                          className="w-24 px-2.5 py-1.5 text-sm font-mono uppercase border border-slate-300 rounded-md"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveUnitEdit(unit)}
                          className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-md"
                        >
                          Salvar
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingUnitId(null)}
                          className="p-1.5 text-slate-500 hover:text-slate-800"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-700">{unit.code}</span>
                          <span aria-hidden="true">·</span>
                          <span className={unit.active ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                            {unit.active ? 'Ativa' : 'Inativa'}
                          </span>
                          {customMinCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-blue-700 font-medium">
                                {customMinCount} {customMinCount === 1 ? 'mínimo próprio' : 'mínimos próprios'}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-slate-900">{unit.name}</h3>
                      </div>
                    )}

                    {!isEditing && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleUnitActive(unit)}
                          className="px-2.5 py-1 text-xs font-medium text-slate-600 bg-slate-100 rounded-md hover:bg-slate-200 whitespace-nowrap"
                        >
                          {unit.active ? 'Desativar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          aria-label="Editar unidade"
                          onClick={() => {
                            setEditingUnitId(unit.id);
                            setEditUnitName(unit.name);
                            setEditUnitCode(unit.code);
                          }}
                          className="p-1.5 text-slate-500 hover:text-slate-800"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        {confirmDeleteUnitId === unit.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteUnit(unit.id)}
                              className="px-2 py-1 text-xs font-semibold text-white bg-red-600 rounded-md"
                            >
                              Excluir
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUnitId(null)}
                              className="px-1.5 py-1 text-xs text-slate-500"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label="Excluir unidade"
                            onClick={() => setConfirmDeleteUnitId(unit.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">
                        Responsável oficial cadastrado
                      </span>
                      <span
                        className={`text-xs font-medium ${
                          hasResponsible ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {hasResponsible ? 'Vinculada' : 'Disponível no Primeiro Acesso'}
                      </span>
                    </div>

                    {hasResponsible ? (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-1.5 text-xs font-mono text-slate-900 truncate">
                            <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                            <span className="truncate">{registeredEmail || 'E-mail vinculado'}</span>
                          </div>
                          {linkedUser?.displayName && (
                            <div className="text-xs text-slate-500 truncate">
                              Responsável: {linkedUser.displayName}
                            </div>
                          )}
                        </div>

                        {confirmUnlinkUnitId === unit.id ? (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isUnlinking}
                              onClick={() => handleUnlinkUnitResponsible(unit)}
                              className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 disabled:opacity-60 whitespace-nowrap"
                            >
                              {isUnlinking ? 'Desvinculando...' : 'Confirmar reset'}
                            </button>
                            <button
                              type="button"
                              disabled={isUnlinking}
                              onClick={() => setConfirmUnlinkUnitId(null)}
                              className="px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                            >
                              Cancelar
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmUnlinkUnitId(unit.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors whitespace-nowrap shrink-0"
                          >
                            <Unlink className="w-3.5 h-3.5" />
                            Desvincular / Resetar
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="bg-slate-50 border border-dashed border-slate-200 rounded-lg px-3.5 py-2.5 text-xs text-slate-500">
                        Nenhum e-mail cadastrado. O responsável desta loja pode escolher <strong className="font-semibold text-slate-700">{unit.name}</strong> na aba <strong className="font-semibold text-slate-700">Primeiro Acesso</strong> e criar sua senha.
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeTab === 'suppliers' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveSupplier}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <h2 className="text-sm font-bold text-slate-900">
              {editingSupplierId ? 'Editar Fornecedor' : 'Cadastrar Novo Fornecedor'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4 space-y-1">
                <label htmlFor="supp-name" className="block text-xs font-semibold text-slate-700">
                  Nome do Fornecedor
                </label>
                <input
                  id="supp-name"
                  type="text"
                  maxLength={80}
                  required
                  value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Ex.: Powerpack, Embalagens ABC..."
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label htmlFor="supp-whats" className="block text-xs font-semibold text-slate-700">
                  WhatsApp (opcional)
                </label>
                <input
                  id="supp-whats"
                  type="text"
                  maxLength={30}
                  value={supplierWhatsapp}
                  onChange={(e) => setSupplierWhatsapp(e.target.value)}
                  placeholder="Ex.: (11) 99999-9999"
                  className="w-full px-3 py-2 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label htmlFor="supp-notes" className="block text-xs font-semibold text-slate-700">
                  Observação padrão
                </label>
                <input
                  id="supp-notes"
                  type="text"
                  maxLength={300}
                  value={supplierNotes}
                  onChange={(e) => setSupplierNotes(e.target.value)}
                  placeholder="Ex.: Pedido mínimo, prazo..."
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-2 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSavingSupplier}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {editingSupplierId ? 'Atualizar' : 'Salvar'}
                </button>
                {editingSupplierId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSupplierId(null);
                      setSupplierName('');
                      setSupplierWhatsapp('');
                      setSupplierNotes('');
                    }}
                    className="p-2 text-slate-500 hover:text-slate-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    <th className="py-3 px-4">Fornecedor</th>
                    <th className="py-3 px-4">WhatsApp</th>
                    <th className="py-3 px-4">Observações</th>
                    <th className="py-3 px-4 text-right">Itens vinculados</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {suppliers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center text-sm text-slate-500">
                        Nenhum fornecedor cadastrado ainda.
                      </td>
                    </tr>
                  ) : (
                    suppliers.map((supp) => {
                      const itemCount = products.filter((p) => p.supplierId === supp.id).length;
                      return (
                        <tr key={supp.id} className="hover:bg-slate-50/80">
                          <td className="py-3 px-4 font-semibold text-slate-900">{supp.name}</td>
                          <td className="py-3 px-4 font-mono text-xs text-slate-600">
                            {supp.whatsapp || '—'}
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-600">{supp.notes || '—'}</td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {itemCount}
                          </td>
                          <td className="py-3 px-4 text-xs font-medium">
                            <button
                              type="button"
                              onClick={() => handleToggleSupplierActive(supp)}
                              className={
                                supp.active
                                  ? 'text-emerald-700 hover:underline'
                                  : 'text-slate-400 hover:underline'
                              }
                            >
                              {supp.active ? 'Ativo' : 'Inativo'}
                            </button>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                aria-label={`Editar ${supp.name}`}
                                onClick={() => handleStartEditSupplier(supp)}
                                className="p-1.5 text-slate-500 hover:text-slate-900"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              {confirmDeleteSupplierId === supp.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteSupplier(supp.id)}
                                    className="px-2 py-1 text-xs font-semibold text-white bg-red-600 rounded"
                                  >
                                    Excluir
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSupplierId(null)}
                                    className="px-1.5 py-1 text-xs text-slate-500"
                                  >
                                    Não
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  aria-label={`Excluir ${supp.name}`}
                                  onClick={() => setConfirmDeleteSupplierId(supp.id)}
                                  className="p-1.5 text-slate-400 hover:text-red-600"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'products' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveProduct}
            className="bg-white border border-slate-200 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-slate-900">
                {editingProductId ? 'Editar Produto' : 'Adicionar Novo Produto'}
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {!comprasHasItems && (
                  <button
                    type="button"
                    onClick={() => {
                      setImportSupplierId(DEFAULT_SUPPLIER_COMPRAS.id);
                      setShowBulkImport(true);
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 transition-colors"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    Importar itens do Setor de Compras
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowBulkImport((v) => !v)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors"
                >
                  <FileUp className="w-3.5 h-3.5" />
                  {showBulkImport ? 'Fechar importador CSV/Planilha' : 'Importar vários itens (CSV / Excel)'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4 space-y-1">
                <label htmlFor="prod-name" className="block text-xs font-semibold text-slate-700">
                  Nome do Produto
                </label>
                <input
                  id="prod-name"
                  type="text"
                  maxLength={120}
                  required
                  value={productName}
                  onChange={(e) => setProductName(e.target.value)}
                  placeholder="Ex.: BB1 (PEQUENA - ACOMPANHAMENTOS)"
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label htmlFor="prod-supplier" className="block text-xs font-semibold text-slate-700">
                  Fornecedor
                </label>
                <select
                  id="prod-supplier"
                  value={productSupplierId}
                  onChange={(e) => setProductSupplierId(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {supplierOptions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-1 space-y-1">
                <label htmlFor="prod-und" className="block text-xs font-semibold text-slate-700">
                  UND
                </label>
                <input
                  id="prod-und"
                  type="text"
                  maxLength={20}
                  required
                  value={productMeasure}
                  onChange={(e) => setProductMeasure(e.target.value.toUpperCase())}
                  className="w-full px-2.5 py-2 text-sm font-mono uppercase text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-2 space-y-1">
                <label htmlFor="prod-min" className="block text-xs font-semibold text-slate-700">
                  Estoque Mín.
                </label>
                <input
                  id="prod-min"
                  type="number"
                  min={0}
                  max={100000}
                  required
                  value={productMinStock}
                  onChange={(e) => setProductMinStock(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono text-right text-slate-900 bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="sm:col-span-2 flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSavingProduct}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  {editingProductId ? 'Atualizar' : 'Adicionar'}
                </button>
                {editingProductId && (
                  <button
                    type="button"
                    onClick={handleCancelProductEdit}
                    className="p-2 text-slate-500 hover:text-slate-900"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </form>

          {showBulkImport && (
            <div className="bg-white border border-blue-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <h3 className="text-sm font-bold text-slate-900">
                    Importar itens de outra aba da planilha ou CSV
                  </h3>
                  <p className="text-xs text-slate-600">
                    Copie as colunas Produto, UND e Estoque Mínimo do Excel/Google Sheets e cole abaixo, ou envie um arquivo CSV.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer shrink-0">
                  <FileUp className="w-3.5 h-3.5" />
                  Escolher arquivo CSV
                  <input
                    type="file"
                    accept=".csv,.txt"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 space-y-1">
                  <label htmlFor="import-supp" className="block text-xs font-semibold text-slate-700">
                    Vincular ao Fornecedor
                  </label>
                  <select
                    id="import-supp"
                    value={importSupplierId}
                    onChange={(e) => setImportSupplierId(e.target.value)}
                    className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg"
                  >
                    {supplierOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <textarea
                rows={5}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={'Exemplo:\nSACOLA KRAFT P,UND,200\nCOPO 300ML,PCT,50\nGUARDANAPO,CX,20'}
                className="w-full p-3 text-xs font-mono text-slate-900 bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-500"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-600">
                  {parsedImportPreview.length} {parsedImportPreview.length === 1 ? 'item detectado' : 'itens detectados'}
                </span>
                <button
                  type="button"
                  onClick={handleConfirmBulkImport}
                  disabled={isImporting || parsedImportPreview.length === 0}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" />
                  {isImporting ? 'Importando...' : `Importar ${parsedImportPreview.length} itens`}
                </button>
              </div>
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-slate-700">
                Catálogo cadastrado ({filteredProducts.length})
              </span>
              <select
                aria-label="Filtrar produtos por fornecedor"
                value={productFilterSupplierId}
                onChange={(e) => setProductFilterSupplierId(e.target.value)}
                className="px-3 py-1.5 text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="ALL">Todos os fornecedores</option>
                {supplierOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="bg-slate-100/90 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    <th className="py-3 px-4 w-16 text-right">Ordem</th>
                    <th className="py-3 px-4">Produto</th>
                    <th className="py-3 px-4">Fornecedor</th>
                    <th className="py-3 px-3 w-20 text-center">UND</th>
                    <th className="py-3 px-4 w-32 text-right">Estoque Mín.</th>
                    <th className="py-3 px-4 w-24">Status</th>
                    <th className="py-3 px-4 w-32 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 px-4 text-center text-sm text-slate-500">
                        Nenhum produto cadastrado para este filtro.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((product) => (
                      <tr key={product.id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500">
                          {product.sortOrder}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{product.name}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          {product.supplierName || 'Powerpack'}
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono text-xs text-slate-600">
                          {product.unitMeasure}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800">
                          {formatBrNumber(product.minStock)}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium">
                          <button
                            type="button"
                            onClick={() => handleToggleProductActive(product)}
                            className={
                              product.active
                                ? 'text-emerald-700 hover:underline'
                                : 'text-slate-400 hover:underline'
                            }
                          >
                            {product.active ? 'Ativo' : 'Arquivado'}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Editar ${product.name}`}
                              onClick={() => handleStartEditProduct(product)}
                              className="p-1.5 text-slate-500 hover:text-slate-900"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            {confirmDeleteProductId === product.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProduct(product.id)}
                                  className="px-2 py-1 text-xs font-semibold text-white bg-red-600 rounded"
                                >
                                  Excluir
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteProductId(null)}
                                  className="px-1.5 py-1 text-xs text-slate-500"
                                >
                                  Não
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                aria-label={`Excluir ${product.name}`}
                                onClick={() => setConfirmDeleteProductId(product.id)}
                                className="p-1.5 text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
