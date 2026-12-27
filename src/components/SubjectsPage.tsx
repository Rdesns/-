import React, { useMemo, useState } from 'react';
import { BookOpen, ChevronLeft, Search, Shield } from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  DEPARTMENT_DISPLAY_LABELS,
  DEPARTMENT_SHORT_LABELS,
  INSTITUTE_NAME,
  SEMESTER_LABELS,
} from '../data/curriculum';
import {
  getCurriculumSubjectContent,
  getSubjectBankExamId,
  getSubjectQuestionBankQuestions,
} from '../data/curriculumContent';
import { COURSE_MAP } from '../data/subjects';
import { getSubjectTotalPoolCount } from '../lib/questionBankRotator';
import {
  AcademicYearId,
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  QuizResultRecord,
  SemesterId,
  StudentProfile,
  SubjectId,
  TextbookRecord,
} from '../types';
import { GeometricCornerMotif, InteractiveSubjectBadge } from './InteractiveShapes';
import { StudyWheelSection } from './StudyWheelSection';

interface SubjectsPageProps {
  student: StudentProfile;
  academicYear: AcademicYearId;
  semester: SemesterId;
  subjects: CurriculumSubject[];
  textbooks: TextbookRecord[];
  curriculumExams: CurriculumExamRecord[];
  studentResults: QuizResultRecord[];
  curriculumExamResults: CurriculumExamResultRecord[];
  isAdminUser: boolean;
  onSelectCourse: (subjectId: SubjectId) => void;
  onSelectCurriculumSubject: (subject: CurriculumSubject) => void;
  onOpenChangeScope: () => void;
  onOpenAdminTextbooks?: () => void;
}

