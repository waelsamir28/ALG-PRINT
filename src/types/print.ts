export type FileSourceType = 'pdf' | 'image' | 'docx' | 'xlsx' | 'pptx';

export type PageRangeMode = 'all' | 'custom' | 'odd' | 'even';

export type LayoutMode = '1-up' | '2-up' | '4-up' | 'booklet';

export type BindingDirection = 'rtl' | 'ltr';

export type PaperSize = 'A4' | 'A3' | 'A5';

export type Orientation = 'portrait' | 'landscape';

export type DuplexMode = 'simplex' | 'duplex-long' | 'duplex-short';

export type PaperTray = 'auto' | 'tray1' | 'tray2';

export type ColorMode = 'bw' | 'color';

export interface PrintSettings {
  pageRangeMode: PageRangeMode;
  customRange: string;
  layout: LayoutMode;
  bindingDirection: BindingDirection;
  paperSize: PaperSize;
  orientation: Orientation;
  duplex: DuplexMode;
  tray: PaperTray;
  color: ColorMode;
  copies: number;
  /** Subtle page borders / booklet fold marks */
  drawGuides: boolean;
  /** Inner margin in PDF points (0 = minimal, 12 = standard, 24 = wide) */
  marginPt: number;
  /** True raster grayscale conversion when B&W selected (optional) */
  forceRasterGrayscale: boolean;
  /** Rotate back side 180° for long-edge booklet printers */
  rotateBackSide180: boolean;
}

export interface QueueItem {
  id: string;
  name: string;
  sourceType: FileSourceType;
  originalSizeBytes: number;
  totalPages: number;
  /** Canonical normalized PDF bytes ready for pdf-lib & pdfjs-dist */
  pdfBytes: Uint8Array;
  /** Width / height of page 1 in PDF points */
  firstPageWidth: number;
  firstPageHeight: number;
  /** Optional first-page preview data URL thumbnail */
  thumbnailUrl?: string;
  /** Conversion info note (e.g., for Office files) */
  conversionNote?: string;
  addedAt: number;
  settings: PrintSettings;
}

export interface PageRangeResult {
  pages: number[]; // 1-indexed page numbers
  invalidTokens: string[];
  summary: string;
  isValid: boolean;
}

export interface SheetSlot {
  /** 1-indexed original PDF page number, or null for blank padding slot */
  pageNumber: number | null;
  /** Visual grid column index (0-based from left in PDF coordinates) */
  col: number;
  /** Visual grid row index (0-based from top) */
  row: number;
  /** Slot semantic tag for Booklet UI */
  role?: 'cover-front' | 'cover-back' | 'inner';
}

export interface PlannedOutputSide {
  /** 0-indexed output PDF page index (per single copy) */
  sideIndex: number;
  /** 1-indexed physical paper sheet number (per single copy) */
  physicalSheetNumber: number;
  /** Whether this side is front or back of physical paper */
  face: 'front' | 'back';
  /** Number of grid columns on the output sheet */
  cols: number;
  /** Number of grid rows on the output sheet */
  rows: number;
  /** Ordered slots (left-to-right, top-to-bottom visually) */
  slots: SheetSlot[];
  /** Rotate entire side 180 deg in PDF output */
  rotate180?: boolean;
  /** Effective sheet dimensions in PDF points */
  sheetWidthPt: number;
  sheetHeightPt: number;
  /** Effective orientation */
  effectiveOrientation: Orientation;
}

export interface SheetPlan {
  selectedPages: number[];
  paddedPageCount: number;
  blankSlotsAdded: number;
  sidesPerCopy: PlannedOutputSide[];
  /** Physical paper sheets required for ONE copy */
  physicalSheetsPerCopy: number;
  /** Whether an extra blank back side is added between copies/files for duplex integrity */
  needsDuplexCopyPadding: boolean;
  /** Total output PDF pages for all copies (including duplex padding if enabled) */
  totalOutputPdfPages: number;
  /** Total physical paper sheets for all copies */
  totalPhysicalSheets: number;
  effectiveOrientation: Orientation;
  sheetWidthPt: number;
  sheetHeightPt: number;
  /** Whether Booklet mode forced landscape & duplex behavior */
  isBooklet: boolean;
}

export interface PricingConfig {
  a4BwSimplex: number;
  a4BwDuplex: number; // price per physical sheet (both sides)
  a4ColorSimplex: number;
  a4ColorDuplex: number; // price per physical sheet (both sides)
  a3Multiplier: number; // relative to A4 (e.g. 2x)
  a5Multiplier: number; // relative to A4 (e.g. 0.75x)
  bookletBindFeePerCopy: number; // optional folding/stapling fee per booklet copy
  includeJobTicketPage: boolean; // optional cover receipt page in generated PDF
  currencyLabel: string;
}

export interface ItemCostBreakdown {
  selectedPagesCount: number;
  sidesPerCopy: number;
  physicalSheetsPerCopy: number;
  totalPhysicalSheets: number;
  totalOutputPdfPages: number;
  unitSheetPrice: number;
  sheetsSubtotal: number;
  bookletFeeTotal: number;
  totalCost: number;
  isDuplexPriced: boolean;
}

export type LicenseType = 'trial' | 'lifetime';

export interface LicenseState {
  type: LicenseType;
  activatedAt: number;
  expiresAt?: number; // timestamp for 7-day trial
}

export interface ImpositionProgress {
  phase: 'preparing' | 'processing' | 'finalizing' | 'done';
  percent: number;
  message: string;
  currentFileIndex: number;
  totalFiles: number;
  currentFileName: string;
}

export interface GeneratedPrintJob {
  jobId: string;
  fileName: string;
  blob: Blob;
  blobUrl: string;
  pdfBytes: Uint8Array;
  fileSizeBytes: number;
  totalOutputPdfPages: number;
  totalPhysicalSheets: number;
  totalFiles: number;
  totalCost: number;
  createdAt: number;
  summaryLines: string[];
  traysUsed: string[];
  duplexNotes: string[];
  hasBooklet: boolean;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  pageRangeMode: 'all',
  customRange: '',
  layout: '1-up',
  bindingDirection: 'rtl',
  paperSize: 'A4',
  orientation: 'portrait',
  duplex: 'simplex',
  tray: 'auto',
  color: 'bw',
  copies: 1,
  drawGuides: false,
  marginPt: 10,
  forceRasterGrayscale: false,
  rotateBackSide180: false,
};

export const DEFAULT_PRICING: PricingConfig = {
  a4BwSimplex: 1.5,
  a4BwDuplex: 2.0,
  a4ColorSimplex: 5.0,
  a4ColorDuplex: 8.0,
  a3Multiplier: 2.0,
  a5Multiplier: 0.75,
  bookletBindFeePerCopy: 0,
  includeJobTicketPage: false,
  currencyLabel: 'ج.م',
};
