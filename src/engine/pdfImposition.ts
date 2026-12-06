import {
  PDFDocument,
  PDFName,
  degrees,
  rgb,
  type PDFEmbeddedPage,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import type {
  DuplexMode,
  GeneratedPrintJob,
  ImpositionProgress,
  Orientation,
  PageRangeMode,
  PageRangeResult,
  PaperSize,
  PaperTray,
  PlannedOutputSide,
  PricingConfig,
  PrintSettings,
  QueueItem,
  SheetPlan,
  SheetSlot,
} from '../types/print';
import { normalizeDigits } from '../utils/security';
import { renderPdfPageGrayscaleJpegBytes } from './pdfRenderer';

// Exact ISO 216 paper dimensions in PDF points (1 pt = 1/72 inch)
export const PAPER_DIMENSIONS_PT: Record<PaperSize, { width: number; height: number }> = {
  A4: { width: 595.28, height: 841.89 },
  A3: { width: 841.89, height: 1190.55 },
  A5: { width: 419.53, height: 595.28 },
};

export const TRAY_LABELS: Record<PaperTray, string> = {
  auto: 'تلقائي (Auto)',
  tray1: 'الدرج العلوي / اليدوي (Tray 1)',
  tray2: 'الدرج الرئيسي (Tray 2)',
};

export const DUPLEX_LABELS: Record<DuplexMode, string> = {
  simplex: 'وجه واحد (Simplex)',
  'duplex-long': 'وجهين — قلب الحافة الطويلة',
  'duplex-short': 'وجهين — قلب الحافة القصيرة',
};

export function getEffectiveSheetDimensions(
  paperSize: PaperSize,
  orientation: Orientation,
  layout: PrintSettings['layout']
): { width: number; height: number; effectiveOrientation: Orientation } {
  const base = PAPER_DIMENSIONS_PT[paperSize];
  // Booklet saddle-stitch always places two half-pages side-by-side on a landscape sheet
  const effectiveOrientation: Orientation =
    layout === 'booklet' ? 'landscape' : orientation;

  if (effectiveOrientation === 'landscape') {
    return {
      width: Math.max(base.width, base.height),
      height: Math.min(base.width, base.height),
      effectiveOrientation,
    };
  }
  return {
    width: Math.min(base.width, base.height),
    height: Math.max(base.width, base.height),
    effectiveOrientation,
  };
}

/**
 * Parse page ranges supporting:
 * - all / odd / even / custom
 * - Arabic-Indic digits (١-٥، ٨) and Arabic commas (،)
 * - Ranges like "1-5, 8, 12-20", reversed "5-1", open "10-" or "-4"
 */
export function parsePageRange(
  totalPages: number,
  mode: PageRangeMode,
  customRange: string
): PageRangeResult {
  const safeTotal = Math.max(1, totalPages);

  if (mode === 'all') {
    const pages = Array.from({ length: safeTotal }, (_, i) => i + 1);
    return {
      pages,
      invalidTokens: [],
      summary: `كل الصفحات (1-${safeTotal})`,
      isValid: true,
    };
  }

  if (mode === 'odd') {
    const pages: number[] = [];
    for (let p = 1; p <= safeTotal; p += 2) pages.push(p);
    return {
      pages,
      invalidTokens: [],
      summary: `فردية فقط (${pages.length} ص)`,
      isValid: pages.length > 0,
    };
  }

  if (mode === 'even') {
    const pages: number[] = [];
    for (let p = 2; p <= safeTotal; p += 2) pages.push(p);
    return {
      pages,
      invalidTokens: [],
      summary:
        pages.length > 0
          ? `زوجية فقط (${pages.length} ص)`
          : 'لا توجد صفحات زوجية في هذا الملف',
      isValid: pages.length > 0,
    };
  }

  // Custom mode
  const normalized = normalizeDigits(customRange)
    .replace(/[،;؛]+/g, ',')
    .replace(/[–—−]/g, '-')
    .trim();

  if (!normalized) {
    // Empty custom box gently falls back to full range for preview, marked invalid only if needed
    const pages = Array.from({ length: safeTotal }, (_, i) => i + 1);
    return {
      pages,
      invalidTokens: [],
      summary: `كل الصفحات (1-${safeTotal})`,
      isValid: true,
    };
  }

  const tokens = normalized
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const pages: number[] = [];
  const invalidTokens: string[] = [];

  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      const n = parseInt(token, 10);
      if (n >= 1 && n <= safeTotal) {
        pages.push(n);
      } else {
        invalidTokens.push(token);
      }
      continue;
    }

    const rangeMatch = token.match(/^(\d*)\s*-\s*(\d*)$/);
    if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
      const rawStart = rangeMatch[1] ? parseInt(rangeMatch[1], 10) : 1;
      const rawEnd = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : safeTotal;

      if (
        Number.isNaN(rawStart) ||
        Number.isNaN(rawEnd) ||
        rawStart < 1 ||
        rawEnd < 1 ||
        (rawStart > safeTotal && rawEnd > safeTotal)
      ) {
        invalidTokens.push(token);
        continue;
      }

      const start = Math.max(1, Math.min(rawStart, safeTotal));
      const end = Math.max(1, Math.min(rawEnd, safeTotal));
      if (rawStart > safeTotal || rawEnd > safeTotal) {
        invalidTokens.push(token);
      }

      if (start <= end) {
        for (let p = start; p <= end; p++) pages.push(p);
      } else {
        for (let p = start; p >= end; p--) pages.push(p);
      }
      continue;
    }

    invalidTokens.push(token);
  }

  if (pages.length === 0) {
    return {
      pages: [],
      invalidTokens: invalidTokens.length ? invalidTokens : [normalized],
      summary: 'نطاق غير صالح',
      isValid: false,
    };
  }

  const displayRaw =
    normalized.length > 22 ? `${normalized.slice(0, 20)}…` : normalized;
  return {
    pages,
    invalidTokens,
    summary: `نطاق: ${displayRaw}`,
    isValid: true,
  };
}

