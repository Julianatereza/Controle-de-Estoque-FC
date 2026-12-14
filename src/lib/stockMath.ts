import type { StockStatus } from '../types/inventory';

export interface DefaultUnitSeed {
  id: string;
  name: string;
  code: string;
}

export interface DefaultProductSeed {
  id: string;
  name: string;
  unitMeasure: string;
  minStock: number;
  sortOrder: number;
  supplierId: string;
  supplierName: string;
}

export const DEFAULT_SUPPLIER_POWERPACK = {
  id: 'powerpack',
  name: 'Powerpack',
  whatsapp: '',
  notes: 'Fornecedor padrão de embalagens Powerpack',
};

export const DEFAULT_SUPPLIER_COMPRAS = {
  id: 'setor_compras',
  name: 'Setor de Compras',
  whatsapp: '',
  notes: 'Itens solicitados diretamente ao Setor de Compras',
};

export const RECIFE_UNIT_ID = 'fazenda_churrascada_recife';

export const DEFAULT_CHURRASCADA_UNITS: DefaultUnitSeed[] = [
  { id: 'patio_churrascada_tambore', name: 'Patio Churrascada Tamboré', code: 'PCT' },
  { id: 'fazenda_churrascada_morumbi', name: 'Fazenda Churrascada Morumbi', code: 'FCM' },
  { id: 'fazenda_churrascada_agua_branca', name: 'Fazenda Churrascada Água Branca', code: 'FCAB' },
  { id: RECIFE_UNIT_ID, name: 'Fazenda Churrascada Recife', code: 'FCR' },
  { id: 'jardim_churrascada_ibira', name: 'Jardim Churrascada Ibira', code: 'JCI' },
  { id: 'jardim_churrascada_savassi', name: 'Jardim Churrascada Savassi', code: 'JCS' },
  { id: 'armazem_churrascada_mooca', name: 'Armazém Churrascada Mooca', code: 'ACM' },
];

export const DEFAULT_RECIFE_MIN_STOCKS: Record<string, number> = {
  bb1_acompanhamentos: 700,
  bb2_saladas: 500,
  bb3_executivo: 600,
  bb4_frituras_combos: 700,
  selada_com_tampa: 1000,
  caixa_burger: 250,
  divisor_dupla_bb4: 300,
};

