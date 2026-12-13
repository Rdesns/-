import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'header' | 'banner' }> = ({
  variant = 'header',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        onClick={handleClick}
        className={
          variant === 'banner'
            ? 'inline-flex items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 transition-colors whitespace-nowrap shrink-0 min-h-[44px]'
            : 'inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 min-h-[40px]'
        }
        title="تثبيت المنصة كتطبيق على الهاتف"
      >
        <Download className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
        <span>تثبيت التطبيق</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#0F2A5F]/10 text-[#0F2A5F] dark:bg-blue-900/40 dark:text-blue-300">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    تشغيل المنصة كتطبيق على هاتفك
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    تعمل بواجهة تطبيق كاملة وبدون متصفح (PWA / Android)
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowGuide(false)}
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                aria-label="إغلاق"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-sm text-slate-700 dark:text-slate-300">
              {isIOS ? (
                <div className="space-y-2.5 leading-relaxed">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    لهواتف آيفون وآيباد (Safari):
                  </p>
                  <p>1. اضغط على أيقونة <strong>المشاركة (Share)</strong> أسفل المتصفح.</p>
                  <p>2. مرر للأسفل واختر <strong>إضافة إلى الشاشة الرئيسية (Add to Home Screen)</strong>.</p>
                  <p>3. اضغط <strong>إضافة</strong> ليظهر تطبيق «منصة أوسيم» على شاشتك.</p>
                </div>
              ) : (
                <div className="space-y-2.5 leading-relaxed">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    لهواتف أندرويد (Chrome / Edge):
                  </p>
                  <p>1. افتح قائمة المتصفح (النقاط الثلاث ⋮ في الأعلى).</p>
                  <p>2. اختر <strong>تثبيت التطبيق (Install App)</strong> أو <strong>الإضافة للشاشة الرئيسية</strong>.</p>
                  <p>3. سيتم تثبيت المنصة كـ WebAPK رسمي على جهازك وتفتح بملء الشاشة فوراً.</p>
                </div>
              )}
            </div>

            <button
              onClick={() => setShowGuide(false)}
              className="mt-6 w-full rounded-xl bg-[#0F2A5F] py-3 text-sm font-semibold text-white hover:bg-[#173B82] transition-colors"
            >
              فهمت، إغلاق
            </button>
          </div>
        </div>
      )}
    </>
  );
};
