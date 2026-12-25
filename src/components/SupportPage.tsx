import React, { useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Headphones,
  MessageSquarePlus,
  Reply,
  Send,
} from 'lucide-react';
import { DEPARTMENT_LABELS } from '../data/subjects';
import {
  auth,
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  StudentProfile,
  SupportCategory,
  SupportMessageRecord,
} from '../types';

interface SupportPageProps {
  student: StudentProfile;
  messages: SupportMessageRecord[];
  onMessageSent?: () => void;
}

const CATEGORY_OPTIONS: { id: SupportCategory; label: string }[] = [
  { id: 'general', label: 'استفسار عام' },
  { id: 'curriculum', label: 'شرح ومناهج' },
  { id: 'exams', label: 'الامتحانات والدرجات' },
  { id: 'technical', label: 'مشكلة تقنية' },
];

const CATEGORY_LABELS: Record<SupportCategory, string> = {
  general: 'استفسار عام',
  curriculum: 'شرح ومناهج',
  exams: 'الامتحانات والدرجات',
  technical: 'مشكلة تقنية',
};

function formatArabicDate(timestamp: unknown): string {
  const seconds = (timestamp as { seconds?: number } | undefined)?.seconds;
  if (!seconds) return 'الآن';
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(seconds * 1000));
  } catch {
    return '';
  }
}

