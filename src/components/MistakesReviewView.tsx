import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Play,
  Trash2,
  XCircle,
} from 'lucide-react';
import { DIFFICULTY_LABELS } from '../data/subjects';
import { formatArabicDateTime } from '../lib/formatters';
import {
  MistakeQuestionRecord,
  QuizDifficulty,
  SubjectCourse,
} from '../types';
import { useConfirm } from './ConfirmDialog';

interface MistakesReviewViewProps {
  course: SubjectCourse;
  mistakes: MistakeQuestionRecord[];
  onBack: () => void;
  onStartExam: () => void;
  onRemoveMistake: (questionId: string) => Promise<void>;
  onClearAll: () => Promise<void>;
}

export const MistakesReviewView: React.FC<MistakesReviewViewProps> = ({
  course,
  mistakes,
  onBack,
  onStartExam,
  onRemoveMistake,
  onClearAll,
}) => {
  const confirm = useConfirm();
  const [filterDiff, setFilterDiff] = useState<'all' | QuizDifficulty>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const availableDifficulties = useMemo(() => {
    const counts = new Map<QuizDifficulty, number>();
    for (const m of mistakes) {
      counts.set(m.difficulty, (counts.get(m.difficulty) || 0) + 1);
    }
    return Array.from(counts.entries());
  }, [mistakes]);

  const filtered = useMemo(() => {
    if (filterDiff === 'all') return mistakes;
    return mistakes.filter((m) => m.difficulty === filterDiff);
  }, [mistakes, filterDiff]);

  const handleRemove = async (id: string) => {
    if (busyId) return;
    const ok = await confirm({
      title: 'حذف السؤال من بنك الغلطات',
      message: 'هل أنت متأكد أنك تريد إزالة هذا السؤال من قائمة مراجعة غلطاتك؟',
      confirmText: 'نعم، احذف',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    setBusyId(id);
    try {
      await onRemoveMistake(id);
    } finally {
      setBusyId(null);
    }
  };

  const handleClear = async () => {
    if (clearingAll) return;
    setClearingAll(true);
    try {
      await onClearAll();
      setConfirmClearAll(false);
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 anim-page-enter">
      {/* Header */}
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-[#0F172A] p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2A5F] dark:text-blue-400 hover:underline min-h-[32px]"
            >
              <ArrowRight className="h-4 w-4" />
              العودة لاختبارات {course.name}
            </button>
            <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300">
                <AlertTriangle className="h-5 w-5" />
              </span>
              بنك وشرح الغلطات — {course.name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              هنا تجد جميع الأسئلة التي أخطأت فيها أو تركتها بدون إجابة مع مقارنة بين اختيارك السابق والإجابة الصحيحة والتوضيح العلمي لكل سؤال.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {mistakes.length > 0 && (
              <button
                type="button"
                onClick={onStartExam}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-3 text-xs sm:text-sm font-bold text-white hover:bg-rose-700 transition-colors min-h-[44px]"
              >
                <Play className="h-4 w-4" />
                ابدأ امتحان الغلطات التجميعي ({mistakes.length})
              </button>
            )}

            {mistakes.length > 0 &&
              (confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2">
                  <span className="text-[11px] font-bold text-rose-900 dark:text-rose-200">
                    مسح الكل؟
                  </span>
                  <button
                    type="button"
                    disabled={clearingAll}
                    onClick={() => void handleClear()}
                    className="rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {clearingAll ? '...' : 'نعم'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-rose-600 hover:border-rose-300 transition-colors min-h-[44px]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  مسح السجل
                </button>
              ))}
          </div>
        </div>

        {/* Difficulty Filters */}
        {availableDifficulties.length > 1 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-4">
            <button
              type="button"
              onClick={() => setFilterDiff('all')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                filterDiff === 'all'
                  ? 'bg-[#0F2A5F] text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              الكل ({mistakes.length})
            </button>
            {availableDifficulties.map(([diff, count]) => (
              <button
                key={diff}
                type="button"
                onClick={() => setFilterDiff(diff)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  filterDiff === diff
                    ? 'bg-[#0F2A5F] text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {DIFFICULTY_LABELS[diff]} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Empty state */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-10 text-center space-y-3">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600 dark:text-emerald-400" />
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            لا توجد غلطات مسجلة في هذا التصنيف حالياً
          </h3>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            أحسنت! أي سؤال تخطئ فيه في امتحانات {course.name} مستقبلاً سيُضاف هنا تلقائياً مع شرحه الكامل.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="mt-2 inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors"
          >
            <ArrowRight className="h-4 w-4" />
            العودة للاختبارات
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((m, idx) => {
            const wrongLabel =
              m.lastWrongIndex >= 0 && m.options[m.lastWrongIndex]
                ? m.options[m.lastWrongIndex]
                : 'لم تُجب عن هذا السؤال';
            const rightLabel = m.options[m.correctIndex] || '';

            return (
              <div
                key={m.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 shadow-sm space-y-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="text-slate-500 dark:text-slate-400">
                        {DIFFICULTY_LABELS[m.difficulty]}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                      <span className="text-rose-600 dark:text-rose-400 font-mono-num">
                        {m.wrongCount === 1
                          ? 'أخطأت فيه مرة واحدة'
                          : m.wrongCount === 2
                          ? 'أخطأت فيه مرتين'
                          : `أخطأت فيه ${m.wrongCount} مرات`}
                      </span>
                      {m.updatedAtMs > 0 && (
                        <>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                            ·
                          </span>
                          <span className="text-slate-400 dark:text-slate-500 font-medium">
                            {formatArabicDateTime(m.updatedAtMs)}
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-relaxed">
                      <span className="font-mono-num text-slate-400 ml-2">{idx + 1}.</span>
                      {m.question}
                    </h3>
                  </div>

                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => void handleRemove(m.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 px-3 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors shrink-0 disabled:opacity-50"
                    title="إزالة هذا السؤال من بنك الغلطات"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {busyId === m.id ? 'جاري...' : 'تم الفهم · إزالة'}
                  </button>
                </div>

                {/* Comparison: Wrong vs Correct */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                  <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-400">
                      <XCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>إجابتك السابقة</span>
                    </div>
                    <p className="font-semibold text-rose-950 dark:text-rose-200 leading-relaxed">
                      {wrongLabel}
                    </p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      <span>الإجابة الصحيحة</span>
                    </div>
                    <p className="font-semibold text-emerald-950 dark:text-emerald-200 leading-relaxed">
                      {rightLabel}
                    </p>
                  </div>
                </div>

                {/* Scientific Explanation */}
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25 p-4 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900 dark:text-amber-300">
                    <Lightbulb className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>شرح وتوضيح الإجابة الصحيحة</span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-amber-950/90 dark:text-amber-100">
                    {m.explanation}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
