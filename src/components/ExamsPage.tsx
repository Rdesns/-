import React, { useMemo } from 'react';
import {
  Award,
  ChevronLeft,
  ClipboardCheck,
  Clock,
  Layers,
  Play,
  Plus,
  RotateCcw,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  DEPARTMENT_DISPLAY_LABELS,
  INSTITUTE_NAME,
  SEMESTER_LABELS,
} from '../data/curriculum';
import {
  getSubjectBankExamId,
  getSubjectQuestionBankQuestions,
  getTermQuestionBankTotalCount,
} from '../data/curriculumContent';
import { COURSE_MAP, DIFFICULTY_LABELS } from '../data/subjects';
import { formatDraftTime, QuizDraft } from '../lib/quizDrafts';
import {
  AcademicYearId,
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  QuizDifficulty,
  QuizResultRecord,
  SemesterId,
  StudentProfile,
  SubjectId,
} from '../types';
import {
  GeometricCornerMotif,
  InteractiveProgressRing,
  InteractiveSubjectBadge,
} from './InteractiveShapes';

interface ExamsPageProps {
  student: StudentProfile;
  academicYear: AcademicYearId;
  semester: SemesterId;
  subjects: CurriculumSubject[];
  curriculumExams: CurriculumExamRecord[];
  studentResults: QuizResultRecord[];
  curriculumExamResults: CurriculumExamResultRecord[];
  latestQuizDraft: QuizDraft | null;
  isAdminUser: boolean;
  onStartTermBank: (maxQuestions: number) => void;
  onStartExam: (exam: CurriculumExamRecord) => void;
  onOpenCourse: (subjectId: SubjectId) => void;
  onOpenCurriculumSubject: (subject: CurriculumSubject, initialTab?: 'lessons' | 'videos' | 'exams' | 'books') => void;
  onOpenSavedQuiz: (
    subjectId: SubjectId,
    difficulty: QuizDifficulty,
    mode: 'resume' | 'fresh'
  ) => void;
  onOpenAdminExams?: () => void;
}

