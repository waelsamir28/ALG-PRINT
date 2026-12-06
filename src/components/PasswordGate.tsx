import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  MessageCircle,
  ShieldAlert,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import type { LicenseState } from '../types/print';
import { verifyActivationPassword } from '../utils/security';
import { BrandMark } from './BrandMark';

interface PasswordGateProps {
  trialExpired?: boolean;
  onUnlocked: (license: LicenseState) => void;
}

export const PasswordGate: React.FC<PasswordGateProps> = ({
  trialExpired = false,
  onUnlocked,
}) => {
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!password.trim()) {
      setError('يرجى إدخال كلمة مرور التشغيل أولاً.');
      return;
    }

    setChecking(true);
    try {
      const result = await verifyActivationPassword(password);
      if (result.valid && result.license) {
        onUnlocked(result.license);
      } else {
        setError('كلمة مرور التشغيل غير صحيحة. تواصل عبر واتساب للحصول على التفعيل.');
      }
    } finally {
      setChecking(false);
    }
  };

  const whatsappUrl =
    'https://wa.me/201222355769?text=' +
    encodeURIComponent('السلام عليكم، أرغب في الحصول على كلمة مرور تشغيل تطبيق ALG | PRINT.');

  return (
    <div className="min-h-dvh w-full flex flex-col items-center justify-between px-4 py-8 mica-bg">
      <div className="h-2" />

      <main className="w-full max-w-[400px] animate-fluent-in">
        <div className="fluent-acrylic rounded-2xl p-6 sm:p-7">
          <div className="flex flex-col items-center text-center">
            <BrandMark size="md" className="mb-4" />
            <div
              dir="ltr"
              className="inline-flex items-center gap-2 text-2xl font-extrabold tracking-tight text-[#1A1D21]"
            >
              <span>ALG</span>
              <span className="inline-block w-[2px] h-5 rounded-full bg-[#0067C0]" />
              <span className="text-[#0067C0]">PRINT</span>
            </div>
            <p className="mt-1.5 text-[13px] font-medium text-[#525B67]">
              بوابة التحقق وتفعيل نسخة التشغيل
            </p>
          </div>

          {trialExpired && (
            <div className="mt-5 flex items-start gap-2.5 rounded-xl bg-[#FFF4CE] border border-[#E6C56B] px-3.5 py-2.5 text-right">
              <ShieldAlert className="w-4 h-4 text-[#9D5D00] shrink-0 mt-0.5" />
              <div className="text-[12px] leading-relaxed text-[#6E4100] font-medium">
                انتهت صلاحية النسخة التجريبية (7 أيام). أدخل كلمة مرور جديدة للاستمرار أو تواصل عبر واتساب.
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4" autoComplete="off">
            <div>
              <label
                htmlFor="alg-launch-password"
                className="block text-[12.5px] font-bold text-[#1A1D21] mb-1.5"
              >
                كلمة مرور التشغيل
              </label>
              <div className="relative flex items-center">
                <Lock className="w-4 h-4 text-[#6F7885] absolute right-3.5 pointer-events-none" />
                <input
                  id="alg-launch-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="أدخل كلمة مرور التشغيل"
                  autoComplete="new-password"
                  autoCapitalize="characters"
                  spellCheck={false}
                  autoFocus
                  className="fluent-input w-full h-11 pr-10 pl-11 text-sm font-semibold text-[#1A1D21] placeholder:text-[#8A94A3] placeholder:font-normal"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute left-2 p-1.5 rounded-md text-[#6F7885] hover:text-[#1A1D21] hover:bg-slate-900/5 transition-colors"
                  aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-[#FDE7E9] border border-[#F1B8BE] px-3 py-2.5 text-[12px] font-semibold text-[#A4262C]"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={checking}
              className="fluent-btn-primary w-full h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {checking ? (
                <span>جاري التحقق...</span>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>تفعيل وفتح الاستوديو</span>
                  <ArrowLeft className="w-4 h-4 opacity-80" />
                </>
              )}
            </button>
          </form>

          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-900/10" />
            <span className="text-[11px] font-semibold text-[#6F7885]">
              الدعم وطلب التفعيل
            </span>
            <div className="h-px flex-1 bg-slate-900/10" />
          </div>

          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="fluent-btn-whatsapp w-full h-11 rounded-xl text-sm font-bold flex items-center justify-center gap-2.5"
          >
            <MessageCircle className="w-4 h-4" />
            <span>واتساب الدعم:</span>
            <span dir="ltr" className="tnum tracking-wide font-extrabold">
              01222355769
            </span>
          </a>

          <p className="mt-4 text-center text-[11px] text-[#6F7885] leading-relaxed">
            التحقق يتم محلياً بتشفير SHA-256 ويعمل بالكامل بدون اتصال بالإنترنت.
          </p>
        </div>
      </main>

      <footer className="mt-6 text-center text-[11.5px] text-[#525B67] font-medium">
        برمجة ودعم فني : م / وائل الجمال | تليفون :{' '}
        <span dir="ltr" className="tnum font-bold text-[#1A1D21]">
          01222355769
        </span>
      </footer>
    </div>
  );
};