export const SubjectsPage: React.FC<SubjectsPageProps> = ({
  student,
  academicYear,
  semester,
  subjects,
  textbooks,
  curriculumExams,
  studentResults,
  curriculumExamResults,
  isAdminUser,
  onSelectCourse,
  onSelectCurriculumSubject,
  onOpenChangeScope,
  onOpenAdminTextbooks,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSubjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return subjects;
    return subjects.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.englishName.toLowerCase().includes(q) ||
        s.code.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q)
    );
  }, [subjects, searchQuery]);

  return (
    <div className="space-y-6 min-w-0">
      {/* Dedicated Subjects Page Hero */}
      <section className="group relative overflow-hidden rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-7 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <GeometricCornerMotif color="#007BFF" className="absolute -top-8 -left-8 h-36 w-36 opacity-60" />
        <div className="relative z-10 space-y-2 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#007BFF] dark:text-blue-300">
            <BookOpen className="h-3.5 w-3.5" />
            <span>المقررات الدراسية · {INSTITUTE_NAME}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-black text-[#0F1E36] dark:text-white text-balance">
            مواد {ACADEMIC_YEAR_LABELS[academicYear]} — {SEMESTER_LABELS[semester]}
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {DEPARTMENT_DISPLAY_LABELS[student.department]} · تظهر لك هنا جميع مقررات فرقتك والترم الحالي فقط مع الشرح التفصيلي والكتب والامتحانات المرتبطة بكل مادة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenChangeScope}
            className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#007BFF] transition-colors min-h-[44px]"
          >
            تغيير الفرقة أو الترم
          </button>
          {isAdminUser && onOpenAdminTextbooks && (
            <button
              type="button"
              onClick={onOpenAdminTextbooks}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 transition-colors min-h-[44px]"
            >
              <Shield className="h-4 w-4" />
              إدارة كل الفرق
            </button>
          )}
        </div>
      </section>

      {/* Search Toolbar */}
      <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم المادة أو الكود..."
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#007BFF] focus:outline-none"
          />
        </div>
        <span className="font-mono-num text-xs font-bold text-[#0D3B8E] dark:text-blue-300 bg-[#EBF5FF] dark:bg-blue-950/50 rounded-full px-3.5 py-1.5 w-fit">
          {filteredSubjects.length} مواد
        </span>
      </section>

      {/* Interactive Study Wheel — Enabled for ALL 4 Years & Both Semesters */}
      {!searchQuery.trim() && subjects.length >= 2 && (
        <StudyWheelSection
          subjects={subjects}
          yearLabel={ACADEMIC_YEAR_LABELS[academicYear]}
          semesterLabel={SEMESTER_LABELS[semester]}
          onSelectCourse={onSelectCourse}
          onSelectCurriculumSubject={onSelectCurriculumSubject}
        />
      )}

      {/* Subjects Grid */}
      {filteredSubjects.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-[#007BFF]/30 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2">
          <BookOpen className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            لا توجد مواد مطابقة للبحث
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            جرّب البحث بكلمة أخرى أو امسح مربع البحث لعرض جميع مواد الترم.
          </p>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredSubjects.map((subject) => {
            const interactiveCourse = subject.interactiveSubjectId
              ? COURSE_MAP[subject.interactiveSubjectId]
              : null;
            const subjectContent = !interactiveCourse
              ? getCurriculumSubjectContent(subject.id)
              : undefined;
            const courseResults = interactiveCourse
              ? studentResults.filter((r) => r.subjectId === interactiveCourse.id)
              : [];
            const bankResults = !interactiveCourse
              ? curriculumExamResults.filter((r) => r.examId === getSubjectBankExamId(subject.id))
              : [];
            const bestPercent =
              courseResults.length > 0
                ? Math.max(...courseResults.map((r) => r.percentage))
                : bankResults.length > 0
                ? Math.max(...bankResults.map((r) => r.percentage))
                : null;
            const linkedBooksCount = textbooks.filter(
              (b) =>
                b.academicYear === subject.academicYear &&
                b.semester === subject.semester &&
                (b.subjectName.trim().toLowerCase() === subject.name.trim().toLowerCase() ||
                  b.subjectName.includes(subject.name) ||
                  subject.name.includes(b.subjectName))
            ).length;
            const linkedExamsCount = curriculumExams.filter(
              (e) =>
                e.academicYear === subject.academicYear &&
                e.semester === subject.semester &&
                (e.curriculumSubjectId === subject.id ||
                  e.subjectName.trim().toLowerCase() === subject.name.trim().toLowerCase())
            ).length;

            const questionCount = interactiveCourse
              ? getSubjectTotalPoolCount(interactiveCourse.id)
              : getSubjectQuestionBankQuestions(subject).length;

            return (
              <button
                key={subject.id}
                type="button"
                onClick={() => {
                  if (interactiveCourse) {
                    onSelectCourse(interactiveCourse.id);
                  } else {
                    onSelectCurriculumSubject(subject);
                  }
                }}
                className="group relative overflow-hidden text-right rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 shadow-sm hover:border-[#007BFF] dark:hover:border-sky-500 hover:shadow-lg hover:shadow-[#007BFF]/10 anim-card-interactive flex flex-col justify-between"
              >
                <GeometricCornerMotif
                  color={subject.accentColor}
                  className="absolute -top-6 -left-6 h-28 w-28 opacity-55"
                />
                <div className="relative z-10">
                  <div className="flex items-start justify-between gap-3">
                    <InteractiveSubjectBadge
                      name={subject.name}
                      englishName={subject.englishName}
                      code={subject.code}
                      accentColor={subject.accentColor}
                      size="md"
                    />
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <span
                        className="font-mono-num"
                        style={{ color: subject.accentColor }}
                      >
                        {subject.code}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {subject.department === 'all'
                          ? 'مشتركة'
                          : DEPARTMENT_SHORT_LABELS[subject.department]}
                      </span>
                    </div>
                  </div>

                  <h3 className="mt-4 text-xl font-extrabold text-slate-900 dark:text-white group-hover:text-[#007BFF] dark:group-hover:text-sky-400 transition-colors">
                    {subject.name}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">{subject.englishName}</p>
                  <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">
                    {subject.description}
                  </p>
                </div>

                <div className="relative z-10 mt-5 space-y-3">
                  {bestPercent !== null && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-slate-500 dark:text-slate-400">أعلى درجة</span>
                        <span className="font-mono-num text-[#32B34A] dark:text-emerald-400">
                          {bestPercent}%
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full anim-bar-fill-rtl"
                          style={{
                            width: `${Math.max(4, Math.min(100, bestPercent))}%`,
                            backgroundColor: subject.accentColor,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                    {interactiveCourse ? (
                      <span className="text-slate-500 dark:text-slate-400">
                        {interactiveCourse.lessons.length} محاضرات · {questionCount} سؤالاً
                        {linkedBooksCount > 0 ? ` · ${linkedBooksCount} كتاب` : ''}
                      </span>
                    ) : (
                      <span className="text-slate-500 dark:text-slate-400">
                        {subjectContent ? `${subjectContent.lessons.length} دروس · ` : ''}
                        {questionCount} سؤالاً
                        {linkedExamsCount > 0 ? ` · ${linkedExamsCount} امتحان` : ''}
                        {linkedBooksCount > 0 ? ` · ${linkedBooksCount} كتاب` : ''}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 font-extrabold text-[#007BFF] dark:text-sky-400 shrink-0">
                      {interactiveCourse ? 'دخول المادة' : 'الشرح والأسئلة'}
                      <ChevronLeft className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-1" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
