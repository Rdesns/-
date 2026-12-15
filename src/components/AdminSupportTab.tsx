import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Headphones,
  MessageCircle,
  Reply,
  Search,
  Send,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { DEPARTMENT_LABELS } from '../data/subjects';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  SupportCategory,
  SupportMessageRecord,
  SupportStatus,
} from '../types';

interface AdminSupportTabProps {
  firebaseUser: User;
  messages: SupportMessageRecord[];
  loadingMessages: boolean;
  messagesError: string;
  onRetryLoad?: () => void;
}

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

export const AdminSupportTab: React.FC<AdminSupportTabProps> = ({
  firebaseUser,
  messages,
  loadingMessages,
  messagesError,
  onRetryLoad,
}) => {
  const replyCardRef = useRef<HTMLDivElement | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | SupportStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [replyText, setReplyText] = useState('');
  const [targetStatus, setTargetStatus] = useState<'replied' | 'closed'>('replied');
  const [savingReply, setSavingReply] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [replySuccess, setReplySuccess] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const filteredMessages = messages.filter((m) => {
    if (statusFilter !== 'all' && m.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      return (
        (m.studentName || '').toLowerCase().includes(q) ||
        (m.studentEmail || '').toLowerCase().includes(q) ||
        (m.studentPhone || '').toLowerCase().includes(q) ||
        (m.studentCode || '').toLowerCase().includes(q) ||
        (m.subject || '').toLowerCase().includes(q) ||
        (m.message || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  useEffect(() => {
    if (filteredMessages.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredMessages.some((m) => m.id === selectedId)) {
      setSelectedId(filteredMessages[0].id);
    }
  }, [filteredMessages, selectedId]);

  const selectedMessage =
    filteredMessages.find((m) => m.id === selectedId) ||
    messages.find((m) => m.id === selectedId) ||
    null;

  useEffect(() => {
    if (!selectedMessage) {
      setReplyText('');
      setTargetStatus('replied');
      return;
    }
    setReplyText(selectedMessage.adminReply || '');
    setTargetStatus(selectedMessage.status === 'closed' ? 'closed' : 'replied');
    setReplyError('');
    setReplySuccess('');
    setConfirmDeleteId(null);
  }, [selectedMessage?.id]);

  const handleSelectMessage = (msgId: string) => {
    setSelectedId(msgId);
    setReplyError('');
    setReplySuccess('');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setTimeout(() => {
        replyCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMessage) return;

    setReplyError('');
    setReplySuccess('');

    const cleanReply = replyText.trim().slice(0, FIELD_LIMITS.SUPPORT_REPLY_MAX);
    if (cleanReply.length < 2) {
      setReplyError('يرجى كتابة نص الرد للطالب قبل الإرسال.');
      return;
    }

    const repliedByName = (
      firebaseUser.displayName ||
      firebaseUser.email ||
      'إدارة المنصة'
    ).slice(0, 100);

    setSavingReply(true);
    const path = `supportMessages/${selectedMessage.id}`;
    try {
      await updateDoc(doc(db, 'supportMessages', selectedMessage.id), {
        adminReply: cleanReply,
        repliedByName,
        repliedByUid: firebaseUser.uid.slice(0, 128),
        status: targetStatus,
        updatedAt: serverTimestamp(),
      });
      setReplySuccess(
        `تم إرسال الرد إلى الطالب «${selectedMessage.studentName}» بنجاح وسيظهر لديه فوراً.`
      );
    } catch (err) {
      logFirestoreError(err, OperationType.UPDATE, path);
      setReplyError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر إرسال الرد. تأكد من الصلاحيات.')
      );
    } finally {
      setSavingReply(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    setReplyError('');
    setReplySuccess('');
    setDeletingId(msgId);
    const path = `supportMessages/${msgId}`;
    try {
      await deleteDoc(doc(db, 'supportMessages', msgId));
      setConfirmDeleteId(null);
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setReplyError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الرسالة.'));
    } finally {
      setDeletingId(null);
    }
  };

  const openCount = messages.filter((m) => m.status === 'open').length;
  const repliedCount = messages.filter((m) => m.status === 'replied').length;
  const closedCount = messages.filter((m) => m.status === 'closed').length;

  const cleanPhone = (selectedMessage?.studentPhone || '').replace(/\D/g, '');
  const waHref = cleanPhone
    ? cleanPhone.startsWith('0')
      ? `https://wa.me/2${cleanPhone}`
      : `https://wa.me/${cleanPhone}`
    : null;

  return (
    <div className="space-y-6">
      {/* Support Summary Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Headphones className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400" />
              صندوق رسائل الدعم والرد على الطلاب
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              اعرف اسم وبيانات كل طالب أرسل رسالة، ورد عليه مباشرة من هنا ليظهر ردك في صفحة «تواصل مع الدعم» لديه.
            </p>
          </div>

          <div className="flex items-center gap-5 text-xs shrink-0">
            <div>
              <span className="text-slate-500 dark:text-slate-400">بانتظار الرد: </span>
              <strong className="font-mono-num text-amber-600 dark:text-amber-400">
                {openCount}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">تم الرد: </span>
              <strong className="font-mono-num text-emerald-600 dark:text-emerald-400">
                {repliedCount}
              </strong>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400">مغلقة: </span>
              <strong className="font-mono-num text-slate-700 dark:text-slate-300">
                {closedCount}
              </strong>
            </div>
          </div>
        </div>

        {/* Filters & Search */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث باسم الطالب، الإيميل، الهاتف، الكود، أو الرسالة..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white"
            />
          </div>

          <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 overflow-x-auto max-w-full">
            {(
              [
                { id: 'all', label: `الكل (${messages.length})` },
                { id: 'open', label: `بانتظار الرد (${openCount})` },
                { id: 'replied', label: `تم الرد (${repliedCount})` },
                { id: 'closed', label: `مغلقة (${closedCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {messagesError && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-red-700 dark:text-red-300">
            <span>{messagesError}</span>
            {onRetryLoad && (
              <button
                type="button"
                onClick={onRetryLoad}
                className="rounded-lg bg-red-700 px-3 py-1.5 text-white hover:bg-red-800"
              >
                إعادة المحاولة
              </button>
            )}
          </div>
        )}
      </div>

      {/* Master-Detail Inbox */}
      {loadingMessages ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-500">
          جاري تحميل رسائل الطلاب...
        </div>
      ) : filteredMessages.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-2">
          <Headphones className="mx-auto h-10 w-10 text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
            لا توجد رسائل دعم مطابقة حالياً
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            عندما يرسل أي طالب رسالة من صفحة «تواصل مع الدعم» ستظهر هنا فوراً مع اسمه وبياناته.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sender List (5 cols) */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <div className="border-b border-slate-100 dark:border-slate-800 px-4 py-3 flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                الرسائل الواردة ({filteredMessages.length})
              </h3>
              <span className="text-[11px] text-slate-400">اختر رسالة للرد</span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
              {filteredMessages.map((msg) => {
                const isSelected = selectedMessage?.id === msg.id;
                const isOpen = msg.status === 'open';
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => handleSelectMessage(msg.id)}
                    className={`w-full text-right p-4 transition-colors space-y-1.5 ${
                      isSelected
                        ? 'bg-[#0F2A5F]/8 dark:bg-blue-950/50 border-r-4 border-[#0F2A5F] dark:border-blue-400'
                        : isOpen
                        ? 'bg-amber-50/40 dark:bg-amber-950/15 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                        {msg.studentName}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                          msg.status === 'open'
                            ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                            : msg.status === 'replied'
                            ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {msg.status === 'open' ? (
                          <Clock className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {msg.status === 'open'
                          ? 'جديد · بانتظار الرد'
                          : msg.status === 'replied'
                          ? 'تم الرد'
                          : 'مغلقة'}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {DEPARTMENT_LABELS[msg.department]}
                      {msg.studentPhone ? ` · ${msg.studentPhone}` : ''} ·{' '}
                      {CATEGORY_LABELS[msg.category] || 'عام'}
                    </p>

                    <p className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                      {msg.subject}
                    </p>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span className="truncate">{msg.message}</span>
                      <span className="shrink-0">{formatArabicDate(msg.createdAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Reply Workspace (7 cols) */}
          <div
            ref={replyCardRef}
            className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5"
          >
            {selectedMessage && (
              <>
                {/* Sender Identity Details */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-[#0F2A5F] dark:text-blue-400">
                        بيانات الطالب المُرسِل
                      </p>
                      <h3 className="mt-0.5 text-lg font-extrabold text-slate-900 dark:text-white">
                        {selectedMessage.studentName}
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        الشعبة: <strong>{DEPARTMENT_LABELS[selectedMessage.department]}</strong> · البريد:{' '}
                        <span dir="ltr" className="font-mono-num">
                          {selectedMessage.studentEmail}
                        </span>
                        {selectedMessage.studentCode
                          ? ` · الكود: ${selectedMessage.studentCode}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <MessageCircle className="h-3.5 w-3.5" />
                          <span dir="ltr">{selectedMessage.studentPhone}</span>
                        </a>
                      )}
                      {confirmDeleteId === selectedMessage.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingId === selectedMessage.id}
                            onClick={() => void handleDeleteMessage(selectedMessage.id)}
                            className="rounded-lg bg-red-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {deletingId === selectedMessage.id ? 'جاري الحذف...' : 'تأكيد الحذف'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300"
                          >
                            إلغاء
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selectedMessage.id)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          title="حذف الرسالة"
                          aria-label="حذف الرسالة"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Student Message Content */}
                <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      التصنيف: <strong>{CATEGORY_LABELS[selectedMessage.category] || 'عام'}</strong>
                    </span>
                    <span>تاريخ الإرسال: {formatArabicDate(selectedMessage.createdAt)}</span>
                  </div>
                  <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                    {selectedMessage.subject}
                  </h4>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-4 text-sm leading-relaxed text-slate-800 dark:text-slate-200 whitespace-pre-wrap">
                    {selectedMessage.message}
                  </div>
                </div>

                {/* Clear Recipient Indicator & Reply Form */}
                <form onSubmit={handleSendReply} className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/35 px-4 py-2.5 text-xs font-bold text-[#0F2A5F] dark:text-blue-200">
                    <span className="inline-flex items-center gap-2">
                      <UserCheck className="h-4 w-4 shrink-0" />
                      أنت ترد الآن على الطالب: {selectedMessage.studentName} (
                      {DEPARTMENT_LABELS[selectedMessage.department]})
                    </span>
                    {selectedMessage.repliedByName && (
                      <span className="text-[11px] font-medium opacity-80">
                        آخر رد: {selectedMessage.repliedByName}
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                        <Reply className="h-3.5 w-3.5" />
                        نص الرد الذي سيظهر للطالب
                      </label>
                      <span className="font-mono-num text-[11px] text-slate-400">
                        {replyText.length} / {FIELD_LIMITS.SUPPORT_REPLY_MAX}
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      required
                      maxLength={FIELD_LIMITS.SUPPORT_REPLY_MAX}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder={`اكتب ردك للطالب ${selectedMessage.studentName} هنا...`}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm leading-relaxed text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                        حالة الرسالة بعد الإرسال
                      </label>
                      <select
                        value={targetStatus}
                        onChange={(e) => setTargetStatus(e.target.value as 'replied' | 'closed')}
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                      >
                        <option value="replied">تم الرد (يظهر للطالب مباشرة)</option>
                        <option value="closed">إغلاق الرسالة بعد الرد</option>
                      </select>
                    </div>

                    <button
                      type="submit"
                      disabled={savingReply}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors min-h-[42px]"
                    >
                      <Send className="h-4 w-4" />
                      {savingReply
                        ? 'جاري إرسال الرد...'
                        : selectedMessage.adminReply
                        ? 'تحديث الرد للطالب'
                        : 'إرسال الرد للطالب'}
                    </button>
                  </div>

                  {replyError && (
                    <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                      {replyError}
                    </p>
                  )}

                  {replySuccess && (
                    <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                      {replySuccess}
                    </p>
                  )}
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
