import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatBrNumber, formatDateTimeBr } from './stockMath';
import type { OrderCycle, Product, Unit } from '../types/inventory';

export interface PdfOrderRow {
  product: Product;
  calculatedTotal: number;
  finalTotal: number;
  isOverridden: boolean;
  qtyByUnitId: Record<string, number>;
}

interface DownloadPdfParams {
  supplierName: string;
  includeSupplierColumn: boolean;
  includedUnits: Unit[];
  pendingUnits: Unit[];
  rows: PdfOrderRow[];
  notes: string;
  orderCycle: OrderCycle | null;
}

function buildCompactUnitHeader(unit: Unit): string {
  const shortName = unit.name
    .replace(/^Fazenda Churrascada\s+/i, '')
    .replace(/^Patio Churrascada\s+/i, '')
    .replace(/^Jardim Churrascada\s+/i, '')
    .replace(/^Armaz[eé]m Churrascada\s+/i, '')
    .trim();
  if (!shortName || shortName.toUpperCase() === unit.code.toUpperCase()) {
    return unit.code;
  }
  return `${shortName}\n(${unit.code})`;
}

export function downloadConsolidatedOrderPdf(params: DownloadPdfParams): void {
  const {
    supplierName,
    includeSupplierColumn,
    includedUnits,
    pendingUnits,
    rows,
    notes,
    orderCycle,
  } = params;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 12;
  let cursorY = 14;

  // Cabeçalho
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(`PEDIDO CONSOLIDADO — ${supplierName.toUpperCase()}`, marginX, cursorY);

  cursorY += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const cycleLabel = orderCycle ? `Ciclo #${orderCycle.cycleNumber}` : 'Ciclo Atual';
  const generatedLabel = formatDateTimeBr(new Date());
  doc.text(
    `Emitido em ${generatedLabel}  ·  ${cycleLabel}  ·  ${includedUnits.length} unidade(s) atualizada(s)`,
    marginX,
    cursorY,
  );

  cursorY += 5;
  doc.setFontSize(8.5);
  doc.setTextColor(30, 41, 59);
  const includedText = `Unidades incluídas: ${includedUnits.map((u) => `${u.name} (${u.code})`).join(', ')}`;
  const includedLines = doc.splitTextToSize(includedText, pageWidth - marginX * 2) as string[];
  doc.text(includedLines, marginX, cursorY);
  cursorY += includedLines.length * 4;

  if (pendingUnits.length > 0) {
    doc.setTextColor(146, 64, 14);
    const pendingText = `Sem atualização neste ciclo (não incluídas): ${pendingUnits.map((u) => u.name).join(', ')}`;
    const pendingLines = doc.splitTextToSize(pendingText, pageWidth - marginX * 2) as string[];
    doc.text(pendingLines, marginX, cursorY);
    cursorY += pendingLines.length * 4;
  }

  if (notes.trim()) {
    doc.setTextColor(15, 23, 42);
    const notesLines = doc.splitTextToSize(
      `Observações: ${notes.trim()}`,
      pageWidth - marginX * 2,
    ) as string[];
    doc.text(notesLines, marginX, cursorY);
    cursorY += notesLines.length * 4;
  }

  cursorY += 2;

  const headRow: string[] = ['Produto'];
  if (includeSupplierColumn) {
    headRow.push('Fornecedor');
  }
  headRow.push('UND');
  for (const u of includedUnits) {
    headRow.push(buildCompactUnitHeader(u));
  }
  headRow.push('TOTAL PEDIR');

  const bodyRows = rows.map((row) => {
    const cells: string[] = [row.product.name];
    if (includeSupplierColumn) {
      cells.push(row.product.supplierName || 'Powerpack');
    }
    cells.push(row.product.unitMeasure);
    for (const u of includedUnits) {
      const qty = row.qtyByUnitId[u.id] ?? 0;
      cells.push(qty > 0 ? formatBrNumber(qty) : '—');
    }
    cells.push(
      row.isOverridden
        ? `${formatBrNumber(row.finalTotal)} *`
        : formatBrNumber(row.finalTotal),
    );
    return cells;
  });

  const unitTotals = includedUnits.map((u) =>
    rows.reduce((acc, r) => acc + (r.qtyByUnitId[u.id] ?? 0), 0),
  );
  const grandTotal = rows.reduce((acc, r) => acc + r.finalTotal, 0);

  const footRow: string[] = ['TOTAL GERAL'];
  if (includeSupplierColumn) {
    footRow.push('');
  }
  footRow.push('');
  for (const total of unitTotals) {
    footRow.push(total > 0 ? formatBrNumber(total) : '—');
  }
  footRow.push(formatBrNumber(grandTotal));

  const fixedColsBeforeUnits = includeSupplierColumn ? 3 : 2;
  const undColIndex = includeSupplierColumn ? 2 : 1;
  const totalColIndex = headRow.length - 1;

  const columnStyles: Record<
    number,
    { halign?: 'left' | 'center' | 'right'; cellWidth?: number; fontStyle?: 'bold' | 'normal'; fillColor?: [number, number, number] }
  > = {
    0: { halign: 'left', cellWidth: includeSupplierColumn ? 54 : 68, fontStyle: 'bold' },
    [undColIndex]: { halign: 'center', cellWidth: 14 },
    [totalColIndex]: {
      halign: 'right',
      cellWidth: 24,
      fontStyle: 'bold',
      fillColor: [239, 246, 255],
    },
  };

  if (includeSupplierColumn) {
    columnStyles[1] = { halign: 'left', cellWidth: 28 };
  }

  for (let i = 0; i < includedUnits.length; i += 1) {
    columnStyles[fixedColsBeforeUnits + i] = { halign: 'right' };
  }

  autoTable(doc, {
    startY: cursorY,
    margin: { left: marginX, right: marginX, bottom: 14 },
    head: [headRow],
    body: bodyRows,
    foot: [footRow],
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: includedUnits.length > 5 ? 7.5 : 8.5,
      cellPadding: { top: 2.2, right: 2.2, bottom: 2.2, left: 2.2 },
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles,
    didDrawPage: (data) => {
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Churrascada Estoque · Página ${data.pageNumber}`,
        marginX,
        pageHeight - 6,
      );
    },
  });

  const slugSupplier = supplierName
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'fornecedor';
  const dateSlug = new Date().toISOString().slice(0, 10);
  doc.save(`pedido_${slugSupplier}_${dateSlug}.pdf`);
}
