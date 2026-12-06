import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Minus,
  Plus,
  Presentation,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { PricingConfig, QueueItem } from '../types/print';
import { TRAY_LABELS, parsePageRange } from '../engine/pdfImposition';
import {
  calculateItemCost,
  formatMoney,
  getLayoutShortLabel,
} from '../utils/pricing';

interface QueueItemCardProps {
  item: QueueItem;
  index: number;
  pricing: PricingConfig;
  selected?: boolean;
  onSelect: () => void;
  onPreview: () => void;
  onConfigure: () => void;
  onRemove: () => void;
  onCopiesChange: (copies: number) => void;
}

const SOURCE_BADGE: Record<
  QueueItem['sourceType'],
  { label: string; bg: string; text: string }
> = {
  pdf: { label: 'PDF', bg: 'bg-rose-50 border-rose-200', text: 'text-rose-700' },
  image: { label: 'IMG', bg: 'bg-sky-50 border-sky-200', text: 'text-sky-700' },
  docx: { label: 'WORD', bg: 'bg-blue-50 border-blue-200', text: 'text-blue-700' },
  pptx: { label: 'PPTX', bg: 'bg-orange-50 border-orange-200', text: 'text-orange-700' },
  xlsx: { label: 'XLSX', bg: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
};

export const QueueItemCard: React.FC<QueueItemCardProps> = ({
  item,
  index,
  pricing,
  selected = false,
  onSelect,
  onPreview,
  onConfigure,
  onRemove,
  onCopiesChange,
}) => {
  const s = item.settings;

  const rangeInfo = useMemo(
    () => parsePageRange(item.totalPages, s.pageRangeMode, s.customRange),
    [item.totalPages, s.pageRangeMode, s.customRange]
  );

  const cost = useMemo(
    () => calculateItemCost(item, pricing),
    [item, pricing]
  );

  const badge = SOURCE_BADGE[item.sourceType];
  const isDuplex = s.layout === 'booklet' || s.duplex !== 'simplex';

  const FallbackIcon =
    item.sourceType === 'image'
      ? ImageIcon
      : item.sourceType === 'xlsx'
        ? FileSpreadsheet
        : item.sourceType === 'pptx'
          ? Presentation
          : FileText;

  return (
    <article
      onClick={onSelect}
      className={`fluent-card fluent-card-interactive rounded-2xl p-3 sm:p-3.5 cursor-pointer relative overflow-hidden ${
        selected
          ? 'ring-2 ring-[#0067C0]/65 border-[#0067C0] bg-white'
          : ''
      }`}
    >
      {/* Windows 11 active pill indicator on right edge (RTL) */}
      {selected && (
        <span
          className="absolute right-0 top-4 bottom-4 w-[3.5px] rounded-l-full bg-[#0067C0]"
          aria-hidden="true"
        />
      )}

      <div className="flex items-start gap-3">
        {/* Crisp first-page visual thumbnail */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPreview();
          }}
          className="relative w-14 h-[74px] sm:w-[62px] sm:h-[82px] rounded-xl bg-slate-100 border border-slate-900/10 overflow-hidden shrink-0 flex items-center justify-center group cursor-pointer shadow-xs"
          title="معاينة الملف"
          aria-label={`معاينة ${item.name}`}
        >
          {item.thumbnailUrl ? (
            <img
              src={item.thumbnailUrl}
              alt=""
              className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-105"
              style={{
                filter: s.color === 'bw' ? 'grayscale(100%)' : 'none',
              }}
            />
          ) : (
            <FallbackIcon className="w-6 h-6 text-[#6F7885]" />
          )}
          <span className="absolute top-1 right-1 w-4 h-4 rounded-md bg-slate-900/75 text-white text-[9.5px] font-extrabold flex items-center justify-center tnum">
            {index + 1}
          </span>
          <span
            className={`absolute bottom-0.5 inset-x-0.5 text-center rounded text-[8.5px] font-extrabold leading-tight py-[1px] border ${badge.bg} ${badge.text}`}
          >
            {badge.label}
          </span>
        </button>

        {/* File Details & Metadata */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-[13.5px] sm:text-[14px] font-extrabold text-[#1A1D21] truncate leading-snug">
                {item.name}
              </h3>
              <p className="text-[11.5px] text-[#525B67] font-semibold tnum mt-0.5">
                إجمالي <strong className="text-[#1A1D21]">{item.totalPages}</strong> صفحة •{' '}
                <span
                  className={
                    rangeInfo.isValid ? 'text-[#0067C0]' : 'text-[#C42B1C] font-bold'
                  }
                >
                  {rangeInfo.summary}
                </span>
              </p>
            </div>

            {/* Item Cost */}
            <div className="text-left shrink-0">
              <div className="text-[14.5px] sm:text-[15.5px] font-extrabold text-[#0067C0] tnum leading-tight">
                {formatMoney(cost.totalCost, pricing.currencyLabel)}
              </div>
              <div className="text-[10.5px] font-semibold text-[#6F7885] tnum">
                {cost.totalPhysicalSheets} ورقة فعلية
              </div>
            </div>
          </div>

          {/* Concise Settings Pills */}
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
            <span
              className={`px-2 py-0.5 rounded-md border ${
                s.layout === 'booklet'
                  ? 'bg-[#EFF6FC] border-[#B8D8F8] text-[#005A9E]'
                  : 'bg-slate-50 border-slate-200 text-[#1A1D21]'
              }`}
            >
              {getLayoutShortLabel(item)}
            </span>

            <span className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[#525B67] tnum">
              {s.paperSize} • {isDuplex ? 'وجهين' : 'وجه واحد'}
            </span>

            <span
              className={`px-2 py-0.5 rounded-md border ${
                s.color === 'color'
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-slate-100 border-slate-200 text-slate-700'
              }`}
            >
              {s.color === 'color' ? 'ألوان' : 'أبيض وأسود'}
            </span>

            {s.tray !== 'auto' && (
              <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-[#9D5D00]">
                {TRAY_LABELS[s.tray].split(' ')[1] || TRAY_LABELS[s.tray]}
              </span>
            )}
          </div>

          {!rangeInfo.isValid && (
            <div className="mt-1.5 inline-flex items-center gap-1 text-[10.5px] font-bold text-[#C42B1C]">
              <AlertTriangle className="w-3 h-3" />
              <span>راجع نطاق الصفحات من الإعدادات</span>
            </div>
          )}

          {/* Action Bar: Copies Stepper + Preview / Configure / Remove */}
          <div className="mt-2.5 pt-2 border-t border-slate-900/6 flex flex-wrap items-center justify-between gap-2">
            {/* Compact inline copies stepper */}
            <div
              className="inline-flex items-center gap-1 bg-slate-100/90 rounded-lg p-0.5 border border-slate-900/8"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => onCopiesChange(Math.max(1, s.copies - 1))}
                disabled={s.copies <= 1}
                className="w-6 h-6 rounded-md bg-white flex items-center justify-center text-[#1A1D21] disabled:opacity-40 hover:bg-slate-50 cursor-pointer shadow-2xs"
                aria-label="تقليل النسخ"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="px-1.5 text-[11px] font-extrabold text-[#1A1D21] tnum min-w-[46px] text-center">
                {s.copies} نسخة
              </span>
              <button
                type="button"
                onClick={() => onCopiesChange(Math.min(999, s.copies + 1))}
                className="w-6 h-6 rounded-md bg-white flex items-center justify-center text-[#1A1D21] hover:bg-slate-50 cursor-pointer shadow-2xs"
                aria-label="زيادة النسخ"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>

            {/* Required Action Buttons: Preview, Configure, Remove */}
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={onPreview}
                className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold text-[#0067C0] inline-flex items-center gap-1 cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5" />
                <span>معاينة</span>
              </button>

              <button
                type="button"
                onClick={onConfigure}
                className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11.5px] font-bold text-[#1A1D21] inline-flex items-center gap-1 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#525B67]" />
                <span>إعدادات</span>
              </button>

              <button
                type="button"
                onClick={onRemove}
                className="h-8 px-2 rounded-lg text-[11.5px] font-bold text-[#C42B1C] bg-[#FDE7E9]/75 hover:bg-[#FDE7E9] border border-[#F1B8BE]/80 inline-flex items-center gap-1 transition-colors cursor-pointer"
                aria-label={`حذف ${item.name}`}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden xs:inline sm:inline">حذف</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
};
