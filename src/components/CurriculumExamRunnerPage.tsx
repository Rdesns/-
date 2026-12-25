import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  RotateCcw,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  DEPARTMENT_SHORT_LABELS,
  SEMESTER_LABELS,
} from '../data/curriculum';
import {
  recordCurriculumMistakes,
  updateCurriculumMistakesAfterReview,
} from '../lib/curriculumMistakeBank';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  QuizDifficulty,
  StudentProfile,
} from '../types';

export interface CurriculumExamLaunchMeta {
  mistakeBankSubjectKey?: string;
  mistakeDifficulty?: QuizDifficulty;
  isMistakesExam?: boolean;
  onMistakesUpdated?: () => void;
  onOpenMistakesBank?: () => void;
}

interface CurriculumExamRunnerPageProps {
  exam: CurriculumExamRecord;
  student: StudentProfile;
  meta?: CurriculumExamLaunchMeta;
  onResultSaved: (result: CurriculumExamResultRecord) => void;
  onBack: () => void;
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const CurriculumExamRunnerPage: React.FC<CurriculumExamRunnerPageProps> = ({
  exam,
  student,
  meta,
  onResultSaved,
  onBack,
}) => {
  const questions = useMemo(
    () => (Array.isArray(exam.questions) ? exam.questions : []),
    [exam.questions]
  );
  const totalSeconds = Math.max(60, (exam.timeLimitMinutes || 20) * 60);

  const [phase, setPhase] = useState<'intro' | 'running' | 'result'>('intro');
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [timeLeft, setTimeLeft] = useState(totalSeconds);
  const [confirmExit, setConfirmExit] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [savingResult, setSavingResult] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [savedOk, setSavedOk] = useState(false);
  const [finalDurationSec, setFinalDurationSec] = useState(0);
  const [recordedWrongCount, setRecordedWrongCount] = useState(0);

  const submittedRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());