export const DEFAULT_POWERPACK_PRODUCTS: DefaultProductSeed[] = [
  {
    id: 'bb1_acompanhamentos',
    name: 'BB1 (PEQUENA - ACOMPANHAMENTOS)',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 1,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'bb2_saladas',
    name: 'BB2 (GRANDE - SALADAS)',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 2,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'bb3_executivo',
    name: 'BB3 (PEQUENA - EXECUTIVO)',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 3,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'bb4_frituras_combos',
    name: 'BB4 (FURADA - FRITURAS E COMBOS)',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 4,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'selada_com_tampa',
    name: 'SELADA COM TAMPA',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 5,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'grade_para_selada',
    name: 'GRADE PARA SELADA',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 6,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'caixa_burger',
    name: 'CAIXA BURGER',
    unitMeasure: 'UND',
    minStock: 50,
    sortOrder: 7,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
  {
    id: 'divisor_dupla_bb4',
    name: 'DIVISÓRIO DUPLA PARA BB4',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 8,
    supplierId: 'powerpack',
    supplierName: 'Powerpack',
  },
];

export const DEFAULT_SETOR_COMPRAS_PRODUCTS: DefaultProductSeed[] = [
  {
    id: 'sc_sacola_kraft_logo_fazenda',
    name: 'SACOLA KRAFT LOGO FAZENDA',
    unitMeasure: 'FARDO',
    minStock: 2,
    sortOrder: 9,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_sacola_plastica_branca_30x40',
    name: 'SACOLA PLÁSTICA BRANCA 30X40',
    unitMeasure: 'KG',
    minStock: 5,
    sortOrder: 10,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_pote_75ml_cx_1500',
    name: 'POTE 75ML CX C/ 1500 UND',
    unitMeasure: 'CX',
    minStock: 2,
    sortOrder: 11,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_tampa_pote_75ml_cx_3000',
    name: 'TAMPA POTE 75ML CX C/ 3000UND',
    unitMeasure: 'CX',
    minStock: 2,
    sortOrder: 12,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_pote_tampa_250ml_cx_500',
    name: 'POTE C/ TAMPA 250ML CX C/ 500 UND',
    unitMeasure: 'CX',
    minStock: 2,
    sortOrder: 13,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_lacre_fazenda',
    name: 'LACRE FAZENDA',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 14,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_saco_cristal_15x20cm',
    name: 'SACO CRISTAL 15X20CM',
    unitMeasure: 'UND',
    minStock: 100,
    sortOrder: 15,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_growler_chopp_1l',
    name: 'GROWLER PARA CHOPP 1 L',
    unitMeasure: 'UND',
    minStock: 20,
    sortOrder: 16,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_garrafa_transparente_350ml',
    name: 'GARRAFA TRANSPARENTE C/ TAMPA 350 ML',
    unitMeasure: 'UND',
    minStock: 50,
    sortOrder: 17,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_grampeador_grande',
    name: 'GRAMPEADOR GRANDE',
    unitMeasure: 'UND',
    minStock: 2,
    sortOrder: 18,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_grampo',
    name: 'GRAMPO',
    unitMeasure: 'CX',
    minStock: 2,
    sortOrder: 19,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
  {
    id: 'sc_caneta_permanente',
    name: 'CANETA PERMANENTE',
    unitMeasure: 'UND',
    minStock: 5,
    sortOrder: 20,
    supplierId: 'setor_compras',
    supplierName: 'Setor de Compras',
  },
];

export interface ParsedImportProduct {
  name: string;
  unitMeasure: string;
  minStock: number;
}

export function parseSpreadsheetImportRows(rawText: string): ParsedImportProduct[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const results: ParsedImportProduct[] = [];

  for (const line of lines) {
    // Suporta TAB (colado direto do Excel/Sheets), ponto-e-vírgula ou vírgula
    let cols: string[];
    if (line.includes('\t')) {
      cols = line.split('\t').map((c) => c.trim());
    } else if (line.includes(';')) {
      cols = line.split(';').map((c) => c.trim());
    } else {
      cols = line.split(',').map((c) => c.trim());
    }

    // Remove colunas vazias iniciais (comum no CSV exportado da planilha com coluna A vazia)
    while (cols.length > 0 && cols[0] === '') {
      cols.shift();
    }

    if (cols.length === 0) continue;

    const firstCol = cols[0].replace(/^"|"$/g, '').trim();
    const upperFirst = firstCol.toUpperCase();

    // Ignora cabeçalhos e linhas informativas da planilha
    if (
      !firstCol ||
      upperFirst === 'PRODUTO' ||
      upperFirst.startsWith('CONTAGEM DE ESTOQUE') ||
      upperFirst.startsWith('PASSO 1') ||
      upperFirst.startsWith('TOTAL DE ITENS') ||
      /^\d+$/.test(firstCol)
    ) {
      continue;
    }

    const secondCol = (cols[1] || 'UND').replace(/^"|"$/g, '').trim().toUpperCase();
    const thirdColRaw = (cols[2] || '100').replace(/^"|"$/g, '').trim();

    // Trata caso onde usuário colou "Produto ; EstoqueMínimo" sem UND no meio
    let unitMeasure = 'UND';
    let minStock = 100;

    if (/^\d[\d.]*$/.test(secondCol)) {
      minStock = Number(secondCol.replace(/\./g, '')) || 0;
    } else {
      unitMeasure = secondCol.slice(0, 20) || 'UND';
      const parsedMin = Number(thirdColRaw.replace(/\./g, '').replace(/[^\d]/g, ''));
      minStock = Number.isNaN(parsedMin) ? 100 : parsedMin;
    }

    results.push({
      name: firstCol.slice(0, 120),
      unitMeasure,
      minStock: Math.max(0, Math.min(100000, Math.floor(minStock))),
    });
  }

  return results;
}

export function normalizeWhatsAppDigits(raw: string): string {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length >= 10 && digits.length <= 11 && !digits.startsWith('55')) {
    return `55${digits}`;
  }
  return digits;
}

export function computeStockStatus(
  minStock: number,
  rawCount: number | null,
): {
  hasCount: boolean;
  currentCount: number;
  status: StockStatus;
  qtyToOrder: number;
} {
  if (rawCount === null || Number.isNaN(rawCount) || rawCount < 0) {
    return {
      hasCount: false,
      currentCount: 0,
      status: 'SEM CONTAGEM',
      qtyToOrder: 0,
    };
  }

  const normalizedCount = Math.floor(rawCount);
  const normalizedMin = Math.max(0, Math.floor(minStock));

  if (normalizedCount < normalizedMin) {
    return {
      hasCount: true,
      currentCount: normalizedCount,
      status: 'PEDIR',
      qtyToOrder: normalizedMin - normalizedCount,
    };
  }

  return {
    hasCount: true,
    currentCount: normalizedCount,
    status: 'OK',
    qtyToOrder: 0,
  };
}

export function buildUnitMinStockMap(
  overrides: Array<{ unitId: string; productId: string; minStock: number }>,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const item of overrides) {
    map.set(`${item.unitId}__${item.productId}`, Math.max(0, Math.floor(item.minStock)));
  }
  return map;
}

