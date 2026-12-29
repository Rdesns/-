import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowDown,
  BookOpen,
  CheckCheck,
  CornerUpLeft,
  Eye,
  Lock,
  MessageCircle,
  Send,
  Shield,
  SmilePlus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { COURSES } from '../data/subjects';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { formatArabicTimeOnly, timestampToMs } from '../lib/formatters';
import {
  ChatChannel,
  ChatMessageRecord,
  ChatReactionEmoji,
  ChatReactionRecord,
  ChatReadStateRecord,
  StudentProfile,
} from '../types';
import { useConfirm } from './ConfirmDialog';

interface StudentChatPageProps {
  student: StudentProfile;
  isAdminUser: boolean;
  chatLocked?: boolean;
  chatLockedMessage?: string;
}

interface ChannelMeta {
  id: ChatChannel;
  label: string;
  shortLabel: string;
  description: string;
  group: 'batch' | 'subject';
}

const CHANNELS: ChannelMeta[] = [
  {
    id: 'general',
    label: 'جروب المعهد العام',
    shortLabel: 'الجروب العام',
    description: 'شات تفاعلي مفتوح لجميع طلاب المعهد العالي للعلوم الاداريه باوسيم',
    group: 'batch',
  },
  {
    id: 'mis',
    label: 'شعبة نظم معلومات الأعمال',
    shortLabel: 'نظم أعمال',
    description: 'مساعدة وتبادل ملخصات واستفسارات طلاب شعبة نظم معلومات الأعمال (BIS)',
    group: 'batch',
  },
  {
    id: 'admin',
    label: 'شعبة علوم إداريه',
    shortLabel: 'علوم إداريه',
    description: 'مساعدة ومذاكرة جماعية لطلاب شعبة العلوم الإداريه',
    group: 'batch',
  },
  ...COURSES.map((c) => ({
    id: c.id as ChatChannel,
    label: c.name,
    shortLabel: c.name,
    description: `اسأل زملاءك وساعدوا بعضكم في مادة ${c.name}`,
    group: 'subject' as const,
  })),
];

const SENDER_NAME_COLORS = [
  'text-emerald-700 dark:text-emerald-400',
  'text-sky-700 dark:text-sky-400',
  'text-amber-700 dark:text-amber-400',
  'text-purple-700 dark:text-purple-400',
  'text-rose-700 dark:text-rose-400',
  'text-teal-700 dark:text-teal-400',
  'text-indigo-700 dark:text-indigo-400',
];

function getSenderNameColor(uid: string): string {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) {
    hash = (hash * 31 + uid.charCodeAt(i)) >>> 0;
  }
  return SENDER_NAME_COLORS[hash % SENDER_NAME_COLORS.length];
}

