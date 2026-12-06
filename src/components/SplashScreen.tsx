import React, { useEffect, useState } from 'react';
import { BrandMark } from './BrandMark';

interface SplashScreenProps {
  onComplete: () => void;
}

const SPLASH_DURATION_MS = 2500;

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let rafId = 0;
    let done = false;

    const tick = (now: number) => {
      const elapsed = now - start;
      const ratio = Math.min(1, elapsed / SPLASH_DURATION_MS);
      // Smooth Fluent ease-out progression
      const eased = 1 - Math.pow(1 - ratio, 2.2);
      setProgress(Math.round(eased * 100));

      if (ratio < 1) {
        rafId = requestAnimationFrame(tick);
      } else if (!done) {
        done = true;
        onComplete();
      }
    };

    rafId = requestAnimationFrame(tick);
    const safetyTimer = window.setTimeout(() => {
      if (!done) {
        done = true;
        onComplete();
      }
    }, SPLASH_DURATION_MS + 120);

    return () => {
      cancelAnimationFrame(rafId);
      clearTimeout(safetyTimer);
    };
  }, [onComplete]);

  const statusText =
    progress < 38
      ? 'جاري تهيئة محرك PDF المحلي...'
      : progress < 76
        ? 'تحميل نظام التجميع والمعاينة (Offline)...'
        : 'فحص حالة التشغيل...';

  return (
    <div className="min-h-dvh w-full flex flex-col items-center justify-between px-6 py-10 mica-bg relative overflow-hidden">
      {/* Subtle geometric Fluent ambient glow */}
      <div
        className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[520px] h-[520px] rounded-full opacity-40 blur-3xl"
        style={{
          background:
            'radial-gradient(circle, rgba(0,103,192,0.18) 0%, rgba(0,120,212,0.04) 55%, transparent 75%)',
        }}
      />

      <div className="h-4" />

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center text-center animate-fluent-in">
        <BrandMark size="lg" className="mb-6" />

        <div
          dir="ltr"
          className="inline-flex items-center gap-2.5 text-3xl sm:text-4xl font-extrabold tracking-tight text-[#1A1D21]"
        >
          <span>ALG</span>
          <span className="inline-block w-[2.5px] h-7 rounded-full bg-[#0067C0]" />
          <span className="text-[#0067C0]">PRINT</span>
        </div>

        <p className="mt-2.5 text-sm font-semibold text-[#525B67]">
          استوديو الطباعة والتجميع الاحترافي
        </p>

        <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/75 border border-slate-900/8 text-[11px] font-semibold text-[#0067C0]">
          <span className="w-1.5 h-1.5 rounded-full bg-[#107C41]" />
          <span>محرك PDF-Lib + المعاينة الحية • يعمل بدون إنترنت</span>
        </div>

        {/* Windows 11 Fluent Determinate Progress Bar */}
        <div className="w-full max-w-[270px] mt-10">
          <div className="h-[5px] w-full rounded-full bg-slate-900/10 overflow-hidden p-[0.5px]">
            <div
              className="h-full rounded-full transition-[width] duration-75 ease-out"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #0078D4 0%, #0067C0 100%)',
              }}
            />
          </div>
          <div className="mt-2.5 flex items-center justify-between text-[11.5px] text-[#525B67] font-medium">
            <span>{statusText}</span>
            <span className="tnum font-bold text-[#0067C0]">{progress}%</span>
          </div>
        </div>
      </div>

      <footer className="relative z-10 text-center text-[11.5px] text-[#525B67] font-medium">
        برمجة ودعم فني : م / وائل الجمال | تليفون :{' '}
        <span dir="ltr" className="tnum font-bold text-[#1A1D21]">
          01222355769
        </span>
      </footer>
    </div>
  );
};
