import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { BookOpen, ChevronLeft, X } from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  DEPARTMENT_DISPLAY_LABELS,
  DEPARTMENT_SHORT_LABELS,
  SEMESTER_LABELS,
} from '../data/curriculum';
import { getCurriculumSubjectContent } from '../data/curriculumContent';
import { COURSE_MAP } from '../data/subjects';
import { getSubjectTotalPoolCount } from '../lib/questionBankRotator';
import {
  AcademicYearId,
  DepartmentId,
  QuizResultRecord,
  SemesterId,
  SubjectId,
  TextbookRecord,
} from '../types';

interface SubjectPickerModalProps {
  academicYear: AcademicYearId;
  semester?: SemesterId;
  department: DepartmentId;
  subjects: CurriculumSubject[];
  textbooks: TextbookRecord[];
  studentResults: QuizResultRecord[];
  onSelectCourse: (subjectId: SubjectId) => void;
  onSelectCurriculumSubject: (subject: CurriculumSubject) => void;
  onClose: () => void;
}

export const SubjectPickerModal: React.FC<SubjectPickerModalProps> = ({
  academicYear,
  semester,
  department,
  subjects,
  textbooks,
  studentResults,
  onSelectCourse,
  onSelectCurriculumSubject,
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

  const term1Subjects = subjects.filter((s) => s.semester === 'term1');
  const term2Subjects = subjects.filter((s) => s.semester === 'term2');

  const renderSubjectRow = (subject: CurriculumSubject) => {
    const interactiveCourse = subject.interactiveSubjectId
      ? COURSE_MAP[subject.interactiveSubjectId]
      : null;
    const courseResults = interactiveCourse
      ? studentResults.filter((r) => r.subjectId === interactiveCourse.id)
      : [];
    const bestPercent =
      courseResults.length > 0
        ? Math.max(...courseResults.map((r) => r.percentage))
        : null;
    const linkedBooksCount = textbooks.filter(
      (b) =>
        b.academicYear === subject.academicYear &&
        b.semester === subject.semester &&
        (b.subjectName.trim().toLowerCase() === subject.name.trim().toLowerCase() ||
          b.subjectName.includes(subject.name) ||
          subject.name.includes(b.subjectName))
    ).length;

    return (
      <button
        key={subject.id}
        type="button"
        onClick={() => {
          onClose();
          if (interactiveCourse) {
            onSelectCourse(interactiveCourse.id);
          } else {
            onSelectCurriculumSubject(subject);
          }
        }}
        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 p-4 text-right hover:border-[#0F2A5F] dark:hover:border-blue-500 hover:bg-white dark:hover:bg-slate-800 transition-all min-h-[72px]"
      >
        <div className="flex items-start gap-3 min-w-0">
          <span
            className="mt-1 h-10 w-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: subject.accentColor }}
            aria-hidden="true"
          />
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="font-mono-num" style={{ color: subject.accentColor }}>
                {subject.code}
              </span>
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                ·
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                {subject.department === 'all'
                  ? 'مشتركة للشعبتين'
                  : DEPARTMENT_SHORT_LABELS[subject.department]}
              </span>
            </div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-[#0F2A5F] dark:group-hover:text-blue-400 transition-colors truncate">
              {subject.name}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {interactiveCourse ? (
                <>
                  {interactiveCourse.lessons.length} محاضرات ·{' '}
                  {interactiveCourse.summaries.length} ملخصات ·{' '}
                  <span className="font-mono-num">
                    {getSubjectTotalPoolCount(interactiveCourse.id)}
                  </span>{' '}
                  سؤالاً
                </>
              ) : (() => {
                const content = getCurriculumSubjectContent(subject.id);
                return (
                  <>
                    {content ? (
                      <>
                        {content.lessons.length} دروس ·{' '}
                        <span className="font-mono-num">{content.questionBank.length}</span> سؤالاً
                      </>
                    ) : (
                      <>{subject.creditHours} ساعات معتمدة</>
                    )}
                    {linkedBooksCount > 0 ? ` · ${linkedBooksCount} كتاب PDF` : ''}
                  </>
                );
              })()}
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
  };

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
                موادك — {ACADEMIC_YEAR_LABELS[academicYear]}
                {semester ? ` · ${SEMESTER_LABELS[semester]}` : ''}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {DEPARTMENT_DISPLAY_LABELS[department]} · اختر المادة لبدء المذاكرة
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

        {/* Courses List strictly scoped to student's year, semester & department */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {semester ? (
            <div className="space-y-2.5">{subjects.map(renderSubjectRow)}</div>
          ) : (
            <>
              {term1Subjects.length > 0 && (
                <div className="space-y-2.5">
                  <p className="px-1 text-xs font-extrabold text-[#0F2A5F] dark:text-blue-400">
                    {SEMESTER_LABELS.term1} ({term1Subjects.length} مواد)
                  </p>
                  <div className="space-y-2.5">{term1Subjects.map(renderSubjectRow)}</div>
                </div>
              )}

              {term2Subjects.length > 0 && (
                <div className="space-y-2.5">
                  <p className="px-1 text-xs font-extrabold text-[#0F2A5F] dark:text-blue-400">
                    {SEMESTER_LABELS.term2} ({term2Subjects.length} مواد)
                  </p>
                  <div className="space-y-2.5">{term2Subjects.map(renderSubjectRow)}</div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
