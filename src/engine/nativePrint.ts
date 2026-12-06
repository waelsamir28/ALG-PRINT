import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { GeneratedPrintJob } from '../types/print';

export interface NativeDispatchResult {
  sent: boolean;
  cancelled?: boolean;
  channel?: string;
  fileUri?: string;
  cacheFileName?: string;
  message?: string;
  error?: string;
}

const cachedJobUris = new Map<string, { uri: string; path: string }>();
let shareInProgress = false;

/**
 * Returns true when running inside a native Capacitor Android/iOS wrapper.
 */
export function isCapacitorNative(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function getCapacitorPlatform(): string {
  try {
    return Capacitor.getPlatform();
  } catch {
    return 'web';
  }
}

/**
 * Chunked Uint8Array -> base64 fallback for environments without FileReader.
 */
function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

/**
 * Fast C++-backed Blob -> raw base64 encoder (handles 30+ / 200+ page PDFs cleanly
 * on low-memory Android WebViews without intermediate JS string bloat).
 */
async function blobToBase64(
  blob: Blob,
  fallbackBytes: Uint8Array
): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            resolve(reader.result);
          } else {
            reject(new Error('Unexpected FileReader result'));
          }
        };
        reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
        reader.readAsDataURL(blob);
      });
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx !== -1) {
        return dataUrl.slice(commaIdx + 1);
      }
    } catch {
      // Fall back to chunked encoder below
    }
  }
  return uint8ToBase64(fallbackBytes);
}

/**
 * Produces a strict ASCII-safe `.pdf` cache filename so Android's
 * `MimeTypeMap.getFileExtensionFromUrl()` always resolves `"pdf"` -> `"application/pdf"`
 * (Android SDK returns empty string for non-ASCII / Arabic filenames in Intent choosers).
 */
export function toAsciiCachePdfName(job: GeneratedPrintJob): string {
  const safeId = job.jobId.replace(/[^A-Za-z0-9_-]/g, '') || String(Date.now());
  return `ALG_PRINT_${safeId}_${job.totalOutputPdfPages}p.pdf`;
}

/**
 * Best-effort cleanup of older temporary PDFs in Directory.Cache while keeping
 * the 3 most recent jobs untouched so active Android print spoolers stay safe.
 */
async function pruneOldCachedPdfs(keepFileName: string): Promise<void> {
  try {
    const listing = await Filesystem.readdir({
      path: '',
      directory: Directory.Cache,
    });
    const printFiles = listing.files
      .filter(
        (f) =>
          f.type === 'file' &&
          f.name.startsWith('ALG_PRINT_') &&
          f.name.endsWith('.pdf') &&
          f.name !== keepFileName
      )
      .sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0));

    // Keep 2 previous files + current file (3 total)
    const stale = printFiles.slice(2);
    for (const file of stale) {
      await Filesystem.deleteFile({
        path: file.name,
        directory: Directory.Cache,
      }).catch(() => {});
    }
  } catch {
    // Non-fatal cache hygiene failure
  }
}

/**
 * Writes the generated `pdf-lib` output PDF directly into `Directory.Cache`
 * using `@capacitor/filesystem` and returns its native `file://` URI.
 */
export async function writePdfToCapacitorCache(
  job: GeneratedPrintJob
): Promise<{ uri: string; path: string }> {
  const existing = cachedJobUris.get(job.jobId);
  if (existing) {
    return existing;
  }

  const cacheFileName = toAsciiCachePdfName(job);
  const base64Data = await blobToBase64(job.blob, job.pdfBytes);

  // When `encoding` is omitted, @capacitor/filesystem decodes base64 directly to raw binary PDF bytes.
  const writeRes = await Filesystem.writeFile({
    path: cacheFileName,
    data: base64Data,
    directory: Directory.Cache,
    recursive: true,
  });

  let fileUri = writeRes.uri;
  if (!fileUri) {
    const uriRes = await Filesystem.getUri({
      path: cacheFileName,
      directory: Directory.Cache,
    });
    fileUri = uriRes.uri;
  }

  const entry = { uri: fileUri, path: cacheFileName };
  cachedJobUris.set(job.jobId, entry);

  // Clean up old cache files in the background (never block printing)
  void pruneOldCachedPdfs(cacheFileName);

  return entry;
}

