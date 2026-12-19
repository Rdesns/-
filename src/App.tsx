import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  Award,
  Bell,
  BookOpen,
  ChevronLeft,
  Clock,
  Film,
  GraduationCap,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Play,
  RotateCcw,
  Share2,
  Shield,
  Sun,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthGate } from './components/AuthGate';
import { CourseWorkspace } from './components/CourseWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationsPage } from './components/NotificationsPage';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuizStartMode } from './components/QuizRunner';
import { SharePlatformModal } from './components/SharePlatformModal';
import { StudentChatPage } from './components/StudentChatPage';
import { StudentGradesPage } from './components/StudentGradesPage';
import { StudyWheelSection } from './components/StudyWheelSection';
import { SubjectPickerModal } from './components/SubjectPickerModal';
import { SupportPage } from './components/SupportPage';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { VideosPage } from './components/VideosPage';
import { WhatsAppSupportButton } from './components/WhatsAppSupportButton';
import { COURSE_MAP, COURSES, DEPARTMENT_LABELS, DIFFICULTY_LABELS } from './data/subjects';
import { resolveCourseWithConfigs } from './lib/examConfig';
import {
  buildDefaultUpdatedQuizBank,
  getSubjectTotalPoolCount,
  getTotalPlatformBankCount,
} from './lib/questionBankRotator';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from './lib/firebase';
import { timestampToMs } from './lib/formatters';
import {
  clearQuizDraft,
  formatDraftTime,
  getAllUserQuizDrafts,
} from './lib/quizDrafts';
import {
  ChatChannel,
  ChatMessageRecord,
  ChatSettingsRecord,
  ExamConfigRecord,
  PlatformNotificationRecord,
  QuizDifficulty,
  QuizResultRecord,
  StudentProfile,
  StudyMaterial,
  SubjectId,
  SupportMessageRecord,
  VideoLecture,
} from './types';

const ALL_CHAT_CHANNELS: ChatChannel[] = [
  'general',
  'mis',
  'admin',
  'law',
  'economics',
  'accounting',
  'management',
  'english1',
];

function readStoredIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === 'string'));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function writeStoredIdSet(key: string, ids: Set<string>, cap = 250): void {
  try {
    const arr = Array.from(ids);
    const trimmed = arr.length > cap ? arr.slice(arr.length - cap) : arr;
    localStorage.setItem(key, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
}

type PageView =
  | 'home'
  | 'course'
  | 'videos'
  | 'grades'
  | 'chat'
  | 'notifications'
  | 'support'
  | 'admin';

function getOrCreateTabSessionId(): string {
  const storageKey = 'awsim_tab_session_id';
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing && FIELD_LIMITS.ID_PATTERN.test(existing)) {
      return existing;
    }
    const created = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return `tab_${Date.now().toString(36)}`;
  }
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'جهاز متصفح';
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'آيفون (iPhone)';
  if (/iPad/i.test(ua)) return 'آيباد (iPad)';
  if (/Android/i.test(ua)) {
    return /Mobile/i.test(ua) ? 'هاتف أندرويد' : 'جهاز لوحي أندرويد';
  }
  if (/Windows/i.test(ua)) return 'كمبيوتر (Windows)';
  if (/Macintosh|Mac OS/i.test(ua)) return 'كمبيوتر (Mac)';
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'هاتف محمول';
  }
  return 'كمبيوتر';
}

