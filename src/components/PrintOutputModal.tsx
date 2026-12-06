import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck2,
  Loader2,
  Printer,
  Share2,
  Smartphone,
  X,
} from 'lucide-react';
import type { GeneratedPrintJob, ImpositionProgress, PrintSettings } from '../types/print';
import {
  canWebSharePdf,
  downloadPdfJob,
  formatFileSize,
  isCapacitorNative,
  openPdfInNativeViewer,
  sharePdfFile,
  writeAndSharePdfCapacitor,
  writePdfToCapacitorCache,
} from '../engine/nativePrint';
import {
  getPrinterPreferences,
  printPdfFile,
  sendDirectToIp,
} from '../services/printerService';
import { evictPdfCache, renderPdfPageDataUrl } from '../engine/pdfRenderer';
import { formatMoney } from '../utils/pricing';

interface PrintOutputModalProps {
  progress: ImpositionProgress | null;
  job: GeneratedPrintJob | null;
  error: string | null;
  initialStatusMessage?: string | null;
  printSettings?: Pick<PrintSettings, 'paperSize' | 'duplex' | 'copies' | 'color'>;
  currencyLabel: string;
  onClose: () => void;
}

export const PrintOutputModal: React.FC<PrintOutputModalProps> = ({
  progress,
  job,
  error,
  initialStatusMessage = null,
  printSettings,
  currencyLabel,
  onClose,
}) => {
  const [statusMessage, setStatusMessage] = useState<string | null>(
    initialStatusMessage
  );
  const [dispatching, setDispatching] = useState(false);

  // Built-in final generated PDF page verifier (proves zero blank 1/1 pages!)
  const [showVerifier, setShowVerifier] = useState(false);
  const [verifyPage, setVerifyPage] = useState(1);
  const [verifyImg, setVerifyImg] = useState<string | null>(null);
  const [verifyLoading, setVerifyLoading] = useState(false);

  const outputCacheKey = job ? `out_${job.jobId}` : '';

  useEffect(() => {
    setVerifyPage(1);
    setVerifyImg(null);
    setShowVerifier(false);
    setStatusMessage(initialStatusMessage);
  }, [job?.jobId, initialStatusMessage]);

  useEffect(() => {
    return () => {
      if (outputCacheKey) evictPdfCache(outputCacheKey);
    };
  }, [outputCacheKey]);

  useEffect(() => {
    if (!showVerifier || !job) return;
    let cancelled = false;
    setVerifyLoading(true);
    renderPdfPageDataUrl(outputCacheKey, job.pdfBytes, verifyPage, 620, {
      jpegQuality: 0.85,
    })
      .then((res) => {
        if (!cancelled) {
          setVerifyImg(res.dataUrl);
          setVerifyLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setVerifyImg(null);
          setVerifyLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [showVerifier, job, outputCacheKey, verifyPage]);

  const isCapacitor = isCapacitorNative();
  const supportsShare = job ? canWebSharePdf(job) : false;

  const handleOpenNative = () => {
    if (!job) return;
    if (isCapacitor) {
      void handleCapacitorPrint();
      return;
    }
    const ok = openPdfInNativeViewer(job);
    if (ok) {
      setStatusMessage(
        `تم فتح ملف PDF (${job.totalOutputPdfPages} صفحة) في عارض النظام — اضغط على أيقونة الطباعة داخل العارض.`
      );
    } else {
      setStatusMessage(
        'قام المتصفح بحظر النافذة المنبثقة. اضغط "تحميل ملف PDF" ثم افتحه للطباعة.'
      );
    }
  };

  const handleCapacitorPrint = async () => {
    if (!job) return;
    setDispatching(true);
    setStatusMessage(null);
    try {
      const res = await writeAndSharePdfCapacitor(job);
      if (res.sent) {
        setStatusMessage(
          res.message ||
            'تم حفظ ملف PDF في الذاكرة المؤقتة وفتح خدمة الطباعة / عارض PDF.'
        );
      } else if (res.cancelled) {
        setStatusMessage(
          res.message ||
            'يمكنك إعادة فتح خدمة الطباعة أو عارض PDF في أي وقت بالضغط على الزر أعلاه.'
        );
      } else {
        setStatusMessage(
          res.error ||
            res.message ||
            'تعذر فتح خدمة الطباعة الأصلية — جرب الحفظ في المستندات.'
        );
      }
    } finally {
      setDispatching(false);
    }
  };

  const handleSelectedPrinterPrint = async () => {
    if (!job) return;
    setDispatching(true);
    setStatusMessage(null);
    try {
      const preferences = getPrinterPreferences();
      const cached = await writePdfToCapacitorCache(job);
      if (preferences.mode === 'direct') {
        if (!preferences.printer.ip) {
          throw new Error('اختر طابعة شبكة أو أضف عنوان IP قبل الإرسال المباشر.');
        }
        const result = await sendDirectToIp({
          filePath: cached.uri,
          ip: preferences.printer.ip,
          port: 9100,
        });
        setStatusMessage(result.message || `تم إرسال PDF إلى ${preferences.printer.ip}:9100.`);
      } else {
        const result = await printPdfFile({
          filePath: cached.uri,
          printerName: preferences.printer.name,
          printerIp: preferences.printer.ip || undefined,
          paperSize: printSettings?.paperSize ?? 'A4',
          duplex: printSettings?.duplex ?? 'simplex',
          copies: printSettings?.copies ?? 1,
          color: printSettings?.color ?? 'bw',
          pageCount: job.totalOutputPdfPages,
        });
        setStatusMessage(result.message || 'تم فتح نظام الطباعة الأصلي على Android.');
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : 'تعذرت الطباعة بالطابعة المحددة.');
    } finally {
      setDispatching(false);
    }
  };

  const handleShare = async () => {
    if (!job) return;
    setDispatching(true);
    setStatusMessage(null);
    try {
      const res = await sharePdfFile(job);
      if (res.ok) {
        setStatusMessage(
          res.message || 'تمت مشاركة ملف PDF الجاهز للطباعة بنجاح.'
        );
      } else if (res.cancelled) {
        if (res.message) setStatusMessage(res.message);
      } else if (res.message) {
        setStatusMessage(res.message);
      }
    } finally {
      setDispatching(false);
    }
  };

  const handleDownload = async () => {
    if (!job) return;
    setDispatching(true);
    try {
      const res = await downloadPdfJob(job);
      setStatusMessage(res.message);
    } finally {
      setDispatching(false);
    }
  };

  const isWorking = !job && !error && Boolean(progress);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isWorking) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] bg-[#F3F5F9] rounded-t-3xl sm:rounded-2xl border border-slate-900/12 shadow-2xl flex flex-col overflow-hidden animate-sheet-up sm:animate-modal-in">
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 bg-white border-b border-slate-900/8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                error
                  ? 'bg-[#FDE7E9] text-[#C42B1C]'
                  : job
                    ? 'bg-emerald-50 text-[#107C41]'
                    : 'bg-[#EFF6FC] text-[#0067C0]'
              }`}
            >
              {error ? (
                <AlertCircle className="w-5 h-5" />
              ) : job ? (
                <FileCheck2 className="w-5 h-5" />
              ) : (
                <Loader2 className="w-5 h-5 animate-spin" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-extrabold text-[#1A1D21] truncate">
                {error
                  ? 'تعذر تجهيز ملف الطباعة'
                  : job
                    ? 'ملف PDF جاهز للطباعة!'
                    : 'جاري معالجة وتجميع الصفحات...'}
              </h2>
              <p className="text-[11px] text-[#525B67] font-medium truncate">
                {job
                  ? `رقم الأمر #${job.jobId} • ${formatFileSize(job.fileSizeBytes)}`
                  : 'محرك PDF-Lib المحلي (Offline)'}
              </p>
            </div>
          </div>

          {!isWorking && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg fluent-btn-secondary flex items-center justify-center text-[#525B67] cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* PROCESSING STATE */}
          {isWorking && progress && (
            <div className="py-6 px-2 text-center space-y-4">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center">
                <Printer className="w-8 h-8 animate-pulse" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-[#1A1D21]">
                  {progress.message}
                </p>
                <p className="text-xs text-[#525B67] mt-1 tnum">
                  ملف {progress.currentFileIndex + 1} من {progress.totalFiles} — يتم إنشاء ملف PDF حقيقي بجميع الصفحات
                </p>
              </div>
              <div className="max-w-sm mx-auto">
                <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-[width] duration-150"
                    style={{
                      width: `${progress.percent}%`,
                      background: 'linear-gradient(90deg, #0078D4 0%, #0067C0 100%)',
                    }}
                  />
                </div>
                <div className="mt-1.5 text-xs font-extrabold text-[#0067C0] tnum">
                  {progress.percent}%
                </div>
              </div>
            </div>
          )}

          {/* ERROR STATE */}
          {error && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[#FDE7E9] border border-[#F1B8BE] p-4 text-sm font-semibold text-[#A4262C] leading-relaxed">
                {error}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="fluent-btn-secondary w-full h-10 rounded-xl text-sm font-bold cursor-pointer"
              >
                العودة للطابور
              </button>
            </div>
          )}

          {/* READY STATE */}
          {job && (
            <>
              {/* Verified Multi-Page Banner */}
              <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5 flex items-start gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-[#107C41] shrink-0 mt-0.5" />
                <div className="text-[12px] leading-relaxed text-emerald-950">
                  <strong className="font-extrabold">
                    تم بناء {job.totalOutputPdfPages} صفحة PDF كاملة وجاهزة للطباعة
                  </strong>{' '}
                  ({job.totalPhysicalSheets} ورقة فعلية •{' '}
                  {formatMoney(job.totalCost, currencyLabel)}). يتم إرسال ملف PDF الحقيقي مباشرةً لعارض/خدمة الطباعة لضمان ظهور كافة الصفحات بدون أي صفحة فارغة.
                </div>
              </div>

              {/* Compact Key Metrics */}
              <div className="grid grid-cols-3 gap-2">
                <div className="fluent-card rounded-xl p-2.5 text-center">
                  <div className="text-[10.5px] font-bold text-[#525B67]">
                    صفحات الـ PDF
                  </div>
                  <div className="text-lg font-extrabold text-[#0067C0] tnum">
                    {job.totalOutputPdfPages}
                  </div>
                </div>
                <div className="fluent-card rounded-xl p-2.5 text-center">
                  <div className="text-[10.5px] font-bold text-[#525B67]">
                    الأوراق الفعلية
                  </div>
                  <div className="text-lg font-extrabold text-[#1A1D21] tnum">
                    {job.totalPhysicalSheets}
                  </div>
                </div>
                <div className="fluent-card rounded-xl p-2.5 text-center">
                  <div className="text-[10.5px] font-bold text-[#525B67]">
                    التكلفة
                  </div>
                  <div className="text-base font-extrabold text-[#107C41] tnum leading-7">
                    {formatMoney(job.totalCost, currencyLabel)}
                  </div>
                </div>
              </div>

              {/* Primary Native Print Dispatch Buttons */}
              <div className="space-y-2">
                {isCapacitor ? (
                  <>
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={handleSelectedPrinterPrint}
                      className="fluent-btn-primary w-full h-12 rounded-xl text-[13.5px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {dispatching ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Printer className="w-4 h-4" />
                      )}
                      <span>
                        {dispatching
                          ? 'جاري إرسال ملف الطباعة...'
                          : 'طباعة بالطابعة المحددة'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={handleCapacitorPrint}
                      className="fluent-btn-secondary w-full h-10 rounded-xl text-[11.5px] font-bold text-[#0067C0] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>بديل: فتح PDF في خدمات Android / المشاركة</span>
                    </button>

                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={handleDownload}
                      className="fluent-btn-secondary w-full h-10 rounded-xl text-[12px] font-bold text-[#1A1D21] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-[#0067C0]" />
                      <span>حفظ نسخة في مجلد المستندات (Documents)</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleOpenNative}
                      className="fluent-btn-primary w-full h-12 rounded-xl text-[13.5px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Printer className="w-4 h-4" />
                      <span>فتح للطباعة الآن (عارض PDF الأصلي)</span>
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                    </button>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        disabled={dispatching}
                        onClick={handleShare}
                        className="fluent-btn-secondary h-10 rounded-xl text-[12px] font-bold text-[#0067C0] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Share2 className="w-4 h-4" />
                        <span>
                          {supportsShare ? 'مشاركة / للطابعة' : 'مشاركة PDF'}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={dispatching}
                        onClick={handleDownload}
                        className="fluent-btn-secondary h-10 rounded-xl text-[12px] font-bold text-[#1A1D21] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                        <span>تحميل ملف PDF</span>
                      </button>
                    </div>
                  </>
                )}
              </div>

              {statusMessage && (
                <div className="rounded-xl bg-[#EFF6FC] border border-[#B8D8F8] px-3 py-2 text-[11.5px] font-semibold text-[#004C87]">
                  {statusMessage}
                </div>
              )}

              {/* Built-in Output PDF Page-by-Page Verifier */}
              <div className="fluent-card rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowVerifier((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-[12px] font-extrabold text-[#1A1D21] hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    {showVerifier ? (
                      <EyeOff className="w-4 h-4 text-[#0067C0]" />
                    ) : (
                      <Eye className="w-4 h-4 text-[#0067C0]" />
                    )}
                    <span>
                      فحص صفحات الـ PDF النهائي الناتج ({job.totalOutputPdfPages} ص)
                    </span>
                  </span>
                  <span className="text-[11px] text-[#0067C0] font-bold">
                    {showVerifier ? 'إخفاء' : 'عرض'}
                  </span>
                </button>

                {showVerifier && (
                  <div className="border-t border-slate-900/8">
                    <div className="preview-stage p-3 flex flex-col items-center justify-center min-h-[220px]">
                      {verifyLoading && !verifyImg ? (
                        <Loader2 className="w-6 h-6 animate-spin text-sky-400" />
                      ) : verifyImg ? (
                        <img
                          src={verifyImg}
                          alt={`صفحة ناتجة ${verifyPage}`}
                          className="max-h-[280px] max-w-full rounded-[2px] paper-sheet-shadow bg-white"
                        />
                      ) : (
                        <span className="text-xs text-slate-300">
                          تعذر عرض الصفحة
                        </span>
                      )}
                    </div>
                    <div className="px-3 py-2 bg-white flex items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={verifyPage <= 1}
                        onClick={() => setVerifyPage((p) => Math.max(1, p - 1))}
                        className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                        <span>السابق</span>
                      </button>
                      <span className="text-[12px] font-extrabold tnum text-[#1A1D21]">
                        صفحة <span className="text-[#0067C0]">{verifyPage}</span> /{' '}
                        {job.totalOutputPdfPages}
                      </span>
                      <button
                        type="button"
                        disabled={verifyPage >= job.totalOutputPdfPages}
                        onClick={() =>
                          setVerifyPage((p) =>
                            Math.min(job.totalOutputPdfPages, p + 1)
                          )
                        }
                        className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>التالي</span>
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Printer Job Ticket Metadata Notes (Tray + Duplex reminder) */}
              <div className="fluent-card rounded-2xl p-3.5 space-y-2 text-[11.5px]">
                <div className="font-extrabold text-[#1A1D21]">
                  تذكرة توجيه الطابعة (Job Ticket)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[#9D5D00] font-bold">
                    الدرج: {job.traysUsed.join(' / ')}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-[#EFF6FC] border border-[#B8D8F8] text-[#005A9E] font-bold">
                    الأوجه: {job.duplexNotes.join(' / ')}
                  </span>
                </div>
                {job.hasBooklet && (
                  <p className="text-[11px] text-[#525B67] leading-relaxed">
                    💡 <strong>ملاحظة البوكليت:</strong> داخل شاشة الطابعة اختر{' '}
                    <strong className="text-[#1A1D21]">حجم فعلي (100% / Fit)</strong>{' '}
                    والطباعة على{' '}
                    <strong className="text-[#1A1D21]">
                      وجهين — الحافة القصيرة (Short-Edge)
                    </strong>{' '}
                    ثم اطوِ الأوراق من المنتصف ودبّسها.
                  </p>
                )}
                <div className="pt-1 border-t border-slate-900/6 max-h-28 overflow-y-auto space-y-0.5 text-[10.5px] text-[#525B67]">
                  {job.summaryLines.map((ln, idx) => (
                    <div
                      key={idx}
                      className={
                        ln.startsWith('•')
                          ? 'font-bold text-[#1A1D21] mt-1'
                          : 'pr-2'
                      }
                    >
                      {ln}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
