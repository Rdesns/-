import React, { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  Lock,
  MessageSquare,
  Search,
  Trash2,
  Unlock,
} from 'lucide-react';
import { COURSES } from '../data/subjects';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { formatArabicDateTime, timestampToMs } from '../lib/formatters';
import {
  ChatChannel,
  ChatMessageRecord,
  ChatReactionEmoji,
  ChatReactionRecord,
  ChatReadStateRecord,
} from '../types';
import { useConfirm } from './ConfirmDialog';

interface AdminChatModerationTabProps {
  firebaseUid: string;
  chatLocked: boolean;
  chatLockedMessage: string;
}

const CHANNEL_LABELS: Record<ChatChannel, string> = {
  general: 'جروب الدفعة العام',
  mis: 'شعبة نظم معلومات',
  admin: 'شعبة علوم إداريه',
  law: COURSES.find((c) => c.id === 'law')?.name || 'القانون',
  economics: COURSES.find((c) => c.id === 'economics')?.name || 'الاقتصاد',
  accounting: COURSES.find((c) => c.id === 'accounting')?.name || 'المحاسبة',
  management: COURSES.find((c) => c.id === 'management')?.name || 'الإدارة',
  english1: COURSES.find((c) => c.id === 'english1')?.name || 'الإنجليزي',
};

const ALL_CHANNELS: ChatChannel[] = [
  'general',
  'mis',
  'admin',
  'law',
  'economics',
  'accounting',
  'management',
  'english1',
];

