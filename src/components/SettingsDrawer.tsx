import React, { useMemo } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  CopyCheck,
  Eye,
  Minus,
  Palette,
  Plus,
  Printer,
  RotateCw,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  DuplexMode,
  LayoutMode,
  PageRangeMode,
  PaperSize,
  PaperTray,
  PricingConfig,
  PrintSettings,
  QueueItem,
} from '../types/print';
import { buildSheetPlan, parsePageRange } from '../engine/pdfImposition';
import { calculateItemCost, formatMoney } from '../utils/pricing';
import { normalizeDigits } from '../utils/security';
import { PrinterSelectorCard } from './PrinterSelectorCard';

interface SettingsDrawerProps {
  item: QueueItem;
  pricing: PricingConfig;
  totalQueueItems: number;
  onUpdate: (patch: Partial<PrintSettings>) => void;
  onApplyToAll?: () => void;
  onOpenPreview?: () => void;
  onClose: () => void;
}

const LayoutThumbSvg: React.FC<{ mode: LayoutMode; active: boolean }> = ({
  mode,
  active,
}) => {
  const stroke = active ? '#0067C0' : '#64748B';
  const fill = active ? '#D8EBFC' : '#E9EEF5';

  if (mode === '1-up') {
    return (
      <svg width="34" height="42" viewBox="0 0 34 42" fill="none">
        <rect
          x="3"
          y="2"
          width="28"
          height="38"
          rx="3"
          fill="#FFFFFF"
          stroke={stroke}
          strokeWidth="1.6"
        />
        <rect x="7" y="7" width="20" height="28" rx="1.5" fill={fill} />
        <text
          x="17"
          y="25"
          textAnchor="middle"
          fill={stroke}
          fontSize="11"
          fontWeight="800"
        >
          1
        </text>
      </svg>
    );
  }
  if (mode === '2-up') {
    return (
      <svg width="44" height="34" viewBox="0 0 44 34" fill="none">
        <rect
          x="2"
          y="3"
          width="40"
          height="28"
          rx="3"
          fill="#FFFFFF"
          stroke={stroke}
          strokeWidth="1.6"
        />
        <rect x="5.5" y="7" width="15" height="20" rx="1.5" fill={fill} />
        <rect x="23.5" y="7" width="15" height="20" rx="1.5" fill={fill} />
        <text x="13" y="20.5" textAnchor="middle" fill={stroke} fontSize="9.5" fontWeight="800">
          2
        </text>
        <text x="31" y="20.5" textAnchor="middle" fill={stroke} fontSize="9.5" fontWeight="800">
          1
        </text>
      </svg>
    );
  }
  if (mode === '4-up') {
    return (
      <svg width="36" height="42" viewBox="0 0 36 42" fill="none">
        <rect
          x="3"
          y="2"
          width="30"
          height="38"
          rx="3"
          fill="#FFFFFF"
          stroke={stroke}
          strokeWidth="1.6"
        />
        <rect x="6.5" y="6" width="10" height="13.5" rx="1.2" fill={fill} />
        <rect x="19.5" y="6" width="10" height="13.5" rx="1.2" fill={fill} />
        <rect x="6.5" y="22.5" width="10" height="13.5" rx="1.2" fill={fill} />
        <rect x="19.5" y="22.5" width="10" height="13.5" rx="1.2" fill={fill} />
      </svg>
    );
  }
  return (
    <svg width="46" height="34" viewBox="0 0 46 34" fill="none">
      <rect
        x="2"
        y="3"
        width="42"
        height="28"
        rx="3"
        fill="#FFFFFF"
        stroke={stroke}
        strokeWidth="1.6"
      />
      <rect x="5.5" y="6.5" width="16" height="21" rx="1.2" fill={fill} />
      <rect x="24.5" y="6.5" width="16" height="21" rx="1.2" fill={fill} />
      <line
        x1="23"
        y1="3"
        x2="23"
        y2="31"
        stroke={stroke}
        strokeWidth="1.5"
        strokeDasharray="2.5 2"
      />
      <text x="13.5" y="20" textAnchor="middle" fill={stroke} fontSize="8.5" fontWeight="800">
        1
      </text>
      <text x="32.5" y="20" textAnchor="middle" fill={stroke} fontSize="8.5" fontWeight="800">
        N
      </text>
    </svg>
  );
};

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  item,
  pricing,
  totalQueueItems,
  onUpdate,
  onApplyToAll,
  onOpenPreview,
  onClose,
}) => {
  const s = item.settings;

  const rangeInfo = useMemo(
    () => parsePageRange(item.totalPages, s.pageRangeMode, s.customRange),
    [item.totalPages, s.pageRangeMode, s.customRange]
  );

  const plan = useMemo(
    () => buildSheetPlan(item.totalPages, s),
    [item.totalPages, s]
  );

  const cost = useMemo(
    () => calculateItemCost(item, pricing),
    [item, pricing]
  );

  const handleLayoutChange = (nextLayout: LayoutMode) => {
    if (nextLayout === 'booklet') {
      onUpdate({
        layout: 'booklet',
        orientation: 'landscape',
        duplex: s.duplex === 'simplex' ? 'duplex-short' : s.duplex,
        drawGuides: true,
      });
    } else if (nextLayout === '2-up') {
      // Portrait documents look best 2-up on Landscape sheet automatically
      const srcPortrait = item.firstPageHeight >= item.firstPageWidth;
      onUpdate({
        layout: '2-up',
        orientation: srcPortrait ? 'landscape' : 'portrait',
        rotateBackSide180: false,
      });
    } else if (nextLayout === '4-up') {
      const srcLandscape = item.firstPageWidth > item.firstPageHeight * 1.1;
      onUpdate({
        layout: '4-up',
        orientation: srcLandscape ? 'landscape' : 'portrait',
        rotateBackSide180: false,
      });
    } else {
      const srcLandscape = item.firstPageWidth > item.firstPageHeight * 1.1;
      onUpdate({
        layout: '1-up',
        orientation: srcLandscape ? 'landscape' : 'portrait',
        rotateBackSide180: false,
      });
    }
  };

  const firstFront = plan.sidesPerCopy[0];
  const firstBack = plan.sidesPerCopy[1];

  const [appliedFlash, setAppliedFlash] = React.useState(false);

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-xl max-h-[92dvh] bg-[#F3F5F9] rounded-t-3xl sm:rounded-2xl border border-slate-900/12 shadow-2xl flex flex-col overflow-hidden animate-sheet-up sm:animate-modal-in">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-2.5 pb-1 bg-white">
          <div className="w-10 h-1 rounded-full bg-slate-300" />
        </div>

        {/* Drawer Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3 bg-white border-b border-slate-900/8 flex items-center justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-extrabold text-[#1A1D21]">
                إعدادات الطباعة المتقدمة
              </h2>
              <p className="text-[11.5px] text-[#525B67] truncate font-medium">
                {item.name} •{' '}
                <span className="tnum font-bold">{item.totalPages}</span> صفحة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenPreview && (
              <button
                type="button"
                onClick={onOpenPreview}
                className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1 text-[#0067C0] cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-lg fluent-btn-secondary flex items-center justify-center text-[#525B67] hover:text-[#1A1D21] cursor-pointer"
              aria-label="إغلاق"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Settings Content */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          <PrinterSelectorCard />

          {/* 1. Page Range Selection */}
          <section className="fluent-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-extrabold text-[#1A1D21]">
                1. تحديد الصفحات
              </h3>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full tnum ${
                  rangeInfo.isValid
                    ? 'bg-[#EFF6FC] text-[#0067C0]'
                    : 'bg-[#FDE7E9] text-[#C42B1C]'
                }`}
              >
                {rangeInfo.isValid
                  ? `المحدد: ${rangeInfo.pages.length} من ${item.totalPages} ص`
                  : 'نطاق غير صالح'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  { id: 'all', label: 'كل الصفحات' },
                  { id: 'custom', label: 'نطاق مخصص' },
                  { id: 'odd', label: 'فردية فقط' },
                  { id: 'even', label: 'زوجية فقط' },
                ] as Array<{ id: PageRangeMode; label: string }>
              ).map((opt) => {
                const active = s.pageRangeMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ pageRangeMode: opt.id })}
                    className={`h-9 px-2 rounded-xl text-[12px] font-bold border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#0067C0] text-white border-[#005A9E] shadow-xs'
                        : 'bg-white text-[#1A1D21] border-slate-900/10 hover:border-[#0067C0]/40'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {s.pageRangeMode === 'custom' && (
              <div className="space-y-2 pt-1">
                <input
                  type="text"
                  dir="ltr"
                  value={s.customRange}
                  onChange={(e) => onUpdate({ customRange: e.target.value })}
                  placeholder={`مثال: 1-5, 8, 12-${Math.max(12, item.totalPages)}`}
                  className="fluent-input w-full h-10 px-3 text-sm font-bold text-[#1A1D21] text-left placeholder:text-right placeholder:font-normal placeholder:text-[#8A94A3] tnum"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525B67]">
                  <span>افصل بفاصلة (,) واستخدم (-) للنطاقات</span>
                  {item.totalPages >= 4 && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdate({
                            customRange: `1-${Math.min(4, item.totalPages)}`,
                          })
                        }
                        className="px-2 py-0.5 rounded bg-slate-100 hover:bg-[#EFF6FC] hover:text-[#0067C0] font-bold tnum cursor-pointer"
                      >
                        1-{Math.min(4, item.totalPages)}
                      </button>
                      {item.totalPages >= 8 && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdate({
                              customRange: `1-${Math.ceil(item.totalPages / 2)}`,
                            })
                          }
                          className="px-2 py-0.5 rounded bg-slate-100 hover:bg-[#EFF6FC] hover:text-[#0067C0] font-bold tnum cursor-pointer"
                        >
                          النصف الأول
                        </button>
                      )}
                    </div>
                  )}
                </div>
                {rangeInfo.invalidTokens.length > 0 && (
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#C42B1C] bg-[#FDE7E9] px-2.5 py-1.5 rounded-lg">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      قيم خارج النطاق (1-{item.totalPages}):{' '}
                      <span dir="ltr">{rangeInfo.invalidTokens.join(', ')}</span>
                    </span>
                  </div>
                )}
              </div>
            )}

            {s.pageRangeMode === 'even' && item.totalPages < 2 && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#9D5D00] bg-[#FFF4CE] px-2.5 py-1.5 rounded-lg">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>هذا الملف يحتوي على صفحة واحدة فقط (لا توجد صفحات زوجية).</span>
              </div>
            )}
          </section>

          {/* 2. Page Layout & Imposition */}
          <section className="fluent-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-extrabold text-[#1A1D21]">
                2. تخطيط الورقة والتجميع (Imposition)
              </h3>
              <span className="text-[11px] font-bold text-[#525B67] tnum">
                {plan.sidesPerCopy.length} وجه / نسخة
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(
                [
                  {
                    id: '1-up',
                    title: 'صفحة واحدة',
                    sub: '1-up',
                  },
                  {
                    id: '2-up',
                    title: 'ورقتين في ورقة',
                    sub: '2-up',
                  },
                  {
                    id: '4-up',
                    title: '4 في ورقة',
                    sub: '4-up',
                  },
                  {
                    id: 'booklet',
                    title: 'نظام بوكليت',
                    sub: 'Booklet',
                  },
                ] as Array<{ id: LayoutMode; title: string; sub: string }>
              ).map((opt) => {
                const active = s.layout === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleLayoutChange(opt.id)}
                    className={`flex flex-col items-center justify-center gap-1.5 p-2.5 rounded-xl border text-center transition-all cursor-pointer ${
                      active
                        ? 'bg-[#EFF6FC] border-[#0067C0] ring-1 ring-[#0067C0]/30 shadow-xs'
                        : 'bg-white border-slate-900/10 hover:border-[#0067C0]/40'
                    }`}
                  >
                    <div className="h-11 flex items-center justify-center">
                      <LayoutThumbSvg mode={opt.id} active={active} />
                    </div>
                    <div
                      className={`text-[11.5px] font-extrabold leading-tight ${
                        active ? 'text-[#0067C0]' : 'text-[#1A1D21]'
                      }`}
                    >
                      {opt.title}
                    </div>
                    <div
                      dir="ltr"
                      className="text-[10px] font-bold text-[#6F7885]"
                    >
                      {opt.sub}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Booklet Binding Direction & Live Math Formula */}
            {s.layout === 'booklet' && (
              <div className="rounded-xl bg-[#F0F7FF] border border-[#B8D8F8] p-3 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[12px] font-extrabold text-[#004C87]">
                  <BookOpen className="w-4 h-4 text-[#0067C0]" />
                  <span>اتجاه التجليد والطيّ (Booklet Binding)</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdate({ bindingDirection: 'rtl' })}
                    className={`px-3 py-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                      s.bindingDirection === 'rtl'
                        ? 'bg-[#0067C0] text-white border-[#004C87] shadow-xs'
                        : 'bg-white text-[#1A1D21] border-[#C5DDF7] hover:border-[#0067C0]'
                    }`}
                  >
                    <div className="text-[12px] font-extrabold flex items-center justify-between">
                      <span>بوكليت عربي (تجليد يمين)</span>
                      {s.bindingDirection === 'rtl' && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <div
                      className={`text-[10.5px] mt-0.5 ${
                        s.bindingDirection === 'rtl' ? 'text-sky-100' : 'text-[#525B67]'
                      }`}
                    >
                      كعب الكتاب يميناً — التصفح من اليسار لليمين
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => onUpdate({ bindingDirection: 'ltr' })}
                    className={`px-3 py-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                      s.bindingDirection === 'ltr'
                        ? 'bg-[#0067C0] text-white border-[#004C87] shadow-xs'
                        : 'bg-white text-[#1A1D21] border-[#C5DDF7] hover:border-[#0067C0]'
                    }`}
                  >
                    <div className="text-[12px] font-extrabold flex items-center justify-between">
                      <span>بوكليت إنجليزي (تجليد شمال)</span>
                      {s.bindingDirection === 'ltr' && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <div
                      className={`text-[10.5px] mt-0.5 ${
                        s.bindingDirection === 'ltr' ? 'text-sky-100' : 'text-[#525B67]'
                      }`}
                    >
                      كعب الكتاب يساراً — English Left-Bound
                    </div>
                  </button>
                </div>

                {/* Mathematical ordering preview */}
                {firstFront && firstBack && (
                  <div className="rounded-lg bg-white/85 border border-[#CFE3FA] px-3 py-2 text-[11px] text-[#1A1D21] flex flex-wrap items-center justify-between gap-2 tnum">
                    <span className="font-bold text-[#004C87]">
                      توزيع الورقة 1 (من {plan.physicalSheetsPerCopy}):
                    </span>
                    <div dir="ltr" className="flex items-center gap-2 font-bold">
                      <span className="px-1.5 py-0.5 rounded bg-[#EFF6FC] text-[#0067C0]">
                        Front: [{firstFront.slots[0]?.pageNumber ?? '∅'} |{' '}
                        {firstFront.slots[1]?.pageNumber ?? '∅'}]
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-[#9D5D00] border border-amber-200">
                        Back: [{firstBack.slots[0]?.pageNumber ?? '∅'} |{' '}
                        {firstBack.slots[1]?.pageNumber ?? '∅'}]
                      </span>
                    </div>
                  </div>
                )}

                {plan.blankSlotsAdded > 0 && (
                  <p className="text-[11px] font-semibold text-[#9D5D00] tnum">
                    • سيتم إضافة {plan.blankSlotsAdded} صفحة فارغة تلقائياً لإكمال مضاعفات 4 ({plan.paddedPageCount} ص).
                  </p>
                )}

                <label className="flex items-center gap-2 text-[11.5px] font-semibold text-[#1A1D21] cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={s.rotateBackSide180}
                    onChange={(e) => onUpdate({ rotateBackSide180: e.target.checked })}
                    className="w-4 h-4 accent-[#0067C0] rounded cursor-pointer"
                  />
                  <RotateCw className="w-3.5 h-3.5 text-[#525B67]" />
                  <span>تدوير الوجه الخلفي 180° (للطابعات التي تقلب على الحافة الطويلة)</span>
                </label>
              </div>
            )}

            {/* Reading order for 2-up / 4-up */}
            {(s.layout === '2-up' || s.layout === '4-up') && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[12px] font-bold text-[#525B67]">
                  ترتيب الصفحات داخل الورقة:
                </span>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11.5px] font-bold">
                  <button
                    type="button"
                    onClick={() => onUpdate({ bindingDirection: 'rtl' })}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition-all ${
                      s.bindingDirection === 'rtl'
                        ? 'bg-white text-[#0067C0] shadow-xs'
                        : 'text-[#525B67]'
                    }`}
                  >
                    عربي (يمين ← يسار)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdate({ bindingDirection: 'ltr' })}
                    className={`px-2.5 py-1 rounded-md cursor-pointer transition-all ${
                      s.bindingDirection === 'ltr'
                        ? 'bg-white text-[#0067C0] shadow-xs'
                        : 'text-[#525B67]'
                    }`}
                  >
                    إنجليزي (شمال ← يمين)
                  </button>
                </div>
              </div>
            )}

            {/* Margins & fold guides */}
            <div className="pt-2 border-t border-slate-900/6 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-[11.5px] font-bold text-[#525B67]">الهوامش:</span>
                <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-[11px] font-bold">
                  {[
                    { label: 'ضيق', val: 4 },
                    { label: 'قياسي', val: 10 },
                    { label: 'واسع', val: 20 },
                  ].map((m) => (
                    <button
                      key={m.val}
                      type="button"
                      onClick={() => onUpdate({ marginPt: m.val })}
                      className={`px-2 py-0.5 rounded-md cursor-pointer ${
                        s.marginPt === m.val
                          ? 'bg-white text-[#0067C0] shadow-xs'
                          : 'text-[#525B67]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {s.layout !== '1-up' && (
                <label className="inline-flex items-center gap-1.5 text-[11.5px] font-bold text-[#1A1D21] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={s.drawGuides}
                    onChange={(e) => onUpdate({ drawGuides: e.target.checked })}
                    className="w-4 h-4 accent-[#0067C0] rounded cursor-pointer"
                  />
                  <span>
                    {s.layout === 'booklet' ? 'علامات الطيّ بالمنتصف' : 'خطوط فصل خفيفة'}
                  </span>
                </label>
              )}
            </div>
          </section>

          {/* 3. Paper Size & Orientation */}
          <section className="fluent-card rounded-2xl p-4 space-y-3">
            <h3 className="text-[13px] font-extrabold text-[#1A1D21]">
              3. مقاس الورقة والاتجاه
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="text-[11.5px] font-bold text-[#525B67] mb-1.5">
                  المقاس القياسي
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['A4', 'A3', 'A5'] as PaperSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onUpdate({ paperSize: sz })}
                      className={`h-9 rounded-xl text-[12.5px] font-extrabold border transition-all cursor-pointer tnum ${
                        s.paperSize === sz
                          ? 'bg-[#0067C0] text-white border-[#005A9E]'
                          : 'bg-white text-[#1A1D21] border-slate-900/10 hover:border-[#0067C0]/40'
                      }`}
                    >
                      {sz}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11.5px] font-bold text-[#525B67] mb-1.5 flex items-center justify-between">
                  <span>الاتجاه</span>
                  {s.layout === 'booklet' && (
                    <span className="text-[10px] text-[#0067C0]">تلقائي للبوكليت</span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={s.layout === 'booklet'}
                    onClick={() => onUpdate({ orientation: 'portrait' })}
                    className={`h-9 rounded-xl text-[12px] font-bold border transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      plan.effectiveOrientation === 'portrait'
                        ? 'bg-[#0067C0] text-white border-[#005A9E]'
                        : 'bg-white text-[#1A1D21] border-slate-900/10 hover:border-[#0067C0]/40'
                    }`}
                  >
                    طولي (Portrait)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdate({ orientation: 'landscape' })}
                    className={`h-9 rounded-xl text-[12px] font-bold border transition-all cursor-pointer ${
                      plan.effectiveOrientation === 'landscape'
                        ? 'bg-[#0067C0] text-white border-[#005A9E]'
                        : 'bg-white text-[#1A1D21] border-slate-900/10 hover:border-[#0067C0]/40'
                    }`}
                  >
                    عرضي (Landscape)
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* 4. Duplex & Paper Tray */}
          <section className="fluent-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              <Printer className="w-4 h-4 text-[#0067C0]" />
              <h3 className="text-[13px] font-extrabold text-[#1A1D21]">
                4. الطباعة على الوجهين واختيار الدرج
              </h3>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11.5px] font-bold text-[#525B67]">
                نظام الأوجه (Duplex)
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    {
                      id: 'simplex',
                      label: 'وجه واحد (Simplex)',
                      hint: 'طباعة على وجه واحد من كل ورقة',
                      disabled: s.layout === 'booklet',
                    },
                    {
                      id: 'duplex-long',
                      label: 'وجهين — قلب على الحافة الطويلة (Long-Edge)',
                      hint: 'الافتراضي للمستندات الطولية والكتب العادية',
                      disabled: false,
                    },
                    {
                      id: 'duplex-short',
                      label: 'وجهين — قلب على الحافة القصيرة (Short-Edge)',
                      hint: 'موصى به لنظام البوكليت والورق العرضي',
                      disabled: false,
                    },
                  ] as Array<{
                    id: DuplexMode;
                    label: string;
                    hint: string;
                    disabled: boolean;
                  }>
                ).map((d) => {
                  const effectiveDuplex =
                    s.layout === 'booklet' && s.duplex === 'simplex'
                      ? 'duplex-short'
                      : s.duplex;
                  const active = effectiveDuplex === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      disabled={d.disabled}
                      onClick={() => onUpdate({ duplex: d.id })}
                      className={`px-3 py-2 rounded-xl border text-right flex items-center justify-between gap-2 transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[#EFF6FC] border-[#0067C0] text-[#004C87]'
                          : 'bg-white border-slate-900/10 text-[#1A1D21] hover:border-[#0067C0]/35'
                      }`}
                    >
                      <div>
                        <div className="text-[12px] font-bold">{d.label}</div>
                        <div className="text-[10.5px] text-[#525B67]">{d.hint}</div>
                      </div>
                      <div
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                          active ? 'border-[#0067C0] bg-[#0067C0]' : 'border-slate-300'
                        }`}
                      >
                        {active && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <label
                htmlFor="alg-tray-select"
                className="block text-[11.5px] font-bold text-[#525B67]"
              >
                اختيار الدرج (Paper Tray) — يُمرّر لبيانات الطابعة وتذكرة الطلب
              </label>
              <select
                id="alg-tray-select"
                value={s.tray}
                onChange={(e) => onUpdate({ tray: e.target.value as PaperTray })}
                className="fluent-input w-full h-10 px-3 text-[12.5px] font-bold text-[#1A1D21] cursor-pointer"
              >
                <option value="auto">تلقائي (Auto)</option>
                <option value="tray1">الدرج العلوي / اليدوي (Tray 1)</option>
                <option value="tray2">الدرج الرئيسي (Tray 2)</option>
              </select>
            </div>
          </section>

          {/* 5. Color & Copies */}
          <section className="fluent-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-1.5">
              <Palette className="w-4 h-4 text-[#0067C0]" />
              <h3 className="text-[13px] font-extrabold text-[#1A1D21]">
                5. الألوان وعدد النسخ
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div>
                <div className="text-[11.5px] font-bold text-[#525B67] mb-1.5">
                  وضع الألوان
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onUpdate({ color: 'bw' })}
                    className={`h-10 rounded-xl text-[12px] font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      s.color === 'bw'
                        ? 'bg-[#1A1D21] text-white border-[#1A1D21]'
                        : 'bg-white text-[#1A1D21] border-slate-900/10 hover:border-slate-400'
                    }`}
                  >
                    <span className="w-3 h-3 rounded-full bg-gradient-to-tr from-slate-700 to-slate-200 border border-slate-400" />
                    <span>أبيض وأسود</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate({ color: 'color', forceRasterGrayscale: false })
                    }
                    className={`h-10 rounded-xl text-[12px] font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                      s.color === 'color'
                        ? 'bg-[#0067C0] text-white border-[#005A9E]'
                        : 'bg-white text-[#1A1D21] border-slate-900/10 hover:border-[#0067C0]/40'
                    }`}
                  >
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{
                        background:
                          'conic-gradient(#06B6D4, #EC4899, #F59E0B, #10B981, #06B6D4)',
                      }}
                    />
                    <span>ألوان</span>
                  </button>
                </div>
              </div>

              <div>
                <div className="text-[11.5px] font-bold text-[#525B67] mb-1.5">
                  عدد النسخ
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate({ copies: Math.max(1, (s.copies || 1) - 1) })
                    }
                    disabled={s.copies <= 1}
                    className="fluent-btn-secondary w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer"
                    aria-label="إنقاص النسخ"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={String(s.copies)}
                    onChange={(e) => {
                      const clean = normalizeDigits(e.target.value).replace(/\D/g, '');
                      if (!clean) {
                        onUpdate({ copies: 1 });
                        return;
                      }
                      onUpdate({
                        copies: Math.max(1, Math.min(999, parseInt(clean, 10))),
                      });
                    }}
                    className="fluent-input flex-1 h-10 text-center text-base font-extrabold tnum text-[#1A1D21]"
                    aria-label="عدد النسخ"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdate({ copies: Math.min(999, (s.copies || 1) + 1) })
                    }
                    className="fluent-btn-secondary w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer"
                    aria-label="زيادة النسخ"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {s.color === 'bw' && (
              <label className="flex items-start gap-2 text-[11.5px] font-medium text-[#525B67] cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={s.forceRasterGrayscale}
                  onChange={(e) =>
                    onUpdate({ forceRasterGrayscale: e.target.checked })
                  }
                  className="w-4 h-4 mt-0.5 accent-[#0067C0] rounded cursor-pointer shrink-0"
                />
                <span>
                  <strong className="text-[#1A1D21]">تحويل حقيقي للأبيض والأسود داخل ملف PDF</strong>{' '}
                  (مفيد للطابعات التي تطبع ألوان افتراضياً — الافتراضي فيكتور فائق السرعة)
                </span>
              </label>
            )}
          </section>

          {totalQueueItems > 1 && onApplyToAll && (
            <button
              type="button"
              onClick={() => {
                onApplyToAll();
                setAppliedFlash(true);
                setTimeout(() => setAppliedFlash(false), 1800);
              }}
              className="w-full h-10 rounded-xl fluent-btn-secondary text-[12px] font-bold text-[#0067C0] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {appliedFlash ? (
                <>
                  <Check className="w-4 h-4 text-[#107C41]" />
                  <span className="text-[#107C41]">تم تطبيق الإعدادات على كل الملفات</span>
                </>
              ) : (
                <>
                  <CopyCheck className="w-4 h-4" />
                  <span>تطبيق التخطيط والمقاس والألوان على كل الملفات ({totalQueueItems})</span>
                </>
              )}
            </button>
          )}
        </div>

        {/* Sticky Drawer Footer with Live Math */}
        <div className="shrink-0 px-4 sm:px-5 py-3 bg-white border-t border-slate-900/10 flex items-center justify-between gap-3 pb-safe">
          <div className="min-w-0">
            <div className="text-[11px] text-[#525B67] font-semibold tnum">
              <strong className="text-[#1A1D21]">{cost.totalPhysicalSheets}</strong> ورقة فعلية •{' '}
              <strong className="text-[#1A1D21]">{cost.totalOutputPdfPages}</strong> صفحة PDF
            </div>
            <div className="text-[16px] font-extrabold text-[#0067C0] tnum leading-tight">
              {formatMoney(cost.totalCost, pricing.currencyLabel)}
              {cost.bookletFeeTotal > 0 && (
                <span className="text-[10.5px] font-semibold text-[#525B67] mr-1">
                  (شامل تجليد {formatMoney(cost.bookletFeeTotal, pricing.currencyLabel)})
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="fluent-btn-primary h-10 px-6 rounded-xl text-[13px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Check className="w-4 h-4" />
            <span>حفظ وإغلاق</span>
          </button>
        </div>
      </div>
    </div>
  );
};
