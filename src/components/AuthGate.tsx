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
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import {
  auth,
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  googleProvider,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { DepartmentId, StudentProfile } from '../types';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  firebaseUser: User | null;
  studentProfile: StudentProfile | null;
  onProfileSaved: (profile: StudentProfile) => void;
  onUserRefreshed?: () => void;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  firebaseUser,
  studentProfile,
  onProfileSaved,
  onUserRefreshed,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Onboarding state (shown after Firebase auth if profile doc doesn't exist yet)
  const [fullName, setFullName] = useState(firebaseUser?.displayName || '');
  const [phone, setPhone] = useState('');
  const [studentCode, setStudentCode] = useState('');
  const [department, setDepartment] = useState<DepartmentId>('mis');
  const [profileError, setProfileError] = useState('');
  const [verifyNotice, setVerifyNotice] = useState('');
  const [verifyingBusy, setVerifyingBusy] = useState(false);
  const [showRedirectFallback, setShowRedirectFallback] = useState(false);

  useEffect(() => {
    if (firebaseUser?.displayName && !fullName.trim()) {
      setFullName(firebaseUser.displayName);
    }
  }, [firebaseUser?.displayName, fullName]);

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
    });
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setAuthNotice('');
    setShowRedirectFallback(false);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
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
          'تم إنشاء الحساب! تم إرسال رابط تفعيل إلى بريدك الإلكتروني. يرجى تأكيد البريد ثم تحديث الصفحة أو استخدم الدخول السريع بجوجل.'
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
          'تسجيل الدخول بالبريد وكلمة المرور غير مفعل بعد في إعدادات Firebase Console. يمكنك استخدام الدخول الفوري بحساب جوجل بالأعلى فوراً، أو تفعيل Email/Password من لوحة Firebase.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('هذا البريد مسجل بالفعل. انتقل إلى تبويب تسجيل الدخول.');
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      } else {
        setAuthError('حدث خطأ أثناء المصادقة. جرب الدخول عبر جوجل أو تأكد من البيانات.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerification = async () => {
    if (!firebaseUser) return;
    setVerifyingBusy(true);
    setVerifyNotice('');
    setProfileError('');
    try {
      await firebaseUser.reload();
      await firebaseUser.getIdToken(true);
      onUserRefreshed?.();
      if (auth.currentUser?.emailVerified) {
        setVerifyNotice('تم تفعيل البريد بنجاح! يمكنك الآن إكمال التسجيل.');
      } else {
        setVerifyNotice('لم يتم تأكيد التفعيل بعد. افتح الرابط المرسل لبريدك ثم اضغط تحديث.');
      }
    } catch {
      setVerifyNotice('تعذر التحقق من حالة التفعيل حالياً. حاول بعد لحظات.');
    } finally {
      setVerifyingBusy(false);
    }
  };

  const handleResendVerification = async () => {
    if (!firebaseUser) return;
    setVerifyingBusy(true);
    setVerifyNotice('');
    try {
      await sendEmailVerification(firebaseUser);
      setVerifyNotice('تمت إعادة إرسال رابط التفعيل إلى بريدك الإلكتروني.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/too-many-requests') {
        setVerifyNotice('تم إرسال عدة طلبات متتالية. انتظر دقيقة ثم حاول مجدداً.');
      } else {
        setVerifyNotice('تعذر إرسال رسالة التفعيل حالياً.');
      }
    } finally {
      setVerifyingBusy(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setProfileError('');

    const trimmedName = fullName.trim().slice(0, FIELD_LIMITS.FULL_NAME_MAX);
    const trimmedPhone = phone.trim().slice(0, FIELD_LIMITS.PHONE_MAX);
    const trimmedCode = studentCode.trim().slice(0, FIELD_LIMITS.STUDENT_CODE_MAX);
    const userEmail = (firebaseUser.email || '').trim().slice(0, FIELD_LIMITS.EMAIL_MAX);

    if (trimmedName.length < FIELD_LIMITS.FULL_NAME_MIN) {
      setProfileError('يرجى كتابة اسمك بالكامل (حرفان على الأقل).');
      return;
    }
    if (!trimmedPhone || trimmedPhone.length < 8) {
      setProfileError('يرجى إدخال رقم هاتف/واتساب صحيح للتواصل الأكاديمي.');
      return;
    }
    if (!userEmail || userEmail.length < 3) {
      setProfileError('تعذر العثور على بريد إلكتروني مرتبط بالحساب. جرب الدخول عبر جوجل.');
      return;
    }
    if (!firebaseUser.emailVerified) {
      setProfileError('يرجى تفعيل بريدك الإلكتروني أولاً أو تسجيل الدخول بحساب جوجل مفعل.');
      return;
    }

    setBusy(true);
    const path = `students/${firebaseUser.uid}`;
    try {
      await firebaseUser.getIdToken(true);
      const payload = {
        uid: firebaseUser.uid,
        fullName: trimmedName,
        email: userEmail,
        phone: trimmedPhone,
        studentCode: trimmedCode,
        department,
        academicYear: 'first' as const,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'students', firebaseUser.uid), payload);
      onProfileSaved({
        uid: firebaseUser.uid,
        fullName: trimmedName,
        email: userEmail,
        phone: trimmedPhone,
        studentCode: trimmedCode,
        department,
        academicYear: 'first',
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

  // Screen 2: Authenticated user needs to complete Student Profile (Name, Phone, Department)
  if (firebaseUser && !studentProfile) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 md:p-10 shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#0F2A5F] text-white">
                <GraduationCap className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-lg md:text-xl font-bold text-slate-900 dark:text-white">
                  استكمال بيانات الطالب — الفرقة الأولى
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  المعهد العالي للعلوم الإدارية بأوسيم · {firebaseUser.email}
                </p>
              </div>
            </div>
            <button
              onClick={() => signOut(auth)}
              className="text-xs font-semibold text-slate-500 hover:text-red-600 dark:text-slate-400 whitespace-nowrap"
            >
              تبديل الحساب
            </button>
          </div>

          {!firebaseUser.emailVerified && (
            <div className="mt-5 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-900 dark:text-amber-200 leading-relaxed space-y-3">
              <p>
                حسابك غير مفعل بالبريد الإلكتروني بعد. افتح رسالة التفعيل في بريدك ثم اضغط على زر التحقق أدناه، أو استخدم تسجيل الدخول السريع بحساب جوجل.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={verifyingBusy}
                  onClick={() => void handleCheckVerification()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${verifyingBusy ? 'animate-spin' : ''}`} />
                  تحقق من التفعيل الآن
                </button>
                <button
                  type="button"
                  disabled={verifyingBusy}
                  onClick={() => void handleResendVerification()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-amber-900 dark:text-amber-200 hover:bg-amber-100/60 disabled:opacity-60"
                >
                  إعادة إرسال رابط التفعيل
                </button>
              </div>
              {verifyNotice && (
                <p className="font-semibold text-[#0F2A5F] dark:text-blue-300">{verifyNotice}</p>
              )}
            </div>
          )}

          <form onSubmit={handleCompleteProfile} className="mt-6 space-y-5">
            <div>
              <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                الاسم بالكامل (بالعربية)
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.FULL_NAME_MAX}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="مثال: أحمد محمد محمود علي"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  رقم الهاتف / الواتساب
                </label>
                <div className="relative">
                  <Phone className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="tel"
                    required
                    maxLength={FIELD_LIMITS.PHONE_MAX}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="010xxxxxxxx"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-3 text-sm text-slate-900 dark:text-white text-right font-mono-num focus:border-[#0F2A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                  كود الطالب / رقم الجلوس (اختياري)
                </label>
                <input
                  type="text"
                  maxLength={FIELD_LIMITS.STUDENT_CODE_MAX}
                  value={studentCode}
                  onChange={(e) => setStudentCode(e.target.value)}
                  placeholder="مثال: 2026045"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm text-slate-900 dark:text-white text-right font-mono-num focus:border-[#0F2A5F] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 dark:text-slate-200 mb-2">
                اختر الشعبة الدراسية (الفرقة الأولى)
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDepartment('mis')}
                  className={`flex flex-col items-start rounded-xl border p-4 text-right transition-all ${
                    department === 'mis'
                      ? 'border-[#0F2A5F] bg-[#0F2A5F]/5 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    شعبة نظم معلومات إدارية
                  </span>
                  <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    MIS · الفرقة الأولى
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setDepartment('admin')}
                  className={`flex flex-col items-start rounded-xl border p-4 text-right transition-all ${
                    department === 'admin'
                      ? 'border-[#0F2A5F] bg-[#0F2A5F]/5 dark:border-blue-500 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    شعبة علوم إدارية
                  </span>
                  <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    إدارة الأعمال · الفرقة الأولى
                  </span>
                </button>
              </div>
            </div>

            {profileError && (
              <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
                {profileError}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-3.5 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
            >
              <CheckCircle2 className="h-4 w-4" />
              {busy ? 'جاري حفظ الحساب...' : 'تأكيد التسجيل والدخول للمنصة'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  // Screen 1: Main Login / Register Portal
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 md:px-8">
        <div className="flex items-center gap-3">
          <img
            src="/src/assets/images/app_emblem_icon_1797197700590.jpg"
            alt="شعار أكاديمية أوسيم"
            referrerPolicy="no-referrer"
            className="h-10 w-10 rounded-xl object-cover border border-slate-200 dark:border-slate-800"
          />
          <span className="text-base md:text-lg font-extrabold text-slate-900 dark:text-white whitespace-nowrap">
            أكاديمية أوسيم
          </span>
        </div>
        <PWAInstallButton />
      </div>

      <main className="mx-auto flex-1 w-full max-w-6xl px-4 py-6 md:px-8 flex items-center">
        <div className="grid w-full grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Right / Editorial Hero Column */}
          <div className="lg:col-span-6 flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
            <div className="relative h-56 sm:h-72 lg:h-80 w-full overflow-hidden bg-slate-900">
              <img
                src="/src/assets/images/hero_campus_academy_1797197700648.jpg"
                alt="قاعة محاضرات المعهد العالي للعلوم الإدارية بأوسيم"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
              <div className="absolute bottom-5 right-5 left-5 text-white">
                <p className="text-xs font-medium text-amber-300">
                  المعهد العالي للعلوم الإدارية بأوسيم · الفرقة الأولى
                </p>
                <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold leading-snug text-balance">
                  بوابة المذاكرة الشاملة لشعبتي نظم والعلوم الإدارية
                </h1>
              </div>
            </div>

            <div className="p-6 md:p-8 space-y-5 flex-1 flex flex-col justify-between">
              <p className="text-sm md:text-base leading-relaxed text-slate-600 dark:text-slate-300">
                منصة متكاملة صُممت خصيصاً لطلبة الفرقة الأولى لتجميع شرح المواد الخمس، الملخصات المركزة، فيديوهات الشرح المدمجة، وبنك أسئلة متدرج الصعوبة حتى امتحان الفاينل.
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 border-t border-slate-100 dark:border-slate-800 pt-5">
                <div>
                  <p className="font-mono-num text-xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                    5
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    مواد الترم كاملة
                  </p>
                </div>
                <div>
                  <p className="font-mono-num text-xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                    400+
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    سؤال متدرج وفاينل
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="font-mono-num text-xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                    20
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    سؤالاً بكل اختبار
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Left / Auth Form Column */}
          <div className="lg:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 md:p-8 shadow-sm flex flex-col justify-center">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h2 className="text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white">
                  {authMode === 'login' ? 'تسجيل دخول الطالب' : 'إنشاء حساب طالب جديد'}
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  سجل الآن لحفظ درجاتك ومشاهدة الفيديوهات والملخصات
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-[#0F2A5F] dark:text-blue-400 shrink-0">
                {authMode === 'login' ? <BookOpen className="h-5 w-5" /> : <UserPlus className="h-5 w-5" />}
              </div>
            </div>

            {/* Segmented Mode Switcher */}
            <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError('');
                  setAuthNotice('');
                }}
                className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                  authMode === 'login'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                تسجيل الدخول
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError('');
                  setAuthNotice('');
                }}
                className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                  authMode === 'register'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                إنشاء حساب جديد
              </button>
            </div>

            {/* Instant Google Sign-In */}
            <div className="mt-6">
              <button
                type="button"
                disabled={busy}
                onClick={handleGoogleSignIn}
                className="flex w-full items-center justify-center gap-3 rounded-xl bg-[#0F2A5F] px-4 py-3.5 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors min-h-[48px]"
              >
                <ShieldCheck className="h-5 w-5 text-amber-300 shrink-0" />
                <span>
                  {authMode === 'login'
                    ? 'الدخول السريع بحساب جوجل (Google)'
                    : 'إنشاء حساب فوري عبر جوجل (Google)'}
                </span>
              </button>
              <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
                الطريقة الأسرع والأكثر أماناً — يتم تفعيل الحساب تلقائياً ثم تختار شعبتك
              </p>
              {showRedirectFallback && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleGoogleRedirectSignIn()}
                  className="mt-2.5 w-full rounded-xl border border-[#0F2A5F]/30 bg-blue-50/70 dark:bg-blue-950/30 py-2.5 text-xs font-bold text-[#0F2A5F] dark:text-blue-300 hover:bg-blue-100/70 transition-colors"
                >
                  الدخول البديل عبر إعادة التوجيه (مناسب للموبايل)
                </button>
              )}
            </div>

            <div className="relative my-6 flex items-center">
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              <span className="mx-3 text-xs text-slate-400">أو باستخدام البريد الإلكتروني</span>
              <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
            </div>

            <form onSubmit={handleEmailAuth} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  البريد الإلكتروني
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="student@example.com"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-3 text-sm text-slate-900 dark:text-white text-right focus:border-[#0F2A5F] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-3 text-sm text-slate-900 dark:text-white text-right focus:border-[#0F2A5F] focus:outline-none"
                  />
                </div>
              </div>

              {authError && (
                <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-3 text-xs leading-relaxed text-red-700 dark:text-red-300">
                  {authError}
                </div>
              )}

              {authNotice && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 p-3 text-xs leading-relaxed text-emerald-800 dark:text-emerald-200">
                  {authNotice}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 py-3 text-sm font-bold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors min-h-[44px]"
              >
                <span>{authMode === 'login' ? 'دخول بالبريد وكلمة المرور' : 'تسجيل حساب بالبريد'}</span>
                <ArrowLeft className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
};
