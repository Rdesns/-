import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronLeft, X } from 'lucide-react';
import { getCourseTotalQuestions } from '../lib/examConfig';
import {
  ExamConfigRecord,
  QuizResultRecord,
  SubjectCourse,
  SubjectId,
} from '../types';

interface SubjectPickerModalProps {
  courses: SubjectCourse[];
  examConfigs: Record<string, ExamConfigRecord>;
  studentResults: QuizResultRecord[];
  onSelectCourse: (subjectId: SubjectId) => void;
  onClose: () => void;
}

export const SubjectPickerModal: React.FC<SubjectPickerModalProps> = ({
  courses,
  examConfigs,
  studentResults,
  onSelectCourse,
  onClose,
}) => {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4 anim-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="اختر المادة التي تريد مذاكرتها"
      dir="rtl"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden anim-modal-pop">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F2A5F] text-white">
              <BookOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                اختر المادة التي تريد مذاكرتها
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                اضغط على أي مادة لفتح الشرح والملخصات والاختبارات مباشرة
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Courses List */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {courses.map((course) => {
            const courseResults = studentResults.filter(
              (r) => r.subjectId === course.id
            );
            const bestPercent =
              courseResults.length > 0
                ? Math.max(...courseResults.map((r) => r.percentage))
                : null;
            const totalQuestions = getCourseTotalQuestions(course, examConfigs);

            return (
              <button
                key={course.id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelectCourse(course.id);
                }}
                className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-4 text-right hover:border-[#0F2A5F] dark:hover:border-blue-500 hover:bg-white dark:hover:bg-slate-800 transition-all min-h-[72px]"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span
                    className="mt-1 h-10 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: course.accentColor }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span
                        className="font-mono-num"
                        style={{ color: course.accentColor }}
                      >
                        {course.code}
                      </span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {course.departmentScope}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-[#0F2A5F] dark:group-hover:text-blue-400 transition-colors truncate">
                      {course.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {course.lessons.length} محاضرات · {course.summaries.length} ملخصات ·{' '}
                      <span className="font-mono-num">{totalQuestions}</span> سؤالاً
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {bestPercent !== null && (
                    <span className="hidden sm:inline-block font-mono-num text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                      {bestPercent}%
                    </span>
                  )}
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[#0F2A5F] dark:text-blue-400 group-hover:bg-[#0F2A5F] group-hover:text-white group-hover:border-[#0F2A5F] transition-colors">
                    <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>,
    document.body
  );
};