export function getEffectiveMinStock(
  unitId: string,
  product: { id: string; minStock: number },
  minStockMap: Map<string, number>,
): number {
  const override = minStockMap.get(`${unitId}__${product.id}`);
  return override !== undefined ? override : Math.max(0, Math.floor(product.minStock));
}

export function formatBrNumber(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

export function formatDateTimeBr(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) {
    return '—';
  }
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatRelativeTimeBr(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) {
    return 'Nunca atualizado';
  }
  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Agora mesmo';
  if (diffMin < 60) return `Há ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Há ${diffHours} h`;
  const diffDays = Math.floor(diffHours / 24);
  return `Há ${diffDays} dia${diffDays > 1 ? 's' : ''}`;
}

export function buildSafeDocId(prefix: string): string {
  const cleanPrefix = prefix
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36);
  return `${cleanPrefix || 'item'}_${ts}_${rand}`;
}

export function sanitizeUnitCode(name: string): string {
  const cleaned = name
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]+/g, '')
    .slice(0, 8);
  return cleaned || 'UN01';
}

export function isUnitUpdatedInCycle(
  unit: { id: string; countedItems: number; lastCountByUid?: string; lastCountAt?: Date | null },
  unitEntries: Array<{ hasCount: boolean; updatedAt?: Date | null }>,
  orderCycle: { startedAt: Date } | null,
): boolean {
  const realCounted = unitEntries.filter((e) => e.hasCount).length;
  const hasAnySavedCount = realCounted > 0 || unit.countedItems > 0;
  if (!hasAnySavedCount) {
    return false;
  }

  if (!orderCycle) {
    // Sem ciclo manual iniciado: considera atualizada qualquer unidade com contagem salva
    return true;
  }

  const thresholdMs = orderCycle.startedAt.getTime() - 2000;
  const unitUpdatedMs = unit.lastCountAt ? unit.lastCountAt.getTime() : 0;
  if (unitUpdatedMs >= thresholdMs && Boolean(unit.lastCountByUid)) {
    return true;
  }

  return unitEntries.some(
    (e) => e.hasCount && e.updatedAt && e.updatedAt.getTime() >= thresholdMs,
  );
}

