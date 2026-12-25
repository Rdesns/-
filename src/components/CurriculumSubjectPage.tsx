import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookMarked,
  BookOpen,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  Lightbulb,
  Maximize2,
  Play,
  Plus,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  DEPARTMENT_DISPLAY_LABELS,
  SEMESTER_LABELS,
} from '../data/curriculum';
import {
  buildBuiltInBankExamRecord,
  getCurriculumSubjectContent,
  getSubjectBankExamId,
} from '../data/curriculumContent';
import { DIFFICULTY_LABELS } from '../data/subjects';
import {
  buildCurriculumMistakesExamRecord,
  clearCurriculumMistakes,
  loadCurriculumMistakes,
  removeCurriculumMistake,
} from '../lib/curriculumMistakeBank';
import {
  buildSubjectLevelExamRecord,
  getSubjectLevelCount,
  LEVEL_QUIZ_LENGTH,
  LEVEL_TIME_MINUTES,
} from '../lib/curriculumQuestionBank500';
import { matchesCurriculumSubject } from '../lib/curriculumScope';
import { QUIZ_DIFFICULTIES } from '../lib/examConfig';
import { resolveFileDownloadUrl, resolveImageDisplayUrl } from '../lib/mediaUrls';
import {
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  MistakeQuestionRecord,
  QuizDifficulty,
  StudentProfile,
  StudyMaterial,
  SubjectCourse,
  TextbookRecord,
  VideoLecture,
} from '../types';
import { CurriculumExamLaunchMeta } from './CurriculumExamRunnerPage';
import { PdfFullPageViewer } from './MediaViewerModal';
import { MistakesReviewView } from './MistakesReviewView';

interface CurriculumSubjectPageProps {
  subject: CurriculumSubject;
  student: StudentProfile;
  textbooks: TextbookRecord[];
  videos?: VideoLecture[];
  materials?: StudyMaterial[];
  exams?: CurriculumExamRecord[];
  examResults?: CurriculumExamResultRecord[];
  isAdminUser?: boolean;
  initialTab?: 'lessons' | 'videos' | 'exams' | 'books';
  initialOpenMistakes?: boolean;
  onInitialMistakesConsumed?: () => void;
  onPlayVideo?: (video: VideoLecture) => void;
  onStartExam: (exam: CurriculumExamRecord, meta?: CurriculumExamLaunchMeta) => void;
  onOpenAdminVideos?: () => void;
  onOpenAdminExams?: () => void;
  onOpenTextbooksPage: () => void;
  onOpenAdminTextbooks?: () => void;
  onBack: () => void;
}

type SubjectTab = 'lessons' | 'videos' | 'exams' | 'books';

const LEVEL_STYLES: Record<QuizDifficulty, { accent: string; badge: string }> = {
  easy: {
    accent: 'border-emerald-200 dark:border-emerald-900/60 hover:border-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
  },
  medium: {
    accent: 'border-sky-200 dark:border-sky-900/60 hover:border-[#007BFF]',
    badge: 'bg-[#EBF5FF] text-[#007BFF] dark:bg-blue-950/60 dark:text-blue-300',
  },
  hard: {
    accent: 'border-amber-200 dark:border-amber-900/60 hover:border-amber-500',
    badge: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
  },
  final: {
    accent: 'border-violet-200 dark:border-violet-900/60 hover:border-violet-500',
    badge: 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300',
  },
  tf_small: {
    accent: 'border-cyan-200 dark:border-cyan-900/60 hover:border-cyan-500',
    badge: 'bg-cyan-50 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300',
  },
  tf_large: {
    accent: 'border-indigo-200 dark:border-indigo-900/60 hover:border-indigo-500',
    badge: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300',
  },
};