/**
 * Pure deterministic imposition planner used by BOTH the live preview stage
 * and the pdf-lib PDF builder so preview === generated output 100%.
 */
export function buildSheetPlan(
  totalPages: number,
  settings: PrintSettings
): SheetPlan {
  const range = parsePageRange(
    totalPages,
    settings.pageRangeMode,
    settings.customRange
  );
  const selectedPages = range.pages;
  const copies = Math.max(1, Math.min(999, Math.floor(settings.copies || 1)));
  const { width: sheetWidthPt, height: sheetHeightPt, effectiveOrientation } =
    getEffectiveSheetDimensions(
      settings.paperSize,
      settings.orientation,
      settings.layout
    );

  const isBooklet = settings.layout === 'booklet';
  const isDuplex = isBooklet || settings.duplex !== 'simplex';
  const sidesPerCopy: PlannedOutputSide[] = [];

  if (selectedPages.length === 0) {
    return {
      selectedPages: [],
      paddedPageCount: 0,
      blankSlotsAdded: 0,
      sidesPerCopy: [],
      physicalSheetsPerCopy: 0,
      needsDuplexCopyPadding: false,
      totalOutputPdfPages: 0,
      totalPhysicalSheets: 0,
      effectiveOrientation,
      sheetWidthPt,
      sheetHeightPt,
      isBooklet,
    };
  }

  let paddedPageCount = selectedPages.length;
  let blankSlotsAdded = 0;

  if (settings.layout === '1-up') {
    selectedPages.forEach((p, idx) => {
      const physicalSheetNumber = isDuplex ? Math.floor(idx / 2) + 1 : idx + 1;
      const face: 'front' | 'back' =
        isDuplex && idx % 2 === 1 ? 'back' : 'front';
      sidesPerCopy.push({
        sideIndex: idx,
        physicalSheetNumber,
        face,
        cols: 1,
        rows: 1,
        slots: [{ pageNumber: p, col: 0, row: 0 }],
        sheetWidthPt,
        sheetHeightPt,
        effectiveOrientation,
      });
    });
  } else if (settings.layout === '2-up') {
    const isLandscape = effectiveOrientation === 'landscape';
    const cols = isLandscape ? 2 : 1;
    const rows = isLandscape ? 1 : 2;
    const perSide = 2;
    paddedPageCount = Math.ceil(selectedPages.length / perSide) * perSide;
    blankSlotsAdded = paddedPageCount - selectedPages.length;

    for (let i = 0; i < paddedPageCount; i += perSide) {
      const sideIndex = i / perSide;
      const pA = selectedPages[i] ?? null;
      const pB = selectedPages[i + 1] ?? null;
      const physicalSheetNumber = isDuplex
        ? Math.floor(sideIndex / 2) + 1
        : sideIndex + 1;
      const face: 'front' | 'back' =
        isDuplex && sideIndex % 2 === 1 ? 'back' : 'front';

      let slots: SheetSlot[];
      if (isLandscape) {
        // RTL reading order puts first page on RIGHT (col 1), second on LEFT (col 0)
        if (settings.bindingDirection === 'rtl') {
          slots = [
            { pageNumber: pB, col: 0, row: 0 },
            { pageNumber: pA, col: 1, row: 0 },
          ];
        } else {
          slots = [
            { pageNumber: pA, col: 0, row: 0 },
            { pageNumber: pB, col: 1, row: 0 },
          ];
        }
      } else {
        // Stacked top -> bottom on portrait sheet
        slots = [
          { pageNumber: pA, col: 0, row: 0 },
          { pageNumber: pB, col: 0, row: 1 },
        ];
      }

      sidesPerCopy.push({
        sideIndex,
        physicalSheetNumber,
        face,
        cols,
        rows,
        slots,
        sheetWidthPt,
        sheetHeightPt,
        effectiveOrientation,
      });
    }
  } else if (settings.layout === '4-up') {
    const cols = 2;
    const rows = 2;
    const perSide = 4;
    paddedPageCount = Math.ceil(selectedPages.length / perSide) * perSide;
    blankSlotsAdded = paddedPageCount - selectedPages.length;

    for (let i = 0; i < paddedPageCount; i += perSide) {
      const sideIndex = i / perSide;
      const p1 = selectedPages[i] ?? null;
      const p2 = selectedPages[i + 1] ?? null;
      const p3 = selectedPages[i + 2] ?? null;
      const p4 = selectedPages[i + 3] ?? null;
      const physicalSheetNumber = isDuplex
        ? Math.floor(sideIndex / 2) + 1
        : sideIndex + 1;
      const face: 'front' | 'back' =
        isDuplex && sideIndex % 2 === 1 ? 'back' : 'front';

      const slots: SheetSlot[] =
        settings.bindingDirection === 'rtl'
          ? [
              { pageNumber: p2, col: 0, row: 0 },
              { pageNumber: p1, col: 1, row: 0 },
              { pageNumber: p4, col: 0, row: 1 },
              { pageNumber: p3, col: 1, row: 1 },
            ]
          : [
              { pageNumber: p1, col: 0, row: 0 },
              { pageNumber: p2, col: 1, row: 0 },
              { pageNumber: p3, col: 0, row: 1 },
              { pageNumber: p4, col: 1, row: 1 },
            ];

      sidesPerCopy.push({
        sideIndex,
        physicalSheetNumber,
        face,
        cols,
        rows,
        slots,
        sheetWidthPt,
        sheetHeightPt,
        effectiveOrientation,
      });
    }
  } else {
    // SADDLE-STITCH BOOKLET IMPOSITION (padded to multiples of 4)
    paddedPageCount = Math.max(4, Math.ceil(selectedPages.length / 4) * 4);
    blankSlotsAdded = paddedPageCount - selectedPages.length;
    const padded: Array<number | null> = Array.from(
      { length: paddedPageCount },
      (_, idx) => selectedPages[idx] ?? null
    );
    const numSheets = paddedPageCount / 4;

    for (let k = 0; k < numSheets; k++) {
      const lowOuter = padded[2 * k]; // e.g., Page 1 (front cover when k=0)
      const highOuter = padded[paddedPageCount - 1 - 2 * k]; // e.g., Page M (back cover when k=0)
      const lowInner = padded[2 * k + 1]; // e.g., Page 2
      const highInner = padded[paddedPageCount - 2 - 2 * k]; // e.g., Page M-1

      const sheetNum = k + 1;

      if (settings.bindingDirection === 'rtl') {
        // Arabic Right-Bound Booklet (تجليد يمين):
        // Fold covers outward -> Left half has spine on its RIGHT edge (= Front Cover Page 1!)
        // Front side: [LEFT: Page 1, RIGHT: Page M]
        // Back side (flipped on short edge): [LEFT: Page M-1, RIGHT: Page 2]
        sidesPerCopy.push({
          sideIndex: k * 2,
          physicalSheetNumber: sheetNum,
          face: 'front',
          cols: 2,
          rows: 1,
          slots: [
            {
              pageNumber: lowOuter,
              col: 0,
              row: 0,
              role: k === 0 ? 'cover-front' : 'inner',
            },
            {
              pageNumber: highOuter,
              col: 1,
              row: 0,
              role: k === 0 ? 'cover-back' : 'inner',
            },
          ],
          sheetWidthPt,
          sheetHeightPt,
          effectiveOrientation: 'landscape',
        });

        sidesPerCopy.push({
          sideIndex: k * 2 + 1,
          physicalSheetNumber: sheetNum,
          face: 'back',
          cols: 2,
          rows: 1,
          rotate180: settings.rotateBackSide180,
          slots: [
            { pageNumber: highInner, col: 0, row: 0, role: 'inner' },
            { pageNumber: lowInner, col: 1, row: 0, role: 'inner' },
          ],
          sheetWidthPt,
          sheetHeightPt,
          effectiveOrientation: 'landscape',
        });
      } else {
        // English Left-Bound Booklet (تجليد شمال):
        // Fold covers outward -> Right half has spine on its LEFT edge (= Front Cover Page 1!)
        // Front side: [LEFT: Page M, RIGHT: Page 1]
        // Back side (flipped on short edge): [LEFT: Page 2, RIGHT: Page M-1]
        sidesPerCopy.push({
          sideIndex: k * 2,
          physicalSheetNumber: sheetNum,
          face: 'front',
          cols: 2,
          rows: 1,
          slots: [
            {
              pageNumber: highOuter,
              col: 0,
              row: 0,
              role: k === 0 ? 'cover-back' : 'inner',
            },
            {
              pageNumber: lowOuter,
              col: 1,
              row: 0,
              role: k === 0 ? 'cover-front' : 'inner',
            },
          ],
          sheetWidthPt,
          sheetHeightPt,
          effectiveOrientation: 'landscape',
        });

        sidesPerCopy.push({
          sideIndex: k * 2 + 1,
          physicalSheetNumber: sheetNum,
          face: 'back',
          cols: 2,
          rows: 1,
          rotate180: settings.rotateBackSide180,
          slots: [
            { pageNumber: lowInner, col: 0, row: 0, role: 'inner' },
            { pageNumber: highInner, col: 1, row: 0, role: 'inner' },
          ],
          sheetWidthPt,
          sheetHeightPt,
          effectiveOrientation: 'landscape',
        });
      }
    }
  }

  const physicalSheetsPerCopy = isBooklet
    ? sidesPerCopy.length / 2
    : isDuplex
      ? Math.ceil(sidesPerCopy.length / 2)
      : sidesPerCopy.length;

  // If duplex + multiple copies + odd number of sides per copy, pad 1 blank back page between copies
  // so copy #2 never starts on the back face of copy #1!
  const needsDuplexCopyPadding =
    isDuplex && !isBooklet && copies > 1 && sidesPerCopy.length % 2 === 1;

  const totalOutputPdfPages =
    sidesPerCopy.length * copies + (needsDuplexCopyPadding ? copies - 1 : 0);

  return {
    selectedPages,
    paddedPageCount,
    blankSlotsAdded,
    sidesPerCopy,
    physicalSheetsPerCopy,
    needsDuplexCopyPadding,
    totalOutputPdfPages,
    totalPhysicalSheets: physicalSheetsPerCopy * copies,
    effectiveOrientation,
    sheetWidthPt,
    sheetHeightPt,
    isBooklet,
  };
}

