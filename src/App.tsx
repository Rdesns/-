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
  BookMarked,
  BookOpen,
  Bot,
  ChevronLeft,
  ClipboardCheck,
  Film,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Search,
  Share2,
  Shield,
  Shuffle,
  Sun,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AITutorPage } from './components/AITutorPage';
import { AuthGate } from './components/AuthGate';
import { CourseWorkspace } from './components/CourseWorkspace';
import {
  CurriculumExamLaunchMeta,
  CurriculumExamRunnerPage,
} from './components/CurriculumExamRunnerPage';
import { CurriculumSubjectPage } from './components/CurriculumSubjectPage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ExamsPage } from './components/ExamsPage';
import {
  GeometricCornerMotif,
  HeroInteractiveScene,
  InteractiveProgressRing,
} from './components/InteractiveShapes';
import { NotificationsPage } from './components/NotificationsPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuickSearchModal } from './components/QuickSearchModal';
import { QuizStartMode } from './components/QuizRunner';
import { SharePlatformModal } from './components/SharePlatformModal';
import { StudentChatPage } from './components/StudentChatPage';
import { StudentGradesPage } from './components/StudentGradesPage';
import { SubjectsPage } from './components/SubjectsPage';
import { SubjectPickerModal } from './components/SubjectPickerModal';
import { SupportPage } from './components/SupportPage';
import { TextbooksPage } from './components/TextbooksPage';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { VideosPage } from './components/VideosPage';
import { ConfirmProvider, useConfirm } from './components/ConfirmDialog';
import { WhatsAppSupportButton } from './components/WhatsAppSupportButton';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  DEPARTMENT_DISPLAY_LABELS,
  getCurriculumSubjects,
  INSTITUTE_NAME,
  INSTITUTE_SHORT_NAME,
  SEMESTER_LABELS,
} from './data/curriculum';
import {
  buildTermQuestionBankExamRecord,
  getTermQuestionBankTotalCount,
} from './data/curriculumContent';
import { COURSE_MAP, COURSES } from './data/subjects';
import { resolveCourseWithConfigs } from './lib/examConfig';
import {
  getRecordAcademicYear,
  getRecordSemester,
  matchesNotificationScope,
  matchesStudentScope,
} from './lib/curriculumScope';
import { buildDefaultUpdatedQuizBank } from './lib/questionBankRotator';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
  reconnectFirestore,
  testFirestoreConnection,
} from './lib/firebase';
import { timestampToMs } from './lib/formatters';
import {
  clearQuizDraft,
  getAllUserQuizDrafts,
} from './lib/quizDrafts';
import {
  AcademicYearId,
  ChatChannel,
  ChatMessageRecord,
  ChatSettingsRecord,
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  ExamConfigRecord,
  PlatformNotificationRecord,
  QuizDifficulty,
  QuizResultRecord,
  SemesterId,
  StudentProfile,
  StudyMaterial,
  SubjectId,
  SupportMessageRecord,
  TextbookRecord,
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
  | 'subjects'
  | 'exams'
  | 'course'
  | 'curriculumSubject'
  | 'examRunner'
  | 'textbooks'
  | 'videos'
  | 'grades'
  | 'aiTutor'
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
      return 'الرئيسية';
    case 'subjects':
      return 'المواد الدراسية';
    case 'exams':
      return 'الأسئلة والامتحانات';
    case 'course':
      return COURSE_MAP[subjectId]?.name || 'صفحة المادة';
    case 'curriculumSubject':
      return 'صفحة المادة';
    case 'examRunner':
      return 'الامتحان';
    case 'textbooks':
      return 'الكتب الدراسية';
    case 'videos':
      return 'فيديوهات الشرح';
    case 'grades':
      return 'درجاتي وحسابي';
    case 'aiTutor':
      return 'المساعد الذكي';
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
  const confirm = useConfirm();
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
  const [textbooks, setTextbooks] = useState<TextbookRecord[]>([]);
  const [loadingTextbooks, setLoadingTextbooks] = useState(false);
  const [examConfigs, setExamConfigs] = useState<Record<string, ExamConfigRecord>>({});
  const [curriculumExams, setCurriculumExams] = useState<CurriculumExamRecord[]>([]);
  const [curriculumExamResults, setCurriculumExamResults] = useState<CurriculumExamResultRecord[]>([]);
  const [activeCurriculumExam, setActiveCurriculumExam] = useState<CurriculumExamRecord | null>(null);
  const [examLaunchMeta, setExamLaunchMeta] = useState<CurriculumExamLaunchMeta | undefined>(undefined);
  const [examReturnPage, setExamReturnPage] = useState<PageView>('exams');
  const [aiTutorReturnPage, setAiTutorReturnPage] = useState<PageView>('home');
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [activeVideo, setActiveVideo] = useState<VideoLecture | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [showSubjectPicker, setShowSubjectPicker] = useState(false);
  const [selectedCurriculumSubject, setSelectedCurriculumSubject] =
    useState<CurriculumSubject | null>(null);
  const [subjectInitialTab, setSubjectInitialTab] = useState<
    'lessons' | 'videos' | 'exams' | 'books' | undefined
  >(undefined);
  const [subjectOpenMistakes, setSubjectOpenMistakes] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<
    | 'students'
    | 'grades'
    | 'videos'
    | 'materials'
    | 'textbooks'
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
    { id: string; senderUid: string; channel: ChatChannel; createdAtMs: number }[]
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

  const currentUid = firebaseUser?.uid ?? null;
  const currentEmail = (firebaseUser?.email || '').trim().toLowerCase();
  const currentEmailVerified = Boolean(firebaseUser?.emailVerified);

  useEffect(() => {
    void testFirestoreConnection();
    const handleOnline = () => {
      void reconnectFirestore();
    };
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!authReady || !currentUid) {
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
  }, [authReady, currentUid]);

  useEffect(() => {
    if (!authReady || !currentUid) {
      setIsAdminUser(false);
      return;
    }

    if (currentEmailVerified && currentEmail === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      setIsAdminUser(true);
      return;
    }

    let isUidAdmin = false;
    let isEmailAdmin = false;
    const syncState = () => setIsAdminUser(isUidAdmin || isEmailAdmin);

    const unsubUid = onSnapshot(
      doc(db, 'admins', currentUid),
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
    if (currentEmailVerified && currentEmail && !currentEmail.includes('/')) {
      unsubEmail = onSnapshot(
        doc(db, 'adminEmails', currentEmail),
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
  }, [authReady, currentUid, currentEmail, currentEmailVerified]);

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
        setTextbooks([]);
        setExamConfigs({});
        setCurriculumExams([]);
        setCurriculumExamResults([]);
        setActiveCurriculumExam(null);
        setExamLaunchMeta(undefined);
        setSelectedCurriculumSubject(null);
        setSubjectInitialTab(undefined);
        setSubjectOpenMistakes(false);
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
      await reconnectFirestore();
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
    if (!authReady || !currentUid) {
      setLoadingProfile(false);
      return;
    }

    const uid = currentUid;
    const profilePath = `students/${uid}`;
    let resolved = false;
    setLoadingProfile(true);
    setProfileLoadError('');

    const timeoutId = window.setTimeout(() => {
      if (!resolved) {
        setProfileLoadError(
          'تعذر الاتصال بقاعدة البيانات خلال المهلة المحددة. تحقق من الإنترنت ثم اضغط إعادة المحاولة.'
        );
        setLoadingProfile(false);
      }
    }, 12_000);

    const unsubProfile = onSnapshot(
      doc(db, 'students', uid),
      (snap) => {
        resolved = true;
        window.clearTimeout(timeoutId);
        if (snap.exists()) {
          setStudentProfile(snap.data() as StudentProfile);
        } else {
          setStudentProfile(null);
        }
        setProfileLoadError('');
        setLoadingProfile(false);
      },
      (err) => {
        resolved = true;
        window.clearTimeout(timeoutId);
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

    return () => {
      window.clearTimeout(timeoutId);
      unsubProfile();
    };
  }, [authReady, currentUid]);

  const hasStudentProfile = Boolean(studentProfile);
  const studentAcademicYear: AcademicYearId = studentProfile?.academicYear || 'first';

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

    setLoadingTextbooks(true);
    const textbooksQuery = query(
      collection(db, 'textbooks'),
      where('department', 'in', ['all', 'mis', 'admin']),
      limit(200)
    );
    const unsubTextbooks = onSnapshot(
      textbooksQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as TextbookRecord);
        list.sort((a, b) => a.itemOrder - b.itemOrder);
        setTextbooks(list);
        setLoadingTextbooks(false);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'textbooks');
        setLoadingTextbooks(false);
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

    const curriculumExamsQuery = query(
      collection(db, 'curriculumExams'),
      where('department', 'in', ['all', 'mis', 'admin']),
      limit(200)
    );
    const unsubCurriculumExams = onSnapshot(
      curriculumExamsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as CurriculumExamRecord);
        list.sort(
          (a, b) =>
            timestampToMs(b.updatedAt ?? b.createdAt) -
            timestampToMs(a.updatedAt ?? a.createdAt)
        );
        setCurriculumExams(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'curriculumExams');
      }
    );

    const curriculumExamResultsQuery = query(
      collection(db, 'curriculumExamResults'),
      where('studentUid', '==', currentUid),
      limit(100)
    );
    const unsubCurriculumExamResults = onSnapshot(
      curriculumExamResultsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as CurriculumExamResultRecord);
        list.sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
        setCurriculumExamResults(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'curriculumExamResults');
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
            channel: data.channel || 'general',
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
      unsubTextbooks();
      unsubExamConfigs();
      unsubCurriculumExams();
      unsubCurriculumExamResults();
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
    const ok = await confirm({
      title: 'تأكيد تسجيل الخروج',
      message: 'هل أنت متأكد أنك تريد تسجيل الخروج من حسابك؟ ستحتاج إلى تسجيل الدخول مرة أخرى للوصول للمواد والامتحانات.',
      confirmText: 'نعم، تسجيل الخروج',
      cancelText: 'البقاء في المنصة',
      tone: 'warning',
      icon: 'logout',
    });
    if (!ok) return;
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
      <div className="min-h-screen bg-[#EBF5FF] dark:bg-[#0B1220] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="mx-auto h-14 w-14 rounded-full bg-[#007BFF] overflow-hidden shadow-lg shadow-[#007BFF]/25 animate-pulse">
            <img
              src="/src/assets/images/institute_books_emblem_1798238261882.jpg"
              alt={INSTITUTE_SHORT_NAME}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover scale-110"
            />
          </div>
          <p className="text-sm font-bold text-[#0D3B8E] dark:text-sky-300">
            جاري تجهيز منصة {INSTITUTE_NAME}...
          </p>
        </div>
      </div>
    );
  }

  if (firebaseUser && profileLoadError) {
    return (
      <div className="min-h-screen bg-[#EBF5FF] dark:bg-[#0B1220] flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 text-center shadow-lg space-y-4">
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
              className="rounded-2xl bg-[#007BFF] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#0066DB]"
            >
              إعادة المحاولة
            </button>
            <button
              onClick={() => void handleSignOut()}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 px-5 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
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
          darkMode={darkMode}
          onToggleDarkMode={() => setDarkMode((d) => !d)}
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
    if (target === 'aiTutor' && page !== 'aiTutor') {
      setAiTutorReturnPage(page);
    }
    setPendingQuizLaunch(null);
    setPage(target);
    setDrawerOpen(false);
    setDraftRefreshTick((t) => t + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const studentSemester: SemesterId = studentProfile.semester || 'term1';
  const isFirstYearStudent = studentAcademicYear === 'first';
  const isYear1Term1 = isFirstYearStudent && studentSemester === 'term1';

  // Strict zero-leak isolation on all student-facing screens (even for admin previewing a year/term)
  const studentVisibleVideos = videos
    .filter((v) =>
      matchesStudentScope(v, studentAcademicYear, studentSemester, studentProfile.department)
    )
    .sort((a, b) => a.lectureOrder - b.lectureOrder);

  const studentVisibleMaterials = materials.filter((m) =>
    matchesStudentScope(m, studentAcademicYear, studentSemester, studentProfile.department)
  );

  const myTextbooks = textbooks.filter(
    (b) =>
      b.academicYear === studentAcademicYear &&
      b.semester === studentSemester &&
      (b.department === 'all' || b.department === studentProfile.department)
  );

  const myCurriculumExams = curriculumExams.filter(
    (e) =>
      e.active &&
      e.academicYear === studentAcademicYear &&
      e.semester === studentSemester &&
      (e.department === 'all' || e.department === studentProfile.department)
  );

  const studentVisibleNotifications = notifications.filter((n) =>
    matchesNotificationScope(n, studentAcademicYear, studentSemester, studentProfile.department)
  );

  const unreadNotifCount = studentVisibleNotifications.filter(
    (n) => !seenNotifIds.has(n.id)
  ).length;

  const unreadChatCount = chatMessagesMeta.filter((m) => {
    if (m.senderUid === currentUid || seenChatIds.has(m.id)) return false;
    if (isAdminUser) return true;
    if (m.channel === 'general') return true;
    if (m.channel === 'mis' || m.channel === 'admin') {
      return m.channel === studentProfile.department;
    }
    return isYear1Term1;
  }).length;

  const handleNavigateNotification = (notif: PlatformNotificationRecord) => {
    markAllNotificationsRead();
    if (notif.targetPage === 'textbooks') {
      navigateTo('textbooks');
      return;
    }
    if (notif.subjectId !== 'all') {
      if (notif.targetPage === 'videos') {
        navigateTo('videos');
      } else if (isAdminUser || isYear1Term1) {
        openCourse(notif.subjectId);
      } else {
        navigateTo('home');
      }
      return;
    }
    if (notif.targetPage === 'videos') {
      navigateTo('videos');
    } else {
      navigateTo('home');
    }
  };

  const myTermSubjects = getCurriculumSubjects({
    academicYear: studentAcademicYear,
    semester: studentSemester,
    department: studentProfile.department,
  });

  const myTermQuestionCount = getTermQuestionBankTotalCount(myTermSubjects);

  const openCurriculumSubjectPage = (
    subject: CurriculumSubject,
    initialTab?: 'lessons' | 'videos' | 'exams' | 'books',
    openMistakes = false
  ) => {
    setSelectedCurriculumSubject(subject);
    setSubjectInitialTab(initialTab);
    setSubjectOpenMistakes(openMistakes);
    setPage('curriculumSubject');
    setDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCurriculumExamPage = (
    exam: CurriculumExamRecord,
    meta?: CurriculumExamLaunchMeta
  ) => {
    if (page !== 'examRunner') {
      setExamReturnPage(page);
    }
    setActiveCurriculumExam(exam);
    setExamLaunchMeta(
      meta?.mistakeBankSubjectKey
        ? {
            ...meta,
            onOpenMistakesBank: () => {
              const target =
                myTermSubjects.find((s) => s.id === meta.mistakeBankSubjectKey) ||
                selectedCurriculumSubject;
              if (target) {
                openCurriculumSubjectPage(target, 'exams', true);
              } else {
                navigateTo('exams');
              }
            },
          }
        : meta
    );
    setPage('examRunner');
    setDrawerOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleStartTermQuestionBank = (maxQuestions = 50) => {
    const bankExam = buildTermQuestionBankExamRecord(
      studentAcademicYear,
      studentSemester,
      studentProfile.department,
      myTermSubjects,
      maxQuestions
    );
    if (bankExam) {
      openCurriculumExamPage(bankExam);
    }
  };

  const allStudentPercents = [
    ...studentResults.map((r) => r.percentage),
    ...curriculumExamResults.map((r) => r.percentage),
  ];
  const studentAveragePercent =
    allStudentPercents.length > 0
      ? Math.round(
          allStudentPercents.reduce((acc, p) => acc + p, 0) / allStudentPercents.length
        )
      : null;

  if (page === 'aiTutor') {
    return (
      <AITutorPage
        student={studentProfile}
        academicYear={studentAcademicYear}
        semester={studentSemester}
        subjects={myTermSubjects}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onBack={() =>
          navigateTo(aiTutorReturnPage === 'aiTutor' ? 'home' : aiTutorReturnPage)
        }
      />
    );
  }

  return (
    <div
      className={`min-h-screen w-full max-w-full overflow-x-clip bg-[#EBF5FF] dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 flex flex-col ${
        page === 'chat' ? 'pb-16 md:pb-2' : 'pb-24 md:pb-10'
      }`}
    >
      {/* Bassthalk-Style Floating Electric Blue Pill Header */}
      <div className="sticky top-0 z-30 w-full px-2.5 pt-2.5 sm:px-5 sm:pt-3">
        <header className="mx-auto flex h-14 sm:h-16 w-full max-w-7xl items-center justify-between gap-2.5 sm:gap-5 rounded-full bg-[#007BFF] dark:bg-[#0264CE] px-3 sm:px-5 shadow-lg shadow-[#007BFF]/25">
          {/* Zone 1: Hamburger Menu + Circular Emblem + Wordmark */}
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 transition-colors"
              aria-label="فتح قائمة التنقل"
              title="القائمة"
            >
              <Menu className="h-5 w-5 sm:h-6 sm:w-6" />
            </button>
            <button
              onClick={() => navigateTo('home')}
              className="flex items-center gap-2 min-w-0"
            >
              <div className="h-9 w-9 sm:h-10 sm:w-10 rounded-full overflow-hidden bg-white/15 ring-2 ring-white/40 shrink-0">
                <img
                  src="/src/assets/images/institute_books_emblem_1798238261882.jpg"
                  alt={INSTITUTE_SHORT_NAME}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover scale-110"
                />
              </div>
              <span className="truncate font-display text-sm sm:text-lg font-extrabold tracking-tight text-white whitespace-nowrap">
                {INSTITUTE_SHORT_NAME}
              </span>
            </button>
          </div>

          {/* Zone 2: Clean Single-Line Desktop Navigation Links */}
          <nav className="hidden lg:flex items-center gap-4 text-sm font-bold text-white/90">
            <button
              onClick={() => navigateTo('home')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'home'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              الرئيسية
            </button>
            <button
              onClick={() => navigateTo('subjects')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'subjects' || page === 'course' || page === 'curriculumSubject'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              المواد الدراسية
            </button>
            <button
              onClick={() => navigateTo('exams')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'exams' || page === 'examRunner'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              الأسئلة والامتحانات
            </button>
            <button
              onClick={() => navigateTo('textbooks')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'textbooks'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              الكتب
            </button>
            <button
              onClick={() => navigateTo('videos')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'videos'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              الفيديوهات
            </button>
            <button
              onClick={() => navigateTo('grades')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'grades'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              درجاتي
            </button>
            <button
              onClick={() => navigateTo('aiTutor')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-white"
            >
              المساعد الذكي
            </button>
            <button
              onClick={() => navigateTo('chat')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'chat'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              <span>المحادثة</span>
              {unreadChatCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#32B34A] px-1 font-mono-num text-[10px] font-extrabold text-white">
                  {unreadChatCount > 9 ? '9+' : unreadChatCount}
                </span>
              )}
            </button>
            <button
              onClick={() => navigateTo('admin')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-white ${
                page === 'admin'
                  ? 'text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              الأدمن
            </button>
          </nav>

          {/* Zone 3: Circular Search Button + Notifications + Yellow Sun Toggle */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowQuickSearch(true)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DCE6F1] text-slate-900 hover:bg-white transition-colors shadow-sm"
              aria-label="البحث في المواد والكتب"
              title="بحث سريع"
            >
              <Search className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
            <button
              onClick={() => navigateTo('notifications')}
              className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                page === 'notifications'
                  ? 'bg-white text-[#007BFF]'
                  : 'text-white hover:bg-white/15'
              }`}
              aria-label="صفحة الإشعارات"
              title="الإشعارات والتحديثات"
            >
              <Bell className="h-5 w-5" />
              {unreadNotifCount > 0 && (
                <span className="absolute top-0.5 right-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 font-mono-num text-[10px] font-extrabold text-white ring-2 ring-[#007BFF]">
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              )}
            </button>
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-full text-yellow-300 hover:bg-white/15 transition-colors"
              aria-label="تبديل الوضع الليلي"
              title="تبديل المظهر"
            >
              {darkMode ? <Moon className="h-5 w-5 text-white" /> : <Sun className="h-5 w-5" />}
            </button>
          </div>
        </header>
      </div>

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
          <div className="space-y-7 sm:space-y-9">
            {/* Bassthalk-Style Welcome Hero with Interactive Geometric Scene */}
            <section className="group relative grid grid-cols-1 lg:grid-cols-12 gap-0 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden shadow-md shadow-[#007BFF]/5 items-stretch">
              <div className="relative z-10 lg:col-span-7 p-6 sm:p-9 flex flex-col justify-center space-y-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2.5 text-xs font-bold">
                    <span className="text-[#007BFF] dark:text-sky-300">
                      {ACADEMIC_YEAR_LABELS[studentAcademicYear]} · {SEMESTER_LABELS[studentSemester]}
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">|</span>
                    <button
                      type="button"
                      onClick={() => navigateTo('grades')}
                      className="text-slate-500 dark:text-slate-400 hover:text-[#007BFF] dark:hover:text-sky-300 underline underline-offset-4 transition-colors"
                    >
                      تغيير الفرقة أو الترم
                    </button>
                  </div>

                  <h1 className="font-display text-2xl sm:text-4xl font-black text-[#0F1E36] dark:text-white leading-tight text-balance">
                    أهلاً بك يا{' '}
                    <span className="text-[#007BFF] dark:text-sky-400">
                      {(studentProfile.fullName || 'طالب').split(' ')[0]}
                    </span>
                  </h1>

                  <p className="text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300 max-w-xl">
                    كل ما تحتاجه للتفوق في {ACADEMIC_YEAR_LABELS[studentAcademicYear]} ({SEMESTER_LABELS[studentSemester]} · {DEPARTMENT_DISPLAY_LABELS[studentProfile.department]}) مرتب في صفحات منفصلة سهلة وسريعة.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => navigateTo('subjects')}
                    className="interactive-icon-btn inline-flex items-center gap-2 rounded-2xl bg-[#32B34A] px-6 py-3.5 text-sm font-extrabold text-white shadow-md shadow-[#32B34A]/25 hover:bg-[#289A3D] transition-colors min-h-[48px]"
                  >
                    <BookOpen className="h-4 w-4 interactive-icon" />
                    <span>ابدأ المذاكرة الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('subjects')}
                    className="interactive-icon-btn inline-flex items-center gap-2 rounded-2xl bg-[#EBF5FF] dark:bg-blue-950/60 border border-[#007BFF]/20 px-5 py-3.5 text-sm font-extrabold text-[#007BFF] dark:text-sky-300 hover:bg-[#dceeff] dark:hover:bg-blue-950 transition-colors min-h-[48px]"
                  >
                    <Shuffle className="h-4 w-4 interactive-icon" />
                    <span>عجلة المواد</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowShareModal(true)}
                    className="interactive-icon-btn inline-flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-5 py-3.5 text-sm font-bold text-slate-700 dark:text-slate-200 hover:border-[#007BFF] transition-colors min-h-[48px]"
                  >
                    <Share2 className="h-4 w-4 text-[#007BFF] interactive-icon" />
                    <span>مشاركة</span>
                  </button>
                  <PWAInstallButton variant="banner" />
                </div>
              </div>

              <div className="lg:col-span-5 bg-[#EBF5FF]/80 dark:bg-slate-800/40 min-h-[260px] flex items-center justify-center">
                <HeroInteractiveScene
                  imageSrc="/src/assets/images/bassthalk_hero_illustration_1798238261037.jpg"
                  imageAlt="بيئة المذاكرة الجامعية"
                />
              </div>
            </section>

            {/* Primary 4-Page Hub Grid — Every Section Opens in Its Own Dedicated Page */}
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="text-lg sm:text-xl font-black text-[#0F1E36] dark:text-white">
                  أقسام المنصة
                </h2>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  اختر القسم لفتح صفحته الخاصة
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
                <button
                  type="button"
                  onClick={() => navigateTo('subjects')}
                  className="group interactive-icon-btn anim-card-interactive relative overflow-hidden text-right rounded-3xl bg-[#007BFF] text-white p-6 shadow-md shadow-[#007BFF]/20 hover:bg-[#006BE0] flex flex-col justify-between min-h-[180px]"
                >
                  <GeometricCornerMotif color="#FFFFFF" className="absolute -top-8 -left-8 h-32 w-32 opacity-65" />
                  <div className="relative z-10 flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 backdrop-blur-xs">
                      <BookOpen className="h-6 w-6 interactive-icon" />
                    </div>
                    <span className="font-mono-num text-sm font-black text-white/95">
                      {myTermSubjects.length} مواد
                    </span>
                  </div>
                  <div className="relative z-10 space-y-1 pt-5">
                    <h3 className="text-lg font-black">المواد الدراسية</h3>
                    <p className="text-xs text-white/85 flex items-center justify-between gap-2">
                      <span>الشرح التفصيلي وعجلة المواد</span>
                      <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('exams')}
                  className="group interactive-icon-btn anim-card-interactive relative overflow-hidden text-right rounded-3xl border border-[#32B34A]/20 bg-white dark:bg-[#0F172A] p-6 shadow-sm hover:border-[#32B34A] hover:shadow-lg hover:shadow-[#32B34A]/10 flex flex-col justify-between min-h-[180px]"
                >
                  <GeometricCornerMotif color="#32B34A" className="absolute -top-8 -left-8 h-32 w-32 opacity-70" />
                  <div className="relative z-10 flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#32B34A] dark:text-emerald-400">
                      <ClipboardCheck className="h-6 w-6 interactive-icon" />
                    </div>
                    <span className="font-mono-num text-xs font-extrabold text-[#32B34A] dark:text-emerald-400">
                      {myTermQuestionCount.toLocaleString('en-US')} سؤال
                    </span>
                  </div>
                  <div className="relative z-10 space-y-1 pt-5">
                    <h3 className="text-lg font-black text-[#0F1E36] dark:text-white">
                      الأسئلة والامتحانات
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                      <span>6 مستويات وبنك غلطات لكل مادة</span>
                      <ChevronLeft className="h-4 w-4 text-[#32B34A] transition-transform group-hover:-translate-x-1" />
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('textbooks')}
                  className="group interactive-icon-btn anim-card-interactive relative overflow-hidden text-right rounded-3xl bg-[#C8ECFF] dark:bg-[#13284A] text-[#0F1E36] dark:text-white p-6 hover:brightness-95 flex flex-col justify-between min-h-[180px]"
                >
                  <GeometricCornerMotif color="#0D3B8E" className="absolute -top-8 -left-8 h-32 w-32 opacity-60" />
                  <div className="relative z-10 flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/75 dark:bg-sky-900/60 text-[#0D3B8E] dark:text-sky-300">
                      <BookMarked className="h-6 w-6 interactive-icon" />
                    </div>
                    <span className="font-mono-num text-xs font-extrabold text-[#0D3B8E] dark:text-sky-200">
                      {myTextbooks.length} كتاب
                    </span>
                  </div>
                  <div className="relative z-10 space-y-1 pt-5">
                    <h3 className="text-lg font-black">الكتب الدراسية</h3>
                    <p className="text-xs text-[#0D3B8E]/80 dark:text-sky-200/80 flex items-center justify-between gap-2">
                      <span>كتب الترم بصيغة PDF</span>
                      <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigateTo('videos')}
                  className="group interactive-icon-btn anim-card-interactive relative overflow-hidden text-right rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 shadow-sm hover:border-[#007BFF] hover:shadow-lg hover:shadow-[#007BFF]/10 flex flex-col justify-between min-h-[180px]"
                >
                  <GeometricCornerMotif color="#007BFF" className="absolute -top-8 -left-8 h-32 w-32 opacity-70" />
                  <div className="relative z-10 flex items-center justify-between">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EBF5FF] dark:bg-blue-950/60 text-[#007BFF] dark:text-blue-300">
                      <Film className="h-6 w-6 interactive-icon" />
                    </div>
                    <span className="font-mono-num text-xs font-extrabold text-[#007BFF] dark:text-blue-300">
                      {studentVisibleVideos.length} فيديو
                    </span>
                  </div>
                  <div className="relative z-10 space-y-1 pt-5">
                    <h3 className="text-lg font-black text-[#0F1E36] dark:text-white">
                      فيديوهات الشرح
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between gap-2">
                      <span>محاضرات مرئية مخصصة للترم</span>
                      <ChevronLeft className="h-4 w-4 text-[#007BFF] transition-transform group-hover:-translate-x-1" />
                    </p>
                  </div>
                </button>
              </div>
            </section>

            {/* Secondary Clean Shortcut Row */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <button
                type="button"
                onClick={() => navigateTo('aiTutor')}
                className="group interactive-icon-btn anim-card-interactive flex items-center justify-between gap-4 rounded-3xl border border-[#007BFF]/25 dark:border-sky-800/70 bg-gradient-to-l from-[#EBF5FF] to-white dark:from-blue-950/50 dark:to-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] text-right"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25">
                    <Bot className="h-5 w-5 interactive-icon" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-[#0F1E36] dark:text-white">
                      المساعد الذكي
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      اشرح ولخّص المنهج وأسئلة فورية
                    </p>
                  </div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0 text-[#007BFF] transition-transform group-hover:-translate-x-1" />
              </button>

              <button
                type="button"
                onClick={() => navigateTo('grades')}
                className="group interactive-icon-btn anim-card-interactive flex items-center justify-between gap-4 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] text-right"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {studentAveragePercent !== null ? (
                    <InteractiveProgressRing
                      percent={studentAveragePercent}
                      size={44}
                      strokeWidth={4}
                      color="#32B34A"
                      label={`متوسط درجاتك ${studentAveragePercent}%`}
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EBF5FF] dark:bg-blue-950/60 text-[#0D3B8E] dark:text-blue-300">
                      <Award className="h-5 w-5 interactive-icon" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-[#0F1E36] dark:text-white">
                      درجاتي وحسابي
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {allStudentPercents.length > 0
                        ? `متوسط ${allStudentPercents.length} محاولة · تعديل الفرقة`
                        : 'سجل درجاتك وتعديل الفرقة والترم'}
                    </p>
                  </div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#007BFF] transition-transform group-hover:-translate-x-1" />
              </button>

              <button
                type="button"
                onClick={() => navigateTo('chat')}
                className="group interactive-icon-btn anim-card-interactive flex items-center justify-between gap-4 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] text-right"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#32B34A] dark:text-emerald-400">
                    <MessageSquare className="h-5 w-5 interactive-icon" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-[#0F1E36] dark:text-white flex items-center gap-2">
                      <span>محادثة الطلاب</span>
                      {unreadChatCount > 0 && (
                        <span className="font-mono-num text-[11px] font-black text-[#32B34A] dark:text-emerald-400">
                          ({unreadChatCount > 9 ? '9+' : unreadChatCount})
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      نقاش ومذاكرة جماعية مع دفعتك
                    </p>
                  </div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#007BFF] transition-transform group-hover:-translate-x-1" />
              </button>

              <button
                type="button"
                onClick={() => navigateTo('notifications')}
                className="group interactive-icon-btn anim-card-interactive flex items-center justify-between gap-4 rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] text-right"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                    <Bell className="h-5 w-5 interactive-icon" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-extrabold text-[#0F1E36] dark:text-white flex items-center gap-2">
                      <span>الإشعارات والتنبيهات</span>
                      {unreadNotifCount > 0 && (
                        <span className="font-mono-num text-[11px] font-black text-red-600 dark:text-red-400">
                          ({unreadNotifCount})
                        </span>
                      )}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      آخر التحديثات المضافة لفرقتك
                    </p>
                  </div>
                </div>
                <ChevronLeft className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-[#007BFF] transition-transform group-hover:-translate-x-1" />
              </button>
            </section>
          </div>
        )}

        {page === 'subjects' && (
          <SubjectsPage
            student={studentProfile}
            academicYear={studentAcademicYear}
            semester={studentSemester}
            subjects={myTermSubjects}
            textbooks={myTextbooks}
            curriculumExams={myCurriculumExams}
            studentResults={studentResults}
            curriculumExamResults={curriculumExamResults}
            isAdminUser={isAdminUser}
            onSelectCourse={openCourse}
            onSelectCurriculumSubject={(subject) => openCurriculumSubjectPage(subject)}
            onOpenChangeScope={() => navigateTo('grades')}
            onOpenAdminTextbooks={() => {
              setAdminInitialTab('textbooks');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {page === 'exams' && (
          <ExamsPage
            student={studentProfile}
            academicYear={studentAcademicYear}
            semester={studentSemester}
            subjects={myTermSubjects}
            curriculumExams={myCurriculumExams}
            studentResults={studentResults}
            curriculumExamResults={curriculumExamResults}
            latestQuizDraft={latestQuizDraft}
            isAdminUser={isAdminUser}
            onStartTermBank={handleStartTermQuestionBank}
            onStartExam={(exam) => openCurriculumExamPage(exam)}
            onOpenCourse={openCourse}
            onOpenCurriculumSubject={(subject, initialTab) =>
              openCurriculumSubjectPage(subject, initialTab)
            }
            onOpenSavedQuiz={openSavedQuiz}
            onOpenAdminExams={() => {
              setAdminInitialTab('exams');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {page === 'curriculumSubject' && selectedCurriculumSubject && (
          <CurriculumSubjectPage
            subject={selectedCurriculumSubject}
            student={studentProfile}
            textbooks={myTextbooks}
            videos={studentVisibleVideos}
            materials={studentVisibleMaterials}
            exams={myCurriculumExams}
            examResults={curriculumExamResults}
            isAdminUser={isAdminUser}
            initialTab={subjectInitialTab}
            initialOpenMistakes={subjectOpenMistakes}
            onInitialMistakesConsumed={() => setSubjectOpenMistakes(false)}
            onPlayVideo={(vid) => setActiveVideo(vid)}
            onStartExam={(exam, meta) => openCurriculumExamPage(exam, meta)}
            onOpenAdminVideos={() => {
              setAdminInitialTab('videos');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenAdminExams={() => {
              setAdminInitialTab('exams');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenTextbooksPage={() => navigateTo('textbooks')}
            onOpenAdminTextbooks={() => {
              setAdminInitialTab('textbooks');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onBack={() => navigateTo('subjects')}
          />
        )}

        {page === 'examRunner' && activeCurriculumExam && (
          <CurriculumExamRunnerPage
            exam={activeCurriculumExam}
            student={studentProfile}
            meta={examLaunchMeta}
            onResultSaved={(res) =>
              setCurriculumExamResults((prev) =>
                prev.some((r) => r.id === res.id) ? prev : [res, ...prev]
              )
            }
            onBack={() => navigateTo(examReturnPage)}
          />
        )}

        {page === 'course' && (
          <CourseWorkspace
            key={activeCourse.id}
            course={activeCourse}
            student={studentProfile}
            studentResults={studentResults}
            videos={videos.filter(
              (v) => getRecordAcademicYear(v) === 'first' && getRecordSemester(v) === 'term1'
            )}
            materials={materials.filter(
              (m) => getRecordAcademicYear(m) === 'first' && getRecordSemester(m) === 'term1'
            )}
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
            onBack={() => navigateTo('subjects')}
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
            extraCurriculumExams={myCurriculumExams.filter(
              (e) =>
                e.academicYear === 'first' &&
                e.semester === 'term1' &&
                (e.curriculumSubjectId === `y1_t1_${activeCourse.id}` ||
                  e.subjectName.trim().toLowerCase() === activeCourse.name.trim().toLowerCase())
            )}
            extraExamResults={curriculumExamResults}
            onStartExtraExam={(exam) => openCurriculumExamPage(exam)}
          />
        )}

        {page === 'textbooks' && (
          <TextbooksPage
            textbooks={myTextbooks}
            loading={loadingTextbooks}
            student={studentProfile}
            isAdminUser={isAdminUser}
            onOpenAdminTextbooks={() => {
              setAdminInitialTab('textbooks');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {page === 'videos' && (
          <VideosPage
            videos={studentVisibleVideos}
            loading={loadingVideos}
            student={studentProfile}
            isAdminUser={isAdminUser}
            onOpenAdminVideos={() => {
              setAdminInitialTab('videos');
              setPage('admin');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onPlayVideo={(vid) => setActiveVideo(vid)}
          />
        )}

        {page === 'grades' && (
          <StudentGradesPage
            student={studentProfile}
            results={studentResults}
            curriculumResults={curriculumExamResults}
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
            notifications={studentVisibleNotifications}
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
            textbooks={textbooks}
            notifications={notifications}
            examConfigs={examConfigs}
            curriculumExams={curriculumExams}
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

      {/* Quiet Footer (hidden on full-height chat/tutor screens to maximize viewport) */}
      {page !== 'chat' && (
        <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
          <p>
            {INSTITUTE_NAME} · نظم معلومات الأعمال وعلوم إداريه · تطوير:{' '}
            <strong className="text-slate-800 dark:text-slate-200">إسلام</strong> · الدعم الفني واتساب:{' '}
            <span className="font-mono-num" dir="ltr">01070445037</span>
          </p>
        </footer>
      )}

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics <= 15% Viewport Cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-sky-100 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 backdrop-blur-md pb-safe">
        <div className="grid grid-cols-5 h-16 items-center">
          <button
            onClick={() => navigateTo('home')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'home'
                ? 'text-[#007BFF] dark:text-sky-400 font-extrabold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="text-[11px]">الرئيسية</span>
          </button>

          <button
            onClick={() => navigateTo('subjects')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'subjects' || page === 'course' || page === 'curriculumSubject'
                ? 'text-[#007BFF] dark:text-sky-400 font-extrabold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <BookOpen className="h-5 w-5" />
            <span className="text-[11px]">المواد</span>
          </button>

          <button
            onClick={() => navigateTo('exams')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'exams' || page === 'examRunner'
                ? 'text-[#007BFF] dark:text-sky-400 font-extrabold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <ClipboardCheck className="h-5 w-5" />
            <span className="text-[11px]">الامتحانات</span>
          </button>

          <button
            onClick={() => navigateTo('videos')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'videos'
                ? 'text-[#007BFF] dark:text-sky-400 font-extrabold'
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
                ? 'text-[#007BFF] dark:text-sky-400 font-extrabold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Award className="h-5 w-5" />
            <span className="text-[11px]">درجاتي</span>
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
            <div className="flex items-center justify-between gap-3 bg-[#007BFF] dark:bg-[#0264CE] px-5 py-4 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-10 w-10 rounded-full overflow-hidden bg-white/15 ring-2 ring-white/35 shrink-0">
                  <img
                    src="/src/assets/images/institute_books_emblem_1798238261882.jpg"
                    alt={INSTITUTE_SHORT_NAME}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover scale-110"
                  />
                </div>
                <div className="min-w-0">
                  <p className="truncate font-display text-base font-extrabold text-white">
                    {INSTITUTE_SHORT_NAME}
                  </p>
                  <p className="truncate text-[11px] text-white/85 mt-0.5">
                    {studentProfile.fullName} · {ACADEMIC_YEAR_LABELS[studentAcademicYear]} ·{' '}
                    {SEMESTER_LABELS[studentSemester]}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15"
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
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'home'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Home className="h-4 w-4 shrink-0" />
                  <span>الرئيسية</span>
                </button>
                <button
                  onClick={() => navigateTo('subjects')}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'subjects' || page === 'course'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <BookOpen className="h-4 w-4 shrink-0" />
                    <span>المواد الدراسية</span>
                  </span>
                  <span className="font-mono-num text-xs opacity-75">
                    {myTermSubjects.length}
                  </span>
                </button>
                <button
                  onClick={() => navigateTo('exams')}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'exams'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <ClipboardCheck className="h-4 w-4 shrink-0" />
                    <span>الأسئلة والامتحانات</span>
                  </span>
                  <span className="font-mono-num text-xs opacity-75">
                    {myCurriculumExams.length}
                  </span>
                </button>
                <button
                  onClick={() => navigateTo('textbooks')}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'textbooks'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <BookMarked className="h-4 w-4 shrink-0" />
                    <span>الكتب الدراسية (PDF)</span>
                  </span>
                  <span className="font-mono-num text-xs opacity-75">
                    {myTextbooks.length}
                  </span>
                </button>
                <button
                  onClick={() => navigateTo('videos')}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'videos'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Film className="h-4 w-4 shrink-0" />
                    <span>فيديوهات الشرح</span>
                  </span>
                  <span className="font-mono-num text-xs opacity-75">
                    {studentVisibleVideos.length}
                  </span>
                </button>
                <button
                  onClick={() => navigateTo('grades')}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'grades'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Award className="h-4 w-4 shrink-0" />
                  <span>درجاتي وحسابي</span>
                </button>
                <button
                  onClick={() => navigateTo('aiTutor')}
                  className="flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80"
                >
                  <Bot className="h-4 w-4 shrink-0" />
                  <span>المساعد الذكي (شرح وتلخيص)</span>
                </button>
                <button
                  onClick={() => navigateTo('chat')}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'chat'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <MessageSquare className="h-4 w-4 shrink-0" />
                    <span>محادثة الطلاب المباشرة</span>
                  </span>
                  {unreadChatCount > 0 && (
                    <span className="rounded-full bg-[#32B34A] px-2 py-0.5 font-mono-num text-[11px] font-extrabold text-white">
                      {unreadChatCount > 9 ? '9+' : unreadChatCount}
                    </span>
                  )}
                </button>
                <button
                  onClick={() => navigateTo('notifications')}
                  className={`flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'notifications'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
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
                  className={`flex w-full items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-bold transition-colors ${
                    page === 'admin'
                      ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800/80'
                  }`}
                >
                  <Shield className="h-4 w-4 shrink-0" />
                  <span>صفحة الأدمن</span>
                </button>
              </div>

              <div className="space-y-1 border-t border-slate-100 dark:border-slate-800 pt-4">
                <p className="px-2 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  مواد {ACADEMIC_YEAR_LABELS[studentAcademicYear]} · {SEMESTER_LABELS[studentSemester]}
                </p>
                {myTermSubjects.map((subject) => {
                  const interactiveCourse = subject.interactiveSubjectId
                    ? COURSE_MAP[subject.interactiveSubjectId]
                    : null;
                  const isActiveCourse =
                    Boolean(interactiveCourse) &&
                    page === 'course' &&
                    selectedSubjectId === interactiveCourse?.id;
                  return (
                    <button
                      key={subject.id}
                      onClick={() => {
                        setDrawerOpen(false);
                        if (interactiveCourse) {
                          openCourse(interactiveCourse.id);
                        } else {
                          openCurriculumSubjectPage(subject);
                        }
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 text-right text-xs font-bold transition-colors ${
                        isActiveCourse
                          ? 'bg-[#0F2A5F]/10 text-[#0F2A5F] dark:bg-blue-950/60 dark:text-blue-300'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <BookOpen className="h-4 w-4 shrink-0 opacity-75" />
                        <span className="truncate">{subject.name}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Drawer Footer Actions */}
            <div className="border-t border-slate-100 dark:border-slate-800 p-4 space-y-2.5">
              <div className="flex justify-center">
                <PWAInstallButton />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setShowShareModal(true);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-2xl border border-sky-200 dark:border-sky-900 bg-[#EBF5FF] dark:bg-sky-950/40 py-2.5 text-xs font-bold text-[#0D3B8E] dark:text-sky-300"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  مشاركة للدفعة
                </button>
                <button
                  type="button"
                  onClick={() => setDarkMode((d) => !d)}
                  className="flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                  {darkMode ? 'الوضع الفاتح' : 'الوضع الداكن'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-slate-100 dark:bg-slate-800 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950/40 dark:hover:text-red-300 transition-colors"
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

      {/* Subject Picker Modal triggered from Home "ابدأ المذاكرة الآن" (Strictly Student's Year, Semester & Dept) */}
      {showSubjectPicker && (
        <SubjectPickerModal
          academicYear={studentAcademicYear}
          semester={studentSemester}
          department={studentProfile.department}
          subjects={myTermSubjects}
          textbooks={myTextbooks}
          studentResults={studentResults}
          onSelectCourse={openCourse}
          onSelectCurriculumSubject={(subject) => openCurriculumSubjectPage(subject)}
          onClose={() => setShowSubjectPicker(false)}
        />
      )}

      {/* Quick Search Modal triggered from Floating Pill Header Search Button */}
      {showQuickSearch && (
        <QuickSearchModal
          academicYear={studentAcademicYear}
          semester={studentSemester}
          subjects={myTermSubjects}
          textbooks={myTextbooks}
          videos={studentVisibleVideos}
          onSelectSubject={(subject) => {
            if (subject.interactiveSubjectId) {
              openCourse(subject.interactiveSubjectId);
            } else {
              openCurriculumSubjectPage(subject);
            }
          }}
          onSelectTextbooks={() => navigateTo('textbooks')}
          onSelectVideo={(vid) => setActiveVideo(vid)}
          onClose={() => setShowQuickSearch(false)}
        />
      )}

      {/* AI Tutor + Support + WhatsApp Floating Stack (hidden inside full-screen chat/tutor screens) */}
      {page !== 'chat' && (
        <WhatsAppSupportButton
          hideSupportShortcut={page === 'support'}
          onOpenSupportPage={() => navigateTo('support')}
          onOpenAiTutor={() => navigateTo('aiTutor')}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ConfirmProvider>
        <OfflineIndicator />
        <MainApp />
      </ConfirmProvider>
    </ErrorBoundary>
  );
}