export const AdminChatModerationTab: React.FC<AdminChatModerationTabProps> = ({
  firebaseUid,
  chatLocked,
  chatLockedMessage,
}) => {
  const confirm = useConfirm();
  const [lockNoticeInput, setLockNoticeInput] = useState(chatLockedMessage);
  const [savingLock, setSavingLock] = useState(false);
  const [lockFeedback, setLockFeedback] = useState('');
  const [lockError, setLockError] = useState('');

  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [messagesError, setMessagesError] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | ChatChannel>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingBulk, setClearingBulk] = useState(false);
  const [bulkSuccess, setBulkSuccess] = useState('');
  const [readStatesByChannel, setReadStatesByChannel] = useState<
    Record<string, Record<string, number>>
  >({});
  const [reactionsByMsg, setReactionsByMsg] = useState<
    Record<string, ChatReactionRecord[]>
  >({});

  useEffect(() => {
    setLockNoticeInput(chatLockedMessage);
  }, [chatLockedMessage]);

  useEffect(() => {
    setLoadingMessages(true);
    setMessagesError('');
    const q = query(
      collection(db, 'chatMessages'),
      where('channel', 'in', ALL_CHANNELS),
      limit(200)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMessageRecord);
        list.sort((a, b) => {
          const ta = timestampToMs(a.createdAt);
          const tb = timestampToMs(b.createdAt);
          if (ta !== tb) return tb - ta;
          return b.id.localeCompare(a.id);
        });
        setMessages(list);
        setLoadingMessages(false);
        setMessagesError('');
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'chatMessages');
        setMessagesError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تعذر تحميل رسائل المحادثة من قاعدة البيانات.'
          )
        );
        setLoadingMessages(false);
      }
    );

    return unsub;
  }, []);

  useEffect(() => {
    const rq = query(
      collection(db, 'chatReadStates'),
      where('channel', 'in', ALL_CHANNELS),
      limit(500)
    );
    const unsub = onSnapshot(
      rq,
      (snap) => {
        const next: Record<string, Record<string, number>> = {};
        snap.docs.forEach((d) => {
          const rec = d.data() as ChatReadStateRecord;
          if (!rec.channel || !rec.viewerUid || typeof rec.lastReadMs !== 'number') return;
          if (!next[rec.channel]) next[rec.channel] = {};
          next[rec.channel][rec.viewerUid] = Math.max(
            next[rec.channel][rec.viewerUid] || 0,
            rec.lastReadMs
          );
        });
        setReadStatesByChannel(next);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'chatReadStates');
      }
    );
    return unsub;
  }, []);

  useEffect(() => {
    const reactQ = query(
      collection(db, 'chatReactions'),
      where('channel', 'in', ALL_CHANNELS),
      limit(500)
    );
    const unsub = onSnapshot(
      reactQ,
      (snap) => {
        const next: Record<string, ChatReactionRecord[]> = {};
        snap.docs.forEach((d) => {
          const rec = d.data() as ChatReactionRecord;
          if (!rec.messageId || !rec.emoji) return;
          if (!next[rec.messageId]) next[rec.messageId] = [];
          next[rec.messageId].push(rec);
        });
        setReactionsByMsg(next);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'chatReactions');
      }
    );
    return unsub;
  }, []);

  const handleSetChatLock = async (nextLocked: boolean) => {
    setLockError('');
    setLockFeedback('');
    setSavingLock(true);

    const cleanNote = lockNoticeInput
      .trim()
      .slice(0, FIELD_LIMITS.CHAT_LOCK_MESSAGE_MAX);

    try {
      await setDoc(doc(db, 'chatSettings', 'global'), {
        locked: nextLocked,
        lockedMessage: cleanNote,
        updatedByUid: firebaseUid,
        updatedAt: serverTimestamp(),
      });
      setLockFeedback(
        nextLocked
          ? 'تم قفل المحادثة بنجاح — لن يتمكن الطلاب من إرسال رسائل جديدة حتى تفتحها.'
          : 'تم فتح المحادثة بنجاح — يمكن للطلاب الآن إرسال الرسائل والتفاعل كالمعتاد.'
      );
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'chatSettings/global');
      setLockError(
        getFriendlyFirestoreErrorMessage(
          err,
          'تعذر تحديث حالة المحادثة. تأكد من صلاحية الأدمن.'
        )
      );
    } finally {
      setSavingLock(false);
    }
  };

  const handleDeleteSingleMessage = async (msgId: string) => {
    const ok = await confirm({
      title: 'حذف رسالة من المحادثة',
      message: 'هل أنت متأكد أنك تريد حذف هذه الرسالة نهائياً من محادثة الدفعة؟',
      confirmText: 'نعم، احذف',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    setMessagesError('');
    setBulkSuccess('');
    setDeletingId(msgId);
    try {
      await deleteDoc(doc(db, 'chatMessages', msgId));
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, `chatMessages/${msgId}`);
      setMessagesError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الرسالة المحددة.')
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkDeleteMessages = async () => {
    setMessagesError('');
    setBulkSuccess('');
    setClearingBulk(true);
    let totalDeleted = 0;

    try {
      // Loop in batches to clear all matching messages cleanly even if > 200
      while (true) {
        const targetQuery =
          channelFilter === 'all'
            ? query(
                collection(db, 'chatMessages'),
                where('channel', 'in', ALL_CHANNELS),
                limit(200)
              )
            : query(
                collection(db, 'chatMessages'),
                where('channel', '==', channelFilter),
                limit(200)
              );

        const snap = await getDocs(targetQuery);
        if (snap.empty) break;

        const batch = writeBatch(db);
        snap.docs.forEach((d) => {
          batch.delete(d.ref);
        });
        await batch.commit();
        totalDeleted += snap.size;

        if (snap.size < 200) break;
      }

      // Clean up read states for cleared room(s) so view watermarks stay consistent
      while (true) {
        const readTargetQuery =
          channelFilter === 'all'
            ? query(
                collection(db, 'chatReadStates'),
                where('channel', 'in', ALL_CHANNELS),
                limit(200)
              )
            : query(
                collection(db, 'chatReadStates'),
                where('channel', '==', channelFilter),
                limit(200)
              );

        const readSnap = await getDocs(readTargetQuery);
        if (readSnap.empty) break;

        const readBatch = writeBatch(db);
        readSnap.docs.forEach((d) => {
          readBatch.delete(d.ref);
        });
        await readBatch.commit();

        if (readSnap.size < 200) break;
      }

      // Clean up reactions for cleared room(s)
      while (true) {
        const reactTargetQuery =
          channelFilter === 'all'
            ? query(
                collection(db, 'chatReactions'),
                where('channel', 'in', ALL_CHANNELS),
                limit(200)
              )
            : query(
                collection(db, 'chatReactions'),
                where('channel', '==', channelFilter),
                limit(200)
              );

        const reactSnap = await getDocs(reactTargetQuery);
        if (reactSnap.empty) break;

        const reactBatch = writeBatch(db);
        reactSnap.docs.forEach((d) => {
          reactBatch.delete(d.ref);
        });
        await reactBatch.commit();

        if (reactSnap.size < 200) break;
      }

      setConfirmClearAll(false);
      setBulkSuccess(
        totalDeleted > 0
          ? `تم حذف ${totalDeleted} رسالة من ${
              channelFilter === 'all'
                ? 'جميع غرف المحادثة'
                : CHANNEL_LABELS[channelFilter]
            } بنجاح.`
          : 'لا توجد رسائل لحذفها حالياً.'
      );
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, 'chatMessages/bulk');
      setMessagesError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر مسح رسائل المحادثة.')
      );
    } finally {
      setClearingBulk(false);
    }
  };

  const filteredMessages = messages.filter((m) => {
    if (channelFilter !== 'all' && m.channel !== channelFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      return (
        (m.senderName || '').toLowerCase().includes(q) ||
        (m.text || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Section 1: Chat Lock / Unlock Control */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              {chatLocked ? (
                <Lock className="h-5 w-5 text-red-600 dark:text-red-400" />
              ) : (
                <Unlock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              )}
              التحكم في فتح وقفل محادثة الطلاب
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              يمكنك قفل الشات مؤقتاً (مثلاً أثناء الامتحانات أو الصيانة) مع بقاء الرسائل السابقة ظاهرة للقراءة، ثم إعادة فتحه في أي وقت.
            </p>
          </div>

          <div
            className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-extrabold ${
              chatLocked
                ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
            }`}
          >
            {chatLocked ? <Lock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            <span>{chatLocked ? 'المحادثة مقفولة الآن' : 'المحادثة مفتوحة الآن'}</span>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              رسالة التنبيه للطلاب عند قفل المحادثة (اختياري)
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.CHAT_LOCK_MESSAGE_MAX}
              value={lockNoticeInput}
              onChange={(e) => setLockNoticeInput(e.target.value)}
              placeholder="مثال: تم قفل المحادثة مؤقتاً وقت الامتحان — بالتوفيق للجميع"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={savingLock || chatLocked}
              onClick={() => void handleSetChatLock(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50 transition-colors"
            >
              <Lock className="h-4 w-4" />
              قفل المحادثة
            </button>

            <button
              type="button"
              disabled={savingLock || !chatLocked}
              onClick={() => void handleSetChatLock(false)}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
            >
              <Unlock className="h-4 w-4" />
              فتح المحادثة
            </button>
          </div>

          {lockError && (
            <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
              {lockError}
            </p>
          )}

          {lockFeedback && (
            <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              {lockFeedback}
            </p>
          )}
        </div>
      </div>

      {/* Section 2: Chat Messages Moderation & Deletion */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400" />
              إدارة وحذف رسائل المحادثة ({filteredMessages.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              احذف أي رسالة فردية أو امسح رسائل غرفة معينة أو جميع رسائل الشات بضغطة واحدة.
            </p>
          </div>

          {messages.length > 0 && !confirmClearAll && (
            <button
              type="button"
              disabled={clearingBulk}
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70 transition-colors"
            >
              <Trash2 className="h-4 w-4" />
              {channelFilter === 'all'
                ? 'حذف كل رسائل المحادثة'
                : `حذف كل رسائل ${CHANNEL_LABELS[channelFilter]}`}
            </button>
          )}
        </div>

        {confirmClearAll && (
          <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-bold text-red-800 dark:text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>
                هل أنت متأكد من حذف{' '}
                {channelFilter === 'all'
                  ? 'جميع رسائل المحادثة بالكامل'
                  : `جميع رسائل "${CHANNEL_LABELS[channelFilter]}"`}
                ؟ لا يمكن التراجع عن الحذف.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={clearingBulk}
                onClick={() => void handleBulkDeleteMessages()}
                className="rounded-lg bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {clearingBulk ? 'جاري المسح...' : 'نعم، تأكيد الحذف'}
              </button>
              <button
                type="button"
                disabled={clearingBulk}
                onClick={() => setConfirmClearAll(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                إلغاء
              </button>
            </div>
          </div>
        )}

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="بحث باسم الطالب أو نص الرسالة..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white"
            />
          </div>

          <select
            value={channelFilter}
            onChange={(e) => {
              setConfirmClearAll(false);
              setChannelFilter(e.target.value as 'all' | ChatChannel);
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-800 dark:text-white"
          >
            <option value="all">جميع الغرف ({messages.length})</option>
            {ALL_CHANNELS.map((ch) => (
              <option key={ch} value={ch}>
                {CHANNEL_LABELS[ch]}
              </option>
            ))}
          </select>
        </div>

        {messagesError && (
          <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
            {messagesError}
          </p>
        )}

        {bulkSuccess && (
          <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
            {bulkSuccess}
          </p>
        )}

        {loadingMessages ? (
          <p className="py-8 text-center text-sm text-slate-500">جاري تحميل رسائل المحادثة...</p>
        ) : filteredMessages.length === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            لا توجد رسائل مطابقة حالياً.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {filteredMessages.map((msg) => {
              const msgMs = Math.trunc(timestampToMs(msg.createdAt));
              const channelReaders = readStatesByChannel[msg.channel] || {};
              let viewCount = 0;
              if (msgMs > 0) {
                for (const [viewerUid, lastReadMs] of Object.entries(channelReaders)) {
                  if (viewerUid !== msg.senderUid && lastReadMs >= msgMs) {
                    viewCount += 1;
                  }
                }
              }

              const msgReactions = reactionsByMsg[msg.id] || [];
              const reactionCounts: Partial<Record<ChatReactionEmoji, number>> = {};
              msgReactions.forEach((r) => {
                reactionCounts[r.emoji] = (reactionCounts[r.emoji] || 0) + 1;
              });
              const reactionSummary = Object.entries(reactionCounts);

              return (
              <div
                key={msg.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-slate-50 dark:hover:bg-slate-800/40"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-extrabold text-slate-900 dark:text-white">
                      {msg.senderName}
                    </span>
                    <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-[#0F2A5F] dark:text-blue-400">
                      {CHANNEL_LABELS[msg.channel] || msg.channel}
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 font-mono-num text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                      <Eye className="h-3 w-3" />
                      {viewCount} مشاهدة
                    </span>
                    <span className="font-mono-num text-[11px] text-slate-400">
                      {formatArabicDateTime(msg.createdAt)}
                    </span>
                  </div>

                  {msg.replyToPreview && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      رداً على {msg.replyToName}: «{msg.replyToPreview}»
                    </p>
                  )}

                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">
                    {msg.text}
                  </p>

                  {reactionSummary.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {reactionSummary.map(([emoji, count]) => (
                        <span
                          key={emoji}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-mono-num text-[11px] font-bold text-slate-700 dark:text-slate-200"
                        >
                          <span>{emoji}</span>
                          <span>{count}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={deletingId === msg.id}
                  onClick={() => void handleDeleteSingleMessage(msg.id)}
                  className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 px-3 py-2 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {deletingId === msg.id ? 'جاري الحذف...' : 'حذف الرسالة'}
                </button>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
