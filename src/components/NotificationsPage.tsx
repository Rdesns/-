import React, { useMemo, useState } from 'react';
import { deleteDoc, doc } from 'firebase/firestore';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  ClipboardCheck,
  FileText,
  Film,
  Megaphone,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { COURSE_MAP, COURSES, DEPARTMENT_LABELS } from '../data/subjects';
import {
  db,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { formatArabicDateTime, timestampToMs } from '../lib/formatters';
import { publishPlatformNotification } from '../lib/notifications';
import {
  NotificationTargetPage,
  NotificationType,
  PlatformNotificationRecord,
  StudentProfile,
  SubjectId,
  VideoDepartmentFilter,
} from '../types';

interface NotificationsPageProps {
  notifications: PlatformNotificationRecord[];
  unreadIds: Set<string>;
  student: StudentProfile;
  isAdminUser: boolean;
  firebaseUid: string;
  onMarkAllRead: () => void;
  onNavigateNotification: (notification: PlatformNotificationRecord) => void;
}

type NotificationFilter = 'all' | NotificationType;

const FILTER_OPTIONS: { id: NotificationFilter; label: string }[] = [
  { id: 'all', label: 'الكل' },
  { id: 'video', label: 'دروس وفيديوهات' },
  { id: 'material', label: 'ملخصات وملفات' },
  { id: 'exam', label: 'اختبارات' },
  { id: 'announcement', label: 'تنبيهات الإدارة' },
];

const TYPE_META: Record<
  NotificationType,
  {
    label: string;
    actionLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
  }
> = {
  video: {
    label: 'درس فيديو جديد',
    actionLabel: 'فتح فيديوهات الشرح',
    icon: Film,
    badgeClass: 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300',
  },
  material: {
    label: 'ملخص أو ملف جديد',
    actionLabel: 'فتح المادة الدراسية',
    icon: FileText,
    badgeClass: 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300',
  },
  exam: {
    label: 'تحديث اختبار',
    actionLabel: 'الدخول للاختبار',
    icon: ClipboardCheck,
    badgeClass: 'bg-violet-50 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300',
  },
  announcement: {
    label: 'تنبيه من الإدارة',
    actionLabel: 'العودة للرئيسية',
    icon: Megaphone,
    badgeClass: 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300',
  },
};

export const NotificationsPage: React.FC<NotificationsPageProps> = ({
  notifications,
  unreadIds,
  student,
  isAdminUser,
  firebaseUid,
  onMarkAllRead,
  onNavigateNotification,
}) => {
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

  // Optional admin manual notification composer
  const [showComposer, setShowComposer] = useState(false);
  const [customType, setCustomType] = useState<NotificationType>('announcement');
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [customSubject, setCustomSubject] = useState<'all' | SubjectId>('all');
  const [customDept, setCustomDept] = useState<VideoDepartmentFilter>('all');
  const [publishingCustom, setPublishingCustom] = useState(false);
  const [customSuccess, setCustomSuccess] = useState('');

  const visibleNotifications = useMemo(() => {
    const deptFiltered = isAdminUser
      ? notifications
      : notifications.filter((n) => n.department === 'all' || n.department === student.department);

    return deptFiltered
      .slice()
      .sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
  }, [notifications, isAdminUser, student.department]);

  const countsByType = useMemo(() => {
    const counts: Record<NotificationFilter, number> = {
      all: visibleNotifications.length,
      video: 0,
      material: 0,
      exam: 0,
      announcement: 0,
    };
    visibleNotifications.forEach((n) => {
      counts[n.type] += 1;
    });
    return counts;
  }, [visibleNotifications]);

  const filteredList = useMemo(() => {
    if (filter === 'all') return visibleNotifications;
    return visibleNotifications.filter((n) => n.type === filter);
  }, [visibleNotifications, filter]);

  const unreadCount = useMemo(
    () => visibleNotifications.filter((n) => unreadIds.has(n.id)).length,
    [visibleNotifications, unreadIds]
  );

  const handleDeleteNotification = async (notifId: string) => {
    setActionError('');
    setDeletingId(notifId);
    const path = `notifications/${notifId}`;
    try {
      await deleteDoc(doc(db, 'notifications', notifId));
      setConfirmDeleteId(null);
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setActionError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الإشعار.'));
    } finally {
      setDeletingId(null);
    }
  };

  const handlePublishCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionError('');
    setCustomSuccess('');
    const cleanTitle = customTitle.trim();
    const cleanBody = customBody.trim();
    if (cleanTitle.length < 2) {
      setActionError('يرجى كتابة عنوان واضح للإشعار (حرفين على الأقل).');
      return;
    }

    const targetPage: NotificationTargetPage =
      customSubject === 'all'
        ? customType === 'video'
          ? 'videos'
          : 'home'
        : customType === 'video'
        ? 'videos'
        : 'course';

    setPublishingCustom(true);
    try {
      await publishPlatformNotification({
        type: customType,
        title: cleanTitle,
        body: cleanBody,
        subjectId: customSubject,
        department: customDept,
        targetPage,
        createdByUid: firebaseUid,
        throwOnError: true,
      });
      setCustomTitle('');
      setCustomBody('');
      setCustomSuccess('تم إرسال الإشعار ونشره لجميع الطلاب المستهدفين بنجاح.');
      setShowComposer(false);
    } catch (err) {
      setActionError(getFriendlyFirestoreErrorMessage(err, 'تعذر نشر الإشعار الجديد.'));
    } finally {
      setPublishingCustom(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-7 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#0F2A5F] text-white shadow-sm">
              <Bell className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                مركز الإشعارات والتحديثات
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                تظهر هنا تلقائياً كل الدروس الجديدة، الملخصات، الملفات، تحديثات الاختبارات، وتنبيهات الإدارة فور إضافتها.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                <CheckCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                تحديد الكل كمقروء
              </button>
            )}
            {isAdminUser && (
              <button
                type="button"
                onClick={() => {
                  setShowComposer((v) => !v);
                  setCustomSuccess('');
                  setActionError('');
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#173B82] transition-colors"
              >
                {showComposer ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                {showComposer ? 'إغلاق النموذج' : 'نشر إشعار يدوي'}
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
          {FILTER_OPTIONS.map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#0F2A5F] text-white'
                    : 'border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono-num text-[11px] ${
                    active ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  ({countsByType[tab.id]})
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {actionError && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
          {actionError}
        </div>
      )}

      {customSuccess && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
          {customSuccess}
        </div>
      )}

      {/* Admin Manual Notification Composer */}
      {isAdminUser && showComposer && (
        <form
          onSubmit={handlePublishCustom}
          className="rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm space-y-4 anim-fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              إرسال إشعار جديد للطلاب
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              يظهر فوراً في صفحة الإشعارات
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                نوع الإشعار
              </label>
              <select
                value={customType}
                onChange={(e) => setCustomType(e.target.value as NotificationType)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F2A5F]"
              >
                <option value="announcement">تنبيه من الإدارة</option>
                <option value="video">درس فيديو جديد</option>
                <option value="material">ملخص أو ملف جديد</option>
                <option value="exam">تحديث اختبار</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                المادة المرتبطة
              </label>
              <select
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value as 'all' | SubjectId)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F2A5F]"
              >
                <option value="all">إشعار عام لكل المواد</option>
                {COURSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                الشعبة المستهدفة
              </label>
              <select
                value={customDept}
                onChange={(e) => setCustomDept(e.target.value as VideoDepartmentFilter)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F2A5F]"
              >
                <option value="all">جميع الطلاب (الشعبتين)</option>
                <option value="mis">{DEPARTMENT_LABELS.mis}</option>
                <option value="admin">{DEPARTMENT_LABELS.admin}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              عنوان الإشعار
            </label>
            <input
              type="text"
              required
              maxLength={150}
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="مثال: تمت إضافة مراجعة ليلة الامتحان في المحاسبة"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2A5F]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              تفاصيل الإشعار (اختياري)
            </label>
            <textarea
              rows={2}
              maxLength={500}
              value={customBody}
              onChange={(e) => setCustomBody(e.target.value)}
              placeholder="اكتب أي تفاصيل أو تعليمات إضافية للطلاب..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0F2A5F]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={publishingCustom}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
            >
              <Send className="h-4 w-4" />
              {publishingCustom ? 'جاري النشر...' : 'نشر الإشعار الآن'}
            </button>
          </div>
        </form>
      )}

      {/* Notifications List */}
      {filteredList.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400">
            <Bell className="h-6 w-6" />
          </div>
          <h2 className="text-base font-extrabold text-slate-800 dark:text-white">
            لا توجد إشعارات في هذا التصنيف حالياً
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            عندما يتم رفع أي درس فيديو أو ملخص جديد أو تحديث اختبار في المنصة سيظهر هنا مباشرة.
          </p>
        </section>
      ) : (
        <section className="space-y-3">
          {filteredList.map((notif) => {
            const meta = TYPE_META[notif.type] || TYPE_META.announcement;
            const IconComp = meta.icon;
            const isUnread = unreadIds.has(notif.id);
            const courseName =
              notif.subjectId === 'all'
                ? 'عام لكل المواد'
                : COURSE_MAP[notif.subjectId]?.name || 'المادة الدراسية';
            const deptLabel =
              notif.department === 'all'
                ? 'الشعبتين'
                : DEPARTMENT_LABELS[notif.department] || 'عام';

            const actionLabel =
              notif.targetPage === 'textbooks'
                ? 'فتح الكتب الدراسية'
                : notif.subjectId === 'all'
                ? notif.targetPage === 'videos'
                  ? 'فتح فيديوهات الشرح'
                  : 'الذهاب للرئيسية'
                : meta.actionLabel;

            return (
              <article
                key={notif.id}
                className={`rounded-2xl border bg-white dark:bg-slate-900 p-4 sm:p-5 transition-colors ${
                  isUnread
                    ? 'border-[#0F2A5F]/45 dark:border-blue-500/50 bg-blue-50/20 dark:bg-blue-950/15'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="flex items-start gap-3.5 min-w-0">
                    <div
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${meta.badgeClass}`}
                    >
                      <IconComp className="h-5 w-5" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-bold text-slate-700 dark:text-slate-200">
                          {meta.label}
                        </span>
                        <span>·</span>
                        <span>{courseName}</span>
                        <span>·</span>
                        <span>{deptLabel}</span>
                        <span>·</span>
                        <span className="font-mono-num">{formatArabicDateTime(notif.createdAt)}</span>
                        {isUnread && (
                          <>
                            <span>·</span>
                            <span className="font-bold text-[#0F2A5F] dark:text-blue-400">
                              جديد
                            </span>
                          </>
                        )}
                      </div>

                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                        {notif.title}
                      </h2>

                      {notif.body && (
                        <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300 break-words">
                          {notif.body}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 sm:self-center">
                    <button
                      type="button"
                      onClick={() => onNavigateNotification(notif)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-[#0F2A5F] dark:text-blue-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
                    >
                      <span>{actionLabel}</span>
                      <ArrowLeft className="h-3.5 w-3.5" />
                    </button>

                    {isAdminUser && (
                      <>
                        {confirmDeleteId === notif.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === notif.id}
                              onClick={() => void handleDeleteNotification(notif.id)}
                              className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {deletingId === notif.id ? 'جاري الحذف...' : 'تأكيد الحذف'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold text-slate-600 dark:text-slate-300"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(notif.id)}
                            className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:border-red-300 hover:text-red-600 dark:hover:border-red-900 dark:hover:text-red-400 transition-colors"
                            aria-label="حذف الإشعار"
                            title="حذف الإشعار"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
};
