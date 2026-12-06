import React, { useState } from 'react';
import {
  Check,
  CircleAlert,
  CircleCheck,
  Loader2,
  Network,
  Printer,
  RefreshCw,
  Router,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_PRINTER_PREFERENCES,
  SYSTEM_PRINTER,
  discoverPrinters,
  getPrinterPreferences,
  isPrinterBridgeAvailable,
  savePrinterPreferences,
  testPrinterConnection,
  type DiscoveredPrinter,
  type PrinterMode,
  type PrinterPreferences,
} from '../services/printerService';

const ipv4Pattern = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

export const PrinterSelectorCard: React.FC = () => {
  const [preferences, setPreferences] = useState<PrinterPreferences>(() =>
    getPrinterPreferences() ?? DEFAULT_PRINTER_PREFERENCES
  );
  const [printers, setPrinters] = useState<DiscoveredPrinter[]>([SYSTEM_PRINTER]);
  const [scanning, setScanning] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualIp, setManualIp] = useState('');
  const [testing, setTesting] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);

  const persist = (next: PrinterPreferences) => {
    const saved = savePrinterPreferences(next);
    setPreferences(saved);
    setMessage('تم حفظ الطابعة وطريقة الإرسال على هذا الجهاز.');
    setMessageError(false);
  };

  const handleScan = async () => {
    setScanning(true);
    setMessage('جاري البحث في شبكة Wi-Fi وخدمات الطباعة القريبة...');
    setMessageError(false);
    try {
      const result = await discoverPrinters();
      const found = result.printers ?? [];
      const nextList = [SYSTEM_PRINTER, ...found];
      setPrinters(nextList);
      setMessage(
        isPrinterBridgeAvailable()
          ? found.length > 0
            ? `تم العثور على ${found.length} طابعة متصلة.`
            : 'لم يتم العثور على طابعات شبكية. تحقق من اتصال Wi-Fi أو أضف عنوان IP يدوياً.'
          : 'اكتشاف الشبكة متاح من نسخة Android المثبتة؛ يمكنك اختيار خدمة النظام هنا.'
      );
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر البحث عن الطابعات.');
      setMessageError(true);
    } finally {
      setScanning(false);
    }
  };

  const selectPrinter = (printer: DiscoveredPrinter) => {
    persist({ ...preferences, printer });
  };

  const handleTestManualIp = async () => {
    const ip = manualIp.trim();
    if (!ipv4Pattern.test(ip)) {
      setMessage('أدخل عنوان IPv4 صحيحاً مثل 192.168.1.200.');
      setMessageError(true);
      return;
    }
    setTesting(true);
    setMessage('جاري اختبار منافذ الطباعة القياسية...');
    setMessageError(false);
    try {
      const result = await testPrinterConnection(ip);
      if (!result.online) {
        setMessage('لم ترد الطابعة على المنافذ 9100 أو 631 أو 515.');
        setMessageError(true);
        return;
      }
      const connected: DiscoveredPrinter = {
        id: `manual-${ip}`,
        name: result.printer?.name || `طابعة شبكة (${ip})`,
        ip,
        port: result.openPorts?.[0] ?? result.printer?.port ?? 9100,
        online: true,
        source: 'network',
      };
      setPrinters((current) => [
        SYSTEM_PRINTER,
        connected,
        ...current.filter((printer) => printer.id !== connected.id && printer.source !== 'system'),
      ]);
      persist({ ...preferences, printer: connected });
      setManualOpen(false);
      setManualIp('');
      setMessage(`تم الاتصال بالطابعة ${ip} بنجاح.`);
      setMessageError(false);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'تعذر اختبار عنوان الطابعة.');
      setMessageError(true);
    } finally {
      setTesting(false);
    }
  };

  const changeMode = (mode: PrinterMode) => persist({ ...preferences, mode });

  return (
    <section className="fluent-card rounded-2xl p-4 space-y-3" dir="rtl" aria-label="اختيار ماكينة الطباعة">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center shrink-0">
            <Printer className="w-4.5 h-4.5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-[13.5px] font-extrabold text-[#1A1D21]">اختيار ماكينة الطباعة</h3>
            <p className="text-[10.5px] font-medium text-[#6F7885]">اكتشاف شبكي واختيار طريقة الإرسال</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold text-emerald-700 shrink-0">
          <span className={`w-2 h-2 rounded-full ${preferences.printer.online ? 'bg-emerald-500' : 'bg-slate-400'}`} />
          {preferences.printer.online ? 'متصل (Online)' : 'آخر طابعة محفوظة'}
        </span>
      </div>

      <div className="rounded-xl border border-[#D7E7F7] bg-gradient-to-l from-[#EFF6FC] to-white p-3 flex items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-white text-[#0067C0] border border-[#D7E7F7] flex items-center justify-center shrink-0">
          {preferences.printer.source === 'system' ? <Printer className="w-4 h-4" /> : <Network className="w-4 h-4" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[12px] font-extrabold text-[#1A1D21] truncate">{preferences.printer.name}</div>
          {preferences.printer.ip ? (
            <div dir="ltr" className="text-right text-[10.5px] font-semibold text-[#525B67] tnum">
              {preferences.printer.ip} · Port {preferences.printer.port || 9100}
            </div>
          ) : (
            <div className="text-[10.5px] font-semibold text-[#525B67]">استخدم خدمات الطباعة المثبتة على Android</div>
          )}
        </div>
        <CircleCheck className="w-4 h-4 text-emerald-600 shrink-0" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => void handleScan()}
          disabled={scanning || testing}
          className="fluent-btn-primary h-10 rounded-xl text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          <span>{scanning ? 'جاري البحث...' : 'بحث عن الطابعات'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setManualOpen((open) => !open);
            setMessage('');
          }}
          className="fluent-btn-secondary h-10 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Router className="w-3.5 h-3.5 text-[#0067C0]" />
          <span>إضافة طابعة يدوياً (IP)</span>
        </button>
      </div>

      {manualOpen && (
        <div className="rounded-xl border border-slate-900/10 bg-white p-3 space-y-2">
          <label htmlFor="printer-manual-ip" className="block text-[11px] font-bold text-[#525B67]">
            عنوان IPv4 للطابعة
          </label>
          <div className="flex gap-2">
            <input
              id="printer-manual-ip"
              dir="ltr"
              inputMode="decimal"
              autoComplete="off"
              placeholder="192.168.1.200"
              value={manualIp}
              onChange={(event) => setManualIp(event.target.value)}
              className="fluent-input flex-1 min-w-0 h-10 px-3 text-[13px] font-semibold tnum"
            />
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleTestManualIp()}
              className="fluent-btn-primary px-3 rounded-xl text-[11px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {testing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wifi className="w-3.5 h-3.5" />}
              اختبار
            </button>
          </div>
        </div>
      )}

      {(scanning || printers.length > 1) && (
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-bold text-[#6F7885]">الطابعات المتاحة</div>
          <div className="max-h-40 overflow-y-auto space-y-1.5">
            {printers.map((printer) => {
              const selected = preferences.printer.id === printer.id;
              return (
                <button
                  key={printer.id}
                  type="button"
                  onClick={() => selectPrinter(printer)}
                  className={`w-full min-w-0 rounded-xl border px-3 py-2 flex items-center gap-2 text-right transition-colors cursor-pointer ${
                    selected ? 'border-[#0067C0] bg-[#EFF6FC]' : 'border-slate-900/8 bg-white hover:border-[#0067C0]/40'
                  }`}
                >
                  {printer.online ? <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <WifiOff className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-[11px] font-extrabold text-[#1A1D21]">{printer.name}</span>
                    {printer.ip && <span dir="ltr" className="block text-right text-[10px] text-[#6F7885] tnum">{printer.ip} · {printer.port}</span>}
                  </span>
                  {selected ? <Check className="w-4 h-4 text-[#0067C0] shrink-0" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <div className="text-[10.5px] font-bold text-[#525B67]">طريقة الطباعة</div>
        <button
          type="button"
          onClick={() => changeMode('android')}
          className={`w-full rounded-xl border px-3 py-2.5 flex items-start gap-2.5 text-right cursor-pointer transition-colors ${preferences.mode === 'android' ? 'border-[#0067C0] bg-[#EFF6FC]' : 'border-slate-900/10 bg-white'}`}
        >
          <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${preferences.mode === 'android' ? 'border-[#0067C0]' : 'border-slate-300'}`}>
            {preferences.mode === 'android' && <span className="w-2 h-2 rounded-full bg-[#0067C0]" />}
          </span>
          <span>
            <span className="block text-[11px] font-extrabold text-[#1A1D21]">طباعة عبر نظام الأندرويد</span>
            <span className="block text-[10px] leading-relaxed text-[#6F7885]">مع اختيار الطابعة والدرج والوجه والظهر من نافذة النظام</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => changeMode('direct')}
          className={`w-full rounded-xl border px-3 py-2.5 flex items-start gap-2.5 text-right cursor-pointer transition-colors ${preferences.mode === 'direct' ? 'border-[#0067C0] bg-[#EFF6FC]' : 'border-slate-900/10 bg-white'}`}
        >
          <span className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${preferences.mode === 'direct' ? 'border-[#0067C0]' : 'border-slate-300'}`}>
            {preferences.mode === 'direct' && <span className="w-2 h-2 rounded-full bg-[#0067C0]" />}
          </span>
          <span>
            <span className="block text-[11px] font-extrabold text-[#1A1D21]">إرسال مباشر لماكينة الشبكة (Direct IP 9100)</span>
            <span className="block text-[10px] leading-relaxed text-[#6F7885]">يرسل PDF خاماً دون نافذة Android؛ يتطلب طابعة تدعم PDF عبر RAW 9100.</span>
          </span>
        </button>
      </div>

      {message && (
        <div className={`rounded-lg px-2.5 py-2 text-[10.5px] font-semibold flex items-start gap-1.5 ${messageError ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-[#525B67]'}`}>
          {messageError ? <CircleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : null}
          <span>{message}</span>
        </div>
      )}
    </section>
  );
};
