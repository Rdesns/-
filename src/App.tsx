import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { collection, doc, getDoc, limit, onSnapshot, query, where } from 'firebase/firestore';
import {
  Award,
  BookOpen,
  ChevronLeft,
  Film,
  GraduationCap,
  Home,
  LogOut,
  Moon,
  Share2,
  Shield,
  Sun,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthGate } from './components/AuthGate';
import { CourseWorkspace } from './components/CourseWorkspace';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SharePlatformModal } from './components/SharePlatformModal';
import { StudentGradesPage } from './components/StudentGradesPage';
import { VideoPlayerModal } from './components/VideoPlayerModal';
import { VideosPage } from './components/VideosPage';
import { WhatsAppSupportButton } from './components/WhatsAppSupportButton';
import { COURSES, DEPARTMENT_LABELS } from './data/subjects';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  QuizResultRecord,
  StudentProfile,
  StudyMaterial,
  SubjectId,
  VideoLecture,
} from './types';

type PageView = 'home' | 'course' | 'videos' | 'grades' | 'admin';

function MainApp() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [, setAuthRefreshTick] = useState(0);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState('');

  const [page, setPage] = useState<PageView>('home');
  const [selectedSubjectId, setSelectedSubjectId] = useState<SubjectId>('law');

  const [studentResults, setStudentResults] = useState<QuizResultRecord[]>([]);
  const [videos, setVideos] = useState<VideoLecture[]>([]);
  const [materials, setMaterials] = useState<StudyMaterial[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(false);
  const [activeVideo, setActiveVideo] = useState<VideoLecture | null>(null);
  const [showShareModal, setShowShareModal] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<
    'students' | 'grades' | 'videos' | 'materials' | 'admins' | 'announcement'
  >('students');
  const [adminMaterialSubject, setAdminMaterialSubject] = useState<SubjectId>('law');
  const [announcement, setAnnouncement] = useState<{ message: string; active: boolean } | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);

  useEffect(() => {
    if (!authReady || !firebaseUser) {
      setAnnouncement(null);
      return;
    }
    const unsub = onSnapshot(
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
    return unsub;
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
        setVideos([]);
        setMaterials([]);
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

    return () => {
      unsubResults();
      unsubVideos();
      unsubMaterials();
    };
  }, [authReady, currentUid, hasStudentProfile]);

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
              onClick={() => void signOut(auth)}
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

  const activeCourse = COURSES.find((c) => c.id === selectedSubjectId) || COURSES[0];

  const openCourse = (subjectId: SubjectId) => {
    setSelectedSubjectId(subjectId);
    setPage('course');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24 md:pb-10 flex flex-col">
      {/* 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 md:px-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            onClick={() => setPage('home')}
            className="text-lg font-extrabold tracking-tight text-[#0F2A5F] dark:text-white whitespace-nowrap shrink-0"
          >
            أكاديمية أوسيم
          </button>

          {/* Zone 2: Concise Single-Line Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600 dark:text-slate-300">
            <button
              onClick={() => setPage('home')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'home' || page === 'course'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              المواد الدراسية
            </button>
            <button
              onClick={() => setPage('videos')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'videos'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              فيديوهات الشرح
            </button>
            <button
              onClick={() => setPage('grades')}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'grades'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              درجاتي وحسابي
            </button>
            <button
              onClick={() => {
                setAdminInitialTab('students');
                setPage('admin');
              }}
              className={`whitespace-nowrap shrink-0 transition-colors hover:text-[#0F2A5F] dark:hover:text-white ${
                page === 'admin'
                  ? 'text-[#0F2A5F] dark:text-white underline underline-offset-8 decoration-2'
                  : ''
              }`}
            >
              صفحة الأدمن
            </button>
          </nav>

          {/* Zone 3: Single Primary Action Cluster */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowShareModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              title="مشاركة رابط المنصة مع الدفعة"
            >
              <Share2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">مشاركة للدفعة</span>
            </button>
            <PWAInstallButton />
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="تبديل الوضع الليلي"
              title="تبديل المظهر"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              onClick={() => signOut(auth)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">خروج</span>
            </button>
          </div>
        </div>
      </header>

      {/* Platform Announcement Banner */}
      {announcement?.active && announcement?.message?.trim() && (
        <div className="border-b border-amber-300 dark:border-amber-800 bg-gradient-to-r from-amber-400 via-amber-500 to-orange-400 text-slate-950 px-4 py-2.5 shadow-sm">
          <div className="mx-auto flex max-w-7xl items-center justify-center gap-2.5 text-center text-xs md:text-sm font-bold">
            <span className="shrink-0 rounded-md bg-slate-950 px-2 py-0.5 text-[11px] font-extrabold text-amber-300">
              إشعار هام
            </span>
            <span className="leading-relaxed">{announcement.message}</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8">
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
                    اختر أي مادة للوصول الفوري إلى الشرح التفصيلي، الملخصات المركزة، فيديوهات الشرح المدمجة، وبنوك الأسئلة المتدرجة (سهل · متوسط · صعب · امتحان فاينل).
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    onClick={() => openCourse('law')}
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

            {/* Full-Width 4-Column KPI Strip */}
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">مواد الترم المقررة</p>
                <p className="mt-2 font-mono-num text-2xl font-extrabold text-slate-900 dark:text-white">
                  5 مواد
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <p className="text-xs text-slate-500 dark:text-slate-400">بنك الأسئلة المتدرج</p>
                <p className="mt-2 font-mono-num text-2xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                  400 سؤال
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
                      className="group text-right rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm hover:border-[#0F2A5F] dark:hover:border-blue-500 transition-all flex flex-col justify-between"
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
                          {course.lessons.length} محاضرات · {course.summaries.length} ملخصات · 80 سؤالاً
                        </span>
                        <span className="inline-flex items-center gap-1 font-bold text-[#0F2A5F] dark:text-blue-400 shrink-0">
                          {bestPercent !== null ? `أعلى درجة ${bestPercent}%` : 'دخول المادة'}
                          <ChevronLeft className="h-4 w-4" />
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
            onBack={() => setPage('home')}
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

        {page === 'admin' && (
          <AdminDashboard
            firebaseUser={firebaseUser}
            videos={videos}
            materials={materials}
            initialTab={adminInitialTab}
            initialMaterialSubject={adminMaterialSubject}
            onVideosChanged={() => {}}
            onMaterialsChanged={() => {}}
            onPlayVideo={(vid) => setActiveVideo(vid)}
            onOpenShare={() => setShowShareModal(true)}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-5 px-4 text-center text-xs text-slate-500 dark:text-slate-400">
        <p>
          أكاديمية أوسيم · المعهد العالي للعلوم الإدارية بأوسيم · تطوير: <strong className="text-slate-800 dark:text-slate-200">إسلام</strong> · الدعم الفني واتساب: <span className="font-mono-num" dir="ltr">01070445037</span>
        </p>
      </footer>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics <= 15% Viewport Cap) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md pb-safe">
        <div className="grid grid-cols-4 h-16 items-center">
          <button
            onClick={() => setPage('home')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'home' || page === 'course'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Home className="h-5 w-5" />
            <span className="text-[10px]">المواد</span>
          </button>

          <button
            onClick={() => setPage('videos')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'videos'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Film className="h-5 w-5" />
            <span className="text-[10px]">الفيديوهات</span>
          </button>

          <button
            onClick={() => setPage('grades')}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'grades'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Award className="h-5 w-5" />
            <span className="text-[10px]">درجاتي</span>
          </button>

          <button
            onClick={() => {
              setAdminInitialTab('students');
              setPage('admin');
            }}
            className={`flex flex-col items-center justify-center gap-1 min-h-[44px] ${
              page === 'admin'
                ? 'text-[#0F2A5F] dark:text-blue-400 font-bold'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <Shield className="h-5 w-5" />
            <span className="text-[10px]">الأدمن</span>
          </button>
        </div>
      </nav>

      {/* Embedded Video Server Modal */}
      {activeVideo && (
        <VideoPlayerModal video={activeVideo} onClose={() => setActiveVideo(null)} />
      )}

      {/* Share Platform with Batch Modal */}
      {showShareModal && (
        <SharePlatformModal onClose={() => setShowShareModal(false)} />
      )}

      {/* WhatsApp Support Floating Icon */}
      <WhatsAppSupportButton />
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
