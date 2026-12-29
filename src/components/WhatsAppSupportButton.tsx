import React, { useState } from 'react';
import { Bot, Headphones, MessageCircle, MessageSquare, PhoneCall, Sparkles, X } from 'lucide-react';

const WHATSAPP_NUMBER = '201070445037';
const DISPLAY_PHONE = '01070445037';

interface WhatsAppSupportButtonProps {
  onOpenSupportPage?: () => void;
  onOpenAiTutor?: () => void;
  hideSupportShortcut?: boolean;
}

export const WhatsAppSupportButton: React.FC<WhatsAppSupportButtonProps> = ({
  onOpenSupportPage,
  onOpenAiTutor,
}) => {
  const [open, setOpen] = useState(false);

  const defaultMessage = encodeURIComponent(
    'السلام عليكم إسلام، أتواصل معك بخصوص منصة المعهد العالي للعلوم الاداريه باوسيم، لدي استفسار أو ملاحظة.'
  );
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${defaultMessage}`;

  return (
    <div className="fixed bottom-20 left-4 md:bottom-6 md:left-6 z-40 flex flex-col items-start gap-2.5">
      {open && (
        <div className="mb-1 w-72 rounded-3xl border border-sky-200/80 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-2xl anim-modal-pop">
          <div className="flex items-start justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                الدعم الفني للطلاب
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                المعهد العالي للعلوم الاداريه باوسيم · إسلام
              </p>
            </div>
            <button
              onClick={() => setOpen(false)}
              className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="إغلاق نافذة الدعم"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
            <p className="leading-relaxed">
              واجهت مشكلة في تسجيل الدخول أو فتح كتاب أو فيديو أو عندك استفسار؟ تواصل مباشرة من هنا أو عبر واتساب.
            </p>
            <div className="flex items-center gap-2 font-mono-num text-sm font-bold text-[#0D3B8E] dark:text-sky-300">
              <PhoneCall className="h-4 w-4 text-[#00B8C8]" />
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
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#007BFF] py-2.5 text-sm font-bold text-white hover:bg-[#0066DB] transition-colors"
              >
                <Headphones className="h-4 w-4" />
                إرسال رسالة داخل المنصة
              </button>
            )}
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#32B34A] py-2.5 text-sm font-bold text-white hover:bg-[#289A3D] transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              مراسلة إسلام على واتساب
            </a>
          </div>
        </div>
      )}

      {onOpenAiTutor && (
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            onOpenAiTutor();
          }}
          className="group flex h-12 items-center gap-2.5 rounded-full bg-gradient-to-l from-[#0D3B8E] via-[#0F1E36] to-[#007BFF] pr-2.5 pl-4 text-white shadow-lg shadow-[#0D3B8E]/35 ring-2 ring-white/80 dark:ring-slate-900 hover:brightness-110 hover:-translate-y-0.5 active:scale-95 transition-all"
          aria-label="فتح المساعد الذكي"
          title="المساعد الذكي"
        >
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/15">
            <Bot className="h-4.5 w-4.5 text-white" />
            <Sparkles className="absolute -top-0.5 -right-0.5 h-3 w-3 text-yellow-300" />
          </span>
          <span className="text-sm font-extrabold whitespace-nowrap">المساعد الذكي</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex h-12 items-center gap-2.5 rounded-full bg-[#007BFF] px-5 text-white shadow-lg shadow-[#007BFF]/35 hover:bg-[#0066DB] active:scale-95 transition-all"
        aria-label="تواصل مع الدعم"
      >
        <span className="text-sm font-extrabold whitespace-nowrap">تواصل مع الدعم</span>
        <MessageSquare className="h-5 w-5 shrink-0" />
      </button>
    </div>
  );
};
