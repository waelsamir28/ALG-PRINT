import React, { useState } from 'react';
import {
  Check,
  KeyRound,
  Lock,
  LogOut,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  DEFAULT_PRICING,
  type LicenseState,
  type PricingConfig,
} from '../types/print';
import {
  getTrialRemainingDays,
  normalizeDigits,
  verifyAdminPin,
} from '../utils/security';

interface AdminPriceModalProps {
  pricing: PricingConfig;
  license: LicenseState;
  onSavePricing: (next: PricingConfig) => void;
  onLockApp: () => void;
  onClose: () => void;
}

export const AdminPriceModal: React.FC<AdminPriceModalProps> = ({
  pricing,
  license,
  onSavePricing,
  onLockApp,
  onClose,
}) => {
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [draft, setDraft] = useState<PricingConfig>({ ...pricing });
  const [savedNotice, setSavedNotice] = useState(false);

  const handlePinSubmit = async (e?: React.FormEvent, overridePin?: string) => {
    if (e) e.preventDefault();
    const target = overridePin ?? pin;
    setPinError(null);
    const ok = await verifyAdminPin(target);
    if (ok) {
      setUnlocked(true);
    } else {
      setPinError('رمز PIN غير صحيح. حاول مرة أخرى.');
      setPin('');
    }
  };

  const handleKeypadDigit = (digit: string) => {
    if (pin.length >= 6) return;
    const next = pin + digit;
    setPin(next);
    setPinError(null);
    if (next.length === 4) {
      // Auto-check at 4 digits for snappy mobile admin UX
      setTimeout(() => {
        verifyAdminPin(next).then((ok) => {
          if (ok) {
            setUnlocked(true);
          } else {
            setPinError('رمز PIN غير صحيح.');
            setPin('');
          }
        });
      }, 120);
    }
  };

  const updateNum = (field: keyof PricingConfig, raw: string) => {
    const cleaned = normalizeDigits(raw).replace(/[^0-9.]/g, '');
    const parsed = cleaned === '' ? 0 : parseFloat(cleaned);
    if (!Number.isNaN(parsed)) {
      setDraft((prev) => ({ ...prev, [field]: Math.max(0, parsed) }));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSavePricing({
      ...draft,
      a3Multiplier: Math.max(0.1, draft.a3Multiplier || 1),
      a5Multiplier: Math.max(0.1, draft.a5Multiplier || 0.5),
    });
    setSavedNotice(true);
    setTimeout(() => {
      onClose();
    }, 450);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md max-h-[90dvh] bg-[#F3F5F9] rounded-2xl border border-slate-900/12 shadow-2xl overflow-hidden flex flex-col animate-modal-in">
        {/* Header */}
        <div className="shrink-0 px-4 py-3 bg-white border-b border-slate-900/8 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center">
              {unlocked ? (
                <Settings className="w-4 h-4" />
              ) : (
                <Lock className="w-4 h-4" />
              )}
            </div>
            <div>
              <h2 className="text-[14px] font-extrabold text-[#1A1D21]">
                إعدادات أسعار الإدارة
              </h2>
              <p className="text-[11px] text-[#525B67] font-medium">
                {unlocked ? 'تعديل أسعار الورق والخدمات (ج.م)' : 'محمية برمز PIN للإدارة'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg fluent-btn-secondary flex items-center justify-center text-[#525B67] cursor-pointer"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!unlocked ? (
          <form onSubmit={handlePinSubmit} className="p-5 space-y-4">
            <div className="text-center">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#EFF6FC] text-[#0067C0] flex items-center justify-center mb-3">
                <KeyRound className="w-6 h-6" />
              </div>
              <p className="text-[13px] font-bold text-[#1A1D21]">
                أدخل رمز PIN للدخول لإعدادات الأسعار
              </p>

              {/* Visual PIN dots */}
              <div dir="ltr" className="mt-4 flex items-center justify-center gap-3">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                      pin.length > i
                        ? 'bg-[#0067C0] scale-110'
                        : 'bg-slate-300'
                    }`}
                  />
                ))}
              </div>
            </div>

            <input
              type="password"
              inputMode="numeric"
              dir="ltr"
              value={pin}
              onChange={(e) => {
                const v = normalizeDigits(e.target.value).replace(/\D/g, '').slice(0, 6);
                setPin(v);
                setPinError(null);
              }}
              placeholder="••••"
              autoFocus
              className="fluent-input w-full h-11 text-center text-lg font-extrabold tracking-[0.45em] text-[#1A1D21]"
            />

            {pinError && (
              <div className="flex items-center justify-center gap-1.5 text-[12px] font-bold text-[#C42B1C] bg-[#FDE7E9] border border-[#F1B8BE] rounded-xl py-2 px-3">
                <ShieldAlert className="w-4 h-4 shrink-0" />
                <span>{pinError}</span>
              </div>
            )}

            {/* Mobile-friendly Fluent Numeric Keypad */}
            <div dir="ltr" className="grid grid-cols-3 gap-2">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => handleKeypadDigit(d)}
                  className="fluent-btn-secondary h-11 rounded-xl text-base font-extrabold tnum cursor-pointer"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPin('')}
                className="fluent-btn-secondary h-11 rounded-xl text-xs font-bold text-[#525B67] cursor-pointer"
              >
                مسح
              </button>
              <button
                type="button"
                onClick={() => handleKeypadDigit('0')}
                className="fluent-btn-secondary h-11 rounded-xl text-base font-extrabold tnum cursor-pointer"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPin((p) => p.slice(0, -1))}
                className="fluent-btn-secondary h-11 rounded-xl text-xs font-bold text-[#525B67] cursor-pointer"
              >
                ⌫
              </button>
            </div>

            <button
              type="submit"
              className="fluent-btn-primary w-full h-10 rounded-xl text-[13px] font-extrabold cursor-pointer"
            >
              فتح الإعدادات
            </button>
          </form>
        ) : (
          <form onSubmit={handleSave} className="flex-1 flex flex-col overflow-hidden">
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
              {/* A4 Base Prices */}
              <div className="fluent-card rounded-2xl p-3.5 space-y-3">
                <h3 className="text-[12.5px] font-extrabold text-[#0067C0]">
                  أسعار ورقة A4 الأساسية ({draft.currencyLabel})
                </h3>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-[#525B67] mb-1">
                      أبيض وأسود — وجه واحد
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      dir="ltr"
                      value={draft.a4BwSimplex}
                      onChange={(e) => updateNum('a4BwSimplex', e.target.value)}
                      className="fluent-input w-full h-9 px-3 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#525B67] mb-1">
                      أبيض وأسود — وجهين (للورقة)
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      dir="ltr"
                      value={draft.a4BwDuplex}
                      onChange={(e) => updateNum('a4BwDuplex', e.target.value)}
                      className="fluent-input w-full h-9 px-3 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#525B67] mb-1">
                      ألوان — وجه واحد
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      dir="ltr"
                      value={draft.a4ColorSimplex}
                      onChange={(e) => updateNum('a4ColorSimplex', e.target.value)}
                      className="fluent-input w-full h-9 px-3 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#525B67] mb-1">
                      ألوان — وجهين (للورقة)
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      min="0"
                      dir="ltr"
                      value={draft.a4ColorDuplex}
                      onChange={(e) => updateNum('a4ColorDuplex', e.target.value)}
                      className="fluent-input w-full h-9 px-3 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                </div>
              </div>

              {/* Multipliers & Booklet fee */}
              <div className="fluent-card rounded-2xl p-3.5 space-y-3">
                <h3 className="text-[12.5px] font-extrabold text-[#1A1D21]">
                  معاملات المقاسات والتجليد
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10.5px] font-bold text-[#525B67] mb-1">
                      معامل A3 (×)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.1"
                      dir="ltr"
                      value={draft.a3Multiplier}
                      onChange={(e) => updateNum('a3Multiplier', e.target.value)}
                      className="fluent-input w-full h-9 px-2 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-[#525B67] mb-1">
                      معامل A5 (×)
                    </label>
                    <input
                      type="number"
                      step="0.05"
                      min="0.1"
                      dir="ltr"
                      value={draft.a5Multiplier}
                      onChange={(e) => updateNum('a5Multiplier', e.target.value)}
                      className="fluent-input w-full h-9 px-2 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] font-bold text-[#525B67] mb-1">
                      تدبيس بوكليت
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      dir="ltr"
                      value={draft.bookletBindFeePerCopy}
                      onChange={(e) =>
                        updateNum('bookletBindFeePerCopy', e.target.value)
                      }
                      className="fluent-input w-full h-9 px-2 text-sm font-extrabold tnum text-center"
                    />
                  </div>
                </div>
              </div>

              {/* Job Ticket option */}
              <div className="fluent-card rounded-2xl p-3.5">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.includeJobTicketPage}
                    onChange={(e) =>
                      setDraft((p) => ({
                        ...p,
                        includeJobTicketPage: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 mt-0.5 accent-[#0067C0] rounded cursor-pointer shrink-0"
                  />
                  <div>
                    <div className="text-[12px] font-bold text-[#1A1D21]">
                      إرفاق تذكرة أمر الطباعة (Job Ticket)
                    </div>
                    <div className="text-[10.5px] text-[#525B67]">
                      تضيف صفحة ملخص في بداية ملف PDF بها تفاصيل الدرج والتكلفة (اختياري للمطابع).
                    </div>
                  </div>
                </label>
              </div>

              {/* License Status & Lock */}
              <div className="fluent-card rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <ShieldCheck
                    className={`w-4 h-4 shrink-0 ${
                      license.type === 'lifetime'
                        ? 'text-[#107C41]'
                        : 'text-[#9D5D00]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[12px] font-extrabold text-[#1A1D21]">
                      {license.type === 'lifetime'
                        ? 'نسخة كاملة PRO (مدى الحياة)'
                        : `نسخة تجريبية (${getTrialRemainingDays(license)} يوم متبقي)`}
                    </div>
                    <div className="text-[10px] text-[#6F7885]">
                      يمكنك تبديل مفتاح التشغيل في أي وقت
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onLockApp}
                  className="fluent-btn-secondary h-8 px-2.5 rounded-lg text-[11px] font-bold text-[#C42B1C] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>قفل</span>
                </button>
              </div>
            </div>

            {/* Footer */}
            <div className="shrink-0 px-4 py-3 bg-white border-t border-slate-900/8 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setDraft({ ...DEFAULT_PRICING })}
                className="fluent-btn-secondary h-10 px-3 rounded-xl text-[12px] font-bold text-[#525B67] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>الافتراضي</span>
              </button>

              <button
                type="submit"
                className="fluent-btn-primary h-10 px-5 rounded-xl text-[13px] font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>{savedNotice ? 'تم الحفظ!' : 'حفظ الأسعار'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