export const SupportPage: React.FC<SupportPageProps> = ({
  student,
  messages,
  onMessageSent,
}) => {
  const messageInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [category, setCategory] = useState<SupportCategory>('general');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [filter, setFilter] = useState<'all' | 'open' | 'replied'>('all');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleanSubject = subject.trim().slice(0, FIELD_LIMITS.SUPPORT_SUBJECT_MAX);
    const cleanMessage = message.trim().slice(0, FIELD_LIMITS.SUPPORT_MESSAGE_MAX);

    if (cleanSubject.length < FIELD_LIMITS.SUPPORT_SUBJECT_MIN) {
      setError('يرجى كتابة عنوان واضح للرسالة (حرفان على الأقل).');
      return;
    }
    if (cleanMessage.length < FIELD_LIMITS.SUPPORT_MESSAGE_MIN) {
      setError('يرجى كتابة تفاصيل رسالتك بوضوح.');
      return;
    }

    const rawName = (student.fullName || 'طالب المنصة').trim();
    const safeName = (rawName.length >= 2 ? rawName : 'طالب المنصة').slice(
      0,
      FIELD_LIMITS.FULL_NAME_MAX
    );
    const rawEmail = (student.email || auth.currentUser?.email || '').trim();
    const safeEmail = (
      rawEmail.length >= 3 ? rawEmail : `${student.uid}@awsim.student`
    ).slice(0, FIELD_LIMITS.EMAIL_MAX);
    const safePhone = (student.phone || '').trim().slice(0, FIELD_LIMITS.PHONE_MAX);
    const safeCode = (student.studentCode || '').trim().slice(0, FIELD_LIMITS.STUDENT_CODE_MAX);

    const msgId = `sup_${student.uid}_${Date.now()}`;
    const path = `supportMessages/${msgId}`;

    setSending(true);
    try {
      await setDoc(doc(db, 'supportMessages', msgId), {
        id: msgId,
        studentUid: student.uid,
        studentName: safeName,
        studentEmail: safeEmail,
        studentPhone: safePhone,
        studentCode: safeCode,
        department: student.department,
        category,
        subject: cleanSubject,
        message: cleanMessage,
        status: 'open',
        adminReply: '',
        repliedByName: '',
        repliedByUid: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSubject('');
      setMessage('');
      setCategory('general');
      setSuccess('تم إرسال رسالتك إلى إدارة المنصة بنجاح! سيظهر الرد هنا فور مراجعتها.');
      onMessageSent?.();
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, path);
      setError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر إرسال الرسالة. يرجى المحاولة مرة أخرى.')
      );
    } finally {
      setSending(false);
    }
  };

  const handleFollowUp = (originalSubject: string) => {
    const prefix = 'متابعة: ';
    const nextSub = originalSubject.startsWith(prefix)
      ? originalSubject
      : `${prefix}${originalSubject}`;
    setSubject(nextSub.slice(0, FIELD_LIMITS.SUPPORT_SUBJECT_MAX));
    setSuccess('');
    setError('');
    setTimeout(() => {
      messageInputRef.current?.focus();
      messageInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 60);
  };

  const openCount = messages.filter((m) => m.status === 'open').length;
  const repliedCount = messages.filter(
    (m) => m.status === 'replied' || m.status === 'closed'
  ).length;

  const visibleMessages = messages.filter((m) => {
    if (filter === 'open') return m.status === 'open';
    if (filter === 'replied') return m.status === 'replied' || m.status === 'closed';
    return true;
  });

  return (
    <div className="space-y-6 min-w-0 max-w-full">
      {/* Header Banner */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F2A5F] dark:text-blue-400">
            <Headphones className="h-4 w-4 shrink-0" />
            <span>الدعم المباشر للطلاب · المعهد العالي للعلوم الاداريه باوسيم</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white text-balance">
            تواصل مع الدعم
          </h1>
          <p className="text-xs md:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            اكتب استفسارك عن المواد أو الامتحانات أو أي مشكلة تواجهك، وسيصل مباشرة لإدارة المنصة ويظهر الرد هنا في نفس الصفحة.
          </p>
        </div>

        <div className="flex items-center gap-6 shrink-0 border-t md:border-t-0 md:border-r border-slate-100 dark:border-slate-800 pt-3 md:pt-0 md:pr-6">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">إجمالي رسائلك</p>
            <p className="font-mono-num text-xl font-extrabold text-slate-900 dark:text-white">
              {messages.length}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">بانتظار الرد</p>
            <p className="font-mono-num text-xl font-extrabold text-amber-600 dark:text-amber-400">
              {openCount}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">تم الرد عليها</p>
            <p className="font-mono-num text-xl font-extrabold text-emerald-600 dark:text-emerald-400">
              {repliedCount}
            </p>
          </div>
        </div>
      </section>

      {/* Main Split: Compose Form + Student Conversation History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Compose Form */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4"
        >
          <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquarePlus className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400" />
              إرسال رسالة جديدة للدعم
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              المرسل: <strong className="text-slate-800 dark:text-slate-200">{student.fullName}</strong> ·{' '}
              {DEPARTMENT_LABELS[student.department]}
              {student.phone ? ` · ${student.phone}` : ''}
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              نوع الاستفسار
            </label>
            <div className="grid grid-cols-2 gap-2">
              {CATEGORY_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setCategory(opt.id)}
                  className={`rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors ${
                    category === opt.id
                      ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white dark:border-blue-500 dark:bg-blue-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              عنوان الرسالة
            </label>
            <input
              type="text"
              required
              minLength={FIELD_LIMITS.SUPPORT_SUBJECT_MIN}
              maxLength={FIELD_LIMITS.SUPPORT_SUBJECT_MAX}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="مثال: استفسار عن امتحان الفاينل في مبادئ الاقتصاد"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                اكتب رسالتك بالتفصيل
              </label>
              <span className="font-mono-num text-[11px] text-slate-400">
                {message.length} / {FIELD_LIMITS.SUPPORT_MESSAGE_MAX}
              </span>
            </div>
            <textarea
              ref={messageInputRef}
              rows={5}
              required
              minLength={FIELD_LIMITS.SUPPORT_MESSAGE_MIN}
              maxLength={FIELD_LIMITS.SUPPORT_MESSAGE_MAX}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="اكتب رسالتك أو المشكلة التي تواجهك هنا..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm leading-relaxed text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
              {error}
            </p>
          )}

          {success && (
            <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              {success}
            </p>
          )}

          <button
            type="submit"
            disabled={sending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors min-h-[44px]"
          >
            <Send className="h-4 w-4" />
            {sending ? 'جاري الإرسال...' : 'إرسال الرسالة للدعم'}
          </button>
        </form>

        {/* Messages & Admin Replies List */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                رسائلك وردود الإدارة ({visibleMessages.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                يتم تحديث الردود تلقائياً بمجرد رد الإدارة عليك
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
              {(
                [
                  { id: 'all', label: 'الكل' },
                  { id: 'open', label: 'بانتظار الرد' },
                  { id: 'replied', label: 'تم الرد' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                    filter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {visibleMessages.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <Headphones className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                {messages.length === 0
                  ? 'لم ترسل أي رسائل للدعم حتى الآن'
                  : 'لا توجد رسائل مطابقة لهذا التصنيف'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                استخدم النموذج لإرسال استفسارك وسيقوم فريق المنصة بالرد عليك هنا.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {visibleMessages.map((msg) => {
                const hasReply = Boolean(msg.adminReply && msg.adminReply.trim());
                return (
                  <article
                    key={msg.id}
                    className={`rounded-2xl border p-5 space-y-3 transition-colors ${
                      hasReply
                        ? 'border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/30 dark:bg-emerald-950/15'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/35'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {CATEGORY_LABELS[msg.category] || 'عام'} · {formatArabicDate(msg.createdAt)}
                        </p>
                        <h3 className="mt-0.5 text-sm md:text-base font-extrabold text-slate-900 dark:text-white">
                          {msg.subject}
                        </h3>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                          msg.status === 'open'
                            ? 'bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300'
                            : msg.status === 'replied'
                            ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {msg.status === 'open' ? (
                          <Clock className="h-3.5 w-3.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {msg.status === 'open'
                          ? 'بانتظار رد الإدارة'
                          : msg.status === 'replied'
                          ? 'تم الرد من الإدارة'
                          : 'تمت المعالجة والإغلاق'}
                      </span>
                    </div>

                    <p className="text-xs md:text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-wrap">
                      {msg.message}
                    </p>

                    {hasReply && (
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          <span className="inline-flex items-center gap-1.5">
                            <Reply className="h-3.5 w-3.5" />
                            رد الإدارة · {msg.repliedByName || 'فريق الدعم الفني'}
                          </span>
                          <span className="font-normal text-slate-400">
                            {formatArabicDate(msg.updatedAt)}
                          </span>
                        </div>
                        <p className="text-xs md:text-sm leading-relaxed text-slate-900 dark:text-slate-100 whitespace-pre-wrap">
                          {msg.adminReply}
                        </p>
                      </div>
                    )}

                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => handleFollowUp(msg.subject)}
                        className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0F2A5F] dark:text-blue-400 hover:underline"
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        متابعة برسالة جديدة
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