function isShareCanceledError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof Error) {
    const name = err.name.toLowerCase();
    const msg = err.message.toLowerCase();
    return (
      name === 'aborterror' ||
      msg.includes('cancel') ||
      msg.includes('dismissed')
    );
  }
  return String(err).toLowerCase().includes('cancel');
}

/**
 * Primary Capacitor Android/iOS offline print pipeline:
 * 1. Writes the real `pdf-lib` multi-page PDF into `Directory.Cache` via `@capacitor/filesystem`.
 * 2. Opens/shares it immediately via `@capacitor/share` using `files: [fileUri]` with clean
 *    `application/pdf` MIME resolution via Android FileProvider so Print Service / PDF Viewers
 *    render all pages crisply with zero blank 1/1 pages.
 */
export async function writeAndSharePdfCapacitor(
  job: GeneratedPrintJob
): Promise<NativeDispatchResult> {
  if (!isCapacitorNative()) {
    return { sent: false };
  }

  if (shareInProgress) {
    return {
      sent: false,
      message: 'نافذة الطباعة / المشاركة مفتوحة بالفعل.',
    };
  }

  shareInProgress = true;
  let cached: { uri: string; path: string } | null = null;

  try {
    cached = await writePdfToCapacitorCache(job);

    const shareTitle = `ALG PRINT — ${job.totalOutputPdfPages} صفحة (${job.totalPhysicalSheets} ورقة)`;
    const dialogTitle = 'اختر خدمة الطباعة أو عارض PDF';

    try {
      // Pass `files: [uri]` (without `text`) so Android sets pure `application/pdf`
      // Intent MIME type and exposes Print Service / Mopria / HP / Canon / PDF Viewers.
      await Share.share({
        title: shareTitle,
        files: [cached.uri],
        dialogTitle,
      });
    } catch (shareErr) {
      if (isShareCanceledError(shareErr)) {
        return {
          sent: false,
          cancelled: true,
          fileUri: cached.uri,
          cacheFileName: cached.path,
          message: `تم حفظ الملف (${cached.path}) — اضغط "فتح للطباعة الآن" لإعادة فتح خدمة الطباعة في أي وقت.`,
        };
      }
      // Fallback using `url` field for legacy share handlers
      await Share.share({
        title: shareTitle,
        url: cached.uri,
        dialogTitle,
      });
    }

    return {
      sent: true,
      channel: 'Android Print / PDF Share',
      fileUri: cached.uri,
      cacheFileName: cached.path,
      message: `تم حفظ ${job.totalOutputPdfPages} صفحة في ذاكرة التطبيق (${cached.path}) وإرسالها لعارض PDF / خدمة الطباعة بنجاح.`,
    };
  } catch (err) {
    if (isShareCanceledError(err)) {
      return {
        sent: false,
        cancelled: true,
        fileUri: cached?.uri,
        cacheFileName: cached?.path,
        message: cached
          ? `تم تجهيز الملف (${cached.path}) — يمكنك إعادة فتح نافذة الطباعة بالزر أعلاه.`
          : 'تم إلغاء نافذة المشاركة.',
      };
    }

    return {
      sent: false,
      fileUri: cached?.uri,
      cacheFileName: cached?.path,
      error:
        err instanceof Error
          ? err.message
          : 'تعذر حفظ ملف PDF أو فتح خدمة الطباعة على الجهاز.',
    };
  } finally {
    shareInProgress = false;
  }
}

/**
 * Alias preserved for callers checking whether native Capacitor handoff is active.
 */
export function hasCapacitorPrinter(): boolean {
  return isCapacitorNative();
}

export async function printViaCapacitorPlugin(
  job: GeneratedPrintJob
): Promise<NativeDispatchResult> {
  return writeAndSharePdfCapacitor(job);
}

/**
 * Save a persistent copy to `Directory.Documents` when running in Capacitor Android/iOS.
 */
