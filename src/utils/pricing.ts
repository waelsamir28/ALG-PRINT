import {
  DEFAULT_PRICING,
  type ItemCostBreakdown,
  type PricingConfig,
  type QueueItem,
} from '../types/print';
import {
  DUPLEX_LABELS,
  TRAY_LABELS,
  buildSheetPlan,
  parsePageRange,
} from '../engine/pdfImposition';

const PRICING_STORAGE_KEY = 'alg_print_pricing_v2';

export function loadPricingConfig(): PricingConfig {
  try {
    const raw = localStorage.getItem(PRICING_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRICING };
    const parsed = JSON.parse(raw) as Partial<PricingConfig>;
    return {
      a4BwSimplex: Math.max(0, Number(parsed.a4BwSimplex ?? DEFAULT_PRICING.a4BwSimplex)),
      a4BwDuplex: Math.max(0, Number(parsed.a4BwDuplex ?? DEFAULT_PRICING.a4BwDuplex)),
      a4ColorSimplex: Math.max(0, Number(parsed.a4ColorSimplex ?? DEFAULT_PRICING.a4ColorSimplex)),
      a4ColorDuplex: Math.max(0, Number(parsed.a4ColorDuplex ?? DEFAULT_PRICING.a4ColorDuplex)),
      a3Multiplier: Math.max(0.1, Number(parsed.a3Multiplier ?? DEFAULT_PRICING.a3Multiplier)),
      a5Multiplier: Math.max(0.1, Number(parsed.a5Multiplier ?? DEFAULT_PRICING.a5Multiplier)),
      bookletBindFeePerCopy: Math.max(
        0,
        Number(parsed.bookletBindFeePerCopy ?? DEFAULT_PRICING.bookletBindFeePerCopy)
      ),
      includeJobTicketPage: Boolean(
        parsed.includeJobTicketPage ?? DEFAULT_PRICING.includeJobTicketPage
      ),
      currencyLabel: parsed.currencyLabel || DEFAULT_PRICING.currencyLabel,
    };
  } catch {
    return { ...DEFAULT_PRICING };
  }
}

