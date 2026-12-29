import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  User,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowRight,
  CheckCircle2,
  Hash,
  Lock,
  LogIn,
  Mail,
  Menu,
  Moon,
  Phone,
  Search,
  ShieldCheck,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useConfirm } from './ConfirmDialog';
import {
  auth,
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  googleProvider,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  ACADEMIC_YEAR_DESCRIPTIONS,
  ACADEMIC_YEAR_LABELS,
  ACADEMIC_YEARS,
  INSTITUTE_NAME,
  INSTITUTE_SHORT_NAME,
  SEMESTER_LABELS,
  SEMESTERS,
} from '../data/curriculum';
import { AcademicYearId, DepartmentId, SemesterId, StudentProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

const HERO_ILLUSTRATION_SRC = '/src/assets/images/bassthalk_hero_illustration_1798238261037.jpg';
const EMBLEM_SRC = '/src/assets/images/institute_books_emblem_1798238261882.jpg';

const HOW_IT_WORKS_STEPS = [
  {
    number: '1',
    title: 'اختار فرقتك وتخصصك',
    description:
      'أول حاجة، بتسجل حسابك وتختار الفرقة الدراسية (الأولى للرابعة) والتيرم والتخصص (نظم معلومات الأعمال أو علوم إداريه) علشان تظهرلك موادك فقط.',
    variant: 'solid' as const,
  },
  {
    number: '2',
    title: 'ذاكر الشرح والكتب الدراسية',
    description:
      'هتلاقي لكل مادة شرح تفصيلي مقسّم لدروس بسيطة، ومعاها الكتب الدراسية بصيغة PDF تفتحها بملء الشاشة، وكمان فيديوهات الشرح المخصصة.',
    variant: 'soft' as const,
  },
  {
    number: '3',
    title: 'حل بنك الأسئلة والامتحانات',
    description:
      'درّب نفسك على أكثر من 1,500 سؤال اختيار من متعدد وصح وغلط مع تصحيح فوري وتوضيح الإجابة الصح ومراجعة أخطائك.',
    variant: 'solid' as const,
  },
  {
    number: '4',
    title: 'تابع درجاتك وتفوقك',
    description:
      'كل امتحان بتحله بيتحفظ في صفحة درجاتك عشان تشوف مستواك وتطورك، وتقدر تتواصل مع زمايلك في محادثة الدفعة المباشرة.',
    variant: 'soft' as const,
  },
];

interface AuthGateProps {
  firebaseUser: User | null;
  studentProfile: StudentProfile | null;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  onProfileSaved: (profile: StudentProfile) => void;
  onUserRefreshed?: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  firebaseUser,
  studentProfile,
  darkMode = false,
  onToggleDarkMode,
  onProfileSaved,
  onUserRefreshed,
}) => {
  const confirm = useConfirm();
  const [portalView, setPortalView] = useState<'landing' | 'auth'>('landing');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [landingMenuOpen, setLandingMenuOpen] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Onboarding 4-part Arabic name state (combined into fullName on save to preserve Firestore schema)
  const initialParts = (firebaseUser?.displayName || '').trim().split(/\s+/).filter(Boolean);
  const [firstName, setFirstName] = useState(initialParts[0]?.slice(0, 12) || '');
  const [secondName, setSecondName] = useState(initialParts[1]?.slice(0, 12) || '');
  const [thirdName, setThirdName] = useState(initialParts[2]?.slice(0, 12) || '');
  const [lastName, setLastName] = useState(initialParts.slice(3).join(' ').slice(0, 12) || '');
  const [phone, setPhone] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [department, setDepartment] = useState<DepartmentId>('mis');
  const [academicYear, setAcademicYear] = useState<AcademicYearId>('first');
  const [semester, setSemester] = useState<SemesterId>('term1');
  const [profileError, setProfileError] = useState('');
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);

  useEffect(() => {
    if (firebaseUser?.displayName && !firstName.trim()) {
      const parts = firebaseUser.displayName.trim().split(/\s+/).filter(Boolean);
      if (parts[0]) setFirstName(parts[0].slice(0, 12));
      if (parts[1]) setSecondName(parts[1].slice(0, 12));
      if (parts[2]) setThirdName(parts[2].slice(0, 12));
      if (parts[3]) setLastName(parts.slice(3).join(' ').slice(0, 12));
    }
  }, [firebaseUser?.displayName, firstName]);

  useEffect(() => {
    void getRedirectResult(auth).catch((err) => {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `النطاق (${window.location.hostname}) غير مضاف في Authorized Domains بلوحة Firebase Auth.`
        );
      } else if (code) {
        setAuthError(`تعذر إتمام الدخول عبر جوجل (${code}).`);
      }
      setPortalView('auth');
    });
  }, []);

  const openAuthView = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setAuthError('');
    setAuthNotice('');
    setLandingMenuOpen(false);
    setPortalView('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthNotice('');
    setShowRedirectFallback(false);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onUserRefreshed?.();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const msg = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-closed-by-user' || msg.includes('popup-closed-by-user')) {
        setAuthError('تم إغلاق نافذة تسجيل الدخول قبل إتمام العملية.');
        setShowRedirectFallback(true);
      } else if (code === 'auth/cancelled-popup-request') {
        setAuthError('تم إلغاء الطلب السابق. اضغط مرة واحدة وانتظر فتح نافذة جوجل.');
      } else if (code === 'auth/popup-blocked' || msg.includes('popup-blocked')) {
        setAuthError('المتصفح منع فتح نافذة جوجل. يمكنك استخدام الدخول بإعادة التوجيه بالأسفل.');
        setShowRedirectFallback(true);
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `النطاق الحالي (${window.location.hostname}) غير مضاف في Authorized Domains بلوحة Firebase Auth.`
        );
      } else if (code === 'auth/network-request-failed') {
        setAuthError('تعذر الاتصال بالإنترنت. تحقق من الشبكة وحاول مجدداً.');
      } else {
        setAuthError(`تعذر تسجيل الدخول عبر جوجل (${code || 'unknown'}).`);
        setShowRedirectFallback(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setAuthError('');
    setBusy(true);
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `النطاق الحالي (${window.location.hostname}) غير مضاف في Authorized Domains بلوحة Firebase Auth.`
        );
      } else {
        setAuthError('تعذر بدء الدخول بإعادة التوجيه. تأكد من الفتح في متصفح Chrome أو Safari.');
      }
      setBusy(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setAuthError('يرجى إدخال البريد الإلكتروني وكلمة المرور.');
      return;
    }
    if (password.length < 6) {
      setAuthError('كلمة المرور يجب أن لا تقل عن 6 أحرف.');
      return;
    }

    setBusy(true);
    try {
      if (authMode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await sendEmailVerification(cred.user);
        setAuthNotice(
          'تم إنشاء الحساب! تم إرسال رابط تفعيل إلى بريدك الإلكتروني. يرجى تأكيد البريد ثم متابعة استكمال البيانات.'
        );
      } else {
        const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
        if (!cred.user.emailVerified) {
          setAuthNotice('يرجى تفعيل بريدك الإلكتروني عبر الرابط المرسل إليك، أو استخدم الدخول بحساب جوجل.');
        }
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'تسجيل الدخول بالبريد وكلمة المرور غير مفعل بعد في إعدادات Firebase Console. يمكنك استخدام الدخول الفوري بحساب جوجل بالأعلى فوراً.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('هذا البريد مسجل بالفعل. انتقل إلى تسجيل الدخول.');
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      } else {
        setAuthError('حدث خطأ أثناء المصادقة. جرب الدخول عبر جوجل أو تأكد من البيانات.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setProfileError('');

    const combinedName = [firstName, secondName, thirdName, lastName]
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ')
      .slice(0, FIELD_LIMITS.FULL_NAME_MAX);
    const trimmedPhone = phone.trim().slice(0, FIELD_LIMITS.PHONE_MAX);
    const trimmedCode = studentCode.trim().slice(0, FIELD_LIMITS.STUDENT_CODE_MAX);
    const userEmail = (firebaseUser.email || '').trim().slice(0, FIELD_LIMITS.EMAIL_MAX);

    if (!firstName.trim() || !secondName.trim()) {
      setProfileError('يرجى إدخال الاسم الأول والاسم الثاني على الأقل.');
      return;
    }
    if (combinedName.length < FIELD_LIMITS.FULL_NAME_MIN) {
      setProfileError('يرجى كتابة اسمك بشكل صحيح.');
      return;
    }
    if (!trimmedPhone || trimmedPhone.length < 8) {
      setProfileError('يرجى إدخال رقم هاتف / واتساب صحيح للتواصل الأكاديمي.');
      return;
    }
    if (!userEmail || userEmail.length < 3) {
      setProfileError('تعذر العثور على بريد إلكتروني مرتبط بالحساب. جرب الدخول عبر جوجل.');
      return;
    }

    setBusy(true);
    const path = `students/${firebaseUser.uid}`;
    try {
      await firebaseUser.getIdToken(true);
      const payload = {
        uid: firebaseUser.uid,
        fullName: combinedName,
        email: userEmail,
        phone: trimmedPhone,
        studentCode: trimmedCode,
        department,
        academicYear,
        semester,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'students', firebaseUser.uid), payload);
      onProfileSaved({
        uid: firebaseUser.uid,
        fullName: combinedName,
        email: userEmail,
        phone: trimmedPhone,
        studentCode: trimmedCode,
        department,
        academicYear,
        semester,
      });
    } catch (error) {
      logFirestoreError(error, OperationType.CREATE, path);
      setProfileError(
        getFriendlyFirestoreErrorMessage(
          error,
          'تعذر حفظ بيانات الطالب في قاعدة البيانات. تأكد من الاتصال وحاول مجدداً.'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  // Screen 2: Bassthalk-style Onboarding Form (4-part Arabic name, cyan icons, progress bar)
  if (firebaseUser && !studentProfile) {
    const filledSteps = [firstName.trim(), secondName.trim(), phone.trim().length >= 8].filter(Boolean).length;
    const progressPct = filledSteps === 3 ? 100 : filledSteps === 2 ? 75 : filledSteps === 1 ? 50 : 30;

    return (
      <div className="min-h-screen bg-[#EBF5FF] dark:bg-[#0B1220] px-3 sm:px-6 py-5 sm:py-8 pb-24 flex justify-center items-start">
        <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-[#0F172A] border border-sky-100 dark:border-slate-800 shadow-lg shadow-sky-900/5 overflow-hidden anim-modal-pop">
          {/* Top Bar inside Card */}
          <div className="flex items-center justify-between gap-3 px-5 sm:px-8 pt-5 pb-3">
            <button
              type="button"
              onClick={async () => {
                const ok = await confirm({
                  title: 'تأكيد تسجيل الخروج وتبديل الحساب',
                  message: 'هل أنت متأكد أنك تريد تسجيل الخروج من هذا الحساب والعودة لصفحة الدخول؟',
                  confirmText: 'نعم، تسجيل الخروج',
                  cancelText: 'إلغاء',
                  tone: 'warning',
                  icon: 'logout',
                });
                if (!ok) return;
                await signOut(auth);
              }}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowRight className="h-4 w-4" />
              <span>تبديل الحساب</span>
            </button>
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF5FF] dark:bg-slate-800 text-amber-500 hover:opacity-90 transition-opacity"
                aria-label="تبديل المظهر"
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4 text-[#007BFF]" />}
              </button>
            )}
          </div>

          {/* Progress Bar (Step 2) */}
          <div className="px-5 sm:px-8 pb-4">
            <div className="flex items-center justify-between text-xs sm:text-sm font-bold mb-2">
              <span className="text-[#00B8C8]">الخطوة الثانية · استكمال البيانات</span>
              <span className="font-mono-num text-slate-700 dark:text-slate-300">{progressPct}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#00B8C8] transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          {/* Brand Emblem + Heading */}
          <div className="px-5 sm:px-8 pt-2 pb-4 text-center space-y-3">
            <div className="inline-flex items-center justify-center gap-3">
              <div className="h-14 w-14 rounded-full overflow-hidden shadow-md shadow-[#007BFF]/20 shrink-0 bg-[#007BFF]">
                <img
                  src={EMBLEM_SRC}
                  alt={INSTITUTE_SHORT_NAME}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover scale-110"
                />
              </div>
              <span className="font-display text-2xl sm:text-3xl font-extrabold text-[#007BFF] dark:text-sky-400">
                {INSTITUTE_SHORT_NAME}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              طلب انشاء حساب :
            </h1>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              ادخل بياناتك بشكل صحيح وهيتفتحلك فوراً كل مواد وكتب وامتحانات فرقتك ({firebaseUser.email})
            </p>
          </div>

          <form onSubmit={handleCompleteProfile} className="px-5 sm:px-8 pb-8 space-y-4">
            {/* 4-Part Arabic Name Inputs matching Bassthalk */}
            {[
              { label: 'الاسم الأول', val: firstName, setter: setFirstName, req: true },
              { label: 'الاسم الثاني', val: secondName, setter: setSecondName, req: true },
              { label: 'الاسم الثالث', val: thirdName, setter: setThirdName, req: false },
              { label: 'الاسم الأخير', val: lastName, setter: setLastName, req: false },
            ].map((field) => (
              <div key={field.label}>
                <div className="relative">
                  <UserIcon className="h-5 w-5 text-[#00B8C8] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    required={field.req}
                    maxLength={12}
                    value={field.val}
                    onChange={(e) => field.setter(e.target.value)}
                    placeholder={field.label}
                    aria-label={field.label}
                    className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 pr-12 pl-4 py-3.5 text-sm sm:text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#00B8C8] focus:ring-2 focus:ring-[#00B8C8]/15 focus:outline-none transition-all"
                  />
                </div>
                <p className="mt-1 px-2 text-[11px] text-slate-400 dark:text-slate-500">
                  بالعربي زي البطاقة، بحد أقصى 12 حرف
                </p>
              </div>
            ))}

            {/* Phone Number */}
            <div className="relative">
              <Phone className="h-5 w-5 text-[#00B8C8] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="tel"
                required
                maxLength={FIELD_LIMITS.PHONE_MAX}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="رقم الهاتف"
                aria-label="رقم الهاتف"
                dir="ltr"
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 pr-12 pl-4 py-3.5 text-sm sm:text-base font-medium text-right font-mono-num text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#00B8C8] focus:ring-2 focus:ring-[#00B8C8]/15 focus:outline-none transition-all"
              />
            </div>

            {/* Student Code (Optional) */}
            <div className="relative">
              <Hash className="h-5 w-5 text-[#00B8C8] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                maxLength={FIELD_LIMITS.STUDENT_CODE_MAX}
                value={studentCode}
                onChange={(e) => setStudentCode(e.target.value)}
                placeholder="كود الطالب / رقم الجلوس (اختياري)"
                aria-label="كود الطالب"
                dir="ltr"
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 pr-12 pl-4 py-3.5 text-sm font-medium text-right font-mono-num text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#00B8C8] focus:ring-2 focus:ring-[#00B8C8]/15 focus:outline-none transition-all"
              />
            </div>

            {/* Academic Year Selector */}
            <div className="pt-1 space-y-2">
              <label className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 px-1">
                السنة الدراسية (الفرقة)
              </label>
              <select
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value as AcademicYearId)}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 px-4 py-3.5 text-sm sm:text-base font-bold text-slate-900 dark:text-white focus:border-[#007BFF] focus:ring-2 focus:ring-[#007BFF]/15 focus:outline-none transition-all"
              >
                {ACADEMIC_YEARS.map((yr) => (
                  <option key={yr} value={yr}>
                    {ACADEMIC_YEAR_LABELS[yr]}
                  </option>
                ))}
              </select>
              <p className="px-2 text-[11px] text-slate-500 dark:text-slate-400">
                {ACADEMIC_YEAR_DESCRIPTIONS[academicYear]}
              </p>
            </div>

            {/* Semester Selector */}
            <div className="pt-1 space-y-2">
              <label className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 px-1">
                الفصل الدراسي (الترم)
              </label>
              <div className="grid grid-cols-2 gap-3">
                {SEMESTERS.map((sem) => (
                  <button
                    key={sem}
                    type="button"
                    onClick={() => setSemester(sem)}
                    className={`rounded-2xl border-2 px-3 py-3 text-center text-sm font-extrabold transition-all ${
                      semester === sem
                        ? 'border-[#007BFF] bg-[#007BFF] text-white shadow-md shadow-[#007BFF]/20'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/50 text-slate-700 dark:text-slate-200 hover:border-[#007BFF]/50'
                    }`}
                  >
                    {SEMESTER_LABELS[sem]}
                  </button>
                ))}
              </div>
              <p className="px-2 text-[11px] text-slate-500 dark:text-slate-400">
                تقدر تبدّل بين الترمين في أي وقت من صفحة «تعديل البيانات».
              </p>
            </div>

            {/* Department Cards */}
            <div className="pt-1 space-y-2">
              <label className="block text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 px-1">
                الشعبة / التخصص
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDepartment('mis')}
                  className={`flex flex-col items-start rounded-2xl border-2 p-4 text-right transition-all ${
                    department === 'mis'
                      ? 'border-[#007BFF] bg-[#EBF5FF] dark:bg-sky-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:border-sky-300'
                  }`}
                >
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                    نظم معلومات الأعمال
                  </span>
                  <span className="mt-1 text-xs font-semibold text-[#007BFF] dark:text-sky-400">
                    BIS · {ACADEMIC_YEAR_LABELS[academicYear]}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setDepartment('admin')}
                  className={`flex flex-col items-start rounded-2xl border-2 p-4 text-right transition-all ${
                    department === 'admin'
                      ? 'border-[#007BFF] bg-[#EBF5FF] dark:bg-sky-950/40'
                      : 'border-slate-200 dark:border-slate-700 hover:border-sky-300'
                  }`}
                >
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                    علوم إداريه
                  </span>
                  <span className="mt-1 text-xs font-semibold text-[#007BFF] dark:text-sky-400">
                    إدارة الأعمال · {ACADEMIC_YEAR_LABELS[academicYear]}
                  </span>
                </button>
              </div>
            </div>

            {profileError && (
              <p className="rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-bold text-red-700 dark:text-red-300">
                {profileError}
              </p>
            )}

            <div className="pt-2">
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#32B34A] py-4 text-base font-extrabold text-white shadow-lg shadow-[#32B34A]/25 hover:bg-[#289A3D] disabled:opacity-60 transition-all"
              >
                <CheckCircle2 className="h-5 w-5" />
                {busy ? 'جاري حفظ الحساب...' : 'تأكيد التسجيل والدخول للمنصة'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  // Screen 1B: Auth Card View (Login / Create Account)
  if (portalView === 'auth') {
    return (
      <div className="min-h-screen bg-[#EBF5FF] dark:bg-[#0B1220] px-3 sm:px-6 py-5 sm:py-8 pb-24 flex justify-center items-start">
        <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-[#0F172A] border border-sky-100 dark:border-slate-800 shadow-lg shadow-sky-900/5 overflow-hidden anim-modal-pop">
          {/* Top Return Pill */}
          <div className="flex items-center justify-between gap-3 px-5 sm:px-8 pt-5 pb-3">
            <button
              type="button"
              onClick={() => setPortalView('landing')}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowRight className="h-4 w-4" />
              <span>الرجوع للرئيسية</span>
            </button>
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#EBF5FF] dark:bg-slate-800 text-amber-500 hover:opacity-90 transition-opacity"
                aria-label="تبديل المظهر"
              >
                {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4 text-[#007BFF]" />}
              </button>
            )}
          </div>

          {/* Progress Bar (Step 1: 30%) */}
          <div className="px-5 sm:px-8 pb-4">
            <div className="flex items-center justify-between text-xs sm:text-sm font-bold mb-2">
              <span className="text-[#00B8C8]">
                {authMode === 'register' ? 'الخطوة الأولى' : 'تسجيل الدخول'}
              </span>
              <span className="font-mono-num text-slate-700 dark:text-slate-300">
                {authMode === 'register' ? '30%' : '100%'}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-[#00B8C8] transition-all duration-300"
                style={{ width: authMode === 'register' ? '30%' : '100%' }}
              />
            </div>
          </div>

          {/* Brand Emblem + Wordmark */}
          <div className="px-5 sm:px-8 pt-2 pb-5 text-center space-y-3">
            <div className="inline-flex items-center justify-center gap-3">
              <div className="h-14 w-14 rounded-full overflow-hidden shadow-md shadow-[#007BFF]/20 shrink-0 bg-[#007BFF]">
                <img
                  src={EMBLEM_SRC}
                  alt={INSTITUTE_SHORT_NAME}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover scale-110"
                />
              </div>
              <span className="font-display text-2xl sm:text-3xl font-extrabold text-[#007BFF] dark:text-sky-400">
                {INSTITUTE_SHORT_NAME}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
              {authMode === 'register' ? 'طلب انشاء حساب :' : 'تسجيل دخول الطالب :'}
            </h1>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {authMode === 'register'
                ? 'سجّل حسابك بسرعة علشان توصل لموادك والكتب الدراسية وبنك الأسئلة في لحظة.'
                : `أهلاً بك مجدداً في منصة ${INSTITUTE_NAME} — ادخل إلى حسابك لمتابعة المذاكرة.`}
            </p>

            <p className="text-xs sm:text-sm font-medium text-slate-600 dark:text-slate-300 pt-1">
              {authMode === 'register' ? (
                <>
                  يوجد لديك حساب بالفعل؟{' '}
                  <button
                    type="button"
                    onClick={() => openAuthView('login')}
                    className="font-extrabold text-[#007BFF] dark:text-sky-400 hover:underline"
                  >
                    ادخل إلى حسابك الآن !
                  </button>
                </>
              ) : (
                <>
                  ليس لديك حساب بعد؟{' '}
                  <button
                    type="button"
                    onClick={() => openAuthView('register')}
                    className="font-extrabold text-[#007BFF] dark:text-sky-400 hover:underline"
                  >
                    أنشئ حساب جديد الآن !
                  </button>
                </>
              )}
            </p>
          </div>

          <div className="px-5 sm:px-8 pb-8 space-y-5">
            {/* Fast Google Auth */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="flex w-full items-center justify-center gap-3 rounded-2xl bg-[#007BFF] px-4 py-4 text-sm sm:text-base font-extrabold text-white shadow-lg shadow-[#007BFF]/25 hover:bg-[#0066DB] disabled:opacity-60 transition-all"
              >
                <ShieldCheck className="h-5 w-5 text-amber-200 shrink-0" />
                <span>
                  {authMode === 'login'
                    ? 'الدخول السريع بحساب جوجل (Google)'
                    : 'إنشاء حساب فوري عبر جوجل (Google)'}
                </span>
              </button>
              <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">
                الطريقة الأسرع — يتفعل حسابك تلقائياً وتختار فرقتك والتيرم في الخطوة التالية
              </p>
              {showRedirectFallback && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleRedirectSignIn()}
                  className="w-full rounded-2xl border border-[#007BFF]/30 bg-[#EBF5FF] dark:bg-sky-950/30 py-2.5 text-xs font-extrabold text-[#007BFF] dark:text-sky-300 hover:bg-sky-100 transition-colors"
                >
                  الدخول البديل عبر إعادة التوجيه (مناسب للموبايل)
                </button>
              )}
            </div>

            <div className="relative flex items-center">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="mx-3 text-xs font-semibold text-slate-400">أو بالبريد الإلكتروني</span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-4">
              <div className="relative">
                <Mail className="h-5 w-5 text-[#00B8C8] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="البريد الإلكتروني"
                  aria-label="البريد الإلكتروني"
                  dir="ltr"
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 pr-12 pl-4 py-3.5 text-sm sm:text-base font-medium text-right text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#00B8C8] focus:ring-2 focus:ring-[#00B8C8]/15 focus:outline-none transition-all"
                />
              </div>

              <div className="relative">
                <Lock className="h-5 w-5 text-[#00B8C8] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="كلمة المرور"
                  aria-label="كلمة المرور"
                  dir="ltr"
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 pr-12 pl-4 py-3.5 text-sm sm:text-base font-medium text-right text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#00B8C8] focus:ring-2 focus:ring-[#00B8C8]/15 focus:outline-none transition-all"
                />
              </div>

              {authError && (
                <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-3.5 text-xs font-semibold leading-relaxed text-red-700 dark:text-red-300">
                  {authError}
                </div>
              )}

              {authNotice && (
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 p-3.5 text-xs font-semibold leading-relaxed text-emerald-800 dark:text-emerald-200">
                  {authNotice}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#32B34A] py-4 text-base font-extrabold text-white shadow-lg shadow-[#32B34A]/25 hover:bg-[#289A3D] disabled:opacity-60 transition-all"
              >
                <span>
                  {busy
                    ? 'جاري المعالجة...'
                    : authMode === 'login'
                    ? 'دخول إلى حسابي'
                    : 'متابعة إنشاء الحساب'}
                </span>
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Screen 1A: Bassthalk-inspired Landing Page (Floating blue pill bar + Hero + "إزاي المنصة بتشتغل؟")
  return (
    <div className="min-h-screen bg-[#EBF5FF] dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Floating Electric Blue Pill Header */}
      <div className="sticky top-0 z-30 w-full px-3 pt-3 sm:px-6">
        <header className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 rounded-full bg-[#007BFF] dark:bg-[#0264CE] px-4 sm:px-6 shadow-lg shadow-[#007BFF]/25">
          {/* Right (RTL start): Hamburger menu */}
          <button
            type="button"
            onClick={() => setLandingMenuOpen(true)}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15 transition-colors"
            aria-label="فتح القائمة"
          >
            <Menu className="h-6 w-6" />
          </button>

          {/* Center: Emblem + Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 min-w-0"
          >
            <div className="h-10 w-10 rounded-full overflow-hidden bg-white/15 shrink-0 ring-2 ring-white/40">
              <img
                src={EMBLEM_SRC}
                alt={`شعار ${INSTITUTE_SHORT_NAME}`}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover scale-110"
              />
            </div>
            <span className="font-display text-lg sm:text-xl font-extrabold text-white whitespace-nowrap truncate">
              {INSTITUTE_SHORT_NAME}
            </span>
          </button>

          {/* Left (RTL end): Circular grey action + Yellow Sun theme toggle */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openAuthView('login')}
              className="hidden sm:inline-flex h-10 items-center gap-1.5 rounded-full bg-white/15 px-4 text-xs font-extrabold text-white hover:bg-white/25 transition-colors whitespace-nowrap"
            >
              <LogIn className="h-4 w-4" />
              <span>دخول الطالب</span>
            </button>
            <button
              type="button"
              onClick={() => openAuthView('login')}
              className="flex sm:hidden h-10 w-10 items-center justify-center rounded-full bg-[#DCE6F1] text-slate-800 hover:bg-white transition-colors"
              aria-label="دخول أو بحث"
              title="دخول الطالب"
            >
              <Search className="h-4 w-4" />
            </button>
            {onToggleDarkMode && (
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="flex h-10 w-10 items-center justify-center rounded-full text-yellow-300 hover:bg-white/15 transition-colors"
                aria-label="تبديل الوضع الليلي"
                title="تبديل المظهر"
              >
                {darkMode ? <Moon className="h-5 w-5 text-white" /> : <Sun className="h-5 w-5" />}
              </button>
            )}
          </div>
        </header>
      </div>

      {/* Hero Section */}
      <section className="mx-auto w-full max-w-4xl px-5 pt-10 sm:pt-14 pb-8 text-center flex flex-col items-center">
        <h1 className="font-display text-3xl sm:text-5xl md:text-6xl font-extrabold leading-[1.3] text-slate-900 dark:text-white text-balance">
          منصة متكاملة بها كل ما يحتاجه{' '}
          <span className="text-[#0D3B8E] dark:text-sky-400">الطالب ليتفوق</span>
        </h1>

        <p className="mt-5 max-w-xl text-sm sm:text-lg leading-relaxed text-slate-600 dark:text-slate-300 font-medium">
          منصة {INSTITUTE_NAME} بتساعدك تذاكر صح، توصل لكل موادك والكتب الدراسية، وتحل بنك الأسئلة للفرق الأربع بكل سهولة وراحة.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => openAuthView('register')}
            className="rounded-2xl bg-[#32B34A] px-10 py-4 text-base sm:text-lg font-extrabold text-white shadow-lg shadow-[#32B34A]/30 hover:bg-[#289A3D] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            ابدأ رحلتك
          </button>
          <button
            type="button"
            onClick={() => openAuthView('login')}
            className="rounded-2xl border-2 border-[#007BFF]/25 bg-white/90 dark:bg-slate-800/90 px-6 py-4 text-sm sm:text-base font-extrabold text-[#0D3B8E] dark:text-sky-300 hover:border-[#007BFF] transition-all whitespace-nowrap"
          >
            تسجيل الدخول
          </button>
        </div>

        <div className="mt-8 w-full max-w-2xl overflow-hidden rounded-3xl">
          <img
            src={HERO_ILLUSTRATION_SRC}
            alt={INSTITUTE_NAME}
            referrerPolicy="no-referrer"
            className="w-full h-auto object-cover mix-blend-multiply dark:mix-blend-normal dark:rounded-3xl"
          />
        </div>
      </section>

      {/* "إزاي المنصة بتشتغل؟" Numbered Alternating Cards */}
      <section
        id="how-it-works"
        className="w-full bg-white dark:bg-[#0F172A] pt-14 pb-20 px-4 sm:px-6 border-t border-sky-100 dark:border-slate-800"
      >
        <div className="mx-auto max-w-4xl">
          <div className="text-center max-w-xl mx-auto mb-10 sm:mb-12">
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white leading-snug">
              إزاي {INSTITUTE_SHORT_NAME}
              <br />
              بتشتغل؟
            </h2>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-slate-600 dark:text-slate-300">
              كل خطوة في المنصة معمولة علشان تخلّي رحلتك الدراسية أسهل وأوضح:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {HOW_IT_WORKS_STEPS.map((step) => {
              const isSolid = step.variant === 'solid';
              return (
                <article
                  key={step.number}
                  className={`rounded-3xl p-6 sm:p-7 flex flex-col justify-between min-h-[210px] transition-transform duration-200 hover:-translate-y-1 ${
                    isSolid
                      ? 'bg-[#007BFF] text-white shadow-lg shadow-[#007BFF]/20'
                      : 'bg-[#C8ECFF] text-slate-900 dark:bg-[#13284A] dark:text-white'
                  }`}
                >
                  <span
                    className={`font-display text-5xl font-extrabold leading-none ${
                      isSolid ? 'text-white' : 'text-slate-900 dark:text-sky-300'
                    }`}
                  >
                    {step.number}
                  </span>
                  <div className="mt-6 space-y-2">
                    <h3 className="text-xl font-extrabold">{step.title}</h3>
                    <p
                      className={`text-sm leading-relaxed ${
                        isSolid ? 'text-white/95' : 'text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {step.description}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>

          <div className="mt-10 text-center space-y-4">
            <button
              type="button"
              onClick={() => openAuthView('register')}
              className="rounded-2xl bg-[#32B34A] px-10 py-4 text-base font-extrabold text-white shadow-lg shadow-[#32B34A]/25 hover:bg-[#289A3D] transition-all"
            >
              سجّل الآن وابدأ المذاكرة
            </button>
            <div className="flex justify-center pt-1">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-[#EBF5FF] dark:bg-[#0B1220] border-t border-sky-100 dark:border-slate-800 py-6 px-4 text-center text-xs text-slate-600 dark:text-slate-400">
        {INSTITUTE_NAME} · نظم معلومات الأعمال وعلوم إداريه · تطوير: إسلام
      </footer>

      {/* Slide-over Landing Drawer */}
      {landingMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-start bg-slate-950/55 backdrop-blur-xs anim-backdrop"
          onClick={() => setLandingMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="قائمة المنصة"
        >
          <aside
            className="flex h-full w-72 max-w-[82vw] flex-col bg-white dark:bg-[#0F172A] shadow-2xl anim-drawer-rtl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between bg-[#007BFF] px-5 py-4 text-white">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-full overflow-hidden bg-white/20 shrink-0">
                  <img
                    src={EMBLEM_SRC}
                    alt={INSTITUTE_SHORT_NAME}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover scale-110"
                  />
                </div>
                <span className="truncate font-display text-base font-extrabold">
                  {INSTITUTE_SHORT_NAME}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLandingMenuOpen(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15"
                aria-label="إغلاق القائمة"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 p-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setLandingMenuOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="w-full rounded-2xl px-4 py-3 text-right text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-[#EBF5FF] dark:hover:bg-slate-800"
              >
                الصفحة الرئيسية
              </button>
              <a
                href="#how-it-works"
                onClick={() => setLandingMenuOpen(false)}
                className="block w-full rounded-2xl px-4 py-3 text-right text-sm font-bold text-slate-800 dark:text-slate-100 hover:bg-[#EBF5FF] dark:hover:bg-slate-800"
              >
                إزاي المنصة بتشتغل؟
              </a>
              <button
                type="button"
                onClick={() => openAuthView('login')}
                className="w-full rounded-2xl px-4 py-3 text-right text-sm font-bold text-[#007BFF] dark:text-sky-400 hover:bg-[#EBF5FF] dark:hover:bg-slate-800"
              >
                تسجيل دخول الطالب
              </button>
              <button
                type="button"
                onClick={() => openAuthView('register')}
                className="w-full rounded-2xl bg-[#32B34A] px-4 py-3 text-center text-sm font-extrabold text-white hover:bg-[#289A3D] mt-2"
              >
                طلب إنشاء حساب جديد
              </button>
            </div>

            <div className="border-t border-slate-100 dark:border-slate-800 p-4 flex justify-center">
              <PWAInstallButton />
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
