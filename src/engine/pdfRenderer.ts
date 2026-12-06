import * as pdfjsLib from 'pdfjs-dist';
// @ts-expect-error pdfjs-dist worker bundle exports WorkerMessageHandler
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs';

// Attach bundled worker directly to globalThis so pdfjs-dist runs 100% offline
// with ZERO external worker URL fetches (works inside single-file HTML & Capacitor WebView).
const g = globalThis as unknown as { pdfjsWorker?: unknown };
if (!g.pdfjsWorker) {
  g.pdfjsWorker = pdfjsWorker;
}

type PDFDocumentProxy = pdfjsLib.PDFDocumentProxy;

const docCache = new Map<string, Promise<PDFDocumentProxy>>();
const pageImageCache = new Map<string, string>();
const MAX_IMAGE_CACHE_ENTRIES = 160;

function trimImageCache(): void {
  while (pageImageCache.size > MAX_IMAGE_CACHE_ENTRIES) {
    const firstKey = pageImageCache.keys().next().value;
    if (!firstKey) break;
    pageImageCache.delete(firstKey);
  }
}

export function getPdfDocument(
  cacheKey: string,
  pdfBytes: Uint8Array
): Promise<PDFDocumentProxy> {
  const existing = docCache.get(cacheKey);
  if (existing) return existing;

  // Always pass a copied Uint8Array slice so pdf.js never detaches our queue's ArrayBuffer!
  const task = pdfjsLib.getDocument({
    data: pdfBytes.slice(),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: false,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });

  const promise = task.promise.catch((err) => {
    docCache.delete(cacheKey);
    throw err;
  });

  docCache.set(cacheKey, promise);
  return promise;
}

export async function renderPdfPageDataUrl(
  cacheKey: string,
  pdfBytes: Uint8Array,
  pageNumber: number,
  targetMaxDim = 520,
  options?: { grayscale?: boolean; jpegQuality?: number }
): Promise<{ dataUrl: string; width: number; height: number }> {
  const isGray = Boolean(options?.grayscale);
  const roundedDim = Math.round(targetMaxDim / 40) * 40;
  const imgKey = `${cacheKey}::p${pageNumber}::d${roundedDim}::g${isGray ? 1 : 0}`;

  const cached = pageImageCache.get(imgKey);
  if (cached) {
    // Re-insert for LRU freshness
    pageImageCache.delete(imgKey);
    pageImageCache.set(imgKey, cached);
    const [meta, url] = cached.split('|DATA|');
    const [w, h] = meta.split('x').map(Number);
    return { dataUrl: url, width: w, height: h };
  }

  const doc = await getPdfDocument(cacheKey, pdfBytes);
  const safePage = Math.max(1, Math.min(pageNumber, doc.numPages));
  const page = await doc.getPage(safePage);

  const baseViewport = page.getViewport({ scale: 1 });
  const maxBase = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(3.0, Math.max(0.25, targetMaxDim / maxBase));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('تعذر تهيئة سياق الرسم للمعاينة');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvasContext: ctx,
    viewport,
  }).promise;

  if (isGray) {
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      // ITU-R BT.709 perceptual luminance
      const y = (d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) | 0;
      d[i] = y;
      d[i + 1] = y;
      d[i + 2] = y;
    }
    ctx.putImageData(imgData, 0, 0);
  }

  const dataUrl = canvas.toDataURL('image/jpeg', options?.jpegQuality ?? 0.86);
  // Release GPU/canvas backing memory immediately
  canvas.width = 0;
  canvas.height = 0;

  pageImageCache.set(imgKey, `${viewport.width}x${viewport.height}|DATA|${dataUrl}`);
  trimImageCache();

  return { dataUrl, width: viewport.width, height: viewport.height };
}

export async function renderPdfPageGrayscaleJpegBytes(
  cacheKey: string,
  pdfBytes: Uint8Array,
  pageNumber: number,
  dpiScaleMaxDim = 1550
): Promise<{ jpegBytes: Uint8Array; width: number; height: number }> {
  const doc = await getPdfDocument(cacheKey, pdfBytes);
  const safePage = Math.max(1, Math.min(pageNumber, doc.numPages));
  const page = await doc.getPage(safePage);

  const baseViewport = page.getViewport({ scale: 1 });
  const maxBase = Math.max(baseViewport.width, baseViewport.height, 1);
  const scale = Math.min(2.6, Math.max(0.8, dpiScaleMaxDim / maxBase));
  const viewport = page.getViewport({ scale });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas context error');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722) | 0;
    d[i] = y;
    d[i + 1] = y;
    d[i + 2] = y;
  }
  ctx.putImageData(imgData, 0, 0);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode grayscale JPEG'))),
      'image/jpeg',
      0.86
    );
  });

  canvas.width = 0;
  canvas.height = 0;

  const buf = await blob.arrayBuffer();
  return {
    jpegBytes: new Uint8Array(buf),
    width: baseViewport.width,
    height: baseViewport.height,
  };
}

export function evictPdfCache(cacheKey: string): void {
  const docPromise = docCache.get(cacheKey);
  if (docPromise) {
    docCache.delete(cacheKey);
    docPromise
      .then((doc) => doc.destroy())
      .catch(() => {
        /* ignore */
      });
  }

  for (const key of Array.from(pageImageCache.keys())) {
    if (key.startsWith(`${cacheKey}::`)) {
      pageImageCache.delete(key);
    }
  }
}