export function savePricingConfig(config: PricingConfig): void {
  try {
    localStorage.setItem(PRICING_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

export function calculateItemCost(
  item: QueueItem,
  pricing: PricingConfig
): ItemCostBreakdown {
  const s = item.settings;
  const plan = buildSheetPlan(item.totalPages, s);
  const copies = Math.max(1, Math.min(999, Math.floor(s.copies || 1)));

  const isDuplexPriced = plan.isBooklet || s.duplex !== 'simplex';

  const baseA4Price =
    s.color === 'color'
      ? isDuplexPriced
        ? pricing.a4ColorDuplex
        : pricing.a4ColorSimplex
      : isDuplexPriced
        ? pricing.a4BwDuplex
        : pricing.a4BwSimplex;

  const sizeMult =
    s.paperSize === 'A3'
      ? pricing.a3Multiplier
      : s.paperSize === 'A5'
        ? pricing.a5Multiplier
        : 1;

  const unitSheetPrice = Number((baseA4Price * sizeMult).toFixed(4));

  // If duplex job has an odd last single-sided sheet (non-booklet), count physical sheets accurately:
  // full double-sided sheets + optional trailing single-sided sheet priced fairly at simplex rate!
  let sheetsSubtotal = 0;
  if (isDuplexPriced && !plan.isBooklet && plan.sidesPerCopy.length % 2 === 1) {
    const fullDuplexSheetsPerCopy = Math.floor(plan.sidesPerCopy.length / 2);
    const trailingSimplexPrice =
      (s.color === 'color' ? pricing.a4ColorSimplex : pricing.a4BwSimplex) *
      sizeMult;
    sheetsSubtotal =
      (fullDuplexSheetsPerCopy * unitSheetPrice + trailingSimplexPrice) * copies;
  } else {
    sheetsSubtotal = plan.totalPhysicalSheets * unitSheetPrice;
  }

  const bookletFeeTotal = plan.isBooklet
    ? pricing.bookletBindFeePerCopy * copies
    : 0;

  const totalCost = Math.round((sheetsSubtotal + bookletFeeTotal) * 100) / 100;

  return {
    selectedPagesCount: plan.selectedPages.length,
    sidesPerCopy: plan.sidesPerCopy.length,
    physicalSheetsPerCopy: plan.physicalSheetsPerCopy,
    totalPhysicalSheets: plan.totalPhysicalSheets,
    totalOutputPdfPages: plan.totalOutputPdfPages,
    unitSheetPrice: Math.round(unitSheetPrice * 100) / 100,
    sheetsSubtotal: Math.round(sheetsSubtotal * 100) / 100,
    bookletFeeTotal: Math.round(bookletFeeTotal * 100) / 100,
    totalCost,
    isDuplexPriced,
  };
}

export function formatMoney(amount: number, currency = 'ج.م'): string {
  const fixed = Number.isInteger(amount) ? amount.toString() : amount.toFixed(2);
  return `${fixed} ${currency}`;
}

export function getLayoutShortLabel(item: QueueItem): string {
  const s = item.settings;
  if (s.layout === '1-up') return '1 في ورقة';
  if (s.layout === '2-up') return '2 في ورقة';
  if (s.layout === '4-up') return '4 في ورقة';
  return s.bindingDirection === 'rtl'
    ? 'بوكليت عربي (يمين)'
    : 'بوكليت إنجليزي (شمال)';
}

export function buildWhatsAppOrderUrl(
  items: QueueItem[],
  pricing: PricingConfig
): string {
  const phone = '201222355769';
  const lines: string[] = [];

  lines.push('🖨️ *طلب طباعة جديد — ALG | PRINT*');
  lines.push(`📅 التاريخ: ${new Date().toLocaleString('ar-EG')}`);
  lines.push('━━━━━━━━━━━━━━━━━━');

  let grandSheets = 0;
  let grandPdfPages = 0;
  let grandCost = 0;

  items.forEach((item, idx) => {
    const s = item.settings;
    const cost = calculateItemCost(item, pricing);
    const range = parsePageRange(item.totalPages, s.pageRangeMode, s.customRange);
    const effDuplex =
      s.layout === 'booklet' && s.duplex === 'simplex' ? 'duplex-short' : s.duplex;

    grandSheets += cost.totalPhysicalSheets;
    grandPdfPages += cost.totalOutputPdfPages;
    grandCost += cost.totalCost;

    lines.push(`*${idx + 1}. ${item.name}*`);
    lines.push(`   • الصفحات: ${range.summary} (من إجمالي ${item.totalPages} ص)`);
    lines.push(`   • التخطيط: ${getLayoutShortLabel(item)}`);
    lines.push(
      `   • المقاس والاتجاه: ${s.paperSize} (${s.layout === 'booklet' || s.orientation === 'landscape' ? 'عرضي' : 'طولي'})`
    );
    lines.push(`   • الطباعة: ${DUPLEX_LABELS[effDuplex]}`);
    lines.push(`   • الدرج: ${TRAY_LABELS[s.tray]}`);
    lines.push(
      `   • الألوان: ${s.color === 'color' ? 'ألوان 🎨' : 'أبيض وأسود ⬛'} | النسخ: *${s.copies}*`
    );
    lines.push(
      `   • الأوراق الفعلية: *${cost.totalPhysicalSheets}* ورقة | التكلفة: *${formatMoney(cost.totalCost, pricing.currencyLabel)}*`
    );
    lines.push('');
  });

  lines.push('━━━━━━━━━━━━━━━━━━');
  lines.push(`📂 إجمالي الملفات: *${items.length}*`);
  lines.push(`📄 إجمالي صفحات PDF الناتج: *${grandPdfPages}*`);
  lines.push(`📑 إجمالي الأوراق الفعلية: *${grandSheets}* ورقة`);
  lines.push(
    `💰 *الإجمالي المطلوب: ${formatMoney(Math.round(grandCost * 100) / 100, pricing.currencyLabel)}*`
  );
  lines.push('');
  lines.push('_تم الإرسال عبر تطبيق ALG | PRINT_');

  return `https://wa.me/${phone}?text=${encodeURIComponent(lines.join('\n'))}`;
}
