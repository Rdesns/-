import React, { useState } from 'react';
import { Headphones, MessageCircle, PhoneCall, X } from 'lucide-react';

const WHATSAPP_NUMBER = '201070445037';
const DISPLAY_PHONE = '01070445037';

interface WhatsAppSupportButtonProps {
  onOpenSupportPage?: () => void;
  hideSupportShortcut?: boolean;
}

export const WhatsAppSupportButton: React.FC<WhatsAppSupportButtonProps> = ({
  onOpenSupportPage,
  hideSupportShortcut = false,
}) => {
  const [open, setOpen] = useState(false);

  const defaultMessage = encodeURIComponent(
    'السلام عليكم إسلام، أتواصل معك بخصوص منصة أكاديمية أوسيم (الفرقة الأولى)، لدي استفسار أو ملاحظة.'
  );
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${defaultMessage}`;

  return (
    <div className="fixed bottom-20 left-4 md:bottom-6 md:left-6 z-40 flex flex-col items-start gap-2">
      {open && (
        <div className="mb-1 w-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                الدعم الفني للدفعة
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                المطور: إسلام · معهد العلوم الإدارية بأوسيم
              </p>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="إغلاق نافذة الدعم"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <p className="leading-relaxed">
              واجهت مشكلة في تسجيل الدخول أو فتح فيديو أو استفسار عن مادة؟ تواصل مباشرة عبر صفحة الدعم أو واتساب.
            </p>
            <div className="flex items-center gap-2 font-mono-num text-sm font-semibold text-slate-900 dark:text-white">
              <PhoneCall className="h-4 w-4 text-emerald-600" />
              <span dir="ltr">{DISPLAY_PHONE}</span>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            {onOpenSupportPage && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onOpenSupportPage();
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-2.5 text-sm font-semibold text-white hover:bg-[#173B82] transition-colors"
              >
                <Headphones className="h-4 w-4" />
                إرسال رسالة داخل المنصة
              </button>
            )}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              مراسلة إسلام على واتساب
            </a>
          </div>
        </div>
      )}

      {onOpenSupportPage && !hideSupportShortcut && (
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onOpenSupportPage();
          }}
          className="flex h-10 items-center gap-2 rounded-full bg-[#0F2A5F] px-4 text-white shadow-lg shadow-slate-900/20 hover:bg-[#173B82] active:scale-95 transition-all"
          aria-label="تواصل مع الدعم"
        >
          <Headphones className="h-4 w-4 shrink-0" />
          <span className="text-xs font-bold whitespace-nowrap">تواصل مع الدعم</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-11 items-center gap-2 rounded-full bg-emerald-600 px-4 text-white shadow-lg shadow-emerald-900/20 hover:bg-emerald-700 active:scale-95 transition-all"
        aria-label="الدعم الفني عبر واتساب"
      >
        <MessageCircle className="h-5 w-5 shrink-0" />
        <span className="text-xs font-bold whitespace-nowrap">واتساب الدعم</span>
      </button>
    </div>
  );
};