  // Reset when exam changes
  useEffect(() => {
    submittedRef.current = false;
    setPhase('intro');
    setCurrentIdx(0);
    setAnswers({});
    setTimeLeft(totalSeconds);
    setConfirmExit(false);
    setConfirmSubmit(false);
    setSavedOk(false);
    setSaveError('');
    setRecordedWrongCount(0);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [exam.id, totalSeconds]);

  const handleBackRequest = useCallback(() => {
    if (phase === 'running') {
      setConfirmExit(true);
    } else {
      onBack();
    }
  }, [phase, onBack]);

  const computeAndSubmit = useCallback(
    async (overrideAnswers?: Record<number, number>) => {
      if (submittedRef.current) return;
      submittedRef.current = true;

      const chosenMap = overrideAnswers ?? answers;
      const total = Math.max(1, questions.length);
      let correct = 0;
      questions.forEach((q, idx) => {
        if (chosenMap[idx] === q.correctIndex) correct += 1;
      });
      const wrongCount = total - correct;
      const pct = Math.min(100, Math.max(0, Math.round((correct / total) * 100)));
      const elapsedSec = Math.max(
        1,
        Math.min(86400, Math.round((Date.now() - startedAtRef.current) / 1000))
      );

      setFinalDurationSec(elapsedSec);
      setRecordedWrongCount(wrongCount);
      setConfirmSubmit(false);
      setConfirmExit(false);
      setPhase('result');
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // Update Mistake Bank automatically when tied to a subject
      if (meta?.mistakeBankSubjectKey) {
        if (meta.isMistakesExam) {
          updateCurriculumMistakesAfterReview(
            student.uid,
            meta.mistakeBankSubjectKey,
            questions,
            chosenMap
          );
        } else if (wrongCount > 0) {
          recordCurriculumMistakes(
            student.uid,
            meta.mistakeBankSubjectKey,
            meta.mistakeDifficulty || 'medium',
            questions,
            chosenMap
          );
        }
        meta.onMistakesUpdated?.();
      }

      const resultId = `cer_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const safeName = (student.fullName || 'طالب').trim();
      const studentName = (safeName.length >= 2 ? safeName : 'طالب').slice(
        0,
        FIELD_LIMITS.FULL_NAME_MAX
      );
      const subjectName = (exam.subjectName || 'مادة دراسية')
        .trim()
        .slice(0, FIELD_LIMITS.BOOK_SUBJECT_MAX);
      const examTitle = (exam.title || 'امتحان')
        .trim()
        .slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);

      const payloadBase: CurriculumExamResultRecord = {
        id: resultId,
        examId: exam.id,
        studentUid: student.uid,
        studentName,
        academicYear: exam.academicYear,
        semester: exam.semester,
        department: student.department,
        subjectName,
        examTitle,
        score: pct,
        correctAnswers: correct,
        totalQuestions: total,
        percentage: pct,
        durationSeconds: elapsedSec,
      };

      setSavingResult(true);
      setSaveError('');
      try {
        await setDoc(doc(db, 'curriculumExamResults', resultId), {
          ...payloadBase,
          createdAt: serverTimestamp(),
        });
        setSavedOk(true);
        onResultSaved({
          ...payloadBase,
          createdAt: { seconds: Math.floor(Date.now() / 1000) },
        });
      } catch (err) {
        logFirestoreError(err, OperationType.CREATE, `curriculumExamResults/${resultId}`);
        setSaveError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تم تصحيح الامتحان، لكن تعذر حفظ النتيجة سحابياً الآن.'
          )
        );
      } finally {
        setSavingResult(false);
      }
    },
    [answers, exam, meta, onResultSaved, questions, student]
  );

  // Countdown timer
  useEffect(() => {
    if (phase !== 'running') return;
    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          void computeAndSubmit();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, computeAndSubmit]);

  const handleStartExam = () => {
    submittedRef.current = false;
    startedAtRef.current = Date.now();
    setAnswers({});
    setCurrentIdx(0);
    setTimeLeft(totalSeconds);
    setSavedOk(false);
    setSaveError('');
    setConfirmExit(false);
    setConfirmSubmit(false);
    setRecordedWrongCount(0);
    setPhase('running');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const answeredCount = Object.keys(answers).length;
  const currentQ = questions[currentIdx];

  const correctCount = useMemo(() => {
    let c = 0;
    questions.forEach((q, idx) => {
      if (answers[idx] === q.correctIndex) c += 1;
    });
    return c;
  }, [answers, questions]);

  const finalPercent =
    questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 sm:space-y-6 anim-page-enter" dir="rtl">
      {/* Top Page Header Bar */}
      <div className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <button
            type="button"
            onClick={handleBackRequest}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#007BFF] dark:text-sky-400 hover:underline mb-1"
          >
            <ArrowRight className="h-4 w-4" />
            العودة
          </button>
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
            {exam.subjectName} · {ACADEMIC_YEAR_LABELS[exam.academicYear]} · {SEMESTER_LABELS[exam.semester]}
          </p>
          <h1 className="text-base sm:text-xl font-black text-[#0F1E36] dark:text-white">
            {exam.title}
          </h1>
        </div>

        {phase === 'running' && (
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 font-mono-num text-sm font-black ${
                timeLeft <= 60
                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                  : 'bg-[#EBF5FF] text-[#0D3B8E] dark:bg-blue-950/60 dark:text-blue-300'
              }`}
            >
              <Clock className="h-4 w-4" />
              {formatCountdown(timeLeft)}
            </span>
          </div>
        )}
      </div>