function getDayKey(ts: unknown): string {
  const ms = timestampToMs(ts);
  const d = ms ? new Date(ms) : new Date();
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayDivider(ts: unknown): string {
  const ms = timestampToMs(ts);
  if (!ms) return 'اليوم';
  const msgDate = new Date(ms);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const msgDayStart = new Date(
    msgDate.getFullYear(),
    msgDate.getMonth(),
    msgDate.getDate()
  ).getTime();
  const diffDays = Math.round((todayStart - msgDayStart) / 86_400_000);
  if (diffDays === 0) return 'اليوم';
  if (diffDays === 1) return 'أمس';
  try {
    return new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(msgDate);
  } catch {
    return msgDate.toLocaleDateString('ar-EG');
  }
}

function formatArabicViews(count: number): string {
  if (count >= 2 && count <= 10) return `${count} مشاهدات`;
  return `${count} مشاهدة`;
}

const REACTION_EMOJIS: ChatReactionEmoji[] = ['👍', '❤️', '😂', '😮', '😢', '🙏', '👏'];

export const StudentChatPage: React.FC<StudentChatPageProps> = ({
  student,
  isAdminUser,
  chatLocked = false,
  chatLockedMessage = '',
}) => {
  const confirm = useConfirm();
  const isInputBlockedForStudent = chatLocked && !isAdminUser;
  const [activeChannel, setActiveChannel] = useState<ChatChannel>('general');
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [replyTarget, setReplyTarget] = useState<ChatMessageRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [readStatesByUid, setReadStatesByUid] = useState<Record<string, number>>({});
  const [reactionsByMsg, setReactionsByMsg] = useState<Record<string, ChatReactionRecord[]>>({});
  const [openPickerMsgId, setOpenPickerMsgId] = useState<string | null>(null);
  const [reactingMsgId, setReactingMsgId] = useState<string | null>(null);
  const [isTabVisible, setIsTabVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState === 'visible'
  );

  const feedRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const msgRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const localSyncedReadRef = useRef<Record<string, number>>({});

  const isFirstYear = (student.academicYear || 'first') === 'first';
  const visibleChannels = isAdminUser
    ? CHANNELS
    : CHANNELS.filter((ch) => {
        if (ch.id === 'general') return true;
        if (ch.id === 'mis' || ch.id === 'admin') {
          return ch.id === student.department;
        }
        return isFirstYear;
      });

  const currentChannel =
    visibleChannels.find((ch) => ch.id === activeChannel) || visibleChannels[0];

  useEffect(() => {
    setLoading(true);
    setLoadError('');
    setReplyTarget(null);
    setOpenPickerMsgId(null);
    setShowScrollBottom(false);

    const chatQuery = query(
      collection(db, 'chatMessages'),
      where('channel', '==', activeChannel),
      limit(100)
    );

    const unsub = onSnapshot(
      chatQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ChatMessageRecord);
        list.sort((a, b) => {
          const ta = timestampToMs(a.createdAt);
          const tb = timestampToMs(b.createdAt);
          if (ta !== tb) return ta - tb;
          return a.id.localeCompare(b.id);
        });
        setMessages(list);
        setLoading(false);
        setLoadError('');
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, `chatMessages/${activeChannel}`);
        setLoadError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تعذر تحميل رسائل الشات حالياً. حاول مرة أخرى.'
          )
        );
        setLoading(false);
      }
    );

    return unsub;
  }, [activeChannel]);

  useEffect(() => {
    const syncVisibility = () => {
      setIsTabVisible(document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', syncVisibility);
    window.addEventListener('focus', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
      window.removeEventListener('focus', syncVisibility);
    };
  }, []);

  useEffect(() => {
    setReadStatesByUid({});
    const readQuery = query(
      collection(db, 'chatReadStates'),
      where('channel', '==', activeChannel),
      limit(500)
    );

    const unsub = onSnapshot(
      readQuery,
      (snap) => {
        const nextMap: Record<string, number> = {};
        snap.docs.forEach((d) => {
          const rec = d.data() as ChatReadStateRecord;
          if (rec.viewerUid && typeof rec.lastReadMs === 'number') {
            nextMap[rec.viewerUid] = Math.max(nextMap[rec.viewerUid] || 0, rec.lastReadMs);
          }
        });
        setReadStatesByUid(nextMap);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, `chatReadStates/${activeChannel}`);
      }
    );

    return unsub;
  }, [activeChannel]);

  useEffect(() => {
    setReactionsByMsg({});
    const reactQuery = query(
      collection(db, 'chatReactions'),
      where('channel', '==', activeChannel),
      limit(500)
    );

    const unsub = onSnapshot(
      reactQuery,
      (snap) => {
        const grouped: Record<string, ChatReactionRecord[]> = {};
        snap.docs.forEach((d) => {
          const rec = d.data() as ChatReactionRecord;
          if (!rec.messageId || !rec.emoji || !rec.reactorUid) return;
          if (!grouped[rec.messageId]) grouped[rec.messageId] = [];
          grouped[rec.messageId].push(rec);
        });
        setReactionsByMsg(grouped);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, `chatReactions/${activeChannel}`);
      }
    );

    return unsub;
  }, [activeChannel]);

  useEffect(() => {
    if (!openPickerMsgId) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-reaction-picker]') || target?.closest('[data-reaction-trigger]')) {
        return;
      }
      setOpenPickerMsgId(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPickerMsgId(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [openPickerMsgId]);

  useEffect(() => {
    if (loading || !isTabVisible || messages.length === 0) return;

    let latestMsgMs = 0;
    for (const m of messages) {
      const ms = Math.trunc(timestampToMs(m.createdAt));
      if (ms > latestMsgMs) latestMsgMs = ms;
    }
    if (latestMsgMs <= 0) return;

    const stateId = `${activeChannel}_${student.uid}`;
    if (stateId.length > 128) return;

    const knownServerReadMs = readStatesByUid[student.uid] || 0;
    const knownLocalReadMs = localSyncedReadRef.current[activeChannel] || 0;
    const baseline = Math.max(knownServerReadMs, knownLocalReadMs);
    if (latestMsgMs <= baseline) return;

    const timer = window.setTimeout(() => {
      localSyncedReadRef.current[activeChannel] = Math.max(
        localSyncedReadRef.current[activeChannel] || 0,
        latestMsgMs
      );
      void setDoc(doc(db, 'chatReadStates', stateId), {
        id: stateId,
        channel: activeChannel,
        viewerUid: student.uid,
        lastReadMs: latestMsgMs,
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        if ((localSyncedReadRef.current[activeChannel] || 0) === latestMsgMs) {
          localSyncedReadRef.current[activeChannel] = knownServerReadMs;
        }
        logFirestoreError(err, OperationType.WRITE, `chatReadStates/${stateId}`);
      });
    }, 550);

    return () => window.clearTimeout(timer);
  }, [loading, isTabVisible, messages, activeChannel, student.uid, readStatesByUid]);

  useEffect(() => {
    if (!loading && messages.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [loading, messages.length, activeChannel]);

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollBottom(distanceFromBottom > 180);
  };

  const scrollToMessage = (targetId: string) => {
    const node = msgRefs.current[targetId];
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    window.setTimeout(() => {
      setHighlightedMsgId((prev) => (prev === targetId ? null : prev));
    }, 1600);
  };

  const selectReplyTarget = (msg: ChatMessageRecord) => {
    if (isInputBlockedForStudent) return;
    setOpenPickerMsgId(null);
    setReplyTarget(msg);
    inputRef.current?.focus();
  };

  const handleToggleReaction = async (msg: ChatMessageRecord, emoji: ChatReactionEmoji) => {
    if (isInputBlockedForStudent) return;
    setOpenPickerMsgId(null);
    setSendError('');

    const reactionId = `${msg.id}_${student.uid}`;
    if (reactionId.length > 128) return;
    const path = `chatReactions/${reactionId}`;
    const existing = reactionsByMsg[msg.id]?.find((r) => r.reactorUid === student.uid);

    const rawName = (student.fullName || 'طالب المنصة').trim();
    const safeName = (rawName.length >= 2 ? rawName : 'طالب المنصة').slice(
      0,
      FIELD_LIMITS.FULL_NAME_MAX
    );

    setReactingMsgId(msg.id);
    try {
      if (existing && existing.emoji === emoji) {
        await deleteDoc(doc(db, 'chatReactions', reactionId));
      } else {
        await setDoc(doc(db, 'chatReactions', reactionId), {
          id: reactionId,
          channel: msg.channel,
          messageId: msg.id,
          reactorUid: student.uid,
          reactorName: safeName,
          emoji,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, path);
      setSendError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ التفاعل على الرسالة.')
      );
    } finally {
      setReactingMsgId((prev) => (prev === msg.id ? null : prev));
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSendError('');
    if (isInputBlockedForStudent) {
      setSendError('المحادثة مقفولة حالياً من قبل الإدارة.');
      return;
    }

    const cleanText = text.trim().slice(0, FIELD_LIMITS.CHAT_TEXT_MAX);
    if (cleanText.length < FIELD_LIMITS.CHAT_TEXT_MIN) {
      setSendError('اكتب رسالتك أولاً قبل الإرسال.');
      return;
    }

    const rawName = (student.fullName || 'طالب المنصة').trim();
    const safeName = (rawName.length >= 2 ? rawName : 'طالب المنصة').slice(
      0,
      FIELD_LIMITS.FULL_NAME_MAX
    );

    const suffix = Math.random().toString(36).slice(2, 6);
    const msgId = `chat_${student.uid}_${Date.now()}_${suffix}`.slice(0, 128);
    const path = `chatMessages/${msgId}`;

    const safeReplyId = replyTarget ? replyTarget.id.slice(0, 128) : '';
    const safeReplyName = replyTarget
      ? (replyTarget.senderName || 'طالب').slice(0, FIELD_LIMITS.FULL_NAME_MAX)
      : '';
    const safeReplyPreview = replyTarget
      ? replyTarget.text.replace(/\s+/g, ' ').trim().slice(0, 140)
      : '';

    setSending(true);
    try {
      await setDoc(doc(db, 'chatMessages', msgId), {
        id: msgId,
        channel: activeChannel,
        senderUid: student.uid,
        senderName: safeName,
        senderDepartment: student.department,
        text: cleanText,
        replyToId: safeReplyId,
        replyToName: safeReplyName,
        replyToPreview: safeReplyPreview,
        createdAt: serverTimestamp(),
      });
      setText('');
      setReplyTarget(null);
      inputRef.current?.focus();
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, path);
      setSendError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر إرسال الرسالة. حاول مرة أخرى.')
      );
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    const ok = await confirm({
      title: 'حذف الرسالة',
      message: 'هل أنت متأكد أنك تريد حذف هذه الرسالة نهائياً من المحادثة؟',
      confirmText: 'نعم، احذف',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    setSendError('');
    setDeletingId(msgId);
    const path = `chatMessages/${msgId}`;
    try {
      await deleteDoc(doc(db, 'chatMessages', msgId));
      if (replyTarget?.id === msgId) {
        setReplyTarget(null);
      }
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setSendError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الرسالة.'));
    } finally {
      setDeletingId(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!sending && text.trim()) {
        void handleSend();
      }
    }
  };

  const uniqueParticipants = new Set(messages.map((m) => m.senderUid)).size;
  const readEntries = Object.entries(readStatesByUid);

  return (
    <div className="min-w-0 max-w-full">
      {/* Full-Viewport WhatsApp-style Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 sm:gap-4 items-stretch min-w-0">
        {/* Channels Sidebar */}
        <aside className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111b21] p-2.5 sm:p-4 shadow-sm flex flex-col gap-2.5 lg:gap-4 min-w-0 lg:h-[calc(100dvh-5.5rem)] lg:min-h-[580px] lg:overflow-y-auto">
          <div className="hidden lg:flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white">
                <MessageCircle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                  محادثة الطلاب
                </h1>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  تواصل ومساعدة مباشرة بين الدفعة
                </p>
              </div>
            </div>
          </div>

          {/* Mobile Single-Row Compact Channel Strip */}
          <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar">
            {visibleChannels.map((ch) => {
              const isActive = activeChannel === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChannel(ch.id)}
                  className={`rounded-xl px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'bg-[#00a884] text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-[#202c33] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {ch.shortLabel}
                </button>
              );
            })}
          </div>

          {/* Desktop Batch & Departments */}
          <div className="hidden lg:block space-y-1.5">
            <p className="px-1.5 text-[11px] font-bold text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              جروبات المعهد وشعبتك
            </p>
            <div className="flex flex-col gap-1.5">
              {visibleChannels.filter((c) => c.group === 'batch').map((ch) => {
                const isActive = activeChannel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setActiveChannel(ch.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-right text-xs font-bold transition-colors w-full ${
                      isActive
                        ? 'bg-[#00a884] text-white shadow-sm'
                        : 'bg-slate-50 dark:bg-[#202c33] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2a3942]'
                    }`}
                  >
                    <span>{ch.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Desktop Subject Rooms */}
          {visibleChannels.some((c) => c.group === 'subject') && (
            <div className="hidden lg:block space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-3">
              <p className="px-1.5 text-[11px] font-bold text-slate-400 dark:text-slate-500 flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5" />
                جروبات المواد
              </p>
              <div className="flex flex-col gap-1.5">
                {visibleChannels.filter((c) => c.group === 'subject').map((ch) => {
                  const isActive = activeChannel === ch.id;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => setActiveChannel(ch.id)}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-right text-xs font-bold transition-colors w-full ${
                        isActive
                          ? 'bg-[#00a884] text-white shadow-sm'
                          : 'bg-slate-50 dark:bg-[#202c33] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#2a3942]'
                      }`}
                    >
                      <span className="truncate">{ch.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </aside>

        {/* WhatsApp-Style Chat Window */}
        <section className="lg:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111b21] shadow-sm flex flex-col h-[calc(100dvh-12rem)] sm:h-[calc(100dvh-10.5rem)] lg:h-[calc(100dvh-5.5rem)] min-h-[500px] lg:min-h-[580px] overflow-hidden min-w-0 relative">
          {/* WhatsApp Top Bar */}
          <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-slate-800 px-4 sm:px-5 py-3 bg-[#f0f2f5] dark:bg-[#202c33]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00a884] text-white font-extrabold text-sm">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  {currentChannel.label}
                </h2>
                <p className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 truncate">
                  {currentChannel.description}
                </p>
              </div>
            </div>

            <div className="shrink-0 text-left">
              <p className="font-mono-num text-xs font-bold text-[#008069] dark:text-[#00a884]">
                {uniqueParticipants} طالب مشارك
              </p>
              <p className="font-mono-num text-[11px] text-slate-500 dark:text-slate-400">
                {messages.length} رسالة
              </p>
            </div>
          </div>

          {/* Messages Feed (WhatsApp Canvas) */}
          <div
            ref={feedRef}
            onScroll={handleFeedScroll}
            className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5 bg-[#efeae2] dark:bg-[#0b141a]"
          >
            {loading ? (
              <div className="h-full flex items-center justify-center">
                <p className="rounded-xl bg-white/90 dark:bg-[#202c33] px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 shadow-xs">
                  جاري تحميل المحادثة...
                </p>
              </div>
            ) : loadError ? (
              <div className="h-full flex items-center justify-center text-center px-4">
                <p className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/80 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
                  {loadError}
                </p>
              </div>
            ) : messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-white/90 dark:bg-[#202c33] text-[#00a884] shadow-xs">
                  <MessageCircle className="h-6 w-6" />
                </div>
                <p className="rounded-xl bg-white/90 dark:bg-[#202c33] px-4 py-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 shadow-xs">
                  ابدأ المحادثة في {currentChannel.shortLabel} — اكتب سؤالك وسيرد عليك زملاؤك فوراً
                </p>
              </div>
            ) : (
              messages.map((m, idx) => {
                const isMine = m.senderUid === student.uid;
                const canDelete = isMine || isAdminUser;
                const timeStr = formatArabicTimeOnly(m.createdAt) || 'الآن';
                const currentDayKey = getDayKey(m.createdAt);
                const prevDayKey =
                  idx > 0 ? getDayKey(messages[idx - 1].createdAt) : null;
                const showDayDivider = idx === 0 || currentDayKey !== prevDayKey;
                const isHighlighted = highlightedMsgId === m.id;
                const senderColor = getSenderNameColor(m.senderUid);
                const msgMs = Math.trunc(timestampToMs(m.createdAt));
                let viewCount = 0;
                if (msgMs > 0) {
                  for (const [viewerUid, lastReadMs] of readEntries) {
                    if (viewerUid !== m.senderUid && lastReadMs >= msgMs) {
                      viewCount += 1;
                    }
                  }
                }

                const msgReactions = reactionsByMsg[m.id] || [];
                const myReaction = msgReactions.find((r) => r.reactorUid === student.uid);
                const groupedReactions = REACTION_EMOJIS.map((emoji) => {
                  const list = msgReactions.filter((r) => r.emoji === emoji);
                  return {
                    emoji,
                    count: list.length,
                    names: list.map((r) => r.reactorName),
                    isMineSelected: list.some((r) => r.reactorUid === student.uid),
                  };
                }).filter((item) => item.count > 0);
                const isPickerOpen = openPickerMsgId === m.id;

                return (
                  <React.Fragment key={m.id}>
                    {showDayDivider && (
                      <div className="flex justify-center py-1.5">
                        <span className="rounded-lg bg-white/90 dark:bg-[#182229] px-3 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300 shadow-xs">
                          {formatDayDivider(m.createdAt)}
                        </span>
                      </div>
                    )}

                    <div
                      ref={(el) => {
                        msgRefs.current[m.id] = el;
                      }}
                      className={`flex ${isMine ? 'justify-start' : 'justify-end'}`}
                    >
                      <div
                        onDoubleClick={() => selectReplyTarget(m)}
                        title="اضغط مرتين للرد السريع"
                        className={`group relative max-w-[90%] sm:max-w-[78%] rounded-2xl px-4 py-2.5 shadow-xs transition-all anim-chat-msg ${
                          isMine
                            ? 'bg-[#d9fdd3] dark:bg-[#005c4b] text-slate-900 dark:text-slate-100 rounded-tr-xs'
                            : 'bg-white dark:bg-[#202c33] text-slate-900 dark:text-slate-100 rounded-tl-xs'
                        } ${
                          isHighlighted
                            ? 'ring-2 ring-[#00a884] ring-offset-2 ring-offset-[#efeae2] dark:ring-offset-[#0b141a]'
                            : ''
                        }`}
                      >
                        {/* Sender Name Only (No Department / Email / Extra Tags) */}
                        <div className="flex items-center justify-between gap-3 mb-0.5">
                          <span
                            className={`text-xs font-extrabold truncate ${
                              isMine
                                ? 'text-[#008069] dark:text-emerald-300'
                                : senderColor
                            }`}
                          >
                            {m.senderName}
                          </span>
                        </div>

                        {/* Quoted Reply Block (Clickable to jump to original message) */}
                        {m.replyToPreview && (
                          <button
                            type="button"
                            onClick={() => m.replyToId && scrollToMessage(m.replyToId)}
                            className={`mb-1.5 w-full text-right rounded-lg border-r-4 border-[#00a884] px-2.5 py-1.5 text-[11px] transition-colors ${
                              isMine
                                ? 'bg-black/5 dark:bg-black/20 hover:bg-black/10'
                                : 'bg-slate-100/90 dark:bg-[#182229] hover:bg-slate-200/70 dark:hover:bg-[#111b21]'
                            }`}
                          >
                            <p className="font-extrabold text-[#008069] dark:text-emerald-400 truncate">
                              {m.replyToName || 'طالب'}
                            </p>
                            <p className="truncate text-slate-600 dark:text-slate-300">
                              {m.replyToPreview}
                            </p>
                          </button>
                        )}

                        {/* Message Body */}
                        <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                          {m.text}
                        </p>

                        {/* Grouped Emoji Reactions Row */}
                        {groupedReactions.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {groupedReactions.map((item) => (
                              <button
                                key={item.emoji}
                                type="button"
                                disabled={isInputBlockedForStudent || reactingMsgId === m.id}
                                onClick={() => void handleToggleReaction(m, item.emoji)}
                                title={item.names.join('، ')}
                                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-bold transition-all active:scale-95 anim-reaction-chip ${
                                  item.isMineSelected
                                    ? 'border-[#00a884] bg-[#00a884]/15 text-[#008069] dark:text-emerald-300'
                                    : isMine
                                      ? 'border-emerald-700/15 bg-black/5 dark:bg-black/20 text-slate-700 dark:text-slate-200 hover:bg-black/10'
                                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#182229] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#111b21]'
                                } disabled:cursor-default`}
                              >
                                <span>{item.emoji}</span>
                                <span className="font-mono-num text-[11px]">{item.count}</span>
                              </button>
                            ))}
                          </div>
                        )}

                        {/* Floating Reaction Picker */}
                        {isPickerOpen && !isInputBlockedForStudent && (
                          <div
                            data-reaction-picker
                            className={`absolute bottom-10 ${
                              isMine ? 'right-2' : 'left-2'
                            } z-20 flex items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#233138] px-2 py-1.5 shadow-lg anim-reaction-bar`}
                          >
                            {REACTION_EMOJIS.map((emoji) => {
                              const selected = myReaction?.emoji === emoji;
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  disabled={reactingMsgId === m.id}
                                  onClick={() => void handleToggleReaction(m, emoji)}
                                  className={`flex h-8 w-8 items-center justify-center rounded-xl text-base transition-transform hover:scale-115 ${
                                    selected
                                      ? 'bg-[#00a884]/20 ring-1 ring-[#00a884]'
                                      : 'hover:bg-slate-100 dark:hover:bg-slate-700/60'
                                  }`}
                                  aria-label={`تفاعل ${emoji}`}
                                >
                                  {emoji}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {/* Bottom Bar: Reply/Reaction/Delete Actions + Views, Time & Checkmarks */}
                        <div className="mt-1 flex items-center justify-between gap-4 pt-0.5">
                          <div className="flex items-center gap-2.5 text-[11px]">
                            {!isInputBlockedForStudent && (
                              <button
                                type="button"
                                data-reaction-trigger
                                onClick={() =>
                                  setOpenPickerMsgId((prev) => (prev === m.id ? null : m.id))
                                }
                                className={`inline-flex items-center gap-1 font-bold hover:underline ${
                                  myReaction
                                    ? 'text-[#008069] dark:text-emerald-300'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                                title="تفاعل على الرسالة"
                              >
                                <SmilePlus className="h-3.5 w-3.5" />
                                تفاعل
                              </button>
                            )}
                            {!isInputBlockedForStudent && (
                              <button
                                type="button"
                                onClick={() => selectReplyTarget(m)}
                                className="inline-flex items-center gap-1 font-bold text-[#008069] dark:text-emerald-300 hover:underline"
                              >
                                <CornerUpLeft className="h-3 w-3" />
                                رد
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                disabled={deletingId === m.id}
                                onClick={() => void handleDeleteMessage(m.id)}
                                className="inline-flex items-center gap-1 font-semibold text-red-600 dark:text-red-300 hover:underline disabled:opacity-50"
                                title={
                                  isAdminUser && !isMine
                                    ? 'حذف بصلاحية الأدمن'
                                    : 'حذف رسالتي'
                                }
                              >
                                {isAdminUser && !isMine ? (
                                  <Shield className="h-3 w-3" />
                                ) : (
                                  <Trash2 className="h-3 w-3" />
                                )}
                                {deletingId === m.id ? 'جاري الحذف...' : 'حذف'}
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-2.5 shrink-0 font-mono-num text-[10px] text-slate-500 dark:text-slate-300/85">
                            <span
                              className="inline-flex items-center gap-1 font-bold text-slate-600 dark:text-slate-200"
                              title={`عدد المشاهدات: ${viewCount}`}
                            >
                              <Eye className="h-3 w-3 text-[#008069] dark:text-emerald-300" />
                              <span>{formatArabicViews(viewCount)}</span>
                            </span>
                            <span className="inline-flex items-center gap-1">
                              {timeStr}
                              {isMine && (
                                <CheckCheck
                                  className={`h-3.5 w-3.5 ${
                                    viewCount > 0
                                      ? 'text-[#53bdeb]'
                                      : 'text-slate-400 dark:text-slate-400'
                                  }`}
                                />
                              )}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </React.Fragment>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {/* Scroll to Latest Button */}
          {showScrollBottom && (
            <button
              type="button"
              onClick={() =>
                bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
              }
              className="absolute bottom-20 left-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-white dark:bg-[#202c33] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shadow-md hover:bg-slate-50"
              aria-label="النزول لآخر رسالة"
            >
              <ArrowDown className="h-4 w-4" />
            </button>
          )}

          {/* WhatsApp Reply Bar + Composer (or Read-Only Lock Banner) */}
          {isInputBlockedForStudent ? (
            <div className="border-t border-slate-200/80 dark:border-slate-800 bg-[#f0f2f5] dark:bg-[#202c33] px-4 py-3.5 flex items-center justify-center gap-2 text-center">
              <Lock className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0" />
              <p className="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200">
                {chatLockedMessage.trim()
                  ? chatLockedMessage
                  : 'المحادثة مقفولة مؤقتاً من قبل الإدارة — يمكنك قراءة الرسائل السابقة فقط حالياً.'}
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleSend}
              className="border-t border-slate-200/80 dark:border-slate-800 bg-[#f0f2f5] dark:bg-[#202c33] p-2.5 sm:p-3.5 space-y-2"
            >
              {chatLocked && isAdminUser && (
                <div className="flex items-center gap-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  <Lock className="h-3.5 w-3.5 shrink-0" />
                  <span>المحادثة مقفولة للطلاب حالياً — صلاحية الأدمن تتيح لك المتابعة أو فتحها من لوحة الإدارة.</span>
                </div>
              )}
              {replyTarget && (
                <div className="flex items-center justify-between gap-2 rounded-xl border-r-4 border-[#00a884] bg-white dark:bg-[#111b21] px-3 py-2 text-xs shadow-xs">
                  <div className="min-w-0">
                    <p className="font-extrabold text-[#008069] dark:text-emerald-400">
                      رد على {replyTarget.senderName}
                    </p>
                    <p className="truncate text-slate-600 dark:text-slate-300">
                      {replyTarget.text}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="إلغاء الرد"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {sendError && (
                <p className="rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 px-3 py-2 text-xs font-semibold text-red-700 dark:text-red-300">
                  {sendError}
                </p>
              )}

              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={text}
                  maxLength={FIELD_LIMITS.CHAT_TEXT_MAX}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder={`اكتب رسالة في ${currentChannel.shortLabel}...`}
                  className="flex-1 resize-none rounded-2xl border border-slate-200/80 dark:border-slate-700 bg-white dark:bg-[#2a3942] px-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#00a884] focus:outline-none min-h-[44px] max-h-32"
                />
                <button
                  type="submit"
                  disabled={sending || !text.trim()}
                  className="inline-flex h-11 w-11 sm:w-auto shrink-0 items-center justify-center gap-1.5 rounded-full sm:rounded-2xl bg-[#00a884] sm:px-4 text-xs sm:text-sm font-bold text-white hover:bg-[#008f72] disabled:opacity-50 active:scale-95 transition-all shadow-xs"
                  aria-label="إرسال الرسالة"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">
                    {sending ? 'جاري الإرسال...' : 'إرسال'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