/**
 * Draw an embedded vector PDF page centered and aspect-fitted inside a target slot box,
 * accurately respecting source /Rotate flags (0, 90, 180, 270).
 */
function drawEmbeddedPageInBox(
  outPage: PDFPage,
  embedded: PDFEmbeddedPage,
  srcRotationDeg: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): void {
  const rot = ((srcRotationDeg % 360) + 360) % 360;
  const rawW = embedded.width || 1;
  const rawH = embedded.height || 1;

  const isSwap = rot === 90 || rot === 270;
  const visualW = isSwap ? rawH : rawW;
  const visualH = isSwap ? rawW : rawH;

  const scale = Math.min(boxW / visualW, boxH / visualH);
  const drawW = rawW * scale;
  const drawH = rawH * scale;
  const finalVisW = visualW * scale;
  const finalVisH = visualH * scale;

  const left = boxX + (boxW - finalVisW) / 2;
  const bottom = boxY + (boxH - finalVisH) / 2;

  if (rot === 0) {
    outPage.drawPage(embedded, { x: left, y: bottom, width: drawW, height: drawH });
  } else if (rot === 90) {
    // PDF /Rotate 90 means clockwise 90deg -> in pdf-lib degrees(-90)
    outPage.drawPage(embedded, {
      x: left,
      y: bottom + drawW,
      width: drawW,
      height: drawH,
      rotate: degrees(-90),
    });
  } else if (rot === 180) {
    outPage.drawPage(embedded, {
      x: left + drawW,
      y: bottom + drawH,
      width: drawW,
      height: drawH,
      rotate: degrees(180),
    });
  } else if (rot === 270) {
    outPage.drawPage(embedded, {
      x: left + drawH,
      y: bottom,
      width: drawW,
      height: drawH,
      rotate: degrees(90),
    });
  } else {
    outPage.drawPage(embedded, { x: left, y: bottom, width: drawW, height: drawH });
  }
}