function getCurrentPageLabel(page: PageView, subjectId: SubjectId): string {
  switch (page) {
    case 'home':
      return 'الرئيسية والمواد';
    case 'course':
      return COURSE_MAP[subjectId]?.name || 'صفحة المادة';
    case 'videos':
      return 'فيديوهات الشرح';
    case 'grades':
      return 'درجاتي وحسابي';
    case 'chat':
      return 'محادثة الطلاب';
    case 'notifications':
      return 'الإشعارات';
    case 'support':
      return 'تواصل مع الدعم';
    case 'admin':
      return 'لوحة الإدارة';
  }
}

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [, setAuthRefreshTick] = useState(0);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState('');

  const [page, setPage] = useState<PageView>('home');
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>('law');
  const [pendingQuizLaunch, setPendingQuizLaunch] = useState<{
    subjectId: SubjectId;
    difficulty: QuizDifficulty;
    mode: QuizStartMode;
  } | null>(null);
  const [draftRefreshTick, setDraftRefreshTick] = useState(0);
  const [latestQuizDraft, setLatestQuizDraft] = useState<ReturnType<typeof getAllUserQuizDrafts>[number] | null>(null);

  const [studentResults, setStudentResults] = useState<QuizResultRecord[]>([]);
  const [supportMessages, setSupportMessages] = useState<SupportMessageRecord[]>([]);
  const [videos, setVideos] = useState<VideoLecture[]>([]);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [examConfigs, setExamConfigs] = useState<Record<string, ExamConfigRecord>>({});
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [activeVideo, setActiveVideo] = useState<VideoLecture | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showSubjectPicker, setShowSubjectPicker] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<
    | 'students'
    | 'grades'
    | 'videos'
    | 'materials'
    | 'exams'
    | 'support'
    | 'chat'
    | 'admins'
    | 'announcement'
  >('students');
  const [adminMaterialSubject, setAdminMaterialSubject] = useState<SubjectId>('law');
  const [announcement, setAnnouncement] = useState<{ message: string; active: boolean } | null>(null);
  const [chatSettings, setChatSettings] = useState<ChatSettingsRecord | null>(null);
  const [notifications, setNotifications] = useState<PlatformNotificationRecord[]>([]);
  const [seenNotifIds, setSeenNotifIds] = useState<Set<string>>(() => new Set());
  const [visitUnreadNotifIds, setVisitUnreadNotifIds] = useState<Set<string>>(() => new Set());
  const [chatMessagesMeta, setChatMessagesMeta] = useState<
    { id: string; senderUid: string; createdAtMs: number }[]
  >([]);
  const [seenChatIds, setSeenChatIds] = useState<Set<string>>(() => new Set());
  const [isAdminUser, setIsAdminUser] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setAnnouncement(null);
      setChatSettings(null);
      return;
    }
    const unsubAnnouncement = onSnapshot(
      doc(db, 'settings', 'announcement'),
      (snap) => {
        if (snap.exists()) {
          setAnnouncement(snap.data() as { message: string; active: boolean });
        } else {
          setAnnouncement(null);
        }
      },
      (err) => {
        logFirestoreError(err, OperationType.GET, 'settings/announcement');
      }
    );
    const unsubChatSettings = onSnapshot(
      doc(db, 'chatSettings', 'global'),
      (snap) => {
        if (snap.exists()) {
          setChatSettings(snap.data() as ChatSettingsRecord);
        } else {
          setChatSettings(null);
        }
      },
      (err) => {
        logFirestoreError(err, OperationType.GET, 'chatSettings/global');
      }
    );
    return () => {
      unsubAnnouncement();
      unsubChatSettings();
    };
  }, [authReady, firebaseUser]);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setIsAdminUser(false);
      return;
    }

    const lowerEmail = (firebaseUser.email || '').trim().toLowerCase();
    if (firebaseUser.emailVerified && lowerEmail === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      setIsAdminUser(true);
      return;
    }

    let isUidAdmin = false;
    let isEmailAdmin = false;
    const syncState = () => setIsAdminUser(isUidAdmin || isEmailAdmin);

    const unsubUid = onSnapshot(
      doc(db, 'admins', firebaseUser.uid),
      (snap) => {
        isUidAdmin = snap.exists();
        syncState();
      },
      () => {
        isUidAdmin = false;
        syncState();
      }
    );

    let unsubEmail: (() => void) | undefined;
    if (firebaseUser.emailVerified && lowerEmail && !lowerEmail.includes('/')) {
      unsubEmail = onSnapshot(
        doc(db, 'adminEmails', lowerEmail),
        (snap) => {
          isEmailAdmin = snap.exists();
          syncState();
        },
        () => {
          isEmailAdmin = false;
          syncState();
        }
      );
    }

    return () => {
      unsubUid();
      if (unsubEmail) unsubEmail();
    };
  }, [authReady, firebaseUser]);

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('awsim_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('awsim_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [darkMode]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setStudentProfile(null);
        setStudentResults([]);
        setSupportMessages([]);
        setVideos([]);
        setMaterials([]);
        setExamConfigs({});
        setNotifications([]);
        setSeenNotifIds(new Set());
        setVisitUnreadNotifIds(new Set());
        setChatMessagesMeta([]);
        setSeenChatIds(new Set());
        setProfileLoadError('');
        setPage('home');
      }
    });
    return unsub;
  }, []);

  const loadStudentData = useCallback(async (uid: string) => {
    setLoadingProfile(true);
    setProfileLoadError('');
    const profilePath = `students/${uid}`;
    try {
      const snap = await getDoc(doc(db, 'students', uid));
      if (snap.exists()) {
        setStudentProfile(snap.data() as StudentProfile);
      } else {
        setStudentProfile(null);
      }
    } catch (err) {
      logFirestoreError(err, OperationType.GET, profilePath);
      setProfileLoadError(
        getFriendlyFirestoreErrorMessage(
          err,
          'تعذر تحميل بيانات الطالب من الخادم. يرجى المحاولة مرة أخرى.'
        )
      );
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setLoadingProfile(false);
      return;
    }

    const uid = firebaseUser.uid;
    const profilePath = `students/${uid}`;
    setLoadingProfile(true);
    setProfileLoadError('');

    const unsubProfile = onSnapshot(
      doc(db, 'students', uid),
      (snap) => {
        if (snap.exists()) {
          setStudentProfile(snap.data() as StudentProfile);
        } else {
          setStudentProfile(null);
        }
        setProfileLoadError('');
        setLoadingProfile(false);
      },
      (err) => {
        logFirestoreError(err, OperationType.GET, profilePath);
        setProfileLoadError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تعذر تحميل بيانات الطالب من الخادم. يرجى المحاولة مرة أخرى.'
          )
        );
        setLoadingProfile(false);
      }
    );

    return unsubProfile;
  }, [authReady, firebaseUser]);

  const hasStudentProfile = Boolean(studentProfile);
  const currentUid = firebaseUser?.uid ?? null;

  useEffect(() => {
    if (!authReady || !currentUid || !hasStudentProfile) {
      return;
    }

    const resultsQuery = query(
      collection(db, 'quizResults'),
      where('studentUid', '==', currentUid),
      limit(100)
    );
    const unsubResults = onSnapshot(
      resultsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as QuizResultRecord);
        list.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
        setStudentResults(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'quizResults');
      }
    );

    setLoadingVideos(true);
    const videosQuery = query(
      collection(db, 'videos'),
      where('department', 'in', ['all', 'mis', 'admin']),
      limit(100)
    );
    const unsubVideos = onSnapshot(
      videosQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as VideoLecture);
        list.sort((a, b) => a.lectureOrder - b.lectureOrder);
        setVideos(list);
        setLoadingVideos(false);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'videos');
        setLoadingVideos(false);
      }
    );

    const materialsQuery = query(
      collection(db, 'studyMaterials'),
      where('department', 'in', ['all', 'mis', 'admin']),
      limit(200)
    );
    const unsubMaterials = onSnapshot(
      materialsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as StudyMaterial);
        list.sort((a, b) => a.itemOrder - b.itemOrder);
        setMaterials(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'studyMaterials');
      }
    );

    const examConfigsQuery = query(
      collection(db, 'examConfigs'),
      where('subjectId', 'in', ['law', 'economics', 'accounting', 'management', 'english1']),
      limit(50)
    );
    const unsubExamConfigs = onSnapshot(
      examConfigsQuery,
      (snap) => {
        const map: Record<string, ExamConfigRecord> = {};
        snap.docs.forEach((d) => {
          map[d.id] = d.data() as ExamConfigRecord;
        });
        setExamConfigs(map);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'examConfigs');
      }
    );

    const supportQuery = query(
      collection(db, 'supportMessages'),
      where('studentUid', '==', currentUid),
      limit(50)
    );
    const unsubSupport = onSnapshot(
      supportQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as SupportMessageRecord);
        list.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
        setSupportMessages(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'supportMessages');
      }
    );

    const notificationsQuery = query(
      collection(db, 'notifications'),
      where('department', 'in', ['all', 'mis', 'admin']),
      limit(60)
    );
    const unsubNotifications = onSnapshot(
      notificationsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as PlatformNotificationRecord);
        list.sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setNotifications(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'notifications');
      }
    );

    const chatMessagesQuery = query(
      collection(db, 'chatMessages'),
      where('channel', 'in', ALL_CHAT_CHANNELS),
      limit(250)
    );
    const unsubChatBadge = onSnapshot(
      chatMessagesQuery,
      (snap) => {
        const list = snap.docs.map((d) => {
          const data = d.data() as ChatMessageRecord;
          return {
            id: data.id || d.id,
            senderUid: data.senderUid || '',
            createdAtMs: timestampToMs(data.createdAt),
          };
        });
        setChatMessagesMeta(list);

        const initKey = `awsim_chat_seen_init_${currentUid}`;
        const idsKey = `awsim_seen_chat_ids_${currentUid}`;
        try {
          if (!localStorage.getItem(initKey)) {
            const cutoff = Date.now() - 30 * 60_000;
            const initialSeen = new Set<string>();
            list.forEach((m) => {
              if (m.senderUid === currentUid || (m.createdAtMs > 0 && m.createdAtMs < cutoff)) {
                initialSeen.add(m.id);
              }
            });
            writeStoredIdSet(idsKey, initialSeen, 400);
            localStorage.setItem(initKey, '1');
            setSeenChatIds(initialSeen);
          }
        } catch {
          // ignore storage errors
        }
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'chatMessages/badge');
      }
    );

    return () => {
      unsubResults();
      unsubVideos();
      unsubMaterials();
      unsubExamConfigs();
      unsubSupport();
      unsubNotifications();
      unsubChatBadge();
    };
  }, [authReady, currentUid, hasStudentProfile]);

  useEffect(() => {
    if (!currentUid) {
      setSeenNotifIds(new Set());
      setSeenChatIds(new Set());
      return;
    }
    setSeenNotifIds(readStoredIdSet(`awsim_seen_notif_ids_${currentUid}`));
    setSeenChatIds(readStoredIdSet(`awsim_seen_chat_ids_${currentUid}`));
  }, [currentUid]);

  const markAllNotificationsRead = useCallback(() => {
    if (!currentUid) return;
    setSeenNotifIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      notifications.forEach((n) => {
        if (!next.has(n.id)) {
          next.add(n.id);
          changed = true;
        }
      });
      if (changed) {
        writeStoredIdSet(`awsim_seen_notif_ids_${currentUid}`, next, 200);
      }
      return changed ? next : prev;
    });
    setVisitUnreadNotifIds(new Set());
  }, [currentUid, notifications]);

  const markAllChatsRead = useCallback(() => {
    if (!currentUid || chatMessagesMeta.length === 0) return;
    setSeenChatIds((prev) => {
      const next = new Set(prev);
      let changed = false;
      chatMessagesMeta.forEach((m) => {
        if (!next.has(m.id)) {
          next.add(m.id);
          changed = true;
        }
      });
      if (changed) {
        writeStoredIdSet(`awsim_seen_chat_ids_${currentUid}`, next, 400);
        try {
          localStorage.setItem(`awsim_chat_seen_init_${currentUid}`, '1');
        } catch {
          // ignore
        }
      }
      return changed ? next : prev;
    });
  }, [currentUid, chatMessagesMeta]);

  useEffect(() => {
    if (page === 'chat' && currentUid && chatMessagesMeta.length > 0) {
      markAllChatsRead();
    }
  }, [page, currentUid, chatMessagesMeta, markAllChatsRead]);

  useEffect(() => {
    if (page === 'notifications' && currentUid && notifications.length > 0) {
      const unseenNow = notifications.filter((n) => !seenNotifIds.has(n.id)).map((n) => n.id);
      if (unseenNow.length > 0) {
        setVisitUnreadNotifIds((prev) => {
          const next = new Set(prev);
          unseenNow.forEach((id) => next.add(id));
          return next;
        });
        setSeenNotifIds((prev) => {
          const next = new Set(prev);
          notifications.forEach((n) => next.add(n.id));
          writeStoredIdSet(`awsim_seen_notif_ids_${currentUid}`, next, 200);
          return next;
        });
      }
    } else if (page !== 'notifications' && visitUnreadNotifIds.size > 0) {
      setVisitUnreadNotifIds(new Set());
    }
  }, [page, currentUid, notifications, seenNotifIds, visitUnreadNotifIds.size]);

  useEffect(() => {
    if (!currentUid) {
      setLatestQuizDraft(null);
      return;
    }
    const drafts = getAllUserQuizDrafts(currentUid);
    setLatestQuizDraft(drafts[0] ?? null);
  }, [currentUid, page, draftRefreshTick]);

  const studentDept = studentProfile?.department ?? null;
  const studentDisplayName = studentProfile?.fullName ?? '';

  useEffect(() => {
    if (!authReady || !currentUid || !hasStudentProfile || !studentDept) {
      return;
    }

    const tabId = getOrCreateTabSessionId();
    const sessionId = `dev_${currentUid}_${tabId}`
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .slice(0, 128);
    const safeName = (
      studentDisplayName.trim().length >= 2 ? studentDisplayName.trim() : 'طالب المنصة'
    ).slice(0, FIELD_LIMITS.FULL_NAME_MAX);
    const deviceLabel = detectDeviceLabel().slice(0, FIELD_LIMITS.DEVICE_LABEL_MAX);
    const currentPageLabel = getCurrentPageLabel(page, selectedSubjectId).slice(
      0,
      FIELD_LIMITS.PAGE_LABEL_MAX
    );

    const sendHeartbeat = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void setDoc(doc(db, 'activeSessions', sessionId), {
        id: sessionId,
        studentUid: currentUid,
        studentName: safeName,
        department: studentDept,
        deviceLabel,
        currentPage: currentPageLabel,
        activeBucket: 'online',
        lastSeenMs: Math.floor(Date.now()),
        updatedAt: serverTimestamp(),
      }).catch(() => {
        // Ignore transient network errors on heartbeat
      });
    };

    sendHeartbeat();
    const intervalId = window.setInterval(sendHeartbeat, 60_000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [
    authReady,
    currentUid,
    hasStudentProfile,
    studentDept,
    studentDisplayName,
    page,
    selectedSubjectId,
  ]);

  const handleSignOut = async () => {
    if (currentUid) {
      const tabId = getOrCreateTabSessionId();
      const sessionId = `dev_${currentUid}_${tabId}`
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 128);
      await deleteDoc(doc(db, 'activeSessions', sessionId)).catch(() => {});
    }
    await signOut(auth);
  };

  if (!authReady || (firebaseUser && loadingProfile)) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-[#0F2A5F] text-white flex items-center justify-center animate-pulse">
            <GraduationCap className="h-6 w-6" />
          </div>
          <p className="text-sm font-semibold text-slate-600 dark:text-slate-300">
            جاري تجهيز منصة أكاديمية أوسيم...
          </p>
        </div>
      </div>
    );
  }

  if (firebaseUser && profileLoadError) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 text-center shadow-sm space-y-4">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-red-50 dark:bg-red-950/50 text-red-600 dark:text-red-400 flex items-center justify-center">
            <Shield className="h-6 w-6" />
          </div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            تعذر تحميل ملف الطالب
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {profileLoadError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              onClick={() => void loadStudentData(firebaseUser.uid)}
              className="rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82]"
            >
              إعادة المحاولة
            </button>
            <button
              onClick={() => void handleSignOut()}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              تبديل الحساب
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !studentProfile) {
    return (
      <>
        <AuthGate
          firebaseUser={firebaseUser}
          studentProfile={studentProfile}
          onProfileSaved={(profile) => {
            setStudentProfile(profile);
          }}
          onUserRefreshed={() => {
            setFirebaseUser(auth.currentUser);
            setAuthRefreshTick((t) => t + 1);
          }}
        />
        <WhatsAppSupportButton />
      </>
    );
  }

  const baseActiveCourse = COURSES.find((c) => c.id === selectedSubjectId) || COURSES[0];
  const activeCourse = resolveCourseWithConfigs(
    baseActiveCourse,
    examConfigs,
    buildDefaultUpdatedQuizBank
  );

  const openCourse = (subjectId: SubjectId) => {
    setPendingQuizLaunch(null);
    setSelectedSubjectId(subjectId);
    setPage('course');
    setDrawerOpen(false);
    setDraftRefreshTick((t) => t + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openSavedQuiz = (
    subjectId: SubjectId,
    difficulty: QuizDifficulty,
    mode: QuizStartMode
  ) => {
    if (mode === 'fresh') {
      clearQuizDraft(studentProfile.uid, subjectId, difficulty);
      setDraftRefreshTick((t) => t + 1);
    }
    setSelectedSubjectId(subjectId);
    setPendingQuizLaunch({ subjectId, difficulty, mode });
    setPage('course');
    setDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navigateTo = (target: PageView) => {
    if (target === 'admin') {
      setAdminInitialTab('students');
    }
    setPendingQuizLaunch(null);
    setPage(target);
    setDrawerOpen(false);
    setDraftRefreshTick((t) => t + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const studentVisibleVideos = videos
    .filter((v) => v.department === 'all' || v.department === studentProfile.department)
    .sort((a, b) => a.lectureOrder - b.lectureOrder);

  const studentVisibleNotifications = isAdminUser
    ? notifications
    : notifications.filter(
        (n) => n.department === 'all' || n.department === studentProfile.department
      );

  const unreadNotifCount = studentVisibleNotifications.filter(
    (n) => !seenNotifIds.has(n.id)
  ).length;

  const unreadChatCount = chatMessagesMeta.filter(
    (m) => m.senderUid !== currentUid && !seenChatIds.has(m.id)
  ).length;

  const handleNavigateNotification = (notif: PlatformNotificationRecord) => {
    markAllNotificationsRead();
    if (notif.subjectId !== 'all') {
      if (notif.targetPage === 'videos') {
        navigateTo('videos');
      } else {
        openCourse(notif.subjectId);
      }
      return;
    }
    if (notif.targetPage === 'videos') {
      navigateTo('videos');
    } else {
      navigateTo('home');
    }
  };

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-clip bg-slate-50 dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 flex flex-col ${
        page === 'chat' ? 'pb-16 md:pb-2' : 'pb-24 md:pb-10'
      }`}
    >
      {/* Top Bar with 3-Line Menu Trigger */}
      <header className="sticky top-0 z-30 w-full border-b border-slate-200/90 dark:border-slate-800/90 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 sm:h-16 w-full max-w-7xl items-center justify-between gap-3 sm:gap-6 px-3.5 sm:px-6 md:px-8">
          {/* Zone 1: 3-Line Menu + Brand Wordmark */}
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="فتح قائمة التنقل"
              title="القائمة"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              onClick={() => navigateTo('home')}
              className="truncate text-base sm:text-lg font-extrabold tracking-tight text-[#0F2A5F] dark:text-white whitespace-nowrap"
            >
              أكاديمية أوسيم
            </button>
          </div>

          {/* Zone 2: Concise Single-Line Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <button
              onClick={() => navigateTo('home')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'home' || page === 'course'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              المواد الدراسية
            </button>
            <button
              onClick={() => navigateTo('videos')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'videos'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              فيديوهات الشرح
            </button>
            <button
              onClick={() => navigateTo('grades')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'grades'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              درجاتي وحسابي
            </button>
            <button
              onClick={() => navigateTo('chat')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'chat'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              <span>محادثة الطلاب</span>
              {unreadChatCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-600 px-1 font-mono-num text-[10px] font-extrabold text-white">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
            <button
              onClick={() => navigateTo('admin')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'admin'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              صفحة الأدمن
            </button>
          </nav>

          {/* Zone 3: Compact Action Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              onClick={() => setShowShareModal(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 sm:px-3 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0"
              title="مشاركة رابط المنصة مع الدفعة"
              aria-label="مشاركة رابط المنصة مع الدفعة"
            >
              <Share2 className="h-4 w-4" />
              <span className="hidden sm:inline">مشاركة للدفعة</span>
            </button>
            <PWAInstallButton />
            <button
              onClick={() => navigateTo('notifications')}
              className={`relative flex h-10 w-10 items-center justify-center rounded-xl border transition-colors ${
                page === 'notifications'
                  ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white dark:border-blue-500 dark:bg-blue-600'
                  : unreadNotifCount > 0
                  ? 'border-red-300 dark:border-red-800 bg-red-50/80 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60'
                  : 'border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              aria-label="صفحة الإشعارات"
              title="الإشعارات والتحديثات"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifCount > 0 && (
                <>
                  <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-red-500 opacity-75 animate-ping" />
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 font-mono-num text-[10px] font-extrabold text-white shadow-sm">
                    {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                  </span>
                </>
              )}
            </button>
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700/80 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="تبديل الوضع الليلي"
              title="تبديل المظهر"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => void handleSignOut()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-2.5 sm:px-3.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap shrink-0"
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      {/* Platform Announcement Banner */}
      {announcement?.active && announcement?.message?.trim() && (
        <div className="w-full border-b border-amber-200/80 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/45 text-amber-950 dark:text-amber-100 px-3.5 py-2">
          <div className="mx-auto flex w-full max-w-7xl items-center justify-center gap-2 text-center text-xs sm:text-sm font-medium min-w-0">
            <span className="shrink-0 rounded-md bg-amber-500/20 dark:bg-amber-400/20 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
              إشعار
            </span>
            <span className="min-w-0 break-words leading-relaxed">{announcement.message}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main
        className={`mx-auto w-full min-w-0 flex-1 ${
          page === 'chat'
            ? 'max-w-[1600px] px-2 py-2 sm:px-4 sm:py-3'
            : 'max-w-7xl px-3.5 py-5 sm:px-6 md:px-8 md:py-8'
        }`}
      >
        <div
          key={page === 'course' ? `course-${selectedSubjectId}` : page}
          className="anim-page-enter"
        >
        {page === 'home' && (
          <div className="space-y-8">
            {/* Academic Hero Split */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm items-stretch">
              <div className="lg:col-span-7 p-6 md:p-8 flex flex-col justify-between space-y-5">
                <div>
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    أهلاً بك، {studentProfile.fullName} · {DEPARTMENT_LABELS[studentProfile.department]}
                  </p>
                  <h1 className="mt-2 text-2xl md:text-4xl font-extrabold text-slate-900 dark:text-white leading-tight text-balance">
                    منصة المذاكرة والاختبارات — الفرقة الأولى معهد أوسيم
                  </h1>
                  <p className="mt-3 text-sm md:text-base leading-relaxed text-slate-600 dark:text-slate-300">
                    اختر أي مادة للوصول الفوري إلى الشرح التفصيلي، الملخصات المركزة، فيديوهات الشرح المدمجة، وبنوك الأسئلة المتدرجة (سهل · متوسط · صعب · صح وغلط · امتحان فاينل).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    onClick={() => setShowSubjectPicker(true)}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-3 text-sm font-bold text-white hover:bg-[#173B82] transition-colors min-h-[44px]"
                  >
                    <BookOpen className="h-4 w-4" />
                    ابدأ المذاكرة الآن
                  </button>
                  <button
                    onClick={() => setPage('videos')}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-5 py-3 text-sm font-bold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[44px]"
                  >
                    <Film className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400" />
                    مشاهدة فيديوهات الشرح ({videos.length})
                  </button>
                  <button
                    onClick={() => setShowShareModal(true)}
                    className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 px-5 py-3 text-sm font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors min-h-[44px]"
                  >
                    <Share2 className="h-4 w-4" />
                    مشاركة للدفعة
                  </button>
                  <PWAInstallButton variant="banner" />
                </div>
              </div>

              <div className="lg:col-span-5 relative min-h-[220px] bg-slate-900">
                <img
                  src="/src/assets/images/hero_campus_academy_1797197700648.jpg"
                  alt="بيئة المذاكرة الجامعية"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-transparent to-transparent" />
              </div>
            </section>

            {/* Unfinished Exam Quick Recovery Banner */}
            {latestQuizDraft && (() => {
              const draftCourse = COURSE_MAP[latestQuizDraft.subjectId];
              const answeredCount = Object.keys(latestQuizDraft.answers).length;
              return (
                <section className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/35 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm anim-fade-in">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-slate-950">
                      <Clock className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                        لديك امتحان غير مكتمل — {draftCourse?.name || 'مادة دراسية'} ({DIFFICULTY_LABELS[latestQuizDraft.difficulty]})
                      </h2>
                      <p className="text-xs text-amber-900/90 dark:text-amber-200">
                        توقفت عند سؤال {latestQuizDraft.currentIndex + 1} من {latestQuizDraft.totalQuestions} · تم حل {answeredCount} · الوقت المتبقي{' '}
                        <span className="font-mono-num font-bold">
                          {formatDraftTime(latestQuizDraft.secondsLeft)}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        openSavedQuiz(latestQuizDraft.subjectId, latestQuizDraft.difficulty, 'fresh')
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-amber-100/60 dark:hover:bg-slate-800 transition-colors min-h-[42px]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      إعادة من البداية
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openSavedQuiz(latestQuizDraft.subjectId, latestQuizDraft.difficulty, 'resume')
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors min-h-[42px]"
                    >
                      <Play className="h-3.5 w-3.5" />
                      استكمال الامتحان
                    </button>
                  </div>
                </section>
              );
            })()}

            {/* Full-Width 4-Column KPI Strip */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">مواد الترم المقررة</p>
                <p className="mt-2 font-mono-num text-2xl font-extrabold text-slate-900 dark:text-white">
                  5 مواد
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">بنك الأسئلة الشامل</p>
                <p className="mt-2 font-mono-num text-2xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                  {getTotalPlatformBankCount().toLocaleString('en-US')} سؤال
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">اختباراتك المحلولة</p>
                <p className="mt-2 font-mono-num text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {studentResults.length}
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">فيديوهات الشرح</p>
                <p className="mt-2 font-mono-num text-2xl font-extrabold text-amber-600 dark:text-amber-400">
                  {videos.length}
                </p>
              </div>
            </section>

            {/* Interactive 5-Subject Study Wheel */}
            <StudyWheelSection onSelectCourse={openCourse} />

            {/* 5 Subjects Grid */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white">
                    المواد الدراسية للفرقة الأولى
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    محتوى متكامل لشعبتي نظم المعلومات الإدارية والعلوم الإدارية
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {COURSES.map((course) => {
                  const courseResults = studentResults.filter((r) => r.subjectId === course.id);
                  const bestPercent =
                    courseResults.length > 0
                      ? Math.max(...courseResults.map((r) => r.percentage))
                      : null;

                  return (
                    <button
                      key={course.id}
                      onClick={() => openCourse(course.id)}
                      className="group text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm hover:border-[#0F2A5F] dark:hover:border-blue-500 hover:shadow-md anim-card-interactive flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono-num font-bold" style={{ color: course.accentColor }}>
                            {course.code}
                          </span>
                          <span>{course.departmentScope}</span>
                        </div>

                        <h3 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-white group-hover:text-[#0F2A5F] dark:group-hover:text-blue-400 transition-colors">
                          {course.name}
                        </h3>
                        <p className="text-xs text-slate-400 mt-0.5">{course.englishName}</p>
                        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">
                          {course.description}
                        </p>
                      </div>

                      <div className="mt-6 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                        <span className="text-slate-500 dark:text-slate-400">
                          {course.lessons.length} محاضرات · {course.summaries.length} ملخصات ·{' '}
                          {getSubjectTotalPoolCount(course.id)} سؤالاً
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-[#0F2A5F] dark:text-blue-400 shrink-0">
                          {bestPercent !== null ? `أعلى درجة ${bestPercent}%` : 'دخول المادة'}
                          <ChevronLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-1" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          </div>
        )}

        {page === 'course' && (
          <CourseWorkspace
            key={activeCourse.id}
            course={activeCourse}
            student={studentProfile}
            studentResults={studentResults}
            videos={videos}
            materials={materials}
            isAdminUser={isAdminUser}
            initialQuizDifficulty={
              pendingQuizLaunch && pendingQuizLaunch.subjectId === activeCourse.id
                ? pendingQuizLaunch.difficulty
                : null
            }
            initialQuizMode={
              pendingQuizLaunch && pendingQuizLaunch.subjectId === activeCourse.id
                ? pendingQuizLaunch.mode
                : 'prompt'
            }
            onInitialQuizConsumed={() => setPendingQuizLaunch(null)}
            onDraftChange={() => setDraftRefreshTick((t) => t + 1)}
            onBack={() => navigateTo('home')}
            onResultSaved={(res) =>
              setStudentResults((prev) => (prev.some((r) => r.id === res.id) ? prev : [res, ...prev]))
            }
            onPlayVideo={(vid) => setActiveVideo(vid)}
            onOpenAdminMaterials={(subjectId) => {
              setAdminMaterialSubject(subjectId);
              setAdminInitialTab('materials');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {page === 'videos' && (
          <VideosPage
            videos={videos}
            loading={loadingVideos}
            student={studentProfile}
            onPlayVideo={(vid) => setActiveVideo(vid)}
          />
        )}

        {page === 'grades' && (
          <StudentGradesPage
            student={studentProfile}
            results={studentResults}
            onProfileUpdated={(updated) => setStudentProfile(updated)}
            onOpenCourse={openCourse}
          />
        )}

        {page === 'chat' && (
          <StudentChatPage
            student={studentProfile}
            isAdminUser={isAdminUser}
            chatLocked={Boolean(chatSettings?.locked)}
            chatLockedMessage={chatSettings?.lockedMessage || ''}
          />
        )}

        {page === 'notifications' && (
          <NotificationsPage
            notifications={notifications}
            unreadIds={visitUnreadNotifIds}
            student={studentProfile}
            isAdminUser={isAdminUser}
            firebaseUid={firebaseUser.uid}
            onMarkAllRead={markAllNotificationsRead}
            onNavigateNotification={handleNavigateNotification}
          />
        )}

        {page === 'support' && (
          <SupportPage student={studentProfile} messages={supportMessages} />
        )}

        {page === 'admin' && (
          <AdminDashboard
            firebaseUser={firebaseUser}
            videos={videos}
            materials={materials}
            notifications={notifications}
            examConfigs={examConfigs}
            chatLocked={Boolean(chatSettings?.locked)}
            chatLockedMessage={chatSettings?.lockedMessage || ''}
            initialTab={adminInitialTab}
            initialMaterialSubject={adminMaterialSubject}
            onVideosChanged={() => {}}
            onMaterialsChanged={() => {}}
            onPlayVideo={(vid) => setActiveVideo(vid)}
            onOpenShare={() => setShowShareModal(true)}
          />
        )}
        </div>
      </main>

      {/* Quiet Footer (hidden on full-height chat screen to maximize chat viewport) */}
      {page !== 'chat' && (
        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
          <p>
            أكاديمية أوسيم · المعهد العالي للعلوم الإدارية بأوسيم · تطوير: <strong className="text-slate-800 dark:text-slate-200">إسلام</strong> · الدعم الفني واتساب: <span className="font-mono-num" dir="ltr">01070445037</span>
          </p>
        </footer>
      )}

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics <= 15% Viewport Cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md pb-safe">
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            onClick={() => navigateTo('home')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'home' || page === 'course'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="text-[11px]">المواد</span>
          </button>

          <button
            onClick={() => navigateTo('videos')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'videos'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Film className="h-5 w-5" />
            <span className="text-[11px]">الفيديوهات</span>
          </button>

          <button
            onClick={() => navigateTo('grades')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'grades'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Award className="h-5 w-5" />
            <span className="text-[11px]">درجاتي</span>
          </button>

          <button
            onClick={() => navigateTo('chat')}
            className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'chat'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <div className="relative">
              <MessageSquare className="h-5 w-5" />
              {unreadChatCount > 0 && (
                <>
                  <span className="absolute -top-1.5 -right-2 h-4 w-4 rounded-full bg-emerald-500 opacity-75 animate-ping" />
                  <span className="absolute -top-1.5 -right-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-600 px-1 font-mono-num text-[10px] font-extrabold text-white shadow-sm">
                    {unreadChatCount > 9 ? '9+' : unreadChatCount}
                  </span>
                </>
              )}
            </div>
            <span className="text-[11px]">المحادثة</span>
          </button>

          <button
            onClick={() => navigateTo('admin')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'admin'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Shield className="h-5 w-5" />
            <span className="text-[11px]">الأدمن</span>
          </button>
        </div>
      </nav>

      {/* Slide-Over 3-Line Navigation Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-start bg-slate-950/60 backdrop-blur-xs anim-backdrop"
          onClick={() => setDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="قائمة التنقل الرئيسية"
        >
          <aside
            className="flex h-full w-80 max-w-[85vw] flex-col border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl anim-drawer-rtl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate text-base font-extrabold text-[#0F2A5F] dark:text-white">
                  أكاديمية أوسيم
                </p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {studentProfile.fullName} · {DEPARTMENT_LABELS[studentProfile.department]}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-300"
                aria-label="إغلاق القائمة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Drawer Scrollable Links */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-6">
              <div className="space-y-1">
                <p className="px-2 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  التنقل الرئيسي
                </p>
                <button
                  onClick={() => navigateTo('home')}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'home'
                      ? 'bg-[#0F2A5F] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Home className="h-4 w-4 shrink-0" />
                  <span>الرئيسية والمواد الدراسية</span>
                </button>
                <button
                  onClick={() => navigateTo('videos')}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'videos'
                      ? 'bg-[#0F2A5F] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Film className="h-4 w-4 shrink-0" />
                    <span>فيديوهات الشرح</span>
                  </span>
                  <span className="font-mono-num text-xs opacity-75">{videos.length}</span>
                </button>
                <button
                  onClick={() => navigateTo('grades')}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'grades'
                      ? 'bg-[#0F2A5F] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Award className="h-4 w-4 shrink-0" />
                  <span>درجاتي وحسابي</span>
                </button>
                <button
                  onClick={() => navigateTo('chat')}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'chat'
                      ? 'bg-[#0F2A5F] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <MessageSquare className="h-4 w-4 shrink-0" />
                    <span>محادثة الطلاب المباشرة</span>
                  </span>
                  {unreadChatCount > 0 && (
                    <span className="rounded-full bg-emerald-600 px-2 py-0.5 font-mono-num text-[11px] font-extrabold text-white">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => navigateTo('notifications')}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'notifications'
                      ? 'bg-[#0F2A5F] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Bell className="h-4 w-4 shrink-0" />
                    <span>صفحة الإشعارات</span>
                  </span>
                  {unreadNotifCount > 0 && (
                    <span className="rounded-full bg-red-600 px-2 py-0.5 font-mono-num text-[11px] font-extrabold text-white">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => navigateTo('admin')}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'admin'
                      ? 'bg-[#0F2A5F] text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>صفحة الأدمن</span>
                </button>
              </div>

              <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-4">
                <p className="px-2 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  الوصول السريع للمواد
                </p>
                {COURSES.map((course) => {
                  const isActiveCourse = page === 'course' && selectedSubjectId === course.id;
                  return (
                    <button
                      key={course.id}
                      onClick={() => openCourse(course.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-right text-xs font-bold transition-colors ${
                        isActiveCourse
                          ? 'bg-[#0F2A5F]/10 text-[#0F2A5F] dark:bg-blue-950/60 dark:text-blue-300'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <BookOpen className="h-4 w-4 shrink-0 opacity-75" />
                        <span className="truncate">{course.name}</span>
                      </span>
                      <span className="font-mono-num text-[10px] opacity-60 shrink-0">
                        {course.code}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="border-t border-slate-100 dark:border-slate-800 p-4 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setShowShareModal(true);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 py-2.5 text-xs font-bold text-emerald-800 dark:text-emerald-300"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  مشاركة للدفعة
                </button>
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  {darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 transition-colors"
              >
                <LogOut className="h-4 w-4" />
                تسجيل الخروج
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Embedded Video Server Modal */}
      {activeVideo && (
        <VideoPlayerModal
          video={activeVideo}
          playlist={studentVisibleVideos}
          onSelectVideo={(vid) => setActiveVideo(vid)}
          onClose={() => setActiveVideo(null)}
        />
      )}

      {/* Share Platform with Batch Modal */}
      {showShareModal && (
        <SharePlatformModal onClose={() => setShowShareModal(false)} />
      )}

      {/* Subject Picker Modal triggered from Home "ابدأ المذاكرة الآن" */}
      {showSubjectPicker && (
        <SubjectPickerModal
          courses={COURSES}
          examConfigs={examConfigs}
          studentResults={studentResults}
          onSelectCourse={openCourse}
          onClose={() => setShowSubjectPicker(false)}
        />
      )}

      {/* Support + WhatsApp Floating Stack (hidden inside full-screen chat so it never covers the send box) */}
      {page !== 'chat' && (
        <WhatsAppSupportButton
          hideSupportShortcut={page === 'support'}
          onOpenSupportPage={() => navigateTo('support')}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