export const ExamsPage: React.FC<ExamsPageProps> = ({
  student,
  academicYear,
  semester,
  subjects,
  curriculumExams,
  studentResults,
  curriculumExamResults,
  latestQuizDraft,
  isAdminUser,
  onStartTermBank,
  onStartExam,
  onOpenCourse,
  onOpenCurriculumSubject,
  onOpenSavedQuiz,
  onOpenAdminExams,
}) => {
  const isYear1Term1 = academicYear === 'first' && semester === 'term1';
  const totalTermQuestions = useMemo(
    () => getTermQuestionBankTotalCount(subjects),
    [subjects]
  );

  const subjectBankEntries = useMemo(
    () =>
      subjects
        .map((subject) => {
          const questions = getSubjectQuestionBankQuestions(subject);
          const interactiveCourse = subject.interactiveSubjectId
            ? COURSE_MAP[subject.interactiveSubjectId]
            : null;
          const courseResults = interactiveCourse
            ? studentResults.filter((r) => r.subjectId === interactiveCourse.id)
            : [];
          const bankResults = curriculumExamResults.filter(
            (r) => r.examId === getSubjectBankExamId(subject.id)
          );
          const attemptsCount = courseResults.length + bankResults.length;
          const allPercents = [
            ...courseResults.map((r) => r.percentage),
            ...bankResults.map((r) => r.percentage),
          ];
          const bestPercent =
            allPercents.length > 0 ? Math.max(...allPercents) : null;
          return {
            subject,
            questionCount: questions.length,
            attemptsCount,
            bestPercent,
          };
        })
        .filter((entry) => entry.questionCount > 0),
    [subjects, studentResults, curriculumExamResults]
  );

  return (
    <div className="space-y-6 min-w-0">
      {/* Dedicated Hero Banner */}
      <section className="group relative overflow-hidden rounded-3xl bg-gradient-to-l from-[#0D3B8E] via-[#007BFF] to-[#0095FF] p-6 sm:p-8 text-white shadow-lg space-y-5">
        <GeometricCornerMotif color="#FFFFFF" className="absolute -top-10 -left-10 h-44 w-44 opacity-50" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-white/90">
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>مركز الأسئلة والامتحانات · {INSTITUTE_NAME}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white text-balance">
              الأسئلة والامتحانات — {ACADEMIC_YEAR_LABELS[academicYear]} ({SEMESTER_LABELS[semester]})
            </h1>
            <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
              تظهر لك هنا اختبارات بنك الأسئلة والامتحانات المخصصة لـ{' '}
              <strong>
                {ACADEMIC_YEAR_LABELS[academicYear]} · {SEMESTER_LABELS[semester]}
              </strong>{' '}
              ({DEPARTMENT_DISPLAY_LABELS[student.department]}) فقط مع تصحيح فوري وحفظ درجتك تلقائياً.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-2xl bg-white/15 px-4 py-2.5 text-center backdrop-blur-sm">
              <p className="font-mono-num text-xl font-black text-white">
                {totalTermQuestions.toLocaleString('en-US')}
              </p>
              <p className="text-[11px] font-bold text-white/85">سؤال جاهز</p>
            </div>
            <div className="rounded-2xl bg-white/15 px-4 py-2.5 text-center backdrop-blur-sm">
              <p className="font-mono-num text-xl font-black text-white">
                {curriculumExams.length}
              </p>
              <p className="text-[11px] font-bold text-white/85">امتحان مخصص</p>
            </div>
            {isAdminUser && onOpenAdminExams && (
              <button
                type="button"
                onClick={onOpenAdminExams}
                className="inline-flex items-center gap-1.5 rounded-2xl bg-amber-400 px-4 py-3 text-xs font-extrabold text-slate-950 hover:bg-amber-300 transition-colors min-h-[46px]"
              >
                <Plus className="h-4 w-4" />
                إدارة الامتحانات
              </button>
            )}
          </div>
        </div>

        {totalTermQuestions > 0 && (
          <div className="flex flex-wrap items-center gap-3 pt-4 border-t border-white/15">
            <button
              type="button"
              onClick={() => onStartTermBank(50)}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] px-6 py-3 text-sm font-extrabold text-white shadow-md shadow-black/15 transition-colors min-h-[46px]"
            >
              <Play className="h-4 w-4 fill-current" />
              ابدأ اختبار بنك الأسئلة الشامل (50 سؤال)
            </button>
            <button
              type="button"
              onClick={() => onStartTermBank(30)}
              className="inline-flex items-center gap-2 rounded-2xl bg-white/15 hover:bg-white/25 border border-white/25 px-5 py-3 text-sm font-bold text-white transition-colors min-h-[46px]"
            >
              <Play className="h-4 w-4 fill-current" />
              اختبار سريع (30 سؤال)
            </button>
          </div>
        )}
      </section>

      {/* Unfinished Exam Recovery Banner (Year 1 Term 1) */}
      {isYear1Term1 && latestQuizDraft && (() => {
        const draftCourse = COURSE_MAP[latestQuizDraft.subjectId];
        const answeredCount = Object.keys(latestQuizDraft.answers).length;
        return (
          <section className="rounded-3xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/35 p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-start gap-3 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-500 text-slate-950">
                <Clock className="h-5 w-5" />
              </div>
              <div className="min-w-0 space-y-0.5">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  لديك امتحان غير مكتمل — {draftCourse?.name || 'مادة دراسية'} ({DIFFICULTY_LABELS[latestQuizDraft.difficulty]})
                </h2>
                <p className="text-xs text-amber-900/90 dark:text-amber-200">
                  توقفت عند سؤال {latestQuizDraft.currentIndex + 1} من {latestQuizDraft.totalQuestions} · تم حل {answeredCount} · الوقت المتبقي{' '}
                  <span className="font-mono-num font-bold">
                    {formatDraftTime(latestQuizDraft.secondsLeft)}
                  </span>
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onOpenSavedQuiz(latestQuizDraft.subjectId, latestQuizDraft.difficulty, 'fresh')
                }
                className="inline-flex items-center gap-1.5 rounded-2xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-amber-100/60 dark:hover:bg-slate-800 transition-colors min-h-[42px]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                إعادة من البداية
              </button>
              <button
                type="button"
                onClick={() =>
                  onOpenSavedQuiz(latestQuizDraft.subjectId, latestQuizDraft.difficulty, 'resume')
                }
                className="inline-flex items-center gap-1.5 rounded-2xl bg-[#007BFF] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#0066DB] transition-colors min-h-[42px]"
              >
                <Play className="h-3.5 w-3.5" />
                استكمال الامتحان
              </button>
            </div>
          </section>
        );
      })()}

      {/* Section 1: Custom Admin Exams for this Year & Term */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-black text-[#0F1E36] dark:text-white flex items-center gap-2">
            <Award className="h-5 w-5 text-[#007BFF]" />
            الامتحانات المخصصة للترم ({curriculumExams.length})
          </h2>
        </div>

        {curriculumExams.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#007BFF]/25 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-8 text-center space-y-2">
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد امتحانات مخصصة منشورة من الإدارة لـ {SEMESTER_LABELS[semester]} حالياً
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يمكنك التدريب فوراً باستخدام بنك الأسئلة الشامل أو بنوك أسئلة كل مادة بالأسفل.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {curriculumExams.map((exam) => {
              const attempts = curriculumExamResults.filter((r) => r.examId === exam.id);
              const bestPct =
                attempts.length > 0 ? Math.max(...attempts.map((a) => a.percentage)) : null;
              return (
                <article
                  key={exam.id}
                  className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] transition-colors flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF5FF] dark:bg-blue-950/60 px-2.5 py-1 font-bold text-[#007BFF] dark:text-blue-300">
                        <Layers className="h-3 w-3" />
                        {exam.subjectName}
                      </span>
                      {bestPct !== null && (
                        <span className="font-mono-num rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-1 font-bold text-emerald-700 dark:text-emerald-300">
                          أعلى نتيجة {bestPct}%
                        </span>
                      )}
                    </div>
                    <h3 className="text-base font-extrabold text-[#0F1E36] dark:text-white leading-snug">
                      {exam.title}
                    </h3>
                    {exam.instructions && (
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">
                        {exam.instructions}
                      </p>
                    )}
                    <div className="flex items-center gap-3 text-[11px] font-bold text-slate-500 dark:text-slate-400 pt-1">
                      <span className="font-mono-num">{exam.questionCount} سؤال</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-mono-num">
                        <Clock className="h-3.5 w-3.5" />
                        {exam.timeLimitMinutes} دقيقة
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartExam(exam)}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] py-2.5 text-xs font-extrabold text-white transition-colors min-h-[44px]"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    ابدأ الامتحان الآن
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Per-Subject Question Banks */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg sm:text-xl font-black text-[#0F1E36] dark:text-white flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-[#0D3B8E] dark:text-sky-400" />
            بنك أسئلة كل مادة ({subjectBankEntries.length})
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {subjectBankEntries.map(({ subject, questionCount, attemptsCount, bestPercent }) => (
            <button
              key={subject.id}
              type="button"
              onClick={() => {
                if (subject.interactiveSubjectId) {
                  onOpenCourse(subject.interactiveSubjectId);
                } else {
                  onOpenCurriculumSubject(subject, 'exams');
                }
              }}
              className="group relative overflow-hidden text-right rounded-3xl border border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] hover:shadow-lg hover:shadow-[#007BFF]/10 anim-card-interactive flex flex-col justify-between gap-4"
            >
              <GeometricCornerMotif
                color={subject.accentColor}
                className="absolute -top-6 -left-6 h-24 w-24 opacity-50"
              />
              <div className="relative z-10 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <InteractiveSubjectBadge
                    name={subject.name}
                    englishName={subject.englishName}
                    code={subject.code}
                    accentColor={subject.accentColor}
                    size="md"
                  />
                  {bestPercent !== null ? (
                    <InteractiveProgressRing
                      percent={bestPercent}
                      size={44}
                      strokeWidth={4}
                      color={subject.accentColor}
                      label={`أعلى درجة ${bestPercent}%`}
                    />
                  ) : (
                    <span className="font-mono-num text-[11px] font-bold text-[#0D3B8E] dark:text-blue-300">
                      {questionCount.toLocaleString('en-US')} سؤال
                    </span>
                  )}
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <span className="font-mono-num" style={{ color: subject.accentColor }}>
                      {subject.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">
                      {questionCount.toLocaleString('en-US')} سؤال
                    </span>
                  </div>
                  <h3 className="mt-1 text-base font-extrabold text-slate-900 dark:text-white group-hover:text-[#007BFF] transition-colors">
                    {subject.name}
                  </h3>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  6 مستويات (سهل، متوسط، صعب، فاينل، صح وغلط) + بنك غلطات تراكمي
                </p>
              </div>
              <div className="relative z-10 flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-semibold">
                  {attemptsCount > 0 ? `${attemptsCount} محاولة مسجلة` : 'ابدأ أول محاولة الآن'}
                </span>
                <span className="inline-flex items-center gap-1 font-extrabold text-[#32B34A] dark:text-emerald-400 shrink-0">
                  ابدأ الأسئلة
                  <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" />
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