function drawImageInBox(
  outPage: PDFPage,
  image: PDFImage,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number
): void {
  const imgW = image.width || 1;
  const imgH = image.height || 1;
  const scale = Math.min(boxW / imgW, boxH / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  const x = boxX + (boxW - w) / 2;
  const y = boxY + (boxH - h) / 2;
  outPage.drawImage(image, { x, y, width: w, height: h });
}

function drawSlotGuides(
  outPage: PDFPage,
  side: PlannedOutputSide,
  isBooklet: boolean
): void {
  const { sheetWidthPt: W, sheetHeightPt: H, cols, rows } = side;
  const lineColor = rgb(0.75, 0.78, 0.82);

  if (isBooklet) {
    // Crisp fold tick marks at top and bottom of center spine + ultra-subtle dashed line
    const midX = W / 2;
    outPage.drawLine({
      start: { x: midX, y: H - 18 },
      end: { x: midX, y: H - 4 },
      thickness: 0.75,
      color: rgb(0.45, 0.49, 0.55),
    });
    outPage.drawLine({
      start: { x: midX, y: 4 },
      end: { x: midX, y: 18 },
      thickness: 0.75,
      color: rgb(0.45, 0.49, 0.55),
    });
    for (let y = 26; y < H - 26; y += 14) {
      outPage.drawLine({
        start: { x: midX, y },
        end: { x: midX, y: Math.min(y + 5, H - 26) },
        thickness: 0.4,
        color: lineColor,
      });
    }
    return;
  }

  if (cols === 2) {
    outPage.drawLine({
      start: { x: W / 2, y: 12 },
      end: { x: W / 2, y: H - 12 },
      thickness: 0.5,
      color: lineColor,
    });
  }
  if (rows === 2) {
    outPage.drawLine({
      start: { x: 12, y: H / 2 },
      end: { x: W - 12, y: H / 2 },
      thickness: 0.5,
      color: lineColor,
    });
  }
}

/**
 * Render an optional Arabic RTL Job Ticket receipt page onto high-DPI canvas
 * and embed into pdf-lib so Arabic font shaping is razor sharp offline.
 */
async function renderJobTicketCanvasJpeg(
  jobId: string,
  items: QueueItem[],
  summaryLines: string[],
  totalPhysicalSheets: number,
  totalOutputPages: number,
  totalCost: number,
  currencyLabel: string
): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754; // A4 @ 150dpi
  const ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header bar
  ctx.fillStyle = '#0067C0';
  ctx.fillRect(0, 0, canvas.width, 190);

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 54px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText('ALG | PRINT', 1160, 92);

  ctx.font = '600 28px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillStyle = '#DCEEFF';
  ctx.fillText('تذكرة أمر الطباعة — JOB TICKET', 1160, 145);

  ctx.textAlign = 'left';
  ctx.font = '600 24px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(`#${jobId}`, 80, 92);
  ctx.fillStyle = '#DCEEFF';
  ctx.fillText(new Date().toLocaleString('ar-EG'), 80, 138);

  // Metric boxes
  const boxes = [
    { label: 'عدد الملفات', value: String(items.length) },
    { label: 'صفحات الـ PDF الناتج', value: String(totalOutputPages) },
    { label: 'الأوراق الفعلية', value: String(totalPhysicalSheets) },
    { label: 'الإجمالي', value: `${totalCost.toFixed(2)} ${currencyLabel}` },
  ];
  const boxW = 250;
  const gap = 26;
  const startX = 80;
  boxes.forEach((b, i) => {
    const x = startX + i * (boxW + gap);
    ctx.fillStyle = '#F3F6FA';
    ctx.fillRect(x, 240, boxW, 130);
    ctx.strokeStyle = '#D5DFEC';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 240, boxW, 130);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#525B67';
    ctx.font = '600 22px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(b.label, x + boxW / 2, 286);

    ctx.fillStyle = '#0067C0';
    ctx.font = 'bold 34px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(b.value, x + boxW / 2, 340);
  });

  // Details list
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1A1D21';
  ctx.font = 'bold 30px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText('تفاصيل ملفات الطابور وإعدادات الدرج:', 1160, 445);

  ctx.strokeStyle = '#0067C0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(80, 465);
  ctx.lineTo(1160, 465);
  ctx.stroke();

  let y = 520;
  ctx.font = '500 23px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  for (const line of summaryLines) {
    if (y > 1580) break;
    ctx.fillStyle = line.startsWith('•') ? '#1A1D21' : '#525B67';
    ctx.font = line.startsWith('•')
      ? 'bold 25px Cairo, "Segoe UI", Tahoma, Arial, sans-serif'
      : '500 21px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
    ctx.fillText(line.slice(0, 92), 1150, y);
    y += line.startsWith('•') ? 38 : 34;
  }

  // Footer
  ctx.strokeStyle = '#DCE2EA';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(80, 1650);
  ctx.lineTo(1160, 1650);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#525B67';
  ctx.font = '600 22px Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  ctx.fillText(
    'برمجة ودعم فني : م / وائل الجمال | تليفون : 01222355769',
    canvas.width / 2,
    1700
  );

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Ticket encode failed'))),
      'image/jpeg',
      0.88
    )
  );
  canvas.width = 0;
  canvas.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

