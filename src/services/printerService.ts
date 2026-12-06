import { Capacitor, registerPlugin } from '@capacitor/core';

export type PrinterMode = 'android' | 'direct';
export type PrinterSource = 'network' | 'system';

export interface DiscoveredPrinter {
  id: string;
  name: string;
  ip: string;
  port: number;
  online: boolean;
  source: PrinterSource;
}

export interface PrinterPreferences {
  printer: DiscoveredPrinter;
  mode: PrinterMode;
}

export interface PrinterScanResult {
  printers: DiscoveredPrinter[];
  durationMs?: number;
}

export interface PrinterPluginResult {
  success?: boolean;
  online?: boolean;
  printer?: DiscoveredPrinter;
  printers?: DiscoveredPrinter[];
  openPorts?: number[];
  bytesSent?: number;
  message?: string;
}

export interface PrintPdfOptions {
  filePath: string;
  printerName: string;
  printerIp?: string;
  paperSize: 'A4' | 'A3' | 'A5';
  duplex: 'simplex' | 'duplex-long' | 'duplex-short';
  copies: number;
  color: 'bw' | 'color';
  pageCount: number;
}

export interface DirectPrintOptions {
  filePath: string;
  ip: string;
  port?: number;
}

interface NativePrinterPlugin {
  discoverPrinters(): Promise<PrinterScanResult>;
  testPrinter(options: { ip: string }): Promise<PrinterPluginResult>;
  printPdfFile(options: PrintPdfOptions): Promise<PrinterPluginResult>;
  sendDirectToIp(options: DirectPrintOptions): Promise<PrinterPluginResult>;
}

const PrinterPlugin = registerPlugin<NativePrinterPlugin>('PrinterPlugin');
const PREFERENCES_KEY = 'alg-print-printer-preferences-v1';

export const SYSTEM_PRINTER: DiscoveredPrinter = {
  id: 'android-system-default',
  name: 'نظام طباعة أندرويد الافتراضي',
  ip: '',
  port: 0,
  online: true,
  source: 'system',
};

export const DEFAULT_PRINTER_PREFERENCES: PrinterPreferences = {
  printer: SYSTEM_PRINTER,
  mode: 'android',
};

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function getPrinterPreferences(): PrinterPreferences {
  if (typeof localStorage === 'undefined') return DEFAULT_PRINTER_PREFERENCES;
  try {
    const raw = localStorage.getItem(PREFERENCES_KEY);
    if (!raw) return DEFAULT_PRINTER_PREFERENCES;
    const value = JSON.parse(raw) as Partial<PrinterPreferences>;
    if (!value.printer || (value.mode !== 'android' && value.mode !== 'direct')) {
      return DEFAULT_PRINTER_PREFERENCES;
    }
    return {
      printer: { ...SYSTEM_PRINTER, ...value.printer },
      mode: value.mode,
    };
  } catch {
    return DEFAULT_PRINTER_PREFERENCES;
  }
}

export function savePrinterPreferences(
  preferences: PrinterPreferences
): PrinterPreferences {
  const normalized = {
    printer: { ...preferences.printer },
    mode: preferences.mode,
  };
  try {
    localStorage.setItem(PREFERENCES_KEY, JSON.stringify(normalized));
  } catch {
    // Preferences are a convenience; printing still works if storage is unavailable.
  }
  return normalized;
}

export async function discoverPrinters(): Promise<PrinterScanResult> {
  if (!isNativeAndroid()) {
    return { printers: [], durationMs: 0 };
  }
  return PrinterPlugin.discoverPrinters();
}

export async function testPrinterConnection(ip: string): Promise<PrinterPluginResult> {
  if (!isNativeAndroid()) {
    throw new Error('اختبار اتصال الطابعة متاح داخل تطبيق أندرويد فقط.');
  }
  return PrinterPlugin.testPrinter({ ip: ip.trim() });
}

export async function printPdfFile(
  options: PrintPdfOptions
): Promise<PrinterPluginResult> {
  if (!isNativeAndroid()) {
    throw new Error('الطباعة الأصلية متاحة داخل تطبيق أندرويد فقط.');
  }
  return PrinterPlugin.printPdfFile(options);
}

export async function sendDirectToIp(
  options: DirectPrintOptions
): Promise<PrinterPluginResult> {
  if (!isNativeAndroid()) {
    throw new Error('الإرسال المباشر متاح داخل تطبيق أندرويد فقط.');
  }
  return PrinterPlugin.sendDirectToIp(options);
}

export function isPrinterBridgeAvailable(): boolean {
  return isNativeAndroid();
}
