import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'header' | 'banner' }> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  useEffect(() => {
    if (!showGuide) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowGuide(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showGuide]);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      // Only show fallback guide if the browser unexpectedly couldn't show the native prompt
      if (outcome === 'unavailable') {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        className={
          variant === 'banner'
            ? 'inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0 min-h-[44px]'
            : 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]'
        }
        title="تثبيت المنصة كتطبيق على جهازك"
      >
        <Download
          className={`h-4 w-4 shrink-0 ${
            variant === 'banner'
              ? 'text-white'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        />
        <span>تثبيت المنصة</span>
      </button>

      {showGuide &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 anim-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="تثبيت المنصة"
            dir="rtl"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowGuide(false);
            }}
          >
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-2xl space-y-4 anim-modal-pop">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#0F2A5F]/10 text-[#0F2A5F] dark:bg-blue-900/40 dark:text-blue-300">
                    <Smartphone className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                    تثبيت منصة معهد اوسيم كتطبيق
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {isIOS ? (
                <div className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  <p className="flex items-center gap-2">
                    <span className="font-mono-num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                      1
                    </span>
                    <span>
                      اضغط على زر المشاركة <Share className="inline h-3.5 w-3.5 mx-0.5 text-[#0F2A5F] dark:text-blue-400" /> أسفل المتصفح.
                    </span>
                  </p>
                  <p className="flex items-center gap-2">
                    <span className="font-mono-num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                      2
                    </span>
                    <span>
                      اختر <strong>إضافة إلى الشاشة الرئيسية</strong> ثم <strong>إضافة</strong>.
                    </span>
                  </p>
                </div>
              ) : (
                <div className="space-y-2 text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                  <p className="flex items-center gap-2">
                    <span className="font-mono-num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                      1
                    </span>
                    <span>
                      اضغط على قائمة المتصفح <MoreVertical className="inline h-3.5 w-3.5 mx-0.5 text-[#0F2A5F] dark:text-blue-400" /> بالأعلى.
                    </span>
                  </p>
                  <p className="flex items-center gap-2">
                    <span className="font-mono-num flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                      2
                    </span>
                    <span>
                      اختر <strong>تثبيت التطبيق</strong> أو <strong>الإضافة للشاشة الرئيسية</strong>.
                    </span>
                  </p>
                  <p className="pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    إذا كنت تفتح المنصة من داخل واتساب أو فيسبوك، افتح الرابط في Chrome أولاً ليظهر التثبيت المباشر.
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="w-full rounded-xl bg-[#0F2A5F] py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-[#173B82] transition-colors"
              >
                حسناً
              </button>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
