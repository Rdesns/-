import React, { useState } from 'react';
import { Check, Copy, MessageCircle, Share2, X } from 'lucide-react';

interface SharePlatformModalProps {
  onClose: () => void;
}

export const SharePlatformModal: React.FC<SharePlatformModalProps> = ({ onClose }) => {
  const defaultUrl =
    typeof window !== 'undefined' ? window.location.origin : '';
  const [shareUrl, setShareUrl] = useState(defaultUrl);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMsg, setCopiedMsg] = useState(false);

  const isDevPreviewUrl = shareUrl.includes('ais-dev-');

  const inviteText = `أهلاً بكم يا طلاب المعهد العالي للعلوم الاداريه باوسيم — الفرق الأربع (شعبة نظم معلومات الأعمال وشعبة علوم إداريه) 🎓

تم تحديث منصة "المعهد العالي للعلوم الاداريه باوسيم" لتضم الأربع فرق والترمين:
✅ مواد كل فرقة دراسية (الأولى · الثانية · الثالثة · الرابعة) للترمين الأول والثاني
✅ صفحة الكتب الدراسية PDF لكل فرقة وتيرم
✅ شرح وملخصات وفيديوهات وبنك أسئلة ضخم (1,000 سؤال)

سجّل دخولك واختَر فرقتك وتخصصك من هنا:
${shareUrl}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      // clipboard fallback ignored
    }
  };

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(inviteText);
      setCopiedMsg(true);
      setTimeout(() => setCopiedMsg(false), 2200);
    } catch {
      // clipboard fallback ignored
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      try {
        await navigator.share({
          title: 'المعهد العالي للعلوم الاداريه باوسيم — المنصة التعليمية',
          text: inviteText,
          url: shareUrl,
        });
      } catch {
        // user cancelled share sheet
      }
    }
  };

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(inviteText)}`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 anim-backdrop"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-5 anim-modal-pop">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0F2A5F] text-white">
              <Share2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                مشاركة المنصة مع الدفعة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                انسخ الرابط أو أرسل رسالة الدعوة مباشرة إلى جروب واتساب الدفعة
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {isDevPreviewUrl ? (
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
            تنبيه مهم: الرابط الحالي هو رابط معاينة مؤقت. أرسل للدفعة <strong>الرابط العام المنشور (الدائم)</strong> فقط — وعندها ستصلهم أي تحديثات جديدة للمنصة تلقائياً بدون إرسال رابط جديد كل مرة.
          </div>
        ) : (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-3.5 text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">
            هذا رابط دائم للمنصة: أي فيديوهات أو ملخصات أو إشعارات أو تحديثات تضيفها تصل للطلاب تلقائياً على نفس الرابط بدون الحاجة لإرساله مرة أخرى.
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
            رابط المنصة
          </label>
          <div className="flex items-center gap-2">
            <input
              type="url"
              value={shareUrl}
              onChange={(e) => setShareUrl(e.target.value)}
              dir="ltr"
              className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs font-mono-num text-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 whitespace-nowrap shrink-0 min-h-[42px]"
            >
              {copiedLink ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              {copiedLink ? 'تم النسخ' : 'نسخ الرابط'}
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              رسالة الدعوة الجاهزة لجروب الدفعة
            </label>
            <button
              type="button"
              onClick={() => void handleCopyMessage()}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#0F2A5F] dark:text-blue-400 hover:underline"
            >
              {copiedMsg ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedMsg ? 'تم نسخ الرسالة' : 'نسخ الرسالة'}
            </button>
          </div>
          <textarea
            readOnly
            rows={7}
            value={inviteText}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-200"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <a
            href={whatsappShareUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-xs font-bold text-white hover:bg-emerald-700 transition-colors min-h-[44px]"
          >
            <MessageCircle className="h-4 w-4" />
            مشاركة على واتساب الدفعة
          </a>

          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-3 text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
            >
              <Share2 className="h-4 w-4" />
              مشاركة سريعة
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
