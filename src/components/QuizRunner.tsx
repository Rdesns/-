import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Lightbulb,
  Play,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { DIFFICULTY_LABELS } from '../data/subjects';
import {
  db,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { formatArabicDateTime } from '../lib/formatters';
import {
  recordQuizMistakes,
  ReviewExamUpdateResult,
  updateMistakesAfterReviewExam,
} from '../lib/mistakeBank';
import {
  clearQuizDraft,
  formatDraftTime,
  loadQuizDraft,
  QuizDraft,
  saveQuizDraft,
} from '../lib/quizDrafts';
import {
  QuizDifficulty,
  QuizLevelBank,
  QuizResultRecord,
  StudentProfile,
  SubjectCourse,
} from '../types';
import { CertificateCard } from './CertificateCard';

export type QuizStartMode = 'prompt' | 'resume' | 'fresh';

interface QuizRunnerProps {
  course: SubjectCourse;
  quiz: QuizLevelBank;
  student: StudentProfile;
  initialMode?: QuizStartMode;
  isMistakesExam?: boolean;
  sourceDifficultyById?: Record<string, QuizDifficulty>;
  onExit: () => void;
  onResultSaved: (result: QuizResultRecord) => void;
  onDraftChange?: () => void;
  onOpenMistakesBank?: () => void;
}

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  course,
  quiz,
  student,
  initialMode = 'prompt',
  isMistakesExam = false,
  sourceDifficultyById,
  onExit,
  onResultSaved,
  onDraftChange,
  onOpenMistakesBank,
}) => {
  const questions = quiz.questions;
  const maxDurationSeconds = quiz.timeLimitMinutes * 60;
  const examTypeLabel = isMistakesExam
    ? 'امتحان الغلطات التجميعي'
    : DIFFICULTY_LABELS[quiz.difficulty];
  const validQuestionIds = useMemo(
    () => new Set(questions.map((q) => q.id)),
    [questions]
  );

  const initialBoot = useMemo(() => {
    if (isMistakesExam || initialMode === 'fresh') {
      return { draft: null as QuizDraft | null, showPrompt: false };
    }
    const found = loadQuizDraft(student.uid, course.id, quiz.difficulty, {
      validQuestionIds,
      maxDurationSeconds,
    });
    if (!found) {
      return { draft: null as QuizDraft | null, showPrompt: false };
    }
    if (initialMode === 'resume') {
      return { draft: found, showPrompt: false };
    }
    return { draft: found, showPrompt: true };
  }, [
    isMistakesExam,
    initialMode,
    student.uid,
    course.id,
    quiz.difficulty,
    validQuestionIds,
    maxDurationSeconds,
  ]);

  const [pendingDraft, setPendingDraft] = useState<QuizDraft | null>(() =>
    initialBoot.showPrompt ? initialBoot.draft : null
  );
  const [currentIndex, setCurrentIndex] = useState(() =>
    !initialBoot.showPrompt && initialBoot.draft ? initialBoot.draft.currentIndex : 0
  );
  const [answers, setAnswers] = useState<Record<string, number>>(() =>
    !initialBoot.showPrompt && initialBoot.draft ? initialBoot.draft.answers : {}
  );
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(() =>
    !initialBoot.showPrompt && initialBoot.draft
      ? initialBoot.draft.secondsLeft
      : maxDurationSeconds
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(() =>
    !initialBoot.showPrompt && initialBoot.draft ? initialBoot.draft.elapsedSeconds : 0
  );
  const [savedResultId, setSavedResultId] = useState<string>('');
  const [submittedAt, setSubmittedAt] = useState<Date | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong' | 'correct'>('all');
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [mistakesSavedCount, setMistakesSavedCount] = useState<number>(0);
  const [reviewUpdateSummary, setReviewUpdateSummary] =
    useState<ReviewExamUpdateResult | null>(null);
  const [mistakesSyncError, setMistakesSyncError] = useState('');

  const safeCurrentIndex = Math.min(currentIndex, Math.max(0, questions.length - 1));
  const currentQ = questions[safeCurrentIndex];
  const answeredCount = Object.keys(answers).length;

  const isActiveAttempt = !submitted && !pendingDraft;

  // Keep latest attempt snapshot in ref for safe unmount / visibilitychange / unload persistence
  const latestStateRef = useRef({
    currentIndex: safeCurrentIndex,
    answers,
    secondsLeft,
    elapsedSeconds,
    isActiveAttempt,
    totalQuestions: questions.length,
  });

  useEffect(() => {
    latestStateRef.current = {
      currentIndex: safeCurrentIndex,
      answers,
      secondsLeft,
      elapsedSeconds,
      isActiveAttempt,
      totalQuestions: questions.length,
    };
  }, [safeCurrentIndex, answers, secondsLeft, elapsedSeconds, isActiveAttempt, questions.length]);

  const persistCurrentDraft = useCallback(
    (override?: Partial<{ currentIndex: number; answers: Record<string, number>; secondsLeft: number; elapsedSeconds: number }>) => {
      if (isMistakesExam) return;
      const snap = latestStateRef.current;
      if (!snap.isActiveAttempt) return;
      const nextAnswers = override?.answers ?? snap.answers;
      const nextIndex = override?.currentIndex ?? snap.currentIndex;
      const nextSecondsLeft = override?.secondsLeft ?? snap.secondsLeft;
      const nextElapsed = override?.elapsedSeconds ?? snap.elapsedSeconds;

      const hasProgress =
        Object.keys(nextAnswers).length > 0 || nextIndex > 0 || nextElapsed >= 3;
      if (!hasProgress || nextSecondsLeft <= 0) return;

      saveQuizDraft(student.uid, {
        subjectId: course.id,
        difficulty: quiz.difficulty,
        currentIndex: nextIndex,
        answers: nextAnswers,
        secondsLeft: nextSecondsLeft,
        elapsedSeconds: nextElapsed,
        totalQuestions: snap.totalQuestions,
        updatedAtMs: Date.now(),
      });
    },
    [isMistakesExam, student.uid, course.id, quiz.difficulty]
  );

  // If explicitly started fresh, clear any stale draft right away
  useEffect(() => {
    if (!isMistakesExam && initialMode === 'fresh') {
      clearQuizDraft(student.uid, course.id, quiz.difficulty);
      onDraftChange?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode, isMistakesExam]);

  useEffect(() => {
    if (!isActiveAttempt) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isActiveAttempt]);

  // Periodic save every 5 seconds while exam is running
  useEffect(() => {
    if (!isActiveAttempt) return;
    const saveInterval = window.setInterval(() => {
      persistCurrentDraft();
    }, 5000);
    return () => window.clearInterval(saveInterval);
  }, [isActiveAttempt, persistCurrentDraft]);

  // Save immediately when switching tabs, closing browser, or navigating away
  useEffect(() => {
    const handleVisibilityOrHide = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentDraft();
      }
    };
    const handlePageHide = () => {
      persistCurrentDraft();
    };
    document.addEventListener('visibilitychange', handleVisibilityOrHide);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);
    return () => {
      persistCurrentDraft();
      document.removeEventListener('visibilitychange', handleVisibilityOrHide);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
    };
  }, [persistCurrentDraft]);

  // Save immediately on question navigation
  useEffect(() => {
    if (!isActiveAttempt) return;
    persistCurrentDraft();
  }, [safeCurrentIndex, isActiveAttempt, persistCurrentDraft]);

  useEffect(() => {
    if (secondsLeft === 0 && isActiveAttempt) {
      void handleFinishQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, isActiveAttempt]);

  const formatTime = (sec: number) => formatDraftTime(sec);

  const handleSelectOption = (optionIndex: number) => {
    if (!isActiveAttempt) return;
    setAnswers((prev) => {
      const next = {
        ...prev,
        [currentQ.id]: optionIndex,
      };
      persistCurrentDraft({ answers: next });
      return next;
    });
  };

  const handleExitWithSave = () => {
    persistCurrentDraft();
    onDraftChange?.();
    onExit();
  };

  const handleResumeDraft = () => {
    if (!pendingDraft) return;
    setCurrentIndex(pendingDraft.currentIndex);
    setAnswers(pendingDraft.answers);
    setSecondsLeft(pendingDraft.secondsLeft);
    setElapsedSeconds(pendingDraft.elapsedSeconds);
    setPendingDraft(null);
    setConfirmRestart(false);
  };

  const handleRestartFromStart = () => {
    if (!isMistakesExam) {
      clearQuizDraft(student.uid, course.id, quiz.difficulty);
      onDraftChange?.();
    }
    setPendingDraft(null);
    setAnswers({});
    setCurrentIndex(0);
    setSubmitted(false);
    setSecondsLeft(maxDurationSeconds);
    setElapsedSeconds(0);
    setSavedResultId('');
    setSubmittedAt(null);
    setReviewFilter('all');
    setSaveError('');
    setMistakesSyncError('');
    setMistakesSavedCount(0);
    setReviewUpdateSummary(null);
    setConfirmRestart(false);
  };

  const computeStats = () => {
    let correct = 0;
    for (const q of questions) {
      if (answers[q.id] === q.correctIndex) {
        correct += 1;
      }
    }
    const total = questions.length;
    const percentage = Math.round((correct / total) * 100);
    return { correct, total, percentage };
  };

  const handleFinishQuiz = async () => {
    if (submitted || saving) return;
    if (!isMistakesExam) {
      clearQuizDraft(student.uid, course.id, quiz.difficulty);
      onDraftChange?.();
    }

    const { correct, total, percentage } = computeStats();
    const wrongCount = total - correct;
    const finishDate = new Date();
    setSubmitted(true);
    setSubmittedAt(finishDate);
    // Focus student immediately on wrong answers & their explanations when any mistake exists
    setReviewFilter(wrongCount > 0 ? 'wrong' : 'all');
    setSaving(true);
    setSaveError('');
    setMistakesSyncError('');

    if (isMistakesExam) {
      try {
        const updateRes = await updateMistakesAfterReviewExam(
          student.uid,
          course.id,
          questions,
          answers,
          sourceDifficultyById
        );
        setReviewUpdateSummary(updateRes);
      } catch (err) {
        setSaveError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تم تصحيح امتحان الغلطات، لكن تعذر تحديث بنك الغلطات حالياً.'
          )
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    const safeDuration = Math.min(14400, Math.round(Math.max(0, elapsedSeconds)));
    const resultId = `qr_${student.uid}_${course.id}_${quiz.difficulty}_${Date.now()}`;
    setSavedResultId(resultId);
    const path = `quizResults/${resultId}`;

    const resultPromise = (async () => {
      try {
        const payload = {
          id: resultId,
          studentUid: student.uid,
          studentName: student.fullName.trim().slice(0, 100) || 'طالب',
          department: student.department,
          subjectId: course.id,
          quizTitle: quiz.title.slice(0, 150),
          difficulty: quiz.difficulty,
          score: Math.round(correct),
          totalQuestions: Math.max(1, Math.min(100, Math.round(total))),
          correctAnswers: Math.round(correct),
          percentage: Math.max(0, Math.min(100, Math.round(percentage))),
          durationSeconds: safeDuration,
          createdAt: serverTimestamp(),
        };
        await setDoc(doc(db, 'quizResults', resultId), payload);
        onResultSaved({
          ...payload,
          createdAt: finishDate,
        });
      } catch (err) {
        logFirestoreError(err, OperationType.CREATE, path);
        setSaveError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تم تصحيح الاختبار، لكن تعذر مزامنة الدرجة مع السحابة حالياً.'
          )
        );
      }
    })();

    const mistakesPromise = (async () => {
      if (wrongCount === 0) return;
      try {
        const count = await recordQuizMistakes(
          student.uid,
          course.id,
          quiz.difficulty,
          questions,
          answers
        );
        setMistakesSavedCount(count);
      } catch (err) {
        setMistakesSyncError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تعذر حفظ الأخطاء في بنك الغلطات حالياً، لكن يمكنك مراجعة الشرح بالأسفل.'
          )
        );
      }
    })();

    await Promise.all([resultPromise, mistakesPromise]);
    setSaving(false);
  };

  const handleRetry = () => {
    handleRestartFromStart();
  };

  if (!currentQ) {
    return null;
  }

  if (pendingDraft) {
    const savedAnsweredCount = Object.keys(pendingDraft.answers).length;
    const savedProgressPct = Math.round(
      (savedAnsweredCount / Math.max(1, questions.length)) * 100
    );

    return (
      <div className="mx-auto max-w-xl py-6 anim-modal-pop">
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/70 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
              <Clock className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                {course.name} · {DIFFICULTY_LABELS[quiz.difficulty]}
              </p>
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                لديك محاولة غير مكتملة محفوظة
              </h2>
              <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                يبدو أنك خرجت من الامتحان قبل تسليمه. يمكنك المتابعة من نفس السؤال وبنفس الوقت المتبقي أو البدء من جديد.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 text-center">
            <div>
              <p className="font-mono-num text-base sm:text-lg font-extrabold text-[#0F2A5F] dark:text-blue-400">
                {pendingDraft.currentIndex + 1} / {questions.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                السؤال الذي توقفت عنده
              </p>
            </div>
            <div>
              <p className="font-mono-num text-base sm:text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                {savedAnsweredCount} / {questions.length}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                الأسئلة المحلولة
              </p>
            </div>
            <div>
              <p className="font-mono-num text-base sm:text-lg font-extrabold text-amber-700 dark:text-amber-300">
                {formatTime(pendingDraft.secondsLeft)}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                الوقت المتبقي
              </p>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-[#0F2A5F] dark:bg-blue-500 transition-all"
                style={{ width: `${savedProgressPct}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 text-left">
              آخر حفظ: {formatArabicDateTime(pendingDraft.updatedAtMs)}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleResumeDraft}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-3 text-sm font-bold text-white hover:bg-[#173B82] transition-colors min-h-[46px]"
            >
              <Play className="h-4 w-4" />
              متابعة من مكان ما توقفت
            </button>
            <button
              type="button"
              onClick={handleRestartFromStart}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-5 py-3 text-sm font-bold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors min-h-[46px]"
            >
              <RotateCcw className="h-4 w-4" />
              إعادة من البداية
            </button>
          </div>

          <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onExit}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
            >
              <ArrowRight className="h-4 w-4" />
              العودة للمادة بدون تغيير المحاولة المحفوظة
            </button>
          </div>
        </div>
      </div>
    );
  }

  const { correct, total, percentage } = computeStats();

  if (submitted) {
    const gradeLabel =
      percentage >= 85
        ? 'امتياز'
        : percentage >= 75
        ? 'جيد جداً'
        : percentage >= 65
        ? 'جيد'
        : percentage >= 50
        ? 'مقبول'
        : 'يحتاج مراجعة';

    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 md:p-8 shadow-sm anim-modal-pop">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 border-b border-slate-100 dark:border-slate-800 pb-6">
            <div className="flex items-center gap-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F2A5F] text-white shrink-0">
                <Award className="h-7 w-7 text-amber-300" />
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {course.name} · {examTypeLabel}
                </p>
                <h2 className="mt-1 text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white">
                  {isMistakesExam
                    ? correct === total
                      ? 'ممتاز! أتقنت جميع غلطاتك السابقة'
                      : `أتقنت ${correct} من ${total} من أخطائك`
                    : `نتيجة الاختبار: ${gradeLabel}`}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-6">
              <div className="text-center">
                <p className="font-mono-num text-3xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                  {correct} / {total}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isMistakesExam ? 'تم إتقانها' : 'الدرجة المستحقة'}
                </p>
              </div>
              <div className="h-10 w-px bg-slate-200 dark:bg-slate-800" />
              <div className="text-center">
                <p className="font-mono-num text-3xl font-extrabold text-emerald-600 dark:text-emerald-400">
                  {percentage}%
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">النسبة المئوية</p>
              </div>
            </div>
          </div>

          <div className="mt-4">
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div
                className={`h-full rounded-full anim-bar-fill-rtl ${
                  percentage >= 75
                    ? 'bg-emerald-600 dark:bg-emerald-500'
                    : percentage >= 50
                      ? 'bg-[#0F2A5F] dark:bg-blue-500'
                      : 'bg-amber-500'
                }`}
                style={{ width: `${percentage}%` }}
              />
            </div>
          </div>

          {/* Mistake bank status notice */}
          {isMistakesExam && reviewUpdateSummary && (
            <div className="mt-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 px-4 py-3 text-xs leading-relaxed text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
              <span>
                {reviewUpdateSummary.masteredCount > 0
                  ? `تمت إزالة ${reviewUpdateSummary.masteredCount} سؤالاً أتقنته من بنك غلطات ${course.name}. `
                  : ''}
                {reviewUpdateSummary.totalBankRemaining > 0
                  ? `تبقى لديك ${reviewUpdateSummary.totalBankRemaining} سؤالاً في بنك الغلطات لمراجعتها لاحقاً.`
                  : `أصبح بنك غلطات ${course.name} نظيفاً تماماً الآن!`}
              </span>
            </div>
          )}

          {!isMistakesExam && total - correct > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <span>
                  {mistakesSyncError
                    ? mistakesSyncError
                    : mistakesSavedCount > 0
                    ? `تم حفظ ${mistakesSavedCount} ${
                        mistakesSavedCount === 1 ? 'سؤال خطأ' : 'أسئلة خطأ'
                      } تلقائياً في بنك غلطات ${course.name} لتتمكن من حلها في الامتحان التجميعي.`
                    : `جاري حفظ أخطائك في بنك غلطات ${course.name} لتتمكن من مراجعتها لاحقاً...`}
                </span>
              </div>
              {onOpenMistakesBank && (
                <button
                  type="button"
                  onClick={onOpenMistakesBank}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-amber-700 transition-colors shrink-0"
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                  فتح بنك الغلطات
                </button>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {saving
                  ? isMistakesExam
                    ? 'جاري تحديث بنك الغلطات الخاص بك...'
                    : 'جاري حفظ درجتك في سجل الطالب ولوحة الإدارة...'
                  : saveError ||
                    (isMistakesExam
                      ? 'تم تحديث بنك الغلطات بنجاح.'
                      : 'تم تسجيل الدرجة بنجاح في سجل درجاتك.')}
              </p>
              {submittedAt && (
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  وقت التسليم: {formatArabicDateTime(submittedAt)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3">
              {!isMistakesExam && (
                <button
                  onClick={handleRetry}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="h-4 w-4" />
                  إعادة المحاولة
                </button>
              )}
              <button
                onClick={onExit}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
              >
                <ArrowRight className="h-4 w-4" />
                العودة للمادة
              </button>
            </div>
          </div>
        </div>

        {/* Appreciation Certificate on 100% Perfect Score (regular exams only) */}
        {!isMistakesExam && total > 0 && correct === total && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm anim-page-enter">
            <CertificateCard
              certificate={{
                id: savedResultId || undefined,
                studentName: student.fullName.trim() || 'طالب',
                department: student.department,
                courseName: course.name,
                quizTitle: quiz.title,
                difficulty: quiz.difficulty,
                correctAnswers: correct,
                totalQuestions: total,
                createdAt: new Date(),
              }}
            />
          </div>
        )}

        {/* Full Answer Review */}
        {(() => {
          const wrongCount = total - correct;
          const reviewItems = questions
            .map((q, idx) => ({ q, idx, chosen: answers[q.id] }))
            .filter(({ q, chosen }) => {
              const isCorrect = chosen === q.correctIndex;
              if (reviewFilter === 'wrong') return !isCorrect;
              if (reviewFilter === 'correct') return isCorrect;
              return true;
            });

          return (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    مراجعة الإجابات والتفسير العلمي ({total} سؤالاً)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {wrongCount > 0
                      ? `لديك ${wrongCount} ${wrongCount === 1 ? 'خطأ' : 'أخطاء'} — راجع الإجابة الصحيحة والتفسير أسفل كل سؤال`
                      : 'أجبت على جميع الأسئلة بشكل صحيح بالكامل'}
                  </p>
                </div>

                <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => setReviewFilter('all')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                      reviewFilter === 'all'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    الكل ({total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewFilter('wrong')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                      reviewFilter === 'wrong'
                        ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    الأخطاء ({wrongCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setReviewFilter('correct')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap transition-colors ${
                      reviewFilter === 'correct'
                        ? 'bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    الصحيحة ({correct})
                  </button>
                </div>
              </div>

              {reviewItems.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-600 dark:text-slate-300">
                  {reviewFilter === 'wrong'
                    ? 'لا توجد أخطاء في هذا الاختبار! أحسنت.'
                    : 'لا توجد أسئلة في هذا التصنيف.'}
                </div>
              ) : (
                reviewItems.map(({ q, idx, chosen }) => {
                  const isCorrect = chosen === q.correctIndex;
                  const isUnanswered = chosen === undefined;
                  return (
                    <div
                      key={q.id}
                      className={`rounded-2xl border bg-white dark:bg-slate-900 p-5 ${
                        isCorrect
                          ? 'border-slate-200 dark:border-slate-800'
                          : 'border-red-200 dark:border-red-900/70'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                          <span className="font-mono-num text-slate-400 ml-2">{idx + 1}.</span>
                          {q.question}
                        </p>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-bold shrink-0 ${
                            isCorrect
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {isCorrect ? (
                            <>
                              <CheckCircle2 className="h-4 w-4" />
                              إجابة صحيحة
                            </>
                          ) : (
                            <>
                              <XCircle className="h-4 w-4" />
                              {isUnanswered ? 'لم يُجب عنها' : 'إجابة خاطئة'}
                            </>
                          )}
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        {q.options.map((opt, optIdx) => {
                          const isRightOpt = optIdx === q.correctIndex;
                          const isUserOpt = optIdx === chosen;
                          let cls =
                            'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300';
                          if (isRightOpt) {
                            cls =
                              'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200 font-semibold';
                          } else if (isUserOpt && !isRightOpt) {
                            cls =
                              'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200 font-semibold';
                          }
                          return (
                            <div key={optIdx} className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2 ${cls}`}>
                              <span>{opt}</span>
                              {isRightOpt && (
                                <span className="text-[11px] font-bold shrink-0">الصحيحة</span>
                              )}
                              {isUserOpt && !isRightOpt && (
                                <span className="text-[11px] font-bold shrink-0">اختيارك</span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {isCorrect ? (
                        <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 rounded-xl px-3.5 py-2.5">
                          <strong className="text-slate-900 dark:text-white">
                            التوضيح العلمي:{' '}
                          </strong>
                          {q.explanation}
                        </p>
                      ) : (
                        <div className="mt-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/75 dark:bg-amber-950/25 p-4 space-y-2.5">
                          <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-300">
                            <Lightbulb className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                            <span>شرح الخطأ ولماذا الإجابة الصحيحة هي الأدق</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] sm:text-xs">
                            <div className="rounded-lg bg-rose-100/75 dark:bg-rose-950/40 px-3 py-2 text-rose-900 dark:text-rose-200">
                              <span className="font-bold">إجابتك: </span>
                              {chosen !== undefined && q.options[chosen]
                                ? q.options[chosen]
                                : 'لم تختر إجابة'}
                            </div>
                            <div className="rounded-lg bg-emerald-100/75 dark:bg-emerald-950/40 px-3 py-2 text-emerald-900 dark:text-emerald-200">
                              <span className="font-bold">الإجابة الصحيحة: </span>
                              {q.options[q.correctIndex]}
                            </div>
                          </div>
                          <p className="text-xs sm:text-sm leading-relaxed text-amber-950/95 dark:text-amber-100">
                            <strong className="font-extrabold">الشرح: </strong>
                            {q.explanation}
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          );
        })()}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Quiz Header Bar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 md:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            onClick={handleExitWithSave}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="العودة للمادة (مع حفظ التقدم)"
            title="العودة للمادة (يُحفظ تقدمك تلقائياً)"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {course.name} · {examTypeLabel}
              {isMistakesExam
                ? ' · الأسئلة التي تجيبها صح تُزال من البنك'
                : ' · يُحفظ التقدم تلقائياً'}
            </p>
            <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white">
              {quiz.title}
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          {confirmRestart ? (
            <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1.5">
              <span className="text-[11px] font-bold text-amber-900 dark:text-amber-200">
                إعادة من البداية؟
              </span>
              <button
                type="button"
                onClick={handleRestartFromStart}
                className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-red-700"
              >
                نعم
              </button>
              <button
                type="button"
                onClick={() => setConfirmRestart(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200"
              >
                إلغاء
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmRestart(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              title="إعادة الامتحان من السؤال الأول"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">إعادة من البداية</span>
            </button>
          )}
          <div className="text-xs text-slate-600 dark:text-slate-300 font-mono-num">
            تم حل {answeredCount} من {questions.length}
          </div>
          <div
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 font-mono-num text-sm font-bold ${
              secondsLeft < 120
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                : 'border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>{formatTime(secondsLeft)}</span>
          </div>
        </div>
      </div>

      {/* Main Question & Side Navigator */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 md:p-8 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono-num font-semibold">
              سؤال {safeCurrentIndex + 1} من {questions.length}
            </span>
            <span>تظهر النتيجة وتفاصيل الأخطاء بعد التسليم</span>
          </div>

          <h3 className="mt-4 text-lg md:text-xl font-bold text-slate-900 dark:text-white leading-relaxed">
            {currentQ.question}
          </h3>

          <div
            className={`mt-6 ${
              currentQ.options.length === 2
                ? 'grid grid-cols-1 sm:grid-cols-2 gap-3'
                : 'space-y-3'
            }`}
          >
            {currentQ.options.map((opt, idx) => {
              const isSelected = answers[currentQ.id] === idx;
              const isTwoOption = currentQ.options.length === 2;
              const cardClass = isSelected
                ? 'border-[#0F2A5F] bg-[#0F2A5F]/10 dark:border-blue-500 dark:bg-blue-950/40 text-[#0F2A5F] dark:text-blue-200 font-semibold'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/40 text-slate-800 dark:text-slate-200 hover:border-[#0F2A5F]';

              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => handleSelectOption(idx)}
                  className={`flex w-full items-center ${
                    isTwoOption ? 'justify-center py-5 text-base font-bold' : 'justify-between p-4 text-right text-sm'
                  } gap-3 rounded-xl border transition-all min-h-[52px] ${cardClass}`}
                >
                  <div className="flex items-center gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/20 font-mono-num text-xs font-bold">
                      {isTwoOption
                        ? idx === 0
                          ? '✓'
                          : '✕'
                        : String.fromCharCode(65 + idx)}
                    </span>
                    <span className="leading-relaxed">{opt}</span>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mt-8 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-5">
            <button
              type="button"
              disabled={safeCurrentIndex === 0}
              onClick={() => setCurrentIndex((prev) => Math.max(0, Math.min(prev, questions.length - 1) - 1))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
            >
              السابق
            </button>

            {safeCurrentIndex < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => setCurrentIndex((prev) => Math.min(questions.length - 1, prev + 1))}
                className="rounded-xl bg-[#0F2A5F] px-6 py-2.5 text-sm font-bold text-white hover:bg-[#173B82] transition-colors min-h-[44px]"
              >
                السؤال التالي
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleFinishQuiz()}
                className="rounded-xl bg-emerald-600 px-6 py-2.5 text-sm font-bold text-white hover:bg-emerald-700 transition-colors min-h-[44px]"
              >
                تسليم الاختبار وعرض النتيجة
              </button>
            )}
          </div>
        </div>

        {/* Question Navigator */}
        <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="flex items-center justify-between mb-4">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              خريطة الأسئلة ({questions.length})
            </h4>
            <span className="font-mono-num text-xs text-slate-500">
              {answeredCount}/{questions.length}
            </span>
          </div>

          <div className="grid grid-cols-5 gap-2 max-h-72 overflow-y-auto pr-1">
            {questions.map((q, idx) => {
              const answered = answers[q.id] !== undefined;
              const isCurrent = idx === safeCurrentIndex;
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setCurrentIndex(idx)}
                  className={`h-10 rounded-lg font-mono-num text-xs font-bold transition-colors ${
                    isCurrent
                      ? 'bg-[#0F2A5F] text-white'
                      : answered
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 hover:bg-slate-200'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => void handleFinishQuiz()}
            className="mt-6 w-full rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white hover:bg-emerald-700 transition-colors min-h-[44px]"
          >
            إنهاء وتسليم الإجابات
          </button>
        </div>
      </div>
    </div>
  );
};
