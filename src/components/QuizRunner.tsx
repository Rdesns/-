import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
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
import { QuizLevelBank, QuizResultRecord, StudentProfile, SubjectCourse } from '../types';
import { CertificateCard } from './CertificateCard';

interface QuizRunnerProps {
  course: SubjectCourse;
  quiz: QuizLevelBank;
  student: StudentProfile;
  onExit: () => void;
  onResultSaved: (result: QuizResultRecord) => void;
}

export const QuizRunner: React.FC<QuizRunnerProps> = ({
  course,
  quiz,
  student,
  onExit,
  onResultSaved,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(quiz.timeLimitMinutes * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [savedResultId, setSavedResultId] = useState<string>('');
  const [submittedAt, setSubmittedAt] = useState<Date | null>(null);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'wrong' | 'correct'>('all');

  const questions = quiz.questions;
  const safeCurrentIndex = Math.min(currentIndex, Math.max(0, questions.length - 1));
  const currentQ = questions[safeCurrentIndex];
  const answeredCount = Object.keys(answers).length;

  useEffect(() => {
    if (submitted) return;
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
  }, [submitted]);

  useEffect(() => {
    if (secondsLeft === 0 && !submitted) {
      void handleFinishQuiz();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  const formatTime = (sec: number) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const handleSelectOption = (optionIndex: number) => {
    if (submitted) return;
    setAnswers((prev) => ({
      ...prev,
      [currentQ.id]: optionIndex,
    }));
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
    const finishDate = new Date();
    setSubmitted(true);
    setSubmittedAt(finishDate);
    setSaving(true);
    setSaveError('');

    const { correct, total, percentage } = computeStats();
    const safeDuration = Math.min(14400, Math.round(Math.max(0, elapsedSeconds)));
    const resultId = `qr_${student.uid}_${course.id}_${quiz.difficulty}_${Date.now()}`;
    setSavedResultId(resultId);
    const path = `quizResults/${resultId}`;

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
        createdAt: submittedAt ?? new Date(),
      });
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, path);
      setSaveError(
        getFriendlyFirestoreErrorMessage(
          err,
          'تم تصحيح الاختبار، لكن تعذر مزامنة الدرجة مع السحابة حالياً.'
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRetry = () => {
    setAnswers({});
    setCurrentIndex(0);
    setSubmitted(false);
    setSecondsLeft(quiz.timeLimitMinutes * 60);
    setElapsedSeconds(0);
    setSavedResultId('');
    setSubmittedAt(null);
    setReviewFilter('all');
    setSaveError('');
  };

  if (!currentQ) {
    return null;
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
                  {course.name} · {DIFFICULTY_LABELS[quiz.difficulty]}
                </p>
                <h2 className="mt-1 text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white">
                  نتيجة الاختبار: {gradeLabel}
                </h2>
              </div>
            </div>

            <div className="flex items-center gap-6">
              <div className="text-center">
                <p className="font-mono-num text-3xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
                  {correct} / {total}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">الدرجة المستحقة</p>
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

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {saving
                  ? 'جاري حفظ درجتك في سجل الطالب ولوحة الإدارة...'
                  : saveError || 'تم تسجيل الدرجة بنجاح في سجل درجاتك.'}
              </p>
              {submittedAt && (
                <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  وقت التسليم: {formatArabicDateTime(submittedAt)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                onClick={handleRetry}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-4 w-4" />
                إعادة المحاولة
              </button>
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

        {/* Appreciation Certificate on 100% Perfect Score */}
        {total > 0 && correct === total && (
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

                      <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 rounded-xl px-3.5 py-2.5">
                        <strong className="text-slate-900 dark:text-white">
                          {isCorrect ? 'التوضيح العلمي: ' : 'تفسير الخطأ والإجابة الصحيحة: '}
                        </strong>
                        {q.explanation}
                      </p>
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
            onClick={onExit}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="العودة للمادة"
          >
            <ArrowRight className="h-5 w-5" />
          </button>
          <div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {course.name} · {DIFFICULTY_LABELS[quiz.difficulty]}
            </p>
            <h2 className="text-sm md:text-base font-bold text-slate-900 dark:text-white">
              {quiz.title}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-4">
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