export async function savePdfToCapacitorDocuments(
  job: GeneratedPrintJob
): Promise<{ ok: boolean; path?: string; message: string }> {
  const safeFileName = toAsciiCachePdfName(job);
  try {
    const base64Data = await blobToBase64(job.blob, job.pdfBytes);
    await Filesystem.writeFile({
      path: `ALG_PRINT/${safeFileName}`,
      data: base64Data,
      directory: Directory.Documents,
      recursive: true,
    });
    return {
      ok: true,
      path: `Documents/ALG_PRINT/${safeFileName}`,
      message: `تم حفظ الملف في: Documents/ALG_PRINT/${safeFileName}`,
    };
  } catch {
    // Some Android versions restrict direct public Documents writes; write to Cache & open Share sheet
    try {
      const cached = await writePdfToCapacitorCache(job);
      return {
        ok: true,
        path: cached.path,
        message: `تم حفظ الملف مؤقتاً (${cached.path}) — استخدم زر المشاركة لحفظه في مجلد التنزيلات أو طباعته.`,
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error
            ? `تعذر حفظ الملف: ${err.message}`
            : 'تعذر حفظ ملف PDF على الجهاز.',
      };
    }
  }
}

export function canWebSharePdf(job: GeneratedPrintJob): boolean {
  if (isCapacitorNative()) return true;
  try {
    if (typeof navigator === 'undefined' || !navigator.share) return false;
    if (typeof navigator.canShare === 'function') {
      const testFile = new File([job.blob], job.fileName, {
        type: 'application/pdf',
      });
      return navigator.canShare({ files: [testFile] });
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Opens the REAL generated PDF Blob URL in the system/browser native PDF viewer (Web).
 * NEVER uses window.print() on the HTML DOM!
 */
export function openPdfInNativeViewer(job: GeneratedPrintJob): boolean {
  try {
    const opened = window.open(job.blobUrl, '_blank', 'noopener,noreferrer');
    if (opened) {
      return true;
    }
    const link = document.createElement('a');
    link.href = job.blobUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    return true;
  } catch {
    return false;
  }
}

/**
 * Share the generated PDF directly via Capacitor Share (on Android/iOS) or Web Share API (on Web).
 */
export async function sharePdfFile(
  job: GeneratedPrintJob
): Promise<{ ok: boolean; cancelled?: boolean; message?: string }> {
  if (isCapacitorNative()) {
    const res = await writeAndSharePdfCapacitor(job);
    return {
      ok: res.sent,
      cancelled: res.cancelled,
      message: res.message ?? res.error,
    };
  }

  try {
    if (!navigator.share) {
      return {
        ok: false,
        message:
          'المتصفح الحالي لا يدعم المشاركة المباشرة، استخدم "فتح للطباعة" أو "تحميل ملف PDF".',
      };
    }

    const pdfFile = new File([job.blob], job.fileName, {
      type: 'application/pdf',
      lastModified: job.createdAt,
    });

    if (
      typeof navigator.canShare === 'function' &&
      !navigator.canShare({ files: [pdfFile] })
    ) {
      return {
        ok: false,
        message:
          'مشاركة ملفات PDF غير مفعّلة في هذا المتصفح، استخدم "فتح للطباعة" أو "تحميل ملف PDF".',
      };
    }

    await navigator.share({
      title: `ALG | PRINT — ${job.jobId}`,
      text: `أمر طباعة جاهز: ${job.totalOutputPdfPages} صفحة PDF • ${job.totalPhysicalSheets} ورقة فعلية • الدرج: ${job.traysUsed.join(' / ')}`,
      files: [pdfFile],
    });
    return { ok: true };
  } catch (err) {
    if (isShareCanceledError(err)) {
      return { ok: false, cancelled: true };
    }
    return {
      ok: false,
      message: 'تعذرت المشاركة المباشرة، يمكنك فتح الملف للطباعة أو تحميله.',
    };
  }
}

/**
 * Direct offline download (Web) or save to Documents folder (Capacitor Android/iOS).
 */
export async function downloadPdfJob(
  job: GeneratedPrintJob
): Promise<{ ok: boolean; message: string }> {
  if (isCapacitorNative()) {
    return savePdfToCapacitorDocuments(job);
  }

  const link = document.createElement('a');
  link.href = job.blobUrl;
  link.download = job.fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return {
    ok: true,
    message: `تم تحميل الملف: ${job.fileName}`,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