const yieldFrame = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

/**
 * Generates a REAL, multi-page imposed output PDF Blob using pdf-lib.
 * Reuses embedded source pages across all copies so large 30+ page jobs stay fast & crisp.
 * Fixes the blank 1/1 HTML window.print() bug permanently!
 */
export async function generateImposedPdf(
  items: QueueItem[],
  pricing: PricingConfig,
  totalCost: number,
  onProgress?: (p: ImpositionProgress) => void
): Promise<GeneratedPrintJob> {
  if (items.length === 0) {
    throw new Error('طابور الطباعة فارغ. أضف ملفاً واحداً على الأقل.');
  }

  const jobId = `ALG-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const outDoc = await PDFDocument.create();

  const summaryLines: string[] = [];
  const traySet = new Set<string>();
  const duplexSet = new Set<string>();
  let totalPhysicalSheets = 0;
  let hasBooklet = false;

  onProgress?.({
    phase: 'preparing',
    percent: 4,
    message: 'جاري تهيئة محرك PDF وفحص طابور الطباعة...',
    currentFileIndex: 0,
    totalFiles: items.length,
    currentFileName: items[0].name,
  });
  await yieldFrame();

  // Compute total work units for smooth progress bar
  const plans = items.map((item) => buildSheetPlan(item.totalPages, item.settings));
  const totalWorkSides = plans.reduce(
    (sum, p, i) => sum + p.sidesPerCopy.length * Math.max(1, items[i].settings.copies),
    0
  );
  if (totalWorkSides === 0) {
    throw new Error('لا توجد صفحات صالحة للطباعة. راجع نطاق الصفحات المحدد.');
  }

  let completedSides = 0;

  // Build summary metadata first
  items.forEach((item, idx) => {
    const plan = plans[idx];
    const s = item.settings;
    const layoutText =
      s.layout === 'booklet'
        ? s.bindingDirection === 'rtl'
          ? 'بوكليت عربي (تجليد يمين)'
          : 'بوكليت إنجليزي (تجليد شمال)'
        : s.layout === '1-up'
          ? 'صفحة/ورقة (1-up)'
          : s.layout === '2-up'
            ? '2 في ورقة (2-up)'
            : '4 في ورقة (4-up)';

    const rangeInfo = parsePageRange(item.totalPages, s.pageRangeMode, s.customRange);
    const effectiveDuplex: DuplexMode =
      s.layout === 'booklet'
        ? s.duplex === 'simplex'
          ? 'duplex-short'
          : s.duplex
        : s.duplex;

    traySet.add(TRAY_LABELS[s.tray]);
    duplexSet.add(DUPLEX_LABELS[effectiveDuplex]);
    totalPhysicalSheets += plan.totalPhysicalSheets;
    if (s.layout === 'booklet') hasBooklet = true;

    summaryLines.push(`• ${idx + 1}. ${item.name} (${item.totalPages} ص أصلية)`);
    summaryLines.push(
      `   ${rangeInfo.summary} | ${layoutText} | ${s.paperSize} | ${s.color === 'color' ? 'ألوان' : 'أبيض وأسود'} | ${s.copies} نسخة`
    );
    summaryLines.push(
      `   ${DUPLEX_LABELS[effectiveDuplex]} | الدرج: ${TRAY_LABELS[s.tray]} | أوراق فعلية: ${plan.totalPhysicalSheets}`
    );
  });

  // Optional Job Ticket cover page
  if (pricing.includeJobTicketPage) {
    const expectedPages = plans.reduce((a, b) => a + b.totalOutputPdfPages, 0);
    const ticketBytes = await renderJobTicketCanvasJpeg(
      jobId,
      items,
      summaryLines,
      totalPhysicalSheets,
      expectedPages,
      totalCost,
      pricing.currencyLabel
    );
    const ticketImg = await outDoc.embedJpg(ticketBytes);
    const ticketPage = outDoc.addPage([
      PAPER_DIMENSIONS_PT.A4.width,
      PAPER_DIMENSIONS_PT.A4.height,
    ]);
    ticketPage.drawImage(ticketImg, {
      x: 0,
      y: 0,
      width: PAPER_DIMENSIONS_PT.A4.width,
      height: PAPER_DIMENSIONS_PT.A4.height,
    });
    // If the first real item is duplex, add a blank back to the job ticket so page 1 stays on a fresh sheet
    const firstIsDuplex =
      items[0].settings.layout === 'booklet' || items[0].settings.duplex !== 'simplex';
    if (firstIsDuplex) {
      outDoc.addPage([PAPER_DIMENSIONS_PT.A4.width, PAPER_DIMENSIONS_PT.A4.height]);
    }
  }

  // Process every file in the queue
  for (let fileIdx = 0; fileIdx < items.length; fileIdx++) {
    const item = items[fileIdx];
    const plan = plans[fileIdx];
    const settings = item.settings;

    if (plan.sidesPerCopy.length === 0) continue;

    onProgress?.({
      phase: 'processing',
      percent: Math.min(92, Math.round(6 + (completedSides / totalWorkSides) * 84)),
      message: `جاري تجهيز الملف (${fileIdx + 1}/${items.length}): ${item.name}`,
      currentFileIndex: fileIdx,
      totalFiles: items.length,
      currentFileName: item.name,
    });
    await yieldFrame();

    // Unique 1-indexed pages referenced by this file's plan
    const uniquePagesSet = new Set<number>();
    for (const p of plan.selectedPages) {
      if (p >= 1 && p <= item.totalPages) uniquePagesSet.add(p);
    }
    const uniquePages = Array.from(uniquePagesSet).sort((a, b) => a - b);

    const useRasterGray = settings.color === 'bw' && settings.forceRasterGrayscale;
    const embeddedVectorMap = new Map<
      number,
      { page: PDFEmbeddedPage; rotation: number }
    >();
    const embeddedGrayImageMap = new Map<number, PDFImage>();

    if (useRasterGray) {
      // Optional true grayscale rasterization via pdfjs-dist
      for (let u = 0; u < uniquePages.length; u++) {
        const pNum = uniquePages[u];
        onProgress?.({
          phase: 'processing',
          percent: Math.min(
            90,
            Math.round(
              6 +
                ((completedSides + (u / Math.max(1, uniquePages.length)) * plan.sidesPerCopy.length * 0.5) /
                  totalWorkSides) *
                  84
            )
          ),
          message: `تحويل للأبيض والأسود: صفحة ${pNum} من ${item.name}`,
          currentFileIndex: fileIdx,
          totalFiles: items.length,
          currentFileName: item.name,
        });
        const { jpegBytes } = await renderPdfPageGrayscaleJpegBytes(
          item.id,
          item.pdfBytes,
          pNum,
          settings.layout === '4-up' ? 1100 : settings.layout === '1-up' ? 1650 : 1350
        );
        const img = await outDoc.embedJpg(jpegBytes);
        embeddedGrayImageMap.set(pNum, img);
        if (u % 3 === 2) await yieldFrame();
      }
    } else {
      // Ultra-fast crisp vector embedding (each unique source page embedded ONCE!)
      const srcDoc = await PDFDocument.load(item.pdfBytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });

      for (let i = 0; i < uniquePages.length; i++) {
        const pNum = uniquePages[i];
        const srcPage = srcDoc.getPage(pNum - 1);
        const rotation = srcPage.getRotation().angle || 0;

        // Guard against genuine blank pages with no /Contents stream (which cause pdf-lib embedPage to throw)
        const hasContents = Boolean(srcPage.node.Contents());
        if (!hasContents) {
          continue;
        }

        try {
          const crop = srcPage.getCropBox();
          const hasValidCrop = crop.width > 1 && crop.height > 1;
          const embedded = hasValidCrop
            ? await outDoc.embedPage(srcPage, {
                left: crop.x,
                bottom: crop.y,
                right: crop.x + crop.width,
                top: crop.y + crop.height,
              })
            : await outDoc.embedPage(srcPage);
          embeddedVectorMap.set(pNum, { page: embedded, rotation });
        } catch (embedErr) {
          const msg = embedErr instanceof Error ? embedErr.message : '';
          if (msg.toLowerCase().includes('missing contents')) {
            // Treat as valid blank page
            continue;
          }
          // Fallback without explicit boundingBox
          try {
            const embedded = await outDoc.embedPage(srcPage);
            embeddedVectorMap.set(pNum, { page: embedded, rotation });
          } catch {
            // Skip corrupted content stream instead of aborting entire multi-file job
            continue;
          }
        }
      }
    }

    const copies = Math.max(1, Math.min(999, Math.floor(settings.copies || 1)));
    const outerMargin = Math.max(0, Math.min(36, settings.marginPt ?? 10));
    // Booklet inner gutter near center fold stays tight so spreads look authentic
    const innerGapX = settings.layout === 'booklet' ? Math.max(4, outerMargin * 0.6) : outerMargin;
    const innerGapY = outerMargin;

    for (let copyIdx = 0; copyIdx < copies; copyIdx++) {
      for (let sIdx = 0; sIdx < plan.sidesPerCopy.length; sIdx++) {
        const side = plan.sidesPerCopy[sIdx];
        const outPage = outDoc.addPage([side.sheetWidthPt, side.sheetHeightPt]);

        const cellW =
          (side.sheetWidthPt - outerMargin * 2 - innerGapX * (side.cols - 1)) /
          side.cols;
        const cellH =
          (side.sheetHeightPt - outerMargin * 2 - innerGapY * (side.rows - 1)) /
          side.rows;

        for (const slot of side.slots) {
          if (slot.pageNumber === null) continue;

          // PDF y=0 is bottom, so row 0 (top visual row) sits near top of page
          const boxX = outerMargin + slot.col * (cellW + innerGapX);
          const boxY =
            side.sheetHeightPt - outerMargin - (slot.row + 1) * cellH - slot.row * innerGapY;

          if (useRasterGray) {
            const img = embeddedGrayImageMap.get(slot.pageNumber);
            if (img) drawImageInBox(outPage, img, boxX, boxY, cellW, cellH);
          } else {
            const entry = embeddedVectorMap.get(slot.pageNumber);
            if (entry) {
              drawEmbeddedPageInBox(
                outPage,
                entry.page,
                entry.rotation,
                boxX,
                boxY,
                cellW,
                cellH
              );
            }
          }
        }

        if (settings.drawGuides && (side.cols > 1 || side.rows > 1)) {
          drawSlotGuides(outPage, side, plan.isBooklet);
        }

        // Optional 180deg back-side flip for Long-Edge duplex Booklet printers
        if (side.rotate180) {
          outPage.setRotation(degrees(180));
        }

        completedSides++;
        if (completedSides % 6 === 0 || completedSides === totalWorkSides) {
          onProgress?.({
            phase: 'processing',
            percent: Math.min(93, Math.round(6 + (completedSides / totalWorkSides) * 86)),
            message: `تركيب الصفحة ${completedSides} من ${totalWorkSides} — ${item.name}`,
            currentFileIndex: fileIdx,
            totalFiles: items.length,
            currentFileName: item.name,
          });
          await yieldFrame();
        }
      }

      // Maintain duplex sheet boundary between copies
      if (plan.needsDuplexCopyPadding && copyIdx < copies - 1) {
        outDoc.addPage([plan.sheetWidthPt, plan.sheetHeightPt]);
      }
    }

    // Maintain duplex boundary between consecutive files when current file ends on front face
    const currentIsDuplex = plan.isBooklet || settings.duplex !== 'simplex';
    if (
      fileIdx < items.length - 1 &&
      currentIsDuplex &&
      !plan.isBooklet &&
      outDoc.getPageCount() % 2 === 1
    ) {
      outDoc.addPage([plan.sheetWidthPt, plan.sheetHeightPt]);
    }
  }

  onProgress?.({
    phase: 'finalizing',
    percent: 96,
    message: 'جاري كتابة بيانات الطابعة وإنشاء ملف PDF النهائي...',
    currentFileIndex: items.length - 1,
    totalFiles: items.length,
    currentFileName: items[items.length - 1].name,
  });
  await yieldFrame();

  // Write PDF document metadata (including Tray & Duplex job info)
  const primarySettings = items[0].settings;
  const primaryDuplex: DuplexMode =
    primarySettings.layout === 'booklet'
      ? primarySettings.duplex === 'simplex'
        ? 'duplex-short'
        : primarySettings.duplex
      : primarySettings.duplex;

  outDoc.setTitle(`ALG-PRINT Job ${jobId}`);
  outDoc.setAuthor('ALG | PRINT Studio — Eng. Wael El-Gamal');
  outDoc.setCreator('ALG | PRINT Offline PDF Imposition Engine v2');
  outDoc.setProducer('pdf-lib Client-Side Imposition');
  outDoc.setSubject(
    `Tray: ${primarySettings.tray.toUpperCase()} | Duplex: ${primaryDuplex} | Color: ${primarySettings.color.toUpperCase()} | Sheets: ${totalPhysicalSheets}`
  );
  outDoc.setKeywords([
    'ALG-PRINT',
    `job:${jobId}`,
    `tray:${primarySettings.tray}`,
    `duplex:${primaryDuplex}`,
    `color:${primarySettings.color}`,
    `paper:${primarySettings.paperSize}`,
  ]);
  outDoc.setCreationDate(new Date());

  // Set native PDF ViewerPreferences catalog entries (Duplex + PrintScaling: None)
  try {
    const duplexName =
      primaryDuplex === 'duplex-short'
        ? 'DuplexFlipShortEdge'
        : primaryDuplex === 'duplex-long'
          ? 'DuplexFlipLongEdge'
          : 'Simplex';

    const viewerPrefs = outDoc.context.obj({
      Duplex: PDFName.of(duplexName),
      PrintScaling: PDFName.of('None'),
      PickTrayByPDFSize: true,
    });
    outDoc.catalog.set(PDFName.of('ViewerPreferences'), viewerPrefs);
  } catch {
    // Non-fatal if catalog preference injection fails
  }

  const pdfBytes = await outDoc.save({ useObjectStreams: true });
  const totalOutputPdfPages = outDoc.getPageCount();
  const safeBytes = new Uint8Array(pdfBytes);
  const blob = new Blob([safeBytes], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);

  const safeBaseName =
    items.length === 1
      ? items[0].name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 32)
      : `Queue_${items.length}_Files`;
  const fileName = `ALG_PRINT_${safeBaseName}_${totalOutputPdfPages}p_${jobId}.pdf`;

  onProgress?.({
    phase: 'done',
    percent: 100,
    message: `تم تجهيز ${totalOutputPdfPages} صفحة بنجاح!`,
    currentFileIndex: items.length - 1,
    totalFiles: items.length,
    currentFileName: fileName,
  });

  return {
    jobId,
    fileName,
    blob,
    blobUrl,
    pdfBytes: safeBytes,
    fileSizeBytes: safeBytes.byteLength,
    totalOutputPdfPages,
    totalPhysicalSheets,
    totalFiles: items.length,
    totalCost,
    createdAt: Date.now(),
    summaryLines,
    traysUsed: Array.from(traySet),
    duplexNotes: Array.from(duplexSet),
    hasBooklet,
  };
}