export const CurriculumSubjectPage: React.FC<CurriculumSubjectPageProps> = ({
  subject,
  student,
  textbooks,
  videos = [],
  materials = [],
  exams = [],
  examResults = [],
  isAdminUser = false,
  initialTab,
  initialOpenMistakes = false,
  onInitialMistakesConsumed,
  onPlayVideo,
  onStartExam,
  onOpenAdminVideos,
  onOpenAdminExams,
  onOpenTextbooksPage,
  onOpenAdminTextbooks,
  onBack,
}) => {
  const subjectContent = getCurriculumSubjectContent(subject.id);
  const lessons = subjectContent?.lessons ?? [];

  const [activeTab, setActiveTab] = useState<SubjectTab>(
    initialOpenMistakes
      ? 'exams'
      : initialTab
      ? initialTab
      : lessons.length > 0
      ? 'lessons'
      : 'exams'
  );
  const [selectedLessonIndex, setSelectedLessonIndex] = useState(0);
  const [previewBook, setPreviewBook] = useState<TextbookRecord | null>(null);
  const [previewStudyPdf, setPreviewStudyPdf] = useState<StudyMaterial | null>(null);
  const [mistakes, setMistakes] = useState<MistakeQuestionRecord[]>(() =>
    loadCurriculumMistakes(student.uid, subject.id)
  );
  const [showMistakesReview, setShowMistakesReview] = useState(initialOpenMistakes);

  useEffect(() => {
    setSelectedLessonIndex(0);
    setPreviewStudyPdf(null);
    setMistakes(loadCurriculumMistakes(student.uid, subject.id));
    if (initialOpenMistakes) {
      setShowMistakesReview(true);
      setActiveTab('exams');
      onInitialMistakesConsumed?.();
    } else if (initialTab) {
      setShowMistakesReview(false);
      setActiveTab(initialTab);
    } else {
      setShowMistakesReview(false);
      setActiveTab(lessons.length > 0 ? 'lessons' : 'exams');
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject.id, student.uid, initialTab]);

  const refreshMistakes = () => {
    setMistakes(loadCurriculumMistakes(student.uid, subject.id));
  };

  const matchedVideos = videos
    .filter((v) => matchesCurriculumSubject(v, subject))
    .sort((a, b) => a.lectureOrder - b.lectureOrder);

  const matchedMaterials = materials
    .filter((m) => matchesCurriculumSubject(m, subject))
    .sort((a, b) => a.itemOrder - b.itemOrder);

  const matchedBooks = textbooks.filter(
    (b) =>
      b.academicYear === subject.academicYear &&
      b.semester === subject.semester &&
      (b.subjectName.trim().toLowerCase() === subject.name.trim().toLowerCase() ||
        b.subjectName.includes(subject.name) ||
        subject.name.includes(b.subjectName))
  );

  const matchedExams = exams.filter(
    (e) =>
      e.academicYear === subject.academicYear &&
      e.semester === subject.semester &&
      (e.curriculumSubjectId === subject.id ||
        e.subjectName.trim().toLowerCase() === subject.name.trim().toLowerCase())
  );

  const bankExamId = getSubjectBankExamId(subject.id);
  const bankAttempts = examResults.filter((r) => r.examId === bankExamId);
  const bestBankPct =
    bankAttempts.length > 0
      ? Math.max(...bankAttempts.map((a) => a.percentage))
      : null;

  const activeLesson = lessons[selectedLessonIndex] ?? lessons[0] ?? null;

  const previewMaterial: StudyMaterial | null = previewBook
    ? {
        id: previewBook.id,
        title: `${previewBook.title} — ${previewBook.subjectName}`,
        description: previewBook.description,
        subjectId: 'law',
        department: previewBook.department,
        materialType: 'pdf',
        fileUrl: previewBook.fileUrl,
        itemOrder: previewBook.itemOrder,
      }
    : null;

  // Lightweight adapter to reuse MistakesReviewView seamlessly
  const subjectAsCourseAdapter: SubjectCourse = {
    id: 'law',
    code: subject.code,
    name: subject.name,
    englishName: subject.englishName,
    departmentScope: 'مشترك للشعبتين',
    accentColor: subject.accentColor,
    description: subject.description,
    syllabusTopics: subject.syllabusTopics || [],
    lessons: [],
    summaries: [],
    quizzes: {} as SubjectCourse['quizzes'],
  };

  const launchMistakesExam = () => {
    if (mistakes.length === 0) return;
    const exam = buildCurriculumMistakesExamRecord(subject, mistakes);
    onStartExam(exam, {
      mistakeBankSubjectKey: subject.id,
      isMistakesExam: true,
      onMistakesUpdated: refreshMistakes,
    });
  };

  if (showMistakesReview) {
    return (
      <MistakesReviewView
        course={subjectAsCourseAdapter}
        mistakes={mistakes}
        onBack={() => setShowMistakesReview(false)}
        onStartExam={launchMistakesExam}
        onRemoveMistake={async (qId) => {
          setMistakes(removeCurriculumMistake(student.uid, subject.id, qId));
        }}
        onClearAll={async () => {
          setMistakes(clearCurriculumMistakes(student.uid, subject.id));
        }}
      />
    );
  }

  return (
    <div className="space-y-6 min-w-0 anim-page-enter" dir="rtl">
      {/* Full-Page Subject Hero Header */}
      <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-7 shadow-sm space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#007BFF] dark:text-sky-400 hover:underline"
        >
          <ArrowRight className="h-4 w-4" />
          العودة إلى المواد الدراسية
        </button>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="font-mono-num" style={{ color: subject.accentColor }}>
                {subject.code}
              </span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {ACADEMIC_YEAR_LABELS[subject.academicYear]}
              </span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="text-slate-500 dark:text-slate-400">
                {SEMESTER_LABELS[subject.semester]}
              </span>
              <span className="text-slate-300 dark:text-slate-600">·</span>
              <span className="font-mono-num text-amber-700 dark:text-amber-400">
                {subject.creditHours} ساعات معتمدة
              </span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-[#0F1E36] dark:text-white">
              {subject.name}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              {subject.englishName} · {DEPARTMENT_DISPLAY_LABELS[subject.department]}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="rounded-2xl bg-[#EBF5FF] dark:bg-blue-950/50 px-4 py-2.5 text-center">
              <p className="font-mono-num text-lg font-black text-[#0D3B8E] dark:text-sky-300">
                500
              </p>
              <p className="text-[10px] font-bold text-slate-600 dark:text-slate-400">سؤال متاح</p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('exams')}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] px-5 py-3 text-xs sm:text-sm font-extrabold text-white min-h-[46px]"
            >
              <ClipboardCheck className="h-4 w-4" />
              الاختبارات وبنك الأسئلة
            </button>
          </div>
        </div>

        {/* 4-Tab Bar */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('lessons')}
            className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-extrabold transition-colors min-h-[44px] ${
              activeTab === 'lessons'
                ? 'bg-[#007BFF] text-white shadow-sm'
                : 'bg-[#F4F9FF] dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF]'
            }`}
          >
            <BookOpen className="h-4 w-4 shrink-0" />
            <span>الشرح ({lessons.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('exams')}
            className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-extrabold transition-colors min-h-[44px] ${
              activeTab === 'exams'
                ? 'bg-[#32B34A] text-white shadow-sm'
                : 'bg-[#F4F9FF] dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-emerald-50'
            }`}
          >
            <ClipboardCheck className="h-4 w-4 shrink-0" />
            <span>الاختبارات (500 سؤال)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('videos')}
            className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-extrabold transition-colors min-h-[44px] ${
              activeTab === 'videos'
                ? 'bg-[#00B8C8] text-white shadow-sm'
                : 'bg-[#F4F9FF] dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-cyan-50'
            }`}
          >
            <Film className="h-4 w-4 shrink-0" />
            <span>فيديو وملفات ({matchedVideos.length + matchedMaterials.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('books')}
            className={`flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-extrabold transition-colors min-h-[44px] ${
              activeTab === 'books'
                ? 'bg-[#0D3B8E] text-white shadow-sm'
                : 'bg-[#F4F9FF] dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF]'
            }`}
          >
            <BookMarked className="h-4 w-4 shrink-0" />
            <span>الكتب ({matchedBooks.length})</span>
          </button>
        </div>
      </section>

      {/* TAB 1: DETAILED LESSONS */}
      {activeTab === 'lessons' && (
        <section className="space-y-5">
          {lessons.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-8 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                الشرح التفصيلي قيد الإضافة — يمكنك حالياً استعراض موضوعات المقرر وحل الـ 500 سؤال في تبويب الاختبارات.
              </p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                {subject.syllabusTopics.map((topic) => (
                  <span
                    key={topic}
                    className="rounded-full bg-[#EBF5FF] dark:bg-slate-800 px-3 py-1 text-xs font-bold text-[#0D3B8E] dark:text-sky-300"
                  >
                    {topic}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Lessons sidebar */}
              <div className="lg:col-span-4 space-y-2">
                {lessons.map((lesson, idx) => (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => setSelectedLessonIndex(idx)}
                    className={`w-full text-right rounded-2xl border p-4 transition-all ${
                      selectedLessonIndex === idx
                        ? 'border-[#007BFF] bg-[#007BFF] text-white shadow-sm'
                        : 'border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-100 hover:border-[#007BFF]/40'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-bold ${
                        selectedLessonIndex === idx
                          ? 'text-white/80'
                          : 'text-[#007BFF] dark:text-sky-400'
                      }`}
                    >
                      الدرس {idx + 1} · {lesson.duration}
                    </p>
                    <p className="text-sm font-extrabold mt-0.5 leading-snug">{lesson.title}</p>
                  </button>
                ))}
              </div>

              {/* Active lesson content */}
              {activeLesson && (
                <div className="lg:col-span-8 rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 sm:p-7 shadow-sm space-y-5">
                  <div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF5FF] dark:bg-blue-950/60 px-3 py-1 text-xs font-bold text-[#007BFF] dark:text-blue-300">
                      <Clock className="h-3.5 w-3.5" />
                      {activeLesson.duration}
                    </span>
                    <h2 className="mt-2.5 text-xl sm:text-2xl font-black text-[#0F1E36] dark:text-white">
                      {activeLesson.title}
                    </h2>
                  </div>

                  {activeLesson.keyPoints.length > 0 && (
                    <div className="rounded-2xl bg-[#F4F9FF] dark:bg-slate-800/70 p-4 space-y-2">
                      <h3 className="text-xs font-black text-[#0D3B8E] dark:text-sky-300">
                        أهم النقاط الرئيسية:
                      </h3>
                      <ul className="space-y-1.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 list-disc pr-5">
                        {activeLesson.keyPoints.map((pt) => (
                          <li key={pt}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="text-sm font-black text-[#0F1E36] dark:text-white">
                      الشرح التفصيلي:
                    </h3>
                    <p className="text-sm leading-8 text-slate-700 dark:text-slate-200 whitespace-pre-line">
                      {activeLesson.detailedExplanation}
                    </p>
                  </div>

                  {activeLesson.practicalExample && (
                    <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-1.5">
                      <h3 className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <Lightbulb className="h-4 w-4" />
                        مثال تطبيقي عملي:
                      </h3>
                      <p className="text-xs sm:text-sm leading-relaxed text-amber-950 dark:text-amber-100">
                        {activeLesson.practicalExample}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: LEVELS (6), 500-Q BANK, MISTAKE BANK & CUSTOM EXAMS */}
      {activeTab === 'exams' && (
        <section className="space-y-6">
          {/* Cumulative Mistakes Bank Card (EXACT Year 1 Term 1 Pattern!) */}
          <div
            className={`rounded-3xl border p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm ${
              mistakes.length > 0
                ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A]'
            }`}
          >
            <div className="flex items-start gap-3.5 min-w-0">
              <div
                className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                  mistakes.length > 0
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                }`}
              >
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="min-w-0 space-y-1">
                <h2 className="text-base sm:text-lg font-black text-[#0F1E36] dark:text-white">
                  {mistakes.length > 0
                    ? `بنك الغلطات والامتحان التجميعي (${mistakes.length} ${
                        mistakes.length === 1 ? 'سؤال' : 'أسئلة'
                      })`
                    : 'بنك الغلطات والامتحان التجميعي للمادة'}
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {mistakes.length > 0
                    ? 'كل سؤال تخطئ فيه يُحفظ هنا تلقائياً مع الشرح، وعند إعادة اختباره والإجابة عليه بشكل صحيح يُزال تلقائياً من البنك.'
                    : 'لا توجد غلطات مسجلة في هذه المادة حالياً. أي سؤال تخطئ فيه أثناء حل أي مستوى سيُضاف هنا تلقائياً.'}
                </p>
              </div>
            </div>

            {mistakes.length > 0 && (
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowMistakesReview(true)}
                  className="inline-flex items-center gap-1.5 rounded-2xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-extrabold text-rose-700 dark:text-rose-300 hover:bg-rose-50 min-h-[44px]"
                >
                  <AlertTriangle className="h-4 w-4" />
                  عرض شرح الغلطات ({mistakes.length})
                </button>
                <button
                  type="button"
                  onClick={launchMistakesExam}
                  className="inline-flex items-center gap-1.5 rounded-2xl bg-rose-600 hover:bg-rose-700 px-5 py-2.5 text-xs font-extrabold text-white min-h-[44px]"
                >
                  <Play className="h-4 w-4 fill-current" />
                  امتحان الغلطات ({mistakes.length})
                </button>
              </div>
            )}
          </div>

          {/* 6 Difficulty Levels (500-Question Bank per Subject) */}
          <div className="space-y-3">
            <h2 className="text-lg font-black text-[#0F1E36] dark:text-white">
              مستويات الاختبارات ({subject.name} — 500 سؤال)
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {QUIZ_DIFFICULTIES.map((diff) => {
                const style = LEVEL_STYLES[diff];
                const levelExamId = `lvl_${subject.id}_${diff}`;
                const attempts = examResults.filter((r) => r.examId === levelExamId);
                const bestPct =
                  attempts.length > 0
                    ? Math.max(...attempts.map((a) => a.percentage))
                    : null;
                const poolCount = getSubjectLevelCount(subject, diff);
                const quizLen = LEVEL_QUIZ_LENGTH[diff];
                const timeMin = LEVEL_TIME_MINUTES[diff];
                return (
                  <div
                    key={diff}
                    className={`rounded-3xl border bg-white dark:bg-[#0F172A] p-5 shadow-sm transition-all flex flex-col justify-between gap-4 ${style.accent}`}
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className={`rounded-full px-3 py-1 text-xs font-extrabold ${style.badge}`}>
                          {DIFFICULTY_LABELS[diff]}
                        </span>
                        <span className="font-mono-num text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          بنك {poolCount} سؤال
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {quizLen} سؤال عشوائي في كل محاولة · المدة {timeMin} دقيقة
                      </p>
                      {bestPct !== null && (
                        <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 font-mono-num">
                          أعلى درجة: {bestPct}% ({attempts.length} محاولة)
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        onStartExam(buildSubjectLevelExamRecord(subject, diff), {
                          mistakeBankSubjectKey: subject.id,
                          mistakeDifficulty: diff,
                          onMistakesUpdated: refreshMistakes,
                        })
                      }
                      className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#007BFF] hover:bg-[#0066DB] py-2.5 text-xs font-extrabold text-white transition-colors min-h-[44px]"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      ابدأ {DIFFICULTY_LABELS[diff]}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Comprehensive 50-Question Exam from 500-Q Bank */}
          <div className="rounded-3xl bg-gradient-to-l from-[#0D3B8E] via-[#007BFF] to-[#0095FF] p-6 text-white shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="text-lg font-black">
                اختبار بنك الأسئلة الشامل — {subject.name}
              </h3>
              <p className="text-xs sm:text-sm text-white/90">
                50 سؤالاً متنوعاً من بنك الـ 500 سؤال (اختيار من متعدد + صح وغلط) مع حفظ الغلطات والدرجة تلقائياً.
                {bestBankPct !== null ? ` أعلى نتيجة سابقة: ${bestBankPct}%.` : ''}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onStartExam(buildBuiltInBankExamRecord(subject, subjectContent, 50), {
                  mistakeBankSubjectKey: subject.id,
                  mistakeDifficulty: 'final',
                  onMistakesUpdated: refreshMistakes,
                })
              }
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] px-6 py-3 text-sm font-extrabold text-white shrink-0 min-h-[46px]"
            >
              <Play className="h-4 w-4 fill-current" />
              ابدأ الاختبار الشامل (50 سؤال)
            </button>
          </div>

          {/* Custom Admin Exams */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-black text-[#0F1E36] dark:text-white">
                امتحانات الإدارة المخصصة للمادة ({matchedExams.length})
              </h3>
              {isAdminUser && onOpenAdminExams && (
                <button
                  type="button"
                  onClick={onOpenAdminExams}
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  إضافة امتحان
                </button>
              )}
            </div>

            {matchedExams.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 text-center">
                لا توجد امتحانات مخصصة من الإدارة لهذه المادة حالياً.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {matchedExams.map((exam) => {
                  const attempts = examResults.filter((r) => r.examId === exam.id);
                  const bestPct =
                    attempts.length > 0
                      ? Math.max(...attempts.map((a) => a.percentage))
                      : null;
                  return (
                    <div
                      key={exam.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          {exam.title}
                        </h4>
                        {bestPct !== null && (
                          <span className="font-mono-num rounded-full bg-emerald-50 dark:bg-emerald-950/60 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                            {bestPct}%
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                        {exam.questionCount} سؤال · {exam.timeLimitMinutes} دقيقة
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onStartExam(exam, {
                            mistakeBankSubjectKey: subject.id,
                            mistakeDifficulty: 'final',
                            onMistakesUpdated: refreshMistakes,
                          })
                        }
                        className="inline-flex items-center gap-1.5 rounded-2xl bg-[#32B34A] hover:bg-[#289A3D] px-4 py-2 text-xs font-extrabold text-white"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        ابدأ الامتحان
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 3: VIDEOS & MATERIALS */}
      {activeTab === 'videos' && (
        <section className="space-y-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-black text-[#0F1E36] dark:text-white">
              فيديوهات الشرح ({matchedVideos.length})
            </h2>
            {isAdminUser && onOpenAdminVideos && (
              <button
                type="button"
                onClick={onOpenAdminVideos}
                className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-slate-950"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة فيديو
              </button>
            )}
          </div>

          {matchedVideos.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 text-center">
              لا توجد فيديوهات شرح مضافة لهذه المادة حالياً.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {matchedVideos.map((vid) => (
                <div
                  key={vid.id}
                  className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
                >
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {vid.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {vid.description || vid.instructor}
                  </p>
                  <button
                    type="button"
                    onClick={() => onPlayVideo?.(vid)}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-[#32B34A] px-4 py-2 text-xs font-extrabold text-white"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    تشغيل داخل المنصة
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-3">
            <h2 className="text-base font-black text-[#0F1E36] dark:text-white">
              الملخصات والملفات ({matchedMaterials.length})
            </h2>
            {matchedMaterials.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 text-center">
                لا توجد ملخصات أو ملفات مضافة لهذه المادة حالياً.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {matchedMaterials.map((mat) => (
                  <div
                    key={mat.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EBF5FF] dark:bg-blue-950/60 text-[#007BFF]">
                        {mat.materialType === 'image' ? (
                          <ImageIcon className="h-5 w-5" />
                        ) : (
                          <FileText className="h-5 w-5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {mat.title}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">{mat.description}</p>
                      </div>
                    </div>
                    {mat.materialType === 'pdf' ? (
                      <button
                        type="button"
                        onClick={() => setPreviewStudyPdf(mat)}
                        className="shrink-0 rounded-xl bg-[#007BFF] px-3 py-2 text-xs font-bold text-white"
                      >
                        عرض PDF
                      </button>
                    ) : (
                      <a
                        href={resolveImageDisplayUrl(mat.fileUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        فتح
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* TAB 4: TEXTBOOKS */}
      {activeTab === 'books' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-black text-[#0F1E36] dark:text-white">
              كتب المادة الدراسية ({matchedBooks.length})
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenTextbooksPage}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                فتح مكتبة كتب الترم
              </button>
              {isAdminUser && onOpenAdminTextbooks && (
                <button
                  type="button"
                  onClick={onOpenAdminTextbooks}
                  className="inline-flex items-center gap-1 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-extrabold text-slate-950"
                >
                  <Plus className="h-3.5 w-3.5" />
                  إضافة كتاب
                </button>
              )}
            </div>
          </div>

          {matchedBooks.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-6 text-center">
              لا توجد كتب مضافة لهذه المادة حالياً.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {matchedBooks.map((book) => (
                <div
                  key={book.id}
                  className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
                >
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {book.title}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {book.description || book.author}
                  </p>
                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setPreviewBook(book)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#007BFF] py-2 text-xs font-extrabold text-white"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                      فتح الكتاب
                    </button>
                    <a
                      href={resolveFileDownloadUrl(book.fileUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200"
                    >
                      <Download className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {previewMaterial && (
        <PdfFullPageViewer
          material={previewMaterial}
          onClose={() => setPreviewBook(null)}
        />
      )}
      {previewStudyPdf && (
        <PdfFullPageViewer
          material={previewStudyPdf}
          onClose={() => setPreviewStudyPdf(null)}
        />
      )}
    </div>
  );
};
