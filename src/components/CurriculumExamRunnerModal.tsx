import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  RotateCcw,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  DEPARTMENT_SHORT_LABELS,
  SEMESTER_LABELS,
} from '../data/curriculum';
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
  StudentProfile,
} from '../types';

interface CurriculumExamRunnerModalProps {
  exam: CurriculumExamRecord;
  student: StudentProfile;
  onResultSaved: (result: CurriculumExamResultRecord) => void;
  onClose: () => void;
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const CurriculumExamRunnerModal: React.FC<CurriculumExamRunnerModalProps> = ({
  exam,
  student,
  onResultSaved,
  onClose,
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

  const submittedRef = useRef(false);
  const startedAtRef = useRef<number>(Date.now());

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const handleCloseRequest = useCallback(() => {
    if (phase === 'running') {
      setConfirmExit(true);
    } else {
      onClose();
    }
  }, [phase, onClose]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleCloseRequest();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCloseRequest]);

  const computeAndSubmit = useCallback(async (overrideAnswers?: Record<number, number>) => {
    if (submittedRef.current) return;
    submittedRef.current = true;

    const chosenMap = overrideAnswers ?? answers;
    const total = Math.max(1, questions.length);
    let correct = 0;
    questions.forEach((q, idx) => {
      if (chosenMap[idx] === q.correctIndex) correct += 1;
    });
    const pct = Math.min(100, Math.max(0, Math.round((correct / total) * 100)));
    const elapsedSec = Math.max(
      1,
      Math.min(86400, Math.round((Date.now() - startedAtRef.current) / 1000))
    );

    setFinalDurationSec(elapsedSec);
    setConfirmSubmit(false);
    setConfirmExit(false);
    setPhase('result');

    const resultId = `cer_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const safeName = (student.fullName || 'طالب').trim();
    const studentName = (safeName.length >= 2 ? safeName : 'طالب').slice(0, FIELD_LIMITS.FULL_NAME_MAX);
    const subjectName = (exam.subjectName || 'مادة دراسية').trim().slice(0, FIELD_LIMITS.BOOK_SUBJECT_MAX);
    const examTitle = (exam.title || 'امتحان').trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);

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
      onResultSaved({ ...payloadBase, createdAt: { seconds: Math.floor(Date.now() / 1000) } });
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
  }, [answers, exam, onResultSaved, questions, student]);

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
    setPhase('running');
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

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleCloseRequest();
      }}
    >
      <div className="w-full max-w-3xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        {/* Top Bar */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400 truncate">
              {exam.subjectName} · {ACADEMIC_YEAR_LABELS[exam.academicYear]} · {SEMESTER_LABELS[exam.semester]}
            </p>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {exam.title}
            </h2>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {phase === 'running' && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 font-mono-num text-xs font-extrabold ${
                  timeLeft <= 60
                    ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                {formatCountdown(timeLeft)}
              </span>
            )}
            <button
              type="button"
              onClick={handleCloseRequest}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {/* Exit Confirmation */}
          {confirmExit && phase === 'running' && (
            <div className="mb-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs font-bold text-amber-900 dark:text-amber-200">
                هل أنت متأكد من الخروج الآن؟ لن تُحفظ إجاباتك الحالية ما لم تقم بتسليم الامتحان.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white"
                >
                  خروج
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmExit(false)}
                  className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  متابعة الامتحان
                </button>
              </div>
            </div>
          )}

          {/* Phase: INTRO */}
          {phase === 'intro' && (
            <div className="py-4 space-y-5 text-center max-w-lg mx-auto">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F2A5F]/10 dark:bg-blue-950/60 text-[#0F2A5F] dark:text-blue-400">
                <Trophy className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {exam.title}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {DEPARTMENT_SHORT_LABELS[exam.department]} · {exam.subjectName}
                </p>
              </div>

              {exam.instructions && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 text-xs text-slate-700 dark:text-slate-200 leading-relaxed text-right">
                  {exam.instructions}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3.5">
                  <p className="font-mono-num text-xl font-extrabold text-slate-900 dark:text-white">
                    {questions.length}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">عدد الأسئلة</p>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3.5">
                  <p className="font-mono-num text-xl font-extrabold text-slate-900 dark:text-white">
                    {exam.timeLimitMinutes} دقيقة
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">المدة المحددة</p>
                </div>
              </div>

              <button
                type="button"
                disabled={questions.length === 0}
                onClick={handleStartExam}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] px-6 py-3.5 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                ابدأ الامتحان الآن
              </button>
            </div>
          )}

          {/* Phase: RUNNING */}
          {phase === 'running' && currentQ && (
            <div className="space-y-5">
              {/* Progress */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                  <span>
                    سؤال <span className="font-mono-num">{currentIdx + 1}</span> من{' '}
                    <span className="font-mono-num">{questions.length}</span>
                  </span>
                  <span className="font-mono-num text-emerald-700 dark:text-emerald-400">
                    تمت الإجابة: {answeredCount} / {questions.length}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[#0F2A5F] dark:bg-blue-500 transition-all duration-300"
                    style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
                  />
                </div>
              </div>

              {/* Question navigator */}
              <div className="flex flex-wrap gap-1.5">
                {questions.map((_, idx) => {
                  const isAnswered = answers[idx] !== undefined;
                  const isCurrent = idx === currentIdx;
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setCurrentIdx(idx)}
                      className={`h-8 min-w-[32px] rounded-lg font-mono-num text-xs font-bold border transition-colors ${
                        isCurrent
                          ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white'
                          : isAnswered
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>

              {/* Question text */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 sm:p-5">
                <p className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-relaxed">
                  {currentQ.question}
                </p>
              </div>

              {/* Options */}
              <div className="grid grid-cols-1 gap-2.5">
                {currentQ.options.map((opt, optIdx) => {
                  const selected = answers[currentIdx] === optIdx;
                  return (
                    <button
                      key={optIdx}
                      type="button"
                      onClick={() =>
                        setAnswers((prev) => ({
                          ...prev,
                          [currentIdx]: optIdx,
                        }))
                      }
                      className={`w-full text-right rounded-xl border-2 px-4 py-3.5 text-sm font-semibold transition-all flex items-center gap-3 ${
                        selected
                          ? 'border-[#0F2A5F] bg-[#0F2A5F]/5 dark:border-blue-500 dark:bg-blue-950/40 text-slate-900 dark:text-white'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-slate-600'
                      }`}
                    >
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-extrabold ${
                          selected
                            ? 'bg-[#0F2A5F] text-white'
                            : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200'
                        }`}
                      >
                        {OPTION_LETTERS[optIdx] || optIdx + 1}
                      </span>
                      <span className="leading-snug">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {/* Confirm Submit if unanswered */}
              {confirmSubmit && (
                <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    لديك {questions.length - answeredCount} سؤال بدون إجابة. هل تريد التسليم والتصحيح الآن؟
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void computeAndSubmit()}
                      className="rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white"
                    >
                      تأكيد التسليم
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmSubmit(false)}
                      className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      العودة للأسئلة
                    </button>
                  </div>
                </div>
              )}

              {/* Navigation Buttons */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={currentIdx === 0}
                  onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                  السابق
                </button>

                <div className="flex items-center gap-2">
                  {currentIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))}
                      className="inline-flex items-center gap-1 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82]"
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      تسليم وإنهاء الامتحان
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Phase: RESULT */}
          {phase === 'result' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-5 text-center space-y-2">
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  نتيجتك النهائية في الامتحان
                </p>
                <p
                  className={`font-mono-num text-4xl font-extrabold ${
                    finalPercent >= 75
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : finalPercent >= 50
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {finalPercent}%
                </p>
                <p className="text-sm font-bold text-slate-800 dark:text-slate-200 font-mono-num">
                  {correctCount} إجابة صحيحة من أصل {questions.length} · الزمن: {Math.floor(finalDurationSec / 60)} د {finalDurationSec % 60} ث
                </p>

                {savingResult && (
                  <p className="text-[11px] font-semibold text-slate-500">جاري حفظ نتيجتك في سجل درجاتك...</p>
                )}
                {savedOk && (
                  <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                    تم حفظ النتيجة بنجاح في سجل درجاتك!
                  </p>
                )}
                {saveError && (
                  <p className="text-[11px] font-bold text-red-600 dark:text-red-400">{saveError}</p>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleStartExam}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#173B82]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    إعادة الامتحان
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-xl border border-slate-300 dark:border-slate-600 px-4 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    إغلاق
                  </button>
                </div>
              </div>

              {/* Full Review with Explanations */}
              <div className="space-y-3">
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  مراجعة الإجابات وشرح الأسئلة ({questions.length})
                </h4>
                {questions.map((q, idx) => {
                  const chosen = answers[idx];
                  const isCorrect = chosen === q.correctIndex;
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-4 space-y-2 ${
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
                        <p className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                          <strong>الشرح:</strong> {q.explanation}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
