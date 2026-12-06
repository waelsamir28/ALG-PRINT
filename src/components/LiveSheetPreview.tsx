import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  Loader2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PlannedOutputSide, QueueItem } from '../types/print';
import { buildSheetPlan, parsePageRange } from '../engine/pdfImposition';
import { renderPdfPageDataUrl } from '../engine/pdfRenderer';

interface LiveSheetPreviewProps {
  item: QueueItem;
  isModal?: boolean;
  onClose?: () => void;
  onOpenSettings?: () => void;
}

interface SlotRendererProps {
  cacheKey: string;
  pdfBytes: Uint8Array;
  pageNumber: number | null;
  grayscale: boolean;
  targetDim: number;
  role?: 'cover-front' | 'cover-back' | 'inner';
  compactBadge?: boolean;
}

const PageSlotImage: React.FC<SlotRendererProps> = ({
  cacheKey,
  pdfBytes,
  pageNumber,
  grayscale,
  targetDim,
  role,
  compactBadge,
}) => {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (pageNumber === null) {
      setSrc(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    renderPdfPageDataUrl(cacheKey, pdfBytes, pageNumber, targetDim, {
      grayscale: false, // Apply live CSS grayscale for instant zero-lag toggling
      jpegQuality: 0.85,
    })
      .then((res) => {
        if (!cancelled) {
          setSrc(res.dataUrl);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSrc(null);
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, pdfBytes, pageNumber, targetDim]);

  if (pageNumber === null) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-slate-50/90 border border-dashed border-slate-300 rounded-[3px] select-none text-slate-400">
        <span className="text-[10px] sm:text-[11px] font-bold">صفحة فارغة</span>
        <span className="text-[9px] opacity-75">(إكمال مضاعفات 4)</span>
      </div>
    );
  }

  return (
    <div className="relative w-full h-full flex items-center justify-center bg-white overflow-hidden">
      {loading && !src && (
        <div className="flex flex-col items-center justify-center gap-1 text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin text-[#0067C0]" />
          <span className="text-[10px] font-semibold tnum">ص {pageNumber}</span>
        </div>
      )}
      {src && (
        <img
          src={src}
          alt={`صفحة ${pageNumber}`}
          draggable={false}
          className="max-w-full max-h-full object-contain select-none transition-[filter] duration-150"
          style={{
            filter: grayscale ? 'grayscale(100%) contrast(1.04)' : 'none',
          }}
        />
      )}

      {/* Subtle corner page indicator chip for unmistakable layout verification */}
      <div
        dir="rtl"
        className={`absolute bottom-1 right-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-bold tnum shadow-sm pointer-events-none ${
          role === 'cover-front'
            ? 'bg-[#0067C0] text-white'
            : role === 'cover-back'
              ? 'bg-slate-800 text-white'
              : 'bg-slate-900/72 text-white'
        } ${compactBadge ? 'text-[9px]' : 'text-[10px]'}`}
      >
        <span>ص {pageNumber}</span>
        {role === 'cover-front' && <span className="text-[8.5px] opacity-90">• غلاف</span>}
        {role === 'cover-back' && <span className="text-[8.5px] opacity-90">• أخيرة</span>}
      </div>
    </div>
  );
};

export const LiveSheetPreview: React.FC<LiveSheetPreviewProps> = ({
  item,
  isModal = false,
  onClose,
  onOpenSettings,
}) => {
  const [viewMode, setViewMode] = useState<'imposed' | 'source'>('imposed');
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(100);

  const plan = useMemo(
    () => buildSheetPlan(item.totalPages, item.settings),
    [item.totalPages, item.settings]
  );

  const rangeResult = useMemo(
    () =>
      parsePageRange(
        item.totalPages,
        item.settings.pageRangeMode,
        item.settings.customRange
      ),
    [item.totalPages, item.settings.pageRangeMode, item.settings.customRange]
  );

  const totalViews =
    viewMode === 'imposed' ? plan.sidesPerCopy.length : item.totalPages;

  // Keep index safely inside bounds when file/layout/range changes
  useEffect(() => {
    setIndex(0);
  }, [item.id, viewMode, item.settings.layout]);

  useEffect(() => {
    if (totalViews > 0 && index >= totalViews) {
      setIndex(totalViews - 1);
    }
  }, [totalViews, index]);

  // Pre-warm next page/side thumbnail in background for silky fast browsing
  useEffect(() => {
    if (totalViews <= 1) return;
    const nextIdx = index + 1;
    if (nextIdx >= totalViews) return;
    if (viewMode === 'imposed') {
      const nextSide = plan.sidesPerCopy[nextIdx];
      nextSide?.slots.forEach((slot) => {
        if (slot.pageNumber !== null) {
          renderPdfPageDataUrl(item.id, item.pdfBytes, slot.pageNumber, 460).catch(
            () => {}
          );
        }
      });
    } else {
      renderPdfPageDataUrl(item.id, item.pdfBytes, nextIdx + 1, 560).catch(() => {});
    }
  }, [index, totalViews, viewMode, plan, item.id, item.pdfBytes]);

  const currentSide: PlannedOutputSide | undefined =
    viewMode === 'imposed' ? plan.sidesPerCopy[index] : undefined;

  const isGray = item.settings.color === 'bw';
  const zoomScale = zoom / 100;

  // Compute proportional sheet card base sizing
  const aspectRatio = useMemo(() => {
    if (viewMode === 'source') {
      return (item.firstPageWidth || 595) / (item.firstPageHeight || 842);
    }
    return plan.sheetWidthPt / plan.sheetHeightPt;
  }, [viewMode, item.firstPageWidth, item.firstPageHeight, plan.sheetWidthPt, plan.sheetHeightPt]);

  const isWide = aspectRatio > 1.05;
  const baseWidthPx = isModal
    ? isWide
      ? 520
      : 370
    : isWide
      ? 430
      : 300;
  const slotRenderDim = Math.round(
    (item.settings.layout === '4-up' ? 380 : item.settings.layout === '1-up' ? 760 : 520) *
      Math.max(1, zoomScale)
  );

  const marginRatio = Math.max(0.8, Math.min(4.5, (item.settings.marginPt / 595) * 100));

  const goPrev = () => setIndex((i) => Math.max(0, i - 1));
  const goNext = () => setIndex((i) => Math.min(Math.max(0, totalViews - 1), i + 1));

  // Keyboard arrows inside modal
  useEffect(() => {
    if (!isModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && onClose) onClose();
      if (e.key === 'ArrowLeft') {
        setIndex((i) => Math.min(Math.max(0, totalViews - 1), i + 1)); // RTL next
      }
      if (e.key === 'ArrowRight') {
        setIndex((i) => Math.max(0, i - 1)); // RTL prev
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isModal, onClose, totalViews]);

  const layoutChip =
    item.settings.layout === 'booklet'
      ? item.settings.bindingDirection === 'rtl'
        ? 'بوكليت عربي • تجليد يمين'
        : 'بوكليت إنجليزي • تجليد شمال'
      : item.settings.layout === '4-up'
        ? '4 في ورقة (2×2)'
        : item.settings.layout === '2-up'
          ? '2 في ورقة'
          : 'صفحة كاملة (1-up)';

  const container = (
    <div
      className={`flex flex-col overflow-hidden ${
        isModal
          ? 'w-full max-w-4xl h-[92dvh] sm:h-[88dvh] rounded-2xl bg-[#F4F6FA] border border-slate-900/12 shadow-2xl animate-modal-in'
          : 'h-full fluent-card rounded-2xl'
      }`}
    >
      {/* Top Preview Header */}
      <div className="shrink-0 px-4 py-3 bg-white/92 border-b border-slate-900/8 flex items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center shrink-0">
            {item.settings.layout === 'booklet' ? (
              <BookOpen className="w-4 h-4" />
            ) : (
              <Layers className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-[13px] font-bold text-[#1A1D21] truncate">
              {item.name}
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#525B67] font-medium">
              <span className="text-[#0067C0] font-bold">{layoutChip}</span>
              <span>•</span>
              <span className="tnum">
                {item.settings.paperSize} (
                {plan.effectiveOrientation === 'landscape' ? 'عرضي' : 'طولي'})
              </span>
              <span>•</span>
              <span>{isGray ? 'أبيض وأسود' : 'ألوان'}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0067C0]" />
              <span className="hidden sm:inline">إعدادات</span>
            </button>
          )}
          {isModal && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg fluent-btn-secondary flex items-center justify-center text-[#525B67] hover:text-[#C42B1C] cursor-pointer"
              aria-label="إغلاق المعاينة"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Mode Switch + Zoom Toolbar */}
      <div className="shrink-0 px-3.5 py-2 bg-[#F8FAFC] border-b border-slate-900/8 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-200/75 p-0.5 text-[11.5px] font-bold">
          <button
            type="button"
            onClick={() => setViewMode('imposed')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer inline-flex items-center gap-1 ${
              viewMode === 'imposed'
                ? 'bg-white text-[#0067C0] shadow-xs'
                : 'text-[#525B67] hover:text-[#1A1D21]'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>على الورقة</span>
            <span className="tnum text-[10px] opacity-75">
              ({plan.sidesPerCopy.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('source')}
            className={`px-2.5 py-1 rounded-md transition-all cursor-pointer inline-flex items-center gap-1 ${
              viewMode === 'source'
                ? 'bg-white text-[#0067C0] shadow-xs'
                : 'text-[#525B67] hover:text-[#1A1D21]'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>الأصلية</span>
            <span className="tnum text-[10px] opacity-75">({item.totalPages})</span>
          </button>
        </div>

        {/* Zoom Controls */}
        <div className="inline-flex items-center gap-1 bg-white rounded-lg border border-slate-900/10 px-1 py-0.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(60, z - 20))}
            disabled={zoom <= 60}
            className="w-6 h-6 rounded flex items-center justify-center text-[#525B67] hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
            aria-label="تصغير"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="w-10 text-center text-[11px] font-bold tnum text-[#1A1D21]">
            {zoom}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(200, z + 20))}
            disabled={zoom >= 200}
            className="w-6 h-6 rounded flex items-center justify-center text-[#525B67] hover:bg-slate-100 disabled:opacity-35 cursor-pointer"
            aria-label="تكبير"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          {zoom !== 100 && (
            <button
              type="button"
              onClick={() => setZoom(100)}
              className="w-6 h-6 rounded flex items-center justify-center text-[#0067C0] hover:bg-[#EFF6FC] cursor-pointer"
              title="إعادة الحجم الافتراضي"
              aria-label="إعادة الحجم"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Architectural Drafting Table Stage */}
      <div className="relative flex-1 min-h-[280px] preview-stage overflow-auto flex flex-col items-center justify-center p-4 sm:p-6">
        {viewMode === 'imposed' && currentSide && (
          <div className="mb-3 inline-flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-bold">
            <span className="px-2.5 py-0.5 rounded-full bg-white/12 text-white border border-white/15 backdrop-blur-sm tnum">
              ورقة فعلية {currentSide.physicalSheetNumber} من{' '}
              {plan.physicalSheetsPerCopy}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full border backdrop-blur-sm ${
                currentSide.face === 'front'
                  ? 'bg-[#0067C0]/80 text-white border-[#60A5FA]/40'
                  : 'bg-amber-500/85 text-slate-950 border-amber-200/50'
              }`}
            >
              {currentSide.face === 'front' ? 'الوجه الأمامي' : 'الوجه الخلفي'}
            </span>
            {plan.isBooklet && (
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                {item.settings.bindingDirection === 'rtl'
                  ? 'عربي: طيّ وتجليد يمين ◀'
                  : 'English: تجليد شمال ▶'}
              </span>
            )}
            {currentSide.rotate180 && (
              <span className="px-2 py-0.5 rounded-full bg-purple-500/25 text-purple-100 border border-purple-300/35 inline-flex items-center gap-1">
                <RotateCw className="w-3 h-3" />
                <span>مقلوب 180°</span>
              </span>
            )}
          </div>
        )}

        {viewMode === 'imposed' && !rangeResult.isValid ? (
          <div className="max-w-xs text-center bg-white/10 border border-white/15 rounded-xl p-5 text-white">
            <p className="text-sm font-bold text-amber-300">نطاق الصفحات فارغ أو غير صالح</p>
            <p className="mt-1 text-xs text-slate-200">
              عدّل نطاق الصفحات من الإعدادات (مثلاً: <span dir="ltr">1-{item.totalPages}</span>)
            </p>
          </div>
        ) : viewMode === 'imposed' && currentSide ? (
          /* Physical paper sheet rendered in exact LTR coordinates matching pdf-lib */
          <div
            dir="ltr"
            className="relative bg-white paper-sheet-shadow rounded-[3px] shrink-0 transition-[width,transform] duration-200"
            style={{
              width: `min(calc(100% * ${zoomScale}), ${Math.round(baseWidthPx * zoomScale)}px)`,
              minWidth: zoom > 100 ? `${Math.round(baseWidthPx * zoomScale * 0.72)}px` : undefined,
              aspectRatio: `${aspectRatio}`,
              padding: `${marginRatio}%`,
              transform: currentSide.rotate180 ? 'rotate(180deg)' : undefined,
            }}
          >
            <div
              className="w-full h-full grid"
              style={{
                gridTemplateColumns: `repeat(${currentSide.cols}, minmax(0, 1fr))`,
                gridTemplateRows: `repeat(${currentSide.rows}, minmax(0, 1fr))`,
                gap: plan.isBooklet ? '1.2%' : `${Math.max(1, marginRatio * 0.7)}%`,
              }}
            >
              {currentSide.slots
                .slice()
                .sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col))
                .map((slot, sIdx) => (
                  <div
                    key={`${currentSide.sideIndex}-${sIdx}-${slot.pageNumber}`}
                    className={`w-full h-full overflow-hidden ${
                      item.settings.drawGuides && !plan.isBooklet
                        ? 'border border-slate-300'
                        : ''
                    }`}
                  >
                    <PageSlotImage
                      cacheKey={item.id}
                      pdfBytes={item.pdfBytes}
                      pageNumber={slot.pageNumber}
                      grayscale={isGray}
                      targetDim={slotRenderDim}
                      role={slot.role}
                      compactBadge={item.settings.layout === '4-up'}
                    />
                  </div>
                ))}
            </div>

            {/* Visual Booklet Center Spine Fold Overlay */}
            {plan.isBooklet && (
              <div className="pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 w-5 flex flex-col items-center justify-between booklet-spine">
                <div className="w-[1.5px] h-3 bg-slate-500/80" />
                <div className="flex-1 border-r border-dashed border-slate-500/55" />
                <div className="w-[1.5px] h-3 bg-slate-500/80" />
              </div>
            )}

            {/* Non-booklet guide dividers */}
            {!plan.isBooklet && item.settings.drawGuides && currentSide.cols === 2 && (
              <div className="pointer-events-none absolute inset-y-2 left-1/2 border-r border-dashed border-slate-400/70" />
            )}
            {!plan.isBooklet && item.settings.drawGuides && currentSide.rows === 2 && (
              <div className="pointer-events-none absolute inset-x-2 top-1/2 border-b border-dashed border-slate-400/70" />
            )}
          </div>
        ) : (
          /* Raw Original Page Preview */
          <div
            className="relative bg-white paper-sheet-shadow rounded-[3px] shrink-0 overflow-hidden transition-[width] duration-200"
            style={{
              width: `min(calc(100% * ${zoomScale}), ${Math.round(baseWidthPx * zoomScale)}px)`,
              aspectRatio: `${aspectRatio}`,
            }}
          >
            <PageSlotImage
              cacheKey={item.id}
              pdfBytes={item.pdfBytes}
              pageNumber={index + 1}
              grayscale={isGray}
              targetDim={Math.round(780 * Math.max(1, zoomScale))}
            />
          </div>
        )}

        {/* Helpful booklet page formula ribbon underneath sheet */}
        {viewMode === 'imposed' && currentSide && plan.isBooklet && (
          <div
            dir="ltr"
            className="mt-3 px-3 py-1 rounded-full bg-black/35 border border-white/12 text-[11px] font-bold text-slate-100 tnum flex items-center gap-2"
          >
            <span>
              L:{' '}
              {currentSide.slots[0]?.pageNumber ?? 'Blank'}
            </span>
            <span className="text-sky-300">|</span>
            <span>
              R:{' '}
              {currentSide.slots[1]?.pageNumber ?? 'Blank'}
            </span>
          </div>
        )}
      </div>

      {/* Bottom Navigation & Quick Scrubber */}
      <div className="shrink-0 px-3.5 py-2.5 bg-white border-t border-slate-900/8 space-y-2">
        {totalViews > 1 && (
          <div className="flex items-center gap-2.5">
            <span className="text-[10.5px] font-bold text-[#6F7885] tnum">1</span>
            <input
              type="range"
              min={0}
              max={totalViews - 1}
              value={index}
              onChange={(e) => setIndex(Number(e.target.value))}
              className="flex-1 h-1.5 accent-[#0067C0] cursor-pointer"
              aria-label="التنقل السريع بين الصفحات"
            />
            <span className="text-[10.5px] font-bold text-[#6F7885] tnum">
              {totalViews}
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={goPrev}
            disabled={index <= 0 || totalViews === 0}
            className="fluent-btn-secondary h-9 px-3 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
            <span>السابق</span>
          </button>

          <div className="text-center">
            <div className="text-[12.5px] font-extrabold text-[#1A1D21] tnum">
              {totalViews === 0 ? (
                '0 / 0'
              ) : (
                <>
                  {viewMode === 'imposed' ? 'صفحة PDF ' : 'صفحة '}
                  <span className="text-[#0067C0]">{index + 1}</span>
                  <span className="text-[#6F7885] font-semibold">
                    {' '}
                    من {totalViews}
                  </span>
                </>
              )}
            </div>
            {viewMode === 'imposed' && plan.blankSlotsAdded > 0 && (
              <div className="text-[10px] text-[#9D5D00] font-semibold tnum">
                + {plan.blankSlotsAdded} خانة فارغة لإكمال التجميع
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={goNext}
            disabled={index >= totalViews - 1 || totalViews === 0}
            className="fluent-btn-secondary h-9 px-3 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <span>التالي</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div
        className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-5"
        onClick={(e) => {
          if (e.target === e.currentTarget && onClose) onClose();
        }}
      >
        {container}
      </div>
    );
  }

  return container;
};
