import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, LogOut, Trash2, X } from 'lucide-react';

export type ConfirmTone = 'danger' | 'warning';

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
  icon?: 'trash' | 'logout' | 'warning';
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

export const useConfirm = (): ConfirmFn => {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used inside ConfirmProvider');
  }
  return ctx;
};

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  const settle = useCallback((confirmed: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setOptions(null);
    resolve?.(confirmed);
  }, []);

  const confirm = useCallback<ConfirmFn>((nextOptions) => {
    // If a previous prompt is still open, cancel it cleanly before opening the new one
    if (resolverRef.current) {
      resolverRef.current(false);
    }
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
      setOptions(nextOptions);
    });
  }, []);

  useEffect(() => {
    if (!options) return;
    cancelBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        settle(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [options, settle]);

  useEffect(() => {
    return () => {
      resolverRef.current?.(false);
      resolverRef.current = null;
    };
  }, []);

  const tone = options?.tone ?? 'danger';
  const iconType = options?.icon ?? (tone === 'warning' ? 'warning' : 'trash');

  const IconComponent =
    iconType === 'logout' ? LogOut : iconType === 'warning' ? AlertTriangle : Trash2;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}

      {options && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs anim-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          aria-describedby="confirm-dialog-desc"
          onClick={() => settle(false)}
        >
          <div
            dir="rtl"
            className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-5 sm:p-6 shadow-2xl anim-modal-pop"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3.5 min-w-0">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    tone === 'danger'
                      ? 'bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                  }`}
                >
                  <IconComponent className="h-6 w-6" />
                </div>
                <div className="min-w-0 pt-0.5">
                  <h3
                    id="confirm-dialog-title"
                    className="text-base sm:text-lg font-black text-[#0F1E36] dark:text-white leading-snug"
                  >
                    {options.title}
                  </h3>
                  <p
                    id="confirm-dialog-desc"
                    className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed"
                  >
                    {options.message}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => settle(false)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-6 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => settle(true)}
                className={`flex-1 min-h-[44px] rounded-2xl px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition-colors ${
                  tone === 'danger'
                    ? 'bg-red-600 hover:bg-red-700 shadow-red-600/20'
                    : 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20'
                }`}
              >
                {options.confirmText || (tone === 'danger' ? 'نعم، احذف' : 'تأكيد')}
              </button>
              <button
                ref={cancelBtnRef}
                type="button"
                onClick={() => settle(false)}
                className="flex-1 min-h-[44px] rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                {options.cancelText || 'إلغاء'}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
};
