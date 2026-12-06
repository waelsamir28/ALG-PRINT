import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Combine,
  Eye,
  FilePlus2,
  Files,
  FlaskConical,
  ListOrdered,
  Loader2,
  MessageCircle,
  Printer,
  Settings,
  Sparkles,
  Trash2,
  UploadCloud,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  GeneratedPrintJob,
  ImpositionProgress,
  LicenseState,
  PricingConfig,
  PrintSettings,
  QueueItem,
} from './types/print';
import {
  clearLicense,
  getTrialRemainingDays,
  loadActiveLicense,
} from './utils/security';
import {
  buildWhatsAppOrderUrl,
  calculateItemCost,
  formatMoney,
  loadPricingConfig,
  savePricingConfig,
} from './utils/pricing';
import {
  createSampleTestPdf,
  ingestFileToQueueItem,
  mergeQueueItemsToSinglePdf,
} from './engine/fileConverter';
import { generateImposedPdf, parsePageRange } from './engine/pdfImposition';
import { evictPdfCache } from './engine/pdfRenderer';
import {
  isCapacitorNative,
  writeAndSharePdfCapacitor,
} from './engine/nativePrint';
import { BrandMark } from './components/BrandMark';
import { SplashScreen } from './components/SplashScreen';
import { PasswordGate } from './components/PasswordGate';
import { QueueItemCard } from './components/QueueItemCard';
import { LiveSheetPreview } from './components/LiveSheetPreview';
import { SettingsDrawer } from './components/SettingsDrawer';
import { AdminPriceModal } from './components/AdminPriceModal';
import { PrintOutputModal } from './components/PrintOutputModal';

type AppStage = 'splash' | 'gate' | 'workspace';

interface ToastNotice {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
}

const ACCEPTED_FILES =
  '.pdf,.docx,.pptx,.xlsx,.xls,.csv,.jpg,.jpeg,.png,.webp,.bmp,application/pdf,image/*';

