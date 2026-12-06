import { PDFDocument } from 'pdf-lib';
import mammoth from 'mammoth';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  DEFAULT_PRINT_SETTINGS,
  type FileSourceType,
  type QueueItem,
} from '../types/print';
import { PAPER_DIMENSIONS_PT } from './pdfImposition';
import { renderPdfPageDataUrl } from './pdfRenderer';

function generateId(): string {
  return `q_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function getExtension(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return m ? m[1] : '';
}

export function detectSourceType(file: File): FileSourceType | null {
  const ext = getExtension(file.name);
  if (ext === 'pdf' || file.type === 'application/pdf') return 'pdf';
  if (
    ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(ext) ||
    file.type.startsWith('image/')
  ) {
    return 'image';
  }
  if (ext === 'docx') return 'docx';
  if (['xlsx', 'xls', 'csv'].includes(ext)) return 'xlsx';
  if (ext === 'pptx') return 'pptx';
  return null;
}

function hasArabicChars(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/.test(text);
}

async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.88
): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('تعذر تحويل الصفحة إلى صورة'))),
      'image/jpeg',
      quality
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const trimmed = text.replace(/\s+/g, ' ').trim();
  if (!trimmed) return [];
  const words = trimmed.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break extremely long unbroken token if needed
      if (ctx.measureText(word).width > maxWidth) {
        let part = '';
        for (const ch of word) {
          if (ctx.measureText(part + ch).width <= maxWidth) {
            part += ch;
          } else {
            if (part) lines.push(part);
            part = ch;
          }
        }
        current = part;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Convert an image File (JPG, PNG, WebP, BMP) into a canonical 1-page PDF document using pdf-lib.
 */
async function convertImageFileToPdf(file: File): Promise<{
  pdfBytes: Uint8Array;
  width: number;
  height: number;
  note: string;
}> {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const ext = getExtension(file.name);
  const pdfDoc = await PDFDocument.create();

  let embedded;
  try {
    if (ext === 'png' || file.type === 'image/png') {
      embedded = await pdfDoc.embedPng(rawBytes);
    } else if (
      ext === 'jpg' ||
      ext === 'jpeg' ||
      file.type === 'image/jpeg'
    ) {
      embedded = await pdfDoc.embedJpg(rawBytes);
    } else {
      throw new Error('normalize-via-canvas');
    }
  } catch {
    // Fallback via ImageBitmap / Canvas for WebP, BMP, CMYK JPEG, or EXIF rotation
    const objUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('تعذر قراءة الصورة'));
        el.src = objUrl;
      });
      const maxDim = 2200;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d', { alpha: false })!;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const jpegBytes = await canvasToJpegBytes(canvas, 0.92);
      canvas.width = 0;
      canvas.height = 0;
      embedded = await pdfDoc.embedJpg(jpegBytes);
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  const isLandscape = embedded.width > embedded.height * 1.08;
  const pageW = isLandscape
    ? PAPER_DIMENSIONS_PT.A4.height
    : PAPER_DIMENSIONS_PT.A4.width;
  const pageH = isLandscape
    ? PAPER_DIMENSIONS_PT.A4.width
    : PAPER_DIMENSIONS_PT.A4.height;

  const page = pdfDoc.addPage([pageW, pageH]);
  const margin = 16;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;
  const scale = Math.min(availW / embedded.width, availH / embedded.height);
  const drawW = embedded.width * scale;
  const drawH = embedded.height * scale;

  page.drawImage(embedded, {
    x: (pageW - drawW) / 2,
    y: (pageH - drawH) / 2,
    width: drawW,
    height: drawH,
  });

  const saved = new Uint8Array(await pdfDoc.save());
  return {
    pdfBytes: saved,
    width: pageW,
    height: pageH,
    note: 'تم تحويل الصورة تلقائياً إلى PDF (تدعم 2-up و 4-up والبوكليت)',
  };
}

/**
 * Convert multiple image files into a single multi-page PDF album using pdf-lib.
 */
export async function mergeQueueItemsToSinglePdf(
  items: QueueItem[],
  mergedName = 'مجموعة_صور_مدمجة.pdf'
): Promise<QueueItem> {
  const merged = await PDFDocument.create();
  for (const item of items) {
    const src = await PDFDocument.load(item.pdfBytes, { ignoreEncryption: true });
    const indices = src.getPageIndices();
    const copied = await merged.copyPages(src, indices);
    copied.forEach((p) => merged.addPage(p));
  }

  const pdfBytes = new Uint8Array(await merged.save());
  const firstPage = merged.getPage(0);
  const { width, height } = firstPage.getSize();
  const id = generateId();

  let thumbnailUrl: string | undefined;
  try {
    const thumb = await renderPdfPageDataUrl(id, pdfBytes, 1, 220);
    thumbnailUrl = thumb.dataUrl;
  } catch {
    /* ignore */
  }

  return {
    id,
    name: mergedName,
    sourceType: 'pdf',
    originalSizeBytes: pdfBytes.byteLength,
    totalPages: merged.getPageCount(),
    pdfBytes,
    firstPageWidth: width,
    firstPageHeight: height,
    thumbnailUrl,
    conversionNote: `تم دمج ${items.length} ملفات في ملف PDF واحد`,
    addedAt: Date.now(),
    settings: {
      ...DEFAULT_PRINT_SETTINGS,
      color: items.some((i) => i.settings.color === 'color') ? 'color' : 'bw',
    },
  };
}

/**
 * Offline Word (.docx) -> Multi-page crisp PDF via mammoth + RTL-capable high-DPI Canvas
 */
async function convertDocxToPdf(file: File): Promise<{
  pdfBytes: Uint8Array;
  width: number;
  height: number;
  totalPages: number;
  note: string;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const { value: html } = await mammoth.convertToHtml({ arrayBuffer });

  const parser = new DOMParser();
  const doc = parser.parseFromString(html || '<p></p>', 'text/html');

  interface Block {
    kind: 'h1' | 'h2' | 'h3' | 'p' | 'li' | 'table';
    text?: string;
    rows?: string[][];
    bold?: boolean;
  }

  const blocks: Block[] = [];
  const walk = (root: Element) => {
    for (const node of Array.from(root.children)) {
      const tag = node.tagName.toLowerCase();
      if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
        const text = node.textContent?.trim();
        if (text) blocks.push({ kind: tag, text, bold: true });
      } else if (tag === 'p') {
        const text = node.textContent?.trim();
        if (text) {
          const allBold =
            node.children.length === 1 &&
            ['strong', 'b'].includes(node.children[0].tagName.toLowerCase());
          blocks.push({ kind: 'p', text, bold: allBold });
        }
      } else if (tag === 'ul' || tag === 'ol') {
        Array.from(node.querySelectorAll(':scope > li')).forEach((li, idx) => {
          const text = li.textContent?.trim();
          if (text) {
            const bullet = tag === 'ol' ? `${idx + 1}. ` : '• ';
            blocks.push({ kind: 'li', text: bullet + text });
          }
        });
      } else if (tag === 'table') {
        const rows: string[][] = [];
        node.querySelectorAll('tr').forEach((tr) => {
          const cells = Array.from(tr.querySelectorAll('th, td')).map(
            (td) => td.textContent?.replace(/\s+/g, ' ').trim() || ''
          );
          if (cells.length) rows.push(cells);
        });
        if (rows.length) blocks.push({ kind: 'table', rows });
      } else {
        walk(node);
      }
    }
  };
  walk(doc.body);

  if (blocks.length === 0) {
    const raw = await mammoth.extractRawText({ arrayBuffer });
    const paras = raw.value.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (paras.length === 0) {
      blocks.push({ kind: 'p', text: '(مستند Word فارغ)' });
    } else {
      paras.forEach((p) => blocks.push({ kind: 'p', text: p }));
    }
  }

  const fullTextSample = blocks
    .slice(0, 12)
    .map((b) => b.text || '')
    .join(' ');
  const isRtl = hasArabicChars(fullTextSample) || hasArabicChars(file.name);

  const W = 1240;
  const H = 1754; // A4 @ 150dpi
  const padX = 96;
  const padTop = 98;
  const padBottom = 104;
  const contentW = W - padX * 2;
  const fontStack = 'Cairo, "Segoe UI", Tahoma, Arial, sans-serif';

  const pageImages: Uint8Array[] = [];
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;

  let pageNum = 0;
  let y = padTop;

  const beginPage = () => {
    pageNum++;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    // Subtle header rule
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillStyle = '#85909E';
    ctx.font = `500 18px ${fontStack}`;
    ctx.fillText(file.name.slice(0, 64), isRtl ? W - padX : padX, 56);
    ctx.strokeStyle = '#E5EAF0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, 68);
    ctx.lineTo(W - padX, 68);
    ctx.stroke();
    y = padTop + 18;
  };

  const finishPage = async () => {
    ctx.strokeStyle = '#E5EAF0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padX, H - 72);
    ctx.lineTo(W - padX, H - 72);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6F7885';
    ctx.font = `600 19px ${fontStack}`;
    ctx.fillText(`${pageNum}`, W / 2, H - 40);
    pageImages.push(await canvasToJpegBytes(canvas, 0.87));
  };

  beginPage();

  for (const block of blocks) {
    if (block.kind === 'table' && block.rows) {
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const colW = contentW / colCount;
      ctx.font = `500 20px ${fontStack}`;

      for (let rIdx = 0; rIdx < block.rows.length; rIdx++) {
        const row = block.rows[rIdx];
        const cellLines = row.map((cell) => wrapTextLines(ctx, cell, colW - 18));
        const maxLines = Math.max(1, ...cellLines.map((cl) => cl.length));
        const rowH = maxLines * 28 + 16;

        if (y + rowH > H - padBottom) {
          await finishPage();
          beginPage();
          ctx.font = `500 20px ${fontStack}`;
        }

        ctx.fillStyle = rIdx === 0 ? '#EEF4FB' : rIdx % 2 === 0 ? '#FAFBFD' : '#FFFFFF';
        ctx.fillRect(padX, y, contentW, rowH);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(padX, y, contentW, rowH);

        for (let c = 0; c < colCount; c++) {
          const visualCol = isRtl ? colCount - 1 - c : c;
          const cellX = padX + visualCol * colW;
          if (c > 0) {
            ctx.beginPath();
            ctx.moveTo(cellX, y);
            ctx.lineTo(cellX, y + rowH);
            ctx.stroke();
          }
          const lines = cellLines[c] || [];
          ctx.fillStyle = rIdx === 0 ? '#0F2942' : '#1A1D21';
          ctx.font = rIdx === 0 ? `bold 20px ${fontStack}` : `500 19px ${fontStack}`;
          ctx.direction = isRtl ? 'rtl' : 'ltr';
          ctx.textAlign = isRtl ? 'right' : 'left';
          lines.forEach((ln, li) => {
            ctx.fillText(
              ln,
              isRtl ? cellX + colW - 9 : cellX + 9,
              y + 28 + li * 26
            );
          });
        }
        y += rowH;
      }
      y += 20;
      continue;
    }

    const text = block.text || '';
    const lineRtl = hasArabicChars(text) ? true : isRtl && !/^[A-Za-z0-9]/.test(text);
    const fontSize =
      block.kind === 'h1'
        ? 36
        : block.kind === 'h2'
          ? 29
          : block.kind === 'h3'
            ? 25
            : 23;
    const lineHeight = Math.round(fontSize * 1.62);
    const weight = block.bold || block.kind.startsWith('h') ? 'bold' : '500';
    const indent = block.kind === 'li' ? 28 : 0;

    if (block.kind === 'h1') y += 10;
    else if (block.kind === 'h2') y += 8;

    ctx.font = `${weight} ${fontSize}px ${fontStack}`;
    ctx.direction = lineRtl ? 'rtl' : 'ltr';
    ctx.textAlign = lineRtl ? 'right' : 'left';
    ctx.fillStyle = block.kind === 'h1' ? '#005A9E' : '#1A1D21';

    const lines = wrapTextLines(ctx, text, contentW - indent);
    for (const ln of lines) {
      if (y + lineHeight > H - padBottom) {
        await finishPage();
        beginPage();
        ctx.font = `${weight} ${fontSize}px ${fontStack}`;
        ctx.direction = lineRtl ? 'rtl' : 'ltr';
        ctx.textAlign = lineRtl ? 'right' : 'left';
        ctx.fillStyle = block.kind === 'h1' ? '#005A9E' : '#1A1D21';
      }
      ctx.fillText(
        ln,
        lineRtl ? W - padX - indent : padX + indent,
        y + fontSize
      );
      y += lineHeight;
    }

    y += block.kind.startsWith('h') ? 16 : block.kind === 'li' ? 8 : 14;
  }

  await finishPage();
  canvas.width = 0;
  canvas.height = 0;

  const pdfDoc = await PDFDocument.create();
  const { width: pW, height: pH } = PAPER_DIMENSIONS_PT.A4;
  for (const imgBytes of pageImages) {
    const img = await pdfDoc.embedJpg(imgBytes);
    const p = pdfDoc.addPage([pW, pH]);
    p.drawImage(img, { x: 0, y: 0, width: pW, height: pH });
  }

  return {
    pdfBytes: new Uint8Array(await pdfDoc.save()),
    width: pW,
    height: pH,
    totalPages: pdfDoc.getPageCount(),
    note: 'تم تحويل مستند Word (.docx) محلياً إلى PDF أوفلاين',
  };
}

/**
 * Offline Excel (.xlsx / .xls / .csv) -> Multi-page crisp styled table PDF via SheetJS + Canvas
 */
async function convertExcelToPdf(file: File): Promise<{
  pdfBytes: Uint8Array;
  width: number;
  height: number;
  totalPages: number;
  note: string;
}> {
  const arrayBuffer = await file.arrayBuffer();
  const workbook = XLSX.read(arrayBuffer, { type: 'array' });

  // Landscape A4 canvas @ 150dpi for wide spreadsheets
  const W = 1754;
  const H = 1240;
  const padX = 64;
  const padTop = 94;
  const padBottom = 72;
  const contentW = W - padX * 2;
  const fontStack = 'Cairo, "Segoe UI", Tahoma, Arial, sans-serif';

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const pageImages: Uint8Array[] = [];
  let pageNum = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
    }) as string[][];

    const nonEmptyRows = rows
      .map((r) => r.map((c) => String(c ?? '').replace(/\s+/g, ' ').trim()))
      .filter((r) => r.some((c) => c !== ''));

    if (nonEmptyRows.length === 0) continue;

    const maxCols = Math.min(
      14,
      Math.max(1, ...nonEmptyRows.map((r) => r.length))
    );
    const sample = nonEmptyRows
      .slice(0, 8)
      .flat()
      .join(' ');
    const isRtl = hasArabicChars(sample) || hasArabicChars(sheetName);
    const colW = contentW / maxCols;
    const headerRow = nonEmptyRows[0];

    let y = padTop;

    const beginSheetPage = () => {
      pageNum++;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#107C41';
      ctx.fillRect(padX, 34, contentW, 44);
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `bold 21px ${fontStack}`;
      ctx.fillText(
        `${file.name}  —  ${sheetName}`,
        isRtl ? W - padX - 16 : padX + 16,
        63
      );
      y = padTop;
    };

    const drawRow = (row: string[], isHeader: boolean, zebra: boolean) => {
      const fontSize = maxCols > 10 ? 14 : maxCols > 7 ? 16 : 18;
      ctx.font = `${isHeader ? 'bold' : '500'} ${fontSize}px ${fontStack}`;
      const rowH = isHeader ? 42 : 34;

      ctx.fillStyle = isHeader ? '#E7F3EC' : zebra ? '#F8FAFC' : '#FFFFFF';
      ctx.fillRect(padX, y, contentW, rowH);
      ctx.strokeStyle = isHeader ? '#8BBFA0' : '#CBD5E1';
      ctx.lineWidth = isHeader ? 1.5 : 1;
      ctx.strokeRect(padX, y, contentW, rowH);

      for (let c = 0; c < maxCols; c++) {
        const vCol = isRtl ? maxCols - 1 - c : c;
        const x = padX + vCol * colW;
        if (c > 0) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + rowH);
          ctx.stroke();
        }
        let val = row[c] ?? '';
        while (val.length > 2 && ctx.measureText(val).width > colW - 14) {
          val = val.slice(0, -2) + '…';
        }
        ctx.fillStyle = isHeader ? '#0D4E2A' : '#1A1D21';
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = isRtl ? 'right' : 'left';
        ctx.fillText(
          val,
          isRtl ? x + colW - 7 : x + 7,
          y + Math.round(rowH * 0.66)
        );
      }
      y += rowH;
    };

    const finishSheetPage = async () => {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#6F7885';
      ctx.font = `600 17px ${fontStack}`;
      ctx.fillText(`صفحة ${pageNum} — ${sheetName}`, W / 2, H - 28);
      pageImages.push(await canvasToJpegBytes(canvas, 0.87));
    };

    beginSheetPage();
    drawRow(headerRow, true, false);

    for (let r = 1; r < nonEmptyRows.length; r++) {
      if (y + 36 > H - padBottom) {
        await finishSheetPage();
        beginSheetPage();
        drawRow(headerRow, true, false);
      }
      drawRow(nonEmptyRows[r], false, r % 2 === 0);
    }

    await finishSheetPage();
  }

  if (pageImages.length === 0) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#525B67';
    ctx.textAlign = 'center';
    ctx.font = `600 28px ${fontStack}`;
    ctx.fillText('ملف Excel فارغ', W / 2, H / 2);
    pageImages.push(await canvasToJpegBytes(canvas, 0.85));
  }

  canvas.width = 0;
  canvas.height = 0;

  const pdfDoc = await PDFDocument.create();
  const pW = PAPER_DIMENSIONS_PT.A4.height;
  const pH = PAPER_DIMENSIONS_PT.A4.width;
  for (const bytes of pageImages) {
    const img = await pdfDoc.embedJpg(bytes);
    const p = pdfDoc.addPage([pW, pH]);
    p.drawImage(img, { x: 0, y: 0, width: pW, height: pH });
  }

  return {
    pdfBytes: new Uint8Array(await pdfDoc.save()),
    width: pW,
    height: pH,
    totalPages: pdfDoc.getPageCount(),
    note: 'تم تحويل جدول Excel (.xlsx) محلياً إلى PDF أوفلاين',
  };
}

/**
 * Offline PowerPoint (.pptx) -> Multi-slide crisp PDF via JSZip XML + embedded images
 */
async function convertPptxToPdf(file: File): Promise<{
  pdfBytes: Uint8Array;
  width: number;
  height: number;
  totalPages: number;
  note: string;
}> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slidePaths = Object.keys(zip.files)
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => {
      const na = parseInt(a.match(/slide(\d+)/i)?.[1] || '0', 10);
      const nb = parseInt(b.match(/slide(\d+)/i)?.[1] || '0', 10);
      return na - nb;
    });

  const W = 1600;
  const H = 900; // 16:9 widescreen slide
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const fontStack = 'Cairo, "Segoe UI", Tahoma, Arial, sans-serif';
  const parser = new DOMParser();
  const slideImages: Uint8Array[] = [];

  for (let idx = 0; idx < Math.max(1, slidePaths.length); idx++) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Subtle Fluent slide accent bar
    ctx.fillStyle = '#0067C0';
    ctx.fillRect(0, 0, W, 14);
    ctx.fillStyle = '#F4F7FB';
    ctx.fillRect(0, H - 54, W, 54);

    if (slidePaths.length === 0) {
      ctx.fillStyle = '#525B67';
      ctx.textAlign = 'center';
      ctx.font = `600 32px ${fontStack}`;
      ctx.fillText('لا توجد شرائح في ملف العرض التقديمي', W / 2, H / 2);
      slideImages.push(await canvasToJpegBytes(canvas, 0.88));
      break;
    }

    const slidePath = slidePaths[idx];
    const xmlStr = await zip.files[slidePath].async('string');
    const xml = parser.parseFromString(xmlStr, 'application/xml');

    // Extract text paragraphs from <a:p> elements
    const pNodes = Array.from(xml.getElementsByTagName('a:p'));
    const fallbackPNodes =
      pNodes.length > 0 ? pNodes : Array.from(xml.getElementsByTagName('p'));

    const paragraphs: string[] = [];
    for (const pNode of fallbackPNodes) {
      const tNodes = Array.from(pNode.getElementsByTagName('a:t'));
      const text = tNodes
        .map((t) => t.textContent || '')
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      if (text) paragraphs.push(text);
    }

    // Check for an embedded slide image in rels
    let embeddedImgEl: HTMLImageElement | null = null;
    const relsPath = slidePath.replace(
      /ppt\/slides\/(slide\d+\.xml)/i,
      'ppt/slides/_rels/$1.rels'
    );
    if (zip.files[relsPath]) {
      try {
        const relXml = parser.parseFromString(
          await zip.files[relsPath].async('string'),
          'application/xml'
        );
        const rels = Array.from(relXml.getElementsByTagName('Relationship'));
        const imgRel = rels.find((r) =>
          (r.getAttribute('Type') || '').includes('/image')
        );
        const target = imgRel?.getAttribute('Target');
        if (target) {
          const mediaPath = target
            .replace(/^\.\.\//, 'ppt/')
            .replace(/^\/+/, '');
          const mediaFile = zip.files[mediaPath];
          if (mediaFile) {
            const mediaBlob = await mediaFile.async('blob');
            const url = URL.createObjectURL(mediaBlob);
            try {
              embeddedImgEl = await new Promise<HTMLImageElement>((res, rej) => {
                const im = new Image();
                im.onload = () => res(im);
                im.onerror = rej;
                im.src = url;
              });
            } finally {
              URL.revokeObjectURL(url);
            }
          }
        }
      } catch {
        embeddedImgEl = null;
      }
    }

    const joined = paragraphs.join(' ');
    const isRtl = hasArabicChars(joined) || hasArabicChars(file.name);
    const padX = 88;
    const hasImgAndText = Boolean(embeddedImgEl && paragraphs.length > 1);
    const textMaxW = hasImgAndText ? W - padX * 2 - 520 : W - padX * 2;
    const textAnchorX = isRtl ? W - padX : padX;

    if (embeddedImgEl && paragraphs.length === 0) {
      // Full-slide picture
      const sc = Math.min((W - 80) / embeddedImgEl.width, (H - 120) / embeddedImgEl.height);
      const dw = embeddedImgEl.width * sc;
      const dh = embeddedImgEl.height * sc;
      ctx.drawImage(embeddedImgEl, (W - dw) / 2, (H - 54 - dh) / 2 + 8, dw, dh);
    } else {
      if (embeddedImgEl) {
        const boxW = 460;
        const boxH = 540;
        const boxX = isRtl ? padX : W - padX - boxW;
        const boxY = 200;
        const sc = Math.min(boxW / embeddedImgEl.width, boxH / embeddedImgEl.height);
        const dw = embeddedImgEl.width * sc;
        const dh = embeddedImgEl.height * sc;
        ctx.drawImage(
          embeddedImgEl,
          boxX + (boxW - dw) / 2,
          boxY + (boxH - dh) / 2,
          dw,
          dh
        );
      }

      const title = paragraphs[0] || `شريحة ${idx + 1}`;
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillStyle = '#0F2942';
      ctx.font = `bold 44px ${fontStack}`;
      const titleLines = wrapTextLines(ctx, title, W - padX * 2).slice(0, 2);
      let y = 116;
      for (const tl of titleLines) {
        ctx.fillText(tl, textAnchorX, y);
        y += 58;
      }

      // Accent rule under title
      ctx.fillStyle = '#0067C0';
      ctx.fillRect(isRtl ? W - padX - 180 : padX, y - 22, 180, 5);
      y += 30;

      ctx.fillStyle = '#1E242B';
      ctx.font = `500 28px ${fontStack}`;
      for (let pi = 1; pi < paragraphs.length; pi++) {
        if (y > H - 96) break;
        const bullet = `▪  ${paragraphs[pi]}`;
        const lines = wrapTextLines(ctx, bullet, textMaxW);
        for (const ln of lines) {
          if (y > H - 96) break;
          ctx.fillText(ln, textAnchorX, y);
          y += 42;
        }
        y += 14;
      }
    }

    // Slide footer bar
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#525B67';
    ctx.font = `600 20px ${fontStack}`;
    ctx.fillText(file.name.slice(0, 55), W - 48, H - 19);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#0067C0';
    ctx.font = `bold 21px ${fontStack}`;
    ctx.fillText(`${idx + 1} / ${slidePaths.length}`, 48, H - 19);

    slideImages.push(await canvasToJpegBytes(canvas, 0.88));
  }

  canvas.width = 0;
  canvas.height = 0;

  const pdfDoc = await PDFDocument.create();
  const pW = PAPER_DIMENSIONS_PT.A4.height;
  const pH = (pW * 9) / 16; // True 16:9 ratio PDF page so 2-up/4-up fits crisply
  for (const bytes of slideImages) {
    const img = await pdfDoc.embedJpg(bytes);
    const p = pdfDoc.addPage([pW, pH]);
    p.drawImage(img, { x: 0, y: 0, width: pW, height: pH });
  }

  return {
    pdfBytes: new Uint8Array(await pdfDoc.save()),
    width: pW,
    height: pH,
    totalPages: pdfDoc.getPageCount(),
    note: 'تم تحويل عرض PowerPoint (.pptx) محلياً إلى PDF أوفلاين',
  };
}

/**
 * Ingest any supported File and return a normalized QueueItem containing real PDF bytes.
 */
export async function ingestFileToQueueItem(file: File): Promise<QueueItem> {
  const sourceType = detectSourceType(file);
  if (!sourceType) {
    throw new Error(
      `صيغة الملف "${file.name}" غير مدعومة. الصيغ المدعومة: PDF, DOCX, PPTX, XLSX, JPG, PNG`
    );
  }

  const id = generateId();
  let pdfBytes: Uint8Array;
  let totalPages = 1;
  let firstPageWidth = PAPER_DIMENSIONS_PT.A4.width;
  let firstPageHeight = PAPER_DIMENSIONS_PT.A4.height;
  let conversionNote: string | undefined;

  if (sourceType === 'pdf') {
    const raw = new Uint8Array(await file.arrayBuffer());
    const parsed = await PDFDocument.load(raw, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    totalPages = parsed.getPageCount();
    if (totalPages === 0) {
      throw new Error(`ملف PDF "${file.name}" لا يحتوي على أي صفحات.`);
    }
    const p0 = parsed.getPage(0);
    const size = p0.getSize();
    const rot = ((p0.getRotation().angle % 360) + 360) % 360;
    firstPageWidth = rot === 90 || rot === 270 ? size.height : size.width;
    firstPageHeight = rot === 90 || rot === 270 ? size.width : size.height;
    pdfBytes = raw;
  } else if (sourceType === 'image') {
    const res = await convertImageFileToPdf(file);
    pdfBytes = res.pdfBytes;
    totalPages = 1;
    firstPageWidth = res.width;
    firstPageHeight = res.height;
    conversionNote = res.note;
  } else if (sourceType === 'docx') {
    const res = await convertDocxToPdf(file);
    pdfBytes = res.pdfBytes;
    totalPages = res.totalPages;
    firstPageWidth = res.width;
    firstPageHeight = res.height;
    conversionNote = res.note;
  } else if (sourceType === 'xlsx') {
    const res = await convertExcelToPdf(file);
    pdfBytes = res.pdfBytes;
    totalPages = res.totalPages;
    firstPageWidth = res.width;
    firstPageHeight = res.height;
    conversionNote = res.note;
  } else {
    const res = await convertPptxToPdf(file);
    pdfBytes = res.pdfBytes;
    totalPages = res.totalPages;
    firstPageWidth = res.width;
    firstPageHeight = res.height;
    conversionNote = res.note;
  }

  // Generate crisp thumbnail for queue card
  let thumbnailUrl: string | undefined;
  try {
    const thumb = await renderPdfPageDataUrl(id, pdfBytes, 1, 200);
    thumbnailUrl = thumb.dataUrl;
  } catch {
    thumbnailUrl = undefined;
  }

  const isSourceLandscape = firstPageWidth > firstPageHeight * 1.1;

  return {
    id,
    name: file.name,
    sourceType,
    originalSizeBytes: file.size,
    totalPages,
    pdfBytes,
    firstPageWidth,
    firstPageHeight,
    thumbnailUrl,
    conversionNote,
    addedAt: Date.now(),
    settings: {
      ...DEFAULT_PRINT_SETTINGS,
      orientation: isSourceLandscape ? 'landscape' : 'portrait',
      color: sourceType === 'image' ? 'color' : 'bw',
    },
  };
}

/**
 * Generates an instant offline multi-page Arabic/English test PDF (e.g., 16 or 32 pages)
 * so operators can visually test 1-up, 2-up, 4-up, and Arabic/English Booklet imposition
 * and verify all pages show up crisply in the native print dialog.
 */
export async function createSampleTestPdf(pageCount = 16): Promise<QueueItem> {
  const pdfDoc = await PDFDocument.create();
  const { width: pW, height: pH } = PAPER_DIMENSIONS_PT.A4;

  const W = 794;
  const H = 1123;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const fontStack = 'Cairo, "Segoe UI", Tahoma, Arial, sans-serif';

  const palette = [
    '#0067C0',
    '#0E7490',
    '#107C41',
    '#4F46E5',
    '#B45309',
    '#9F1239',
  ];

  for (let i = 1; i <= pageCount; i++) {
    const accent = palette[(i - 1) % palette.length];
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);

    // Outer architectural border
    ctx.strokeStyle = '#DCE3EC';
    ctx.lineWidth = 3;
    ctx.strokeRect(32, 32, W - 64, H - 64);

    // Top banner
    ctx.fillStyle = accent;
    ctx.fillRect(32, 32, W - 64, 108);

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `bold 32px ${fontStack}`;
    ctx.fillText(
      i === 1
        ? 'ALG | PRINT — الغلاف الأمامي'
        : i === pageCount
          ? 'ALG | PRINT — الغلاف الخلفي'
          : `ALG | PRINT — مذكرة اختبار التجميع`,
      W - 64,
      86
    );
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = `500 18px ${fontStack}`;
    ctx.fillText('نموذج اختبار تخطيط 1-up / 2-up / 4-up والبوكليت', W - 64, 118);

    // Giant unmistakable page number badge in center (makes verifying booklet ordering effortless!)
    ctx.fillStyle = '#F3F6FA';
    ctx.beginPath();
    ctx.arc(W / 2, 415, 148, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = accent;
    ctx.font = `800 128px ${fontStack}`;
    ctx.fillText(String(i), W / 2, 448);

    ctx.fillStyle = '#525B67';
    ctx.font = `bold 24px ${fontStack}`;
    ctx.fillText(`صفحة ${i} من ${pageCount}`, W / 2, 504);

    // Sample Arabic content lines
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1A1D21';
    ctx.font = `bold 24px ${fontStack}`;
    ctx.fillText(
      i === 1
        ? 'بداية المستند — الصفحة الأولى (Cover)'
        : i === pageCount
          ? 'نهاية المستند — الصفحة الأخيرة (Back)'
          : `الفصل ${Math.ceil(i / 4)} — القسم ${((i - 1) % 4) + 1}`,
      W - 76,
      648
    );

    ctx.fillStyle = '#4A5568';
    ctx.font = `500 19px ${fontStack}`;
    const sampleLines = [
      'هذا ملف PDF حقيقي متعدد الصفحات تم إنشاؤه محلياً بدون إنترنت للتحقق من محرك الطباعة.',
      'جرّب اختيار بوكليت عربي (تجليد يمين) أو إنجليزي (تجليد شمال) وراقب ترتيب الأرقام في المعاينة.',
      'عند الضغط على (معالجة وطباعة الآن) تظهر جميع الصفحات كاملة وواضحة داخل نافذة الطباعة.',
    ];
    sampleLines.forEach((ln, li) => {
      ctx.fillText(ln, W - 76, 696 + li * 38);
    });

    // Subtle illustrative horizontal bars
    for (let b = 0; b < 4; b++) {
      ctx.fillStyle = b % 2 === 0 ? '#E8EEF5' : '#F1F5F9';
      const barW = W - 152 - b * 55;
      ctx.fillRect(W - 76 - barW, 835 + b * 36, barW, 18);
    }

    // Bottom corner markers for spine verification
    ctx.strokeStyle = '#DCE3EC';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(56, H - 96);
    ctx.lineTo(W - 56, H - 96);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#6F7885';
    ctx.font = `600 18px ${fontStack}`;
    ctx.fillText(`Page ${i} / ${pageCount}  •  ALG | PRINT Engine`, W / 2, H - 58);

    const bytes = await canvasToJpegBytes(canvas, 0.82);
    const jpg = await pdfDoc.embedJpg(bytes);
    const page = pdfDoc.addPage([pW, pH]);
    page.drawImage(jpg, { x: 0, y: 0, width: pW, height: pH });
  }

  canvas.width = 0;
  canvas.height = 0;

  const pdfBytes = new Uint8Array(await pdfDoc.save());
  const id = generateId();
  const thumb = await renderPdfPageDataUrl(id, pdfBytes, 1, 200);

  return {
    id,
    name: `ملف_تجريبي_${pageCount}_صفحة.pdf`,
    sourceType: 'pdf',
    originalSizeBytes: pdfBytes.byteLength,
    totalPages: pageCount,
    pdfBytes,
    firstPageWidth: pW,
    firstPageHeight: pH,
    thumbnailUrl: thumb.dataUrl,
    conversionNote: `ملف اختباري (${pageCount} صفحة) للتحقق من التجميع والطباعة`,
    addedAt: Date.now(),
    settings: {
      ...DEFAULT_PRINT_SETTINGS,
      color: 'color',
    },
  };
}