      {/* Inline Exit Confirmation */}
      {confirmExit && (
        <div className="rounded-3xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
            هل تريد الخروج من الامتحان الآن؟ لن يتم حفظ إجاباتك غير المسلمة.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmExit(false)}
              className="rounded-2xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-bold text-slate-800 dark:text-white"
            >
              استكمال الامتحان
            </button>
            <button
              type="button"
              onClick={onBack}
              className="rounded-2xl bg-red-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-red-700"
            >
              خروج الآن
            </button>
          </div>
        </div>
      )}

      {/* PHASE 1: INTRO */}
      {phase === 'intro' && (
        <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 sm:p-8 shadow-sm space-y-6 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-[#EBF5FF] dark:bg-blue-950/60 text-[#007BFF]">
            <Trophy className="h-8 w-8" />
          </div>
          <div className="space-y-2 max-w-2xl mx-auto">
            <h2 className="text-xl sm:text-2xl font-black text-[#0F1E36] dark:text-white">
              {exam.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {exam.instructions || 'أجب عن جميع الأسئلة خلال الوقت المحدد ثم اضغط إنهاء الامتحان للحصول على درجتك ومراجعة الإجابات فوراً.'}
            </p>
          </div>

          <div className="grid grid-cols-3 gap-3 max-w-lg mx-auto">
            <div className="rounded-2xl bg-[#EBF5FF] dark:bg-slate-800 p-4">
              <p className="font-mono-num text-xl font-black text-[#0D3B8E] dark:text-sky-400">
                {questions.length}
              </p>
              <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">سؤال</p>
            </div>
            <div className="rounded-2xl bg-[#EBF5FF] dark:bg-slate-800 p-4">
              <p className="font-mono-num text-xl font-black text-[#007BFF] dark:text-blue-400">
                {exam.timeLimitMinutes}
              </p>
              <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">دقيقة</p>
            </div>
            <div className="rounded-2xl bg-[#EBF5FF] dark:bg-slate-800 p-4">
              <p className="text-xs sm:text-sm font-black text-[#0F1E36] dark:text-white mt-1 truncate">
                {DEPARTMENT_SHORT_LABELS[student.department]}
              </p>
              <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">الشعبة</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleStartExam}
              disabled={questions.length === 0}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] disabled:opacity-50 px-8 py-3.5 text-sm font-extrabold text-white shadow-md shadow-[#32B34A]/25 min-h-[50px]"
            >
              <Play className="h-4 w-4 fill-current" />
              ابدأ الامتحان الآن
            </button>
            <button
              type="button"
              onClick={onBack}
              className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-6 py-3.5 text-sm font-bold text-slate-700 dark:text-slate-200 min-h-[50px]"
            >
              إلغاء
            </button>
          </div>
        </section>
      )}

      {/* PHASE 2: RUNNING */}
      {phase === 'running' && currentQ && (
        <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-8 shadow-sm space-y-6">
          {/* Progress header */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
              <span className="font-mono-num">
                السؤال {currentIdx + 1} من {questions.length}
              </span>
              <span className="font-mono-num text-[#32B34A] dark:text-emerald-400">
                تم حل {answeredCount} / {questions.length}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-[#EBF5FF] dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-[#007BFF] transition-all duration-300 rounded-full"
                style={{ width: `${Math.round(((currentIdx + 1) / questions.length) * 100)}%` }}
              />
            </div>
          </div>

          {/* Question Stem */}
          <div className="rounded-2xl bg-[#F4F9FF] dark:bg-slate-800/70 border border-sky-100 dark:border-slate-700 p-5 sm:p-6">
            <p className="text-base sm:text-lg font-extrabold text-[#0F1E36] dark:text-white leading-relaxed">
              {currentQ.question}
            </p>
          </div>

          {/* Options */}
          <div className="space-y-3">
            {currentQ.options.map((opt, optIdx) => {
              const isSelected = answers[currentIdx] === optIdx;
              return (
                <button
                  key={`${currentQ.id}_opt_${optIdx}`}
                  type="button"
                  onClick={() =>
                    setAnswers((prev) => ({
                      ...prev,
                      [currentIdx]: optIdx,
                    }))
                  }
                  className={`w-full text-right rounded-2xl border p-4 flex items-center gap-3.5 transition-all min-h-[54px] ${
                    isSelected
                      ? 'border-[#007BFF] bg-[#EBF5FF] dark:bg-blue-950/60 text-[#0D3B8E] dark:text-white font-extrabold shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 font-semibold hover:border-[#007BFF]/50'
                  }`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-xs font-black ${
                      isSelected
                        ? 'bg-[#007BFF] text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {currentQ.options.length === 2
                      ? optIdx === 0
                        ? '✓'
                        : '✕'
                      : OPTION_LETTERS[optIdx] || optIdx + 1}
                  </span>
                  <span className="text-sm sm:text-base leading-snug">{opt}</span>
                </button>
              );
            })}
          </div>

          {/* Confirm submit inline warning */}
          {confirmSubmit && (
            <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                تبقى {questions.length - answeredCount} سؤال بدون إجابة. هل تريد التسليم الآن؟
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmSubmit(false)}
                  className="rounded-xl border border-amber-300 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-white"
                >
                  مراجعة
                </button>
                <button
                  type="button"
                  onClick={() => void computeAndSubmit()}
                  className="rounded-xl bg-[#32B34A] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#289A3D]"
                >
                  تسليم وتصحيح
                </button>
              </div>
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
              disabled={currentIdx === 0}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40 min-h-[44px]"
            >
              <ChevronRight className="h-4 w-4" />
              السابق
            </button>

            <div className="flex items-center gap-2">
              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#007BFF] hover:bg-[#0066DB] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white min-h-[44px]"
                >
                  التالي
                  <ChevronLeft className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    if (answeredCount < questions.length) {
                      setConfirmSubmit(true);
                    } else {
                      void computeAndSubmit();
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] px-6 py-2.5 text-xs sm:text-sm font-extrabold text-white min-h-[44px]"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  إنهاء وتصحيح الامتحان
                </button>
              )}
            </div>
          </div>

          {/* Quick Question Jump Pills */}
          <div className="flex flex-wrap gap-1.5 pt-2">
            {questions.map((q, idx) => {
              const isAnswered = answers[idx] !== undefined;
              const isCurrent = idx === currentIdx;
              return (
                <button
                  key={`jump_${q.id}`}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`h-8 min-w-[32px] rounded-xl font-mono-num text-[11px] font-bold transition-colors ${
                    isCurrent
                      ? 'bg-[#007BFF] text-white'
                      : isAnswered
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* PHASE 3: RESULT & FULL REVIEW */}
      {phase === 'result' && (
        <div className="space-y-6">
          <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 sm:p-8 shadow-sm text-center space-y-4">
            <div
              className={`mx-auto flex h-16 w-16 items-center justify-center rounded-3xl ${
                finalPercent >= 75
                  ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : finalPercent >= 50
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                  : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              <Trophy className="h-8 w-8" />
            </div>

            <div>
              <p className="font-mono-num text-4xl font-black text-[#0F1E36] dark:text-white">
                {finalPercent}%
              </p>
              <p className="mt-1 text-sm font-bold text-slate-600 dark:text-slate-300">
                أجبت بشكل صحيح عن {correctCount} من {questions.length} سؤال · المدة{' '}
                <span className="font-mono-num">{formatCountdown(finalDurationSec)}</span>
              </p>
            </div>

            {savingResult && (
              <p className="text-xs font-bold text-[#007BFF]">جاري حفظ الدرجة في حسابك...</p>
            )}
            {savedOk && (
              <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                تم حفظ الدرجة في حسابك ولوحة الإدارة بنجاح ✓
              </p>
            )}
            {saveError && (
              <p className="text-xs font-bold text-amber-700 dark:text-amber-300">{saveError}</p>
            )}

            {meta?.mistakeBankSubjectKey && recordedWrongCount > 0 && !meta.isMistakesExam && (
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400 inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-950/40 rounded-full px-4 py-1.5">
                <AlertTriangle className="h-3.5 w-3.5" />
                تم حفظ {recordedWrongCount} غلطات تلقائياً في بنك غلطات المادة للمراجعة لاحقاً
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleStartExam}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#007BFF] hover:bg-[#0066DB] px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white min-h-[44px]"
              >
                <RotateCcw className="h-4 w-4" />
                إعادة الامتحان
              </button>
              {meta?.onOpenMistakesBank && recordedWrongCount > 0 && (
                <button
                  type="button"
                  onClick={meta.onOpenMistakesBank}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-rose-600 hover:bg-rose-700 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-white min-h-[44px]"
                >
                  <AlertTriangle className="h-4 w-4" />
                  فتح بنك الغلطات
                </button>
              )}
              <button
                type="button"
                onClick={onBack}
                className="rounded-2xl border border-slate-300 dark:border-slate-600 px-5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-200 min-h-[44px]"
              >
                العودة
              </button>
            </div>
          </section>

          {/* Full Review with Explanations */}
          <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 shadow-sm space-y-3">
            <h3 className="text-base font-black text-[#0F1E36] dark:text-white">
              مراجعة الإجابات وشرح الأسئلة ({questions.length})
            </h3>
            {questions.map((q, idx) => {
              const chosen = answers[idx];
              const isCorrect = chosen === q.correctIndex;
              return (
                <div
                  key={q.id}
                  className={`rounded-2xl border p-4 space-y-2 ${
                    isCorrect
                      ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20'
                      : 'border-red-200 dark:border-red-900 bg-red-50/40 dark:bg-red-950/20'
                  }`}
                >
                  <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-start gap-2">
                    {isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    )}
                    <span>
                      {idx + 1}. {q.question}
                    </span>
                  </p>

                  {!isCorrect && (
                    <p className="text-xs text-red-700 dark:text-red-300">
                      إجابتك:{' '}
                      <strong>
                        {chosen !== undefined ? q.options[chosen] : 'لم تُجب عن هذا السؤال'}
                      </strong>
                    </p>
                  )}
                  <p className="text-xs text-emerald-800 dark:text-emerald-300">
                    الإجابة الصحيحة: <strong>{q.options[q.correctIndex]}</strong>
                  </p>
                  {q.explanation && (
                    <p className="rounded-xl bg-white/85 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                      <strong>الشرح:</strong> {q.explanation}
                    </p>
                  )}
                </div>
              );
            })}
          </section>
        </div>
      )}
    </div>
  );
};