export function App() {
  const [stage, setStage] = useState<AppStage>('splash');
  const [license, setLicense] = useState<LicenseState | null>(null);
  const [trialExpired, setTrialExpired] = useState(false);

  const [pricing, setPricing] = useState<PricingConfig>(() => loadPricingConfig());
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [mobileTab, setMobileTab] = useState<'queue' | 'preview'>('queue');
  const [previewModalId, setPreviewModalId] = useState<string | null>(null);
  const [settingsModalId, setSettingsModalId] = useState<string | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [importingLabel, setImportingLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  // Print imposition output modal state
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [printProgress, setPrintProgress] = useState<ImpositionProgress | null>(
    null
  );
  const [generatedJob, setGeneratedJob] = useState<GeneratedPrintJob | null>(
    null
  );
  const [printError, setPrintError] = useState<string | null>(null);
  const [printStatusMessage, setPrintStatusMessage] = useState<string | null>(
    null
  );

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback(
    (kind: ToastNotice['kind'], text: string, duration = 3400) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      const id = Date.now();
      setToast({ id, kind, text });
      toastTimerRef.current = window.setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, duration);
    },
    []
  );

  // Cleanup blob URL on unmount or job replace
  useEffect(() => {
    return () => {
      if (generatedJob?.blobUrl) {
        URL.revokeObjectURL(generatedJob.blobUrl);
      }
    };
  }, [generatedJob]);

  const handleSplashComplete = useCallback(() => {
    const check = loadActiveLicense();
    if (check.license) {
      setLicense(check.license);
      setTrialExpired(false);
      setStage('workspace');
    } else {
      setLicense(null);
      setTrialExpired(check.expired);
      setStage('gate');
    }
  }, []);

  const handleUnlocked = useCallback((newLicense: LicenseState) => {
    setLicense(newLicense);
    setTrialExpired(false);
    setStage('workspace');
  }, []);

  const handleLockApp = useCallback(() => {
    clearLicense();
    setLicense(null);
    setTrialExpired(false);
    setShowAdminModal(false);
    setStage('gate');
  }, []);

  const handleSavePricing = useCallback(
    (next: PricingConfig) => {
      setPricing(next);
      savePricingConfig(next);
      showToast('success', 'تم حفظ قائمة الأسعار بنجاح.');
    },
    [showToast]
  );

  // Add multiple files into the active print queue
  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const added: QueueItem[] = [];
      const errors: string[] = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setImportingLabel(
          `جاري معالجة (${i + 1}/${files.length}): ${file.name}`
        );
        try {
          const item = await ingestFileToQueueItem(file);
          added.push(item);
        } catch (err) {
          errors.push(
            err instanceof Error
              ? err.message
              : `تعذر قراءة الملف "${file.name}"`
          );
        }
      }

      setImportingLabel(null);

      if (added.length > 0) {
        setQueue((prev) => [...prev, ...added]);
        setSelectedId((prev) => prev ?? added[0].id);
        const convertedCount = added.filter((a) => a.sourceType !== 'pdf').length;
        if (convertedCount > 0) {
          showToast(
            'success',
            `تمت إضافة ${added.length} ملف (وتحويل ${convertedCount} تلقائياً إلى PDF).`
          );
        } else {
          showToast(
            'success',
            added.length === 1
              ? `تمت إضافة "${added[0].name}" (${added[0].totalPages} صفحة).`
              : `تمت إضافة ${added.length} ملفات إلى طابور الطباعة.`
          );
        }
      }

      if (errors.length > 0) {
        showToast('error', errors[0], 5000);
      }
    },
    [showToast]
  );

  const handleAddSamplePdf = useCallback(
    async (pages: number) => {
      if (importingLabel) return;
      setImportingLabel(`جاري إنشاء ملف تجريبي (${pages} صفحة)...`);
      try {
        const sample = await createSampleTestPdf(pages);
        setQueue((prev) => [...prev, sample]);
        setSelectedId(sample.id);
        showToast(
          'success',
          `تم إنشاء ملف تجريبي حقيقي (${pages} صفحة) — جرّب المعاينة والبوكليت!`
        );
      } catch {
        showToast('error', 'تعذر إنشاء الملف التجريبي.');
      } finally {
        setImportingLabel(null);
      }
    },
    [importingLabel, showToast]
  );

  const handleMergeImages = useCallback(async () => {
    const imgItems = queue.filter((q) => q.sourceType === 'image');
    if (imgItems.length < 2) return;
    setImportingLabel(`جاري دمج ${imgItems.length} صور في ملف PDF واحد...`);
    try {
      const merged = await mergeQueueItemsToSinglePdf(
        imgItems,
        `ألبوم_${imgItems.length}_صور.pdf`
      );
      imgItems.forEach((it) => evictPdfCache(it.id));
      setQueue((prev) => [
        ...prev.filter((q) => q.sourceType !== 'image'),
        merged,
      ]);
      setSelectedId(merged.id);
      showToast(
        'success',
        `تم دمج ${imgItems.length} صور في ملف PDF واحد (${merged.totalPages} صفحة) — جاهز لـ 2-up و 4-up والبوكليت!`
      );
    } catch {
      showToast('error', 'تعذر دمج الصور.');
    } finally {
      setImportingLabel(null);
    }
  }, [queue, showToast]);

  const handleUpdateItemSettings = useCallback(
    (id: string, patch: Partial<PrintSettings>) => {
      setQueue((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, settings: { ...item.settings, ...patch } }
            : item
        )
      );
    },
    []
  );

  const handleApplySettingsToAll = useCallback(
    (sourceId: string) => {
      setQueue((prev) => {
        const src = prev.find((i) => i.id === sourceId);
        if (!src) return prev;
        const {
          layout,
          bindingDirection,
          paperSize,
          orientation,
          duplex,
          tray,
          color,
          copies,
          drawGuides,
          marginPt,
          forceRasterGrayscale,
          rotateBackSide180,
        } = src.settings;
        return prev.map((it) => ({
          ...it,
          settings: {
            ...it.settings,
            layout,
            bindingDirection,
            paperSize,
            orientation,
            duplex,
            tray,
            color,
            copies,
            drawGuides,
            marginPt,
            forceRasterGrayscale,
            rotateBackSide180,
          },
        }));
      });
      showToast('success', 'تم تطبيق الإعدادات على جميع ملفات الطابور.');
    },
    [showToast]
  );

  const handleRemoveItem = useCallback((id: string) => {
    evictPdfCache(id);
    setQueue((prev) => {
      const next = prev.filter((item) => item.id !== id);
      setSelectedId((curr) => (curr === id ? (next[0]?.id ?? null) : curr));
      return next;
    });
    setPreviewModalId((curr) => (curr === id ? null : curr));
    setSettingsModalId((curr) => (curr === id ? null : curr));
  }, []);

  const handleClearQueue = useCallback(() => {
    queue.forEach((item) => evictPdfCache(item.id));
    setQueue([]);
    setSelectedId(null);
    setMobileTab('queue');
    setPreviewModalId(null);
    setSettingsModalId(null);
    showToast('info', 'تم تفريغ طابور الطباعة.');
  }, [queue, showToast]);

  // Derived Totals (Smart Pricing Calculator)
  const totals = useMemo(() => {
    let totalPhysicalSheets = 0;
    let totalOutputPdfPages = 0;
    let totalCost = 0;
    let hasInvalidRange = false;

    for (const item of queue) {
      const range = parsePageRange(
        item.totalPages,
        item.settings.pageRangeMode,
        item.settings.customRange
      );
      if (!range.isValid) hasInvalidRange = true;
      const b = calculateItemCost(item, pricing);
      totalPhysicalSheets += b.totalPhysicalSheets;
      totalOutputPdfPages += b.totalOutputPdfPages;
      totalCost += b.totalCost;
    }

    return {
      totalFiles: queue.length,
      totalPhysicalSheets,
      totalOutputPdfPages,
      totalCost: Math.round(totalCost * 100) / 100,
      hasInvalidRange,
      imageCount: queue.filter((i) => i.sourceType === 'image').length,
    };
  }, [queue, pricing]);

  const selectedItem = useMemo(
    () => queue.find((i) => i.id === selectedId) ?? queue[0] ?? null,
    [queue, selectedId]
  );
  const previewModalItem = useMemo(
    () => queue.find((i) => i.id === previewModalId) ?? null,
    [queue, previewModalId]
  );
  const settingsModalItem = useMemo(
    () => queue.find((i) => i.id === settingsModalId) ?? null,
    [queue, settingsModalId]
  );

  /**
   * CRITICAL FIX FOR BLANK 1/1 PRINT BUG:
   * NEVER calls window.print() on the HTML DOM!
   * Builds a REAL processed multi-page output PDF blob with pdf-lib containing
   * exact selected ranges, 1-up/2-up/4-up/Booklet imposition, and copies,
   * then sends/opens that real PDF blob via native viewer / share / Capacitor printer.
   */
  const handleProcessAndPrint = useCallback(async () => {
    if (queue.length === 0) {
      showToast('error', 'أضف ملفاً واحداً على الأقل قبل الطباعة.');
      return;
    }
    if (totals.hasInvalidRange) {
      showToast(
        'error',
        'يوجد ملف يحتوي على نطاق صفحات غير صالح. راجع الإعدادات أولاً.'
      );
      return;
    }

    if (generatedJob?.blobUrl) {
      URL.revokeObjectURL(generatedJob.blobUrl);
    }

    setGeneratedJob(null);
    setPrintError(null);
    setPrintStatusMessage(null);
    setPrintProgress({
      phase: 'preparing',
      percent: 2,
      message: 'بدء المعالجة المحلية لملفات الطابور...',
      currentFileIndex: 0,
      totalFiles: queue.length,
      currentFileName: queue[0].name,
    });
    setPrintModalOpen(true);

    try {
      const job = await generateImposedPdf(
        queue,
        pricing,
        totals.totalCost,
        (prog) => setPrintProgress(prog)
      );

      // When running inside Capacitor Android/iOS (Capacitor.isNativePlatform()),
      // write the real pdf-lib output PDF directly to Directory.Cache via @capacitor/filesystem
      // and open/share immediately via @capacitor/share so Android Print Service / PDF Viewer
      // displays all pages cleanly with zero blank pages.
      if (isCapacitorNative()) {
        setPrintProgress({
          phase: 'finalizing',
          percent: 99,
          message: 'جاري حفظ ملف PDF في ذاكرة التطبيق وفتح خدمة الطباعة...',
          currentFileIndex: queue.length - 1,
          totalFiles: queue.length,
          currentFileName: job.fileName,
        });
        const nativeRes = await writeAndSharePdfCapacitor(job);
        setPrintStatusMessage(nativeRes.message ?? nativeRes.error ?? null);
      }

      setGeneratedJob(job);
    } catch (err) {
      setPrintError(
        err instanceof Error
          ? err.message
          : 'حدث خطأ غير متوقع أثناء بناء ملف PDF.'
      );
    }
  }, [queue, pricing, totals.hasInvalidRange, totals.totalCost, generatedJob, showToast]);

  const handleSendWhatsApp = useCallback(() => {
    if (queue.length === 0) {
      showToast('error', 'أضف ملفاً واحداً على الأقل لإرسال الطلب.');
      return;
    }
    const url = buildWhatsAppOrderUrl(queue, pricing);
    window.open(url, '_blank', 'noopener,noreferrer');
  }, [queue, pricing, showToast]);

  // Drag-and-drop handlers
  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };
  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    if (e.currentTarget === e.target) setIsDragging(false);
  };
  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  if (stage === 'splash') {
    return <SplashScreen onComplete={handleSplashComplete} />;
  }

  if (stage === 'gate' || !license) {
    return (
      <PasswordGate
        trialExpired={trialExpired}
        onUnlocked={handleUnlocked}
      />
    );
  }

  const trialDays = getTrialRemainingDays(license);

  return (
    <div
      className="min-h-dvh flex flex-col mica-bg text-[#1A1D21]"
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      {/* Hidden Multi-File Input */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_FILES}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      {/* Top Windows 11 Fluent Title Bar */}
      <header className="sticky top-0 z-30 fluent-acrylic border-x-0 border-t-0 rounded-none">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-[60px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <BrandMark size="sm" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  dir="ltr"
                  className="inline-flex items-center gap-1.5 text-[16px] sm:text-[18px] font-extrabold tracking-tight text-[#1A1D21]"
                >
                  <span>ALG</span>
                  <span className="inline-block w-[2px] h-4 rounded-full bg-[#0067C0]" />
                  <span className="text-[#0067C0]">PRINT</span>
                </span>
                {license.type === 'lifetime' ? (
                  <span className="px-2 py-0.5 rounded-full bg-[#EFF6FC] border border-[#B8D8F8] text-[10px] font-extrabold text-[#0067C0]">
                    PRO
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded-full bg-[#FFF4CE] border border-[#E6C56B] text-[10px] font-extrabold text-[#9D5D00] tnum">
                    تجريبي • {trialDays} يوم
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-[#525B67] font-semibold truncate hidden sm:block">
                محرك تجميع ومعالجة PDF الاحترافي • بدون إنترنت
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50/90 border border-emerald-200/80 text-[11px] font-bold text-[#107C41]"
              title="يعمل محلياً بالكامل بدون رفع ملفاتك لأي خادم"
            >
              <WifiOff className="w-3 h-3" />
              <span>محرك أوفلاين آمن</span>
            </span>

            {queue.length > 0 && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={Boolean(importingLabel)}
                className="fluent-btn-primary h-9 px-3 sm:px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>إضافة ملفات</span>
              </button>
            )}

            {/* Admin Price Settings button (PIN: 1234) */}
            <button
              type="button"
              onClick={() => setShowAdminModal(true)}
              className="fluent-btn-secondary w-9 h-9 rounded-xl flex items-center justify-center text-[#1A1D21] hover:text-[#0067C0] cursor-pointer"
              title="إعدادات أسعار الإدارة (محمية بـ PIN)"
              aria-label="إعدادات أسعار الإدارة"
            >
              <Settings className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* Toast Notification Banner */}
      {toast && (
        <div className="fixed top-[72px] left-1/2 -translate-x-1/2 z-40 w-[calc(100%-24px)] max-w-md animate-fluent-in">
          <div
            className={`rounded-xl px-3.5 py-2.5 shadow-lg border backdrop-blur-md flex items-center justify-between gap-2 text-[12px] font-bold ${
              toast.kind === 'error'
                ? 'bg-[#FDE7E9]/95 border-[#F1B8BE] text-[#A4262C]'
                : toast.kind === 'success'
                  ? 'bg-emerald-50/95 border-emerald-200 text-emerald-900'
                  : 'bg-white/95 border-slate-200 text-[#1A1D21]'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {toast.kind === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0 text-[#107C41]" />
              )}
              <span className="leading-snug">{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer shrink-0"
              aria-label="إغلاق الإشعار"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Fullscreen Drag Overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 bg-[#0067C0]/15 backdrop-blur-xs border-4 border-dashed border-[#0067C0] flex items-center justify-center p-6 pointer-events-none">
          <div className="fluent-acrylic rounded-3xl px-8 py-7 text-center max-w-sm">
            <UploadCloud className="w-12 h-12 mx-auto text-[#0067C0] mb-3" />
            <p className="text-lg font-extrabold text-[#1A1D21]">
              أفلت الملفات هنا لإضافتها
            </p>
            <p className="text-xs font-semibold text-[#525B67] mt-1">
              PDF • Word • PowerPoint • Excel • JPG / PNG
            </p>
          </div>
        </div>
      )}

      {/* Main Studio Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 pt-4 pb-44 sm:pb-36">
        {/* Importing Progress Ribbon */}
        {importingLabel && (
          <div className="mb-3.5 fluent-card rounded-2xl px-4 py-3 flex items-center gap-3 border-[#0067C0]/30 bg-[#EFF6FC]/90 animate-fluent-in">
            <Loader2 className="w-4 h-4 animate-spin text-[#0067C0] shrink-0" />
            <span className="text-[12.5px] font-bold text-[#004C87] truncate">
              {importingLabel}
            </span>
          </div>
        )}

        {queue.length === 0 ? (
          /* Clean, Focused Empty Workspace with Multi-File Dropzone */
          <section className="max-w-2xl mx-auto mt-3 sm:mt-8 animate-fluent-in">
            <div className="fluent-acrylic rounded-3xl p-6 sm:p-10 text-center border-dashed border-[1.5px] border-[#0067C0]/30 hover:border-[#0067C0]/60 transition-colors">
              <div className="w-16 h-16 mx-auto rounded-2xl bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center shadow-xs mb-5">
                <UploadCloud className="w-8 h-8" />
              </div>

              <h1 className="text-xl sm:text-2xl font-extrabold text-[#1A1D21]">
                طابور الطباعة والملفات
              </h1>
              <p className="mt-2 text-[13.5px] text-[#525B67] font-medium max-w-md mx-auto leading-relaxed">
                أضف ملفاً أو عدة ملفات معاً لبدء المعاينة الحية وتطبيق التجميع
                (1-up، 2-up، 4-up، بوكليت عربي/إنجليزي) وطباعة كافة الصفحات بجودة
                أصلية بدون إنترنت.
              </p>

              {/* Supported Format Pills */}
              <div
                dir="ltr"
                className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-extrabold"
              >
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200/80">
                  PDF
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 border border-blue-200/80">
                  Word .DOCX
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 border border-orange-200/80">
                  PowerPoint .PPTX
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  Excel .XLSX
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-700 border border-sky-200/80">
                  JPG / PNG
                </span>
              </div>

              <div className="mt-7 flex flex-col sm:flex-row items-center justify-center gap-2.5">
                <button
                  type="button"
                  disabled={Boolean(importingLabel)}
                  onClick={() => fileInputRef.current?.click()}
                  className="fluent-btn-primary w-full sm:w-auto h-12 px-7 rounded-xl text-[14px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FilePlus2 className="w-5 h-5" />
                  <span>اختيار ملفات للطباعة</span>
                </button>
              </div>

              {/* Subtle quick offline sample generator for immediate booklet/32-page testing */}
              <div className="mt-7 pt-5 border-t border-slate-900/8 flex flex-col sm:flex-row items-center justify-center gap-2 text-[11.5px] text-[#525B67]">
                <span className="inline-flex items-center gap-1 font-semibold">
                  <FlaskConical className="w-3.5 h-3.5 text-[#0067C0]" />
                  <span>اختبار سريع للمحرك:</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(importingLabel)}
                    onClick={() => handleAddSamplePdf(16)}
                    className="fluent-btn-secondary h-8 px-3 rounded-lg text-[11.5px] font-bold text-[#0067C0] cursor-pointer"
                  >
                    ملف تجريبي (16 ص)
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(importingLabel)}
                    onClick={() => handleAddSamplePdf(32)}
                    className="fluent-btn-secondary h-8 px-3 rounded-lg text-[11.5px] font-bold text-[#1A1D21] cursor-pointer"
                  >
                    ملف تجريبي (32 ص)
                  </button>
                </div>
              </div>
            </div>

            {/* 3 Minimalist Fluent Capability Notes */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-right">
              <div className="fluent-card rounded-2xl p-3.5">
                <div className="text-[12.5px] font-extrabold text-[#1A1D21] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#0067C0]" />
                  <span>طباعة PDF حقيقية 100%</span>
                </div>
                <p className="mt-1 text-[11px] text-[#525B67] leading-relaxed">
                  بناء ملف PDF نهائي بجميع الصفحات دون استخدام طباعة HTML الفارغة.
                </p>
              </div>
              <div className="fluent-card rounded-2xl p-3.5">
                <div className="text-[12.5px] font-extrabold text-[#1A1D21] flex items-center gap-1.5">
                  <Files className="w-3.5 h-3.5 text-[#0067C0]" />
                  <span>بوكليت عربي وإنجليزي</span>
                </div>
                <p className="mt-1 text-[11px] text-[#525B67] leading-relaxed">
                  إعادة ترتيب تلقائية لمضاعفات 4 مع دعم تجليد يمين أو شمال.
                </p>
              </div>
              <div className="fluent-card rounded-2xl p-3.5">
                <div className="text-[12.5px] font-extrabold text-[#1A1D21] flex items-center gap-1.5">
                  <WifiOff className="w-3.5 h-3.5 text-[#107C41]" />
                  <span>تحويل محلي أوفلاين</span>
                </div>
                <p className="mt-1 text-[11px] text-[#525B67] leading-relaxed">
                  تحويل الصور وملفات Word وExcel وPowerPoint مباشرة على جهازك.
                </p>
              </div>
            </div>
          </section>
        ) : (
          /* Active Multi-File Studio: Split-Pane on Desktop, Segmented Queue/Preview on Mobile */
          <div className="space-y-3.5">
            {/* Mobile-only Fluent Segmented Switcher */}
            <div className="lg:hidden fluent-card rounded-2xl p-1 grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => setMobileTab('queue')}
                className={`h-9 rounded-xl text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mobileTab === 'queue'
                    ? 'bg-[#0067C0] text-white shadow-xs'
                    : 'text-[#525B67] hover:text-[#1A1D21]'
                }`}
              >
                <ListOrdered className="w-4 h-4" />
                <span>طابور الطباعة</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10.5px] tnum ${
                    mobileTab === 'queue'
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-[#1A1D21]'
                  }`}
                >
                  {queue.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setMobileTab('preview')}
                className={`h-9 rounded-xl text-[12.5px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mobileTab === 'preview'
                    ? 'bg-[#0067C0] text-white shadow-xs'
                    : 'text-[#525B67] hover:text-[#1A1D21]'
                }`}
              >
                <Eye className="w-4 h-4" />
                <span>معاينة حية</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
            {/* Queue Column */}
            <section
              className={`lg:col-span-7 space-y-3 ${
                mobileTab === 'preview' ? 'hidden lg:block' : 'block'
              }`}
            >
              {/* Queue Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-2">
                  <h1 className="text-[15.5px] sm:text-[17px] font-extrabold text-[#1A1D21]">
                    طابور الطباعة والملفات
                  </h1>
                  <span className="px-2 py-0.5 rounded-full bg-[#0067C0] text-white text-[11px] font-extrabold tnum">
                    {queue.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {totals.imageCount >= 2 && (
                    <button
                      type="button"
                      disabled={Boolean(importingLabel)}
                      onClick={handleMergeImages}
                      className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold text-[#0067C0] inline-flex items-center gap-1.5 cursor-pointer"
                      title="دمج جميع الصور في ملف PDF واحد لدعم 2-up و 4-up والبوكليت"
                    >
                      <Combine className="w-3.5 h-3.5" />
                      <span>دمج الصور ({totals.imageCount})</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleClearQueue}
                    className="h-8 px-2.5 rounded-lg text-[11.5px] font-bold text-[#C42B1C] bg-white/80 hover:bg-[#FDE7E9] border border-slate-900/10 hover:border-[#F1B8BE] inline-flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>مسح الكل</span>
                  </button>
                </div>
              </div>

              {/* Queue Items List */}
              <div className="space-y-2.5">
                {queue.map((item, idx) => (
                  <QueueItemCard
                    key={item.id}
                    item={item}
                    index={idx}
                    pricing={pricing}
                    selected={selectedItem?.id === item.id}
                    onSelect={() => setSelectedId(item.id)}
                    onPreview={() => {
                      setSelectedId(item.id);
                      setPreviewModalId(item.id);
                    }}
                    onConfigure={() => {
                      setSelectedId(item.id);
                      setSettingsModalId(item.id);
                    }}
                    onRemove={() => handleRemoveItem(item.id)}
                    onCopiesChange={(copies) =>
                      handleUpdateItemSettings(item.id, { copies })
                    }
                  />
                ))}
              </div>

              {/* Compact Quick-Add Strip underneath Queue */}
              <button
                type="button"
                disabled={Boolean(importingLabel)}
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-3.5 px-4 rounded-2xl border border-dashed border-[#0067C0]/35 bg-white/55 hover:bg-white/90 hover:border-[#0067C0] text-[#0067C0] text-[12.5px] font-bold inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <FilePlus2 className="w-4 h-4" />
                <span>إضافة ملفات أخرى (PDF, Word, Excel, PowerPoint, صور)</span>
              </button>
            </section>

            {/* Live Interactive Preview Stage (Sticky side pane on Desktop, inline tab on Mobile) */}
            <aside
              className={`lg:col-span-5 lg:sticky lg:top-[76px] lg:h-[calc(100dvh-215px)] lg:min-h-[480px] ${
                mobileTab === 'preview'
                  ? 'block space-y-2.5'
                  : 'hidden lg:block'
              }`}
            >
              {mobileTab === 'preview' && queue.length > 1 && (
                <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto pb-1">
                  {queue.map((q, idx) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setSelectedId(q.id)}
                      className={`shrink-0 max-w-[180px] truncate px-3 py-1.5 rounded-xl text-[11.5px] font-bold border transition-all cursor-pointer ${
                        selectedItem?.id === q.id
                          ? 'bg-[#0067C0] text-white border-[#005A9E]'
                          : 'bg-white text-[#1A1D21] border-slate-900/10'
                      }`}
                    >
                      <span className="tnum ml-1">{idx + 1}.</span>
                      {q.name}
                    </button>
                  ))}
                </div>
              )}
              {selectedItem && (
                <div className="h-[540px] sm:h-[600px] lg:h-full">
                  <LiveSheetPreview
                    item={selectedItem}
                    onOpenSettings={() => setSettingsModalId(selectedItem.id)}
                  />
                </div>
              )}
            </aside>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Sticky Action Bar + Fixed Credit Footer */}
      <div className="fixed bottom-0 inset-x-0 z-30 fluent-acrylic border-x-0 border-b-0 rounded-none shadow-[0_-6px_28px_rgba(15,23,42,0.08)]">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 pt-2.5 pb-1.5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            {/* Smart Pricing Summary Strip */}
            <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-6">
              <div className="flex items-center gap-3.5 sm:gap-5">
                <div>
                  <div className="text-[10px] font-bold text-[#6F7885]">
                    الملفات
                  </div>
                  <div className="text-[14px] sm:text-[15px] font-extrabold text-[#1A1D21] tnum leading-tight">
                    {totals.totalFiles}
                  </div>
                </div>
                <div className="h-6 w-px bg-slate-900/10" />
                <div>
                  <div className="text-[10px] font-bold text-[#6F7885]">
                    الأوراق الفعلية
                  </div>
                  <div className="text-[14px] sm:text-[15px] font-extrabold text-[#1A1D21] tnum leading-tight">
                    {totals.totalPhysicalSheets}
                    {totals.totalOutputPdfPages > 0 && (
                      <span className="text-[10px] font-semibold text-[#6F7885] mr-1">
                        ({totals.totalOutputPdfPages} ص PDF)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="h-6 w-px bg-slate-900/10 hidden sm:block" />

              <div className="text-left sm:text-right">
                <div className="text-[10px] font-bold text-[#6F7885]">
                  الإجمالي التقديري
                </div>
                <div className="text-[17px] sm:text-[19px] font-extrabold text-[#0067C0] tnum leading-tight">
                  {formatMoney(totals.totalCost, pricing.currencyLabel)}
                </div>
              </div>
            </div>

            {/* Two Primary Action Buttons */}
            <div className="grid grid-cols-12 sm:flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={queue.length === 0 || Boolean(importingLabel)}
                onClick={handleProcessAndPrint}
                className="col-span-7 sm:w-auto fluent-btn-primary h-11 px-4 sm:px-6 rounded-xl text-[12.5px] sm:text-[13.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-4 h-4 shrink-0" />
                <span className="truncate">معالجة وطباعة الآن</span>
              </button>

              <button
                type="button"
                disabled={queue.length === 0 || Boolean(importingLabel)}
                onClick={handleSendWhatsApp}
                className="col-span-5 sm:w-auto fluent-btn-whatsapp h-11 px-3 sm:px-4 rounded-xl text-[12px] sm:text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span className="truncate">إرسال الطلب واتساب</span>
              </button>
            </div>
          </div>
        </div>

        {/* Fixed Exact Developer Footer */}
        <footer className="border-t border-slate-900/6 bg-white/55 px-3 py-1.5 text-center text-[10.5px] sm:text-[11px] font-semibold text-[#525B67] pb-safe">
          برمجة ودعم فني : م / وائل الجمال | تليفون :{' '}
          <a
            href="tel:01222355769"
            dir="ltr"
            className="tnum font-extrabold text-[#1A1D21] hover:text-[#0067C0] transition-colors"
          >
            01222355769
          </a>
        </footer>
      </div>

      {/* Fullscreen Interactive Preview Modal (Mobile & Zoomed Desktop) */}
      {previewModalItem && (
        <LiveSheetPreview
          item={previewModalItem}
          isModal
          onClose={() => setPreviewModalId(null)}
          onOpenSettings={() => {
            const id = previewModalItem.id;
            setPreviewModalId(null);
            setSettingsModalId(id);
          }}
        />
      )}

      {/* Advanced Print Settings Drawer */}
      {settingsModalItem && (
        <SettingsDrawer
          item={settingsModalItem}
          pricing={pricing}
          totalQueueItems={queue.length}
          onUpdate={(patch) =>
            handleUpdateItemSettings(settingsModalItem.id, patch)
          }
          onApplyToAll={() => handleApplySettingsToAll(settingsModalItem.id)}
          onOpenPreview={() => {
            const id = settingsModalItem.id;
            setSettingsModalId(null);
            setPreviewModalId(id);
          }}
          onClose={() => setSettingsModalId(null)}
        />
      )}

      {/* Admin Price Settings Modal (PIN: 1234) */}
      {showAdminModal && (
        <AdminPriceModal
          pricing={pricing}
          license={license}
          onSavePricing={handleSavePricing}
          onLockApp={handleLockApp}
          onClose={() => setShowAdminModal(false)}
        />
      )}

      {/* Real PDF-Lib Processing & Native Print Output Modal */}
      {printModalOpen && (
        <PrintOutputModal
          progress={printProgress}
          job={generatedJob}
          error={printError}
          initialStatusMessage={printStatusMessage}
          currencyLabel={pricing.currencyLabel}
          onClose={() => {
            setPrintModalOpen(false);
          }}
        />
      )}
    </div>
  );
}

export default App;
