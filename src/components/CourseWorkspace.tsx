import React, { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Lightbulb,
  Maximize2,
  Play,
  PlayCircle,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import { DIFFICULTY_LABELS } from '../data/subjects';
import { QUIZ_DIFFICULTIES } from '../lib/examConfig';
import { db, logFirestoreError, OperationType } from '../lib/firebase';
import {
  resolveFileDownloadUrl,
  resolveImageDisplayUrl,
  resolvePdfPreviewUrl,
} from '../lib/mediaUrls';
import {
  buildMistakesQuizBank,
  clearSubjectMistakes,
  getMistakeBankId,
  parseMistakeBankDoc,
  removeSingleMistake,
} from '../lib/mistakeBank';
import {
  clearQuizDraft,
  formatDraftTime,
  getCourseQuizDrafts,
  QuizDraft,
} from '../lib/quizDrafts';
import {
  MistakeQuestionRecord,
  QuizDifficulty,
  QuizResultRecord,
  StudentProfile,
  StudyMaterial,
  SubjectCourse,
  SubjectId,
  VideoLecture,
} from '../types';
import { CertificateData, CertificateModal } from './CertificateCard';
import { MistakesReviewView } from './MistakesReviewView';
import { QuizRunner, QuizStartMode } from './QuizRunner';

interface CourseWorkspaceProps {
  course: SubjectCourse;
  student: StudentProfile;
  studentResults: QuizResultRecord[];
  videos: VideoLecture[];
  materials: StudyMaterial[];
  isAdminUser?: boolean;
  initialQuizDifficulty?: QuizDifficulty | null;
  initialQuizMode?: QuizStartMode;
  onInitialQuizConsumed?: () => void;
  onDraftChange?: () => void;
  onBack: () => void;
  onResultSaved: (result: QuizResultRecord) => void;
  onPlayVideo: (video: VideoLecture) => void;
  onOpenAdminMaterials?: (subjectId: SubjectId) => void;
}

export const CourseWorkspace: React.FC<CourseWorkspaceProps> = ({
  course,
  student,
  studentResults,
  videos,
  materials,
  isAdminUser = false,
  initialQuizDifficulty = null,
  initialQuizMode = 'prompt',
  onInitialQuizConsumed,
  onDraftChange,
  onBack,
  onResultSaved,
  onPlayVideo,
  onOpenAdminMaterials,
}) => {
  const [activeTab, setActiveTab] = useState<'lessons' | 'summaries' | 'quizzes'>(() =>
    initialQuizDifficulty ? 'quizzes' : 'lessons'
  );
  const [activeLessonIndex, setActiveLessonIndex] = useState(0);
  const [activeQuizDifficulty, setActiveQuizDifficulty] = useState<QuizDifficulty | null>(
    initialQuizDifficulty
  );
  const [activeQuizMode, setActiveQuizMode] = useState<QuizStartMode>(initialQuizMode);
  const [draftsByDiff, setDraftsByDiff] = useState<Partial<Record<QuizDifficulty, QuizDraft>>>(() =>
    getCourseQuizDrafts(student.uid, course.id)
  );
  const [previewImage, setPreviewImage] = useState<StudyMaterial | null>(null);
  const [previewPdf, setPreviewPdf] = useState<StudyMaterial | null>(null);
  const [selectedCertificate, setSelectedCertificate] = useState<CertificateData | null>(null);
  const [mistakes, setMistakes] = useState<MistakeQuestionRecord[]>([]);
  const [showMistakesReview, setShowMistakesReview] = useState(false);
  const [mistakesExamSnapshot, setMistakesExamSnapshot] = useState<MistakeQuestionRecord[] | null>(null);

  useEffect(() => {
    setShowMistakesReview(false);
    setMistakesExamSnapshot(null);
    const bankId = getMistakeBankId(student.uid, course.id);
    const bankRef = doc(db, 'mistakeBanks', bankId);
    const unsub = onSnapshot(
      bankRef,
      (snap) => {
        if (!snap.exists()) {
          setMistakes([]);
          return;
        }
        setMistakes(parseMistakeBankDoc(snap.data()));
      },
      (err) => {
        logFirestoreError(err, OperationType.GET, `mistakeBanks/${bankId}`);
      }
    );
    return () => unsub();
  }, [student.uid, course.id]);

  const startMistakesExam = () => {
    if (mistakes.length === 0) return;
    setMistakesExamSnapshot([...mistakes]);
    setShowMistakesReview(false);
    setActiveQuizDifficulty(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenMistakesReview = () => {
    setActiveQuizDifficulty(null);
    setMistakesExamSnapshot(null);
    setShowMistakesReview(true);
    setActiveTab('quizzes');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const refreshDrafts = () => {
    setDraftsByDiff(getCourseQuizDrafts(student.uid, course.id));
    onDraftChange?.();
  };

  useEffect(() => {
    if (initialQuizDifficulty) {
      setActiveTab('quizzes');
      setActiveQuizDifficulty(initialQuizDifficulty);
      setActiveQuizMode(initialQuizMode);
      onInitialQuizConsumed?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuizDifficulty, initialQuizMode]);

  useEffect(() => {
    setDraftsByDiff(getCourseQuizDrafts(student.uid, course.id));
  }, [student.uid, course.id, activeQuizDifficulty]);

  const startQuiz = (diff: QuizDifficulty, mode: QuizStartMode) => {
    if (mode === 'fresh') {
      clearQuizDraft(student.uid, course.id, diff);
      refreshDrafts();
    }
    setActiveQuizMode(mode);
    setActiveQuizDifficulty(diff);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const courseVideos = videos.filter(
    (v) =>
      v.subjectId === course.id &&
      (v.department === 'all' || v.department === student.department)
  );

  const courseMaterials = materials.filter(
    (m) =>
      m.subjectId === course.id &&
      (m.department === 'all' || m.department === student.department)
  );
  const courseImages = courseMaterials.filter((m) => m.materialType === 'image');
  const coursePdfs = courseMaterials.filter((m) => m.materialType === 'pdf');

  if (mistakesExamSnapshot && mistakesExamSnapshot.length > 0) {
    const sourceDifficultyById: Record<string, QuizDifficulty> = {};
    for (const m of mistakesExamSnapshot) {
      sourceDifficultyById[m.id] = m.difficulty;
    }
    return (
      <QuizRunner
        key={`${course.id}_mistakes_${mistakesExamSnapshot.length}`}
        course={course}
        quiz={buildMistakesQuizBank(course.name, mistakesExamSnapshot)}
        student={student}
        initialMode="fresh"
        isMistakesExam
        sourceDifficultyById={sourceDifficultyById}
        onExit={() => {
          setMistakesExamSnapshot(null);
          setActiveTab('quizzes');
        }}
        onResultSaved={onResultSaved}
      />
    );
  }

  if (showMistakesReview) {
    return (
      <MistakesReviewView
        course={course}
        mistakes={mistakes}
        onBack={() => {
          setShowMistakesReview(false);
          setActiveTab('quizzes');
        }}
        onStartExam={startMistakesExam}
        onRemoveMistake={(qId) =>
          removeSingleMistake(student.uid, course.id, qId, mistakes)
        }
        onClearAll={() => clearSubjectMistakes(student.uid, course.id)}
      />
    );
  }

  if (activeQuizDifficulty) {
    return (
      <QuizRunner
        key={`${course.id}_${activeQuizDifficulty}_${activeQuizMode}`}
        course={course}
        quiz={course.quizzes[activeQuizDifficulty]}
        student={student}
        initialMode={activeQuizMode}
        onDraftChange={refreshDrafts}
        onOpenMistakesBank={handleOpenMistakesReview}
        onExit={() => {
          setActiveQuizDifficulty(null);
          refreshDrafts();
        }}
        onResultSaved={onResultSaved}
      />
    );
  }

  const activeLesson = course.lessons[activeLessonIndex] || course.lessons[0];
  const mcqOrder: QuizDifficulty[] = ['easy', 'medium', 'hard', 'final'];
  const tfOrder: QuizDifficulty[] = ['tf_small', 'tf_large'];

  const getBestScore = (diff: QuizDifficulty) => {
    const matching = studentResults.filter(
      (r) => r.subjectId === course.id && r.difficulty === diff
    );
    if (matching.length === 0) return null;
    return matching.reduce((best, cur) => (cur.percentage > best.percentage ? cur : best));
  };

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      {/* Course Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm space-y-5 min-w-0">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4 min-w-0">
          <div className="space-y-2 min-w-0">
            <button
              onClick={onBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F2A5F] dark:text-blue-400 hover:underline min-h-[36px]"
            >
              <ArrowRight className="h-4 w-4 shrink-0" />
              العودة لكل المواد
            </button>

            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono-num font-semibold">{course.code}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{course.englishName}</span>
              <span aria-hidden="true">·</span>
              <span>{course.departmentScope}</span>
            </div>

            <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white text-balance">
              {course.name}
            </h1>
            <p className="max-w-3xl text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              {course.description}
            </p>
          </div>

          <div className="grid grid-cols-3 lg:inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 p-1 w-full lg:w-auto shrink-0">
            <button
              onClick={() => setActiveTab('lessons')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold transition-colors min-h-[40px] min-w-0 ${
                activeTab === 'lessons'
                  ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
              <span className="truncate">الشرح ({course.lessons.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('summaries')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold transition-colors min-h-[40px] min-w-0 ${
                activeTab === 'summaries'
                  ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileText className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
              <span className="truncate">الملخصات ({course.summaries.length + courseMaterials.length})</span>
            </button>
            <button
              onClick={() => setActiveTab('quizzes')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 sm:px-3.5 py-2 text-[11px] sm:text-xs font-bold transition-colors min-h-[40px] min-w-0 ${
                activeTab === 'quizzes'
                  ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
              <span className="truncate">
                الاختبارات (
                {QUIZ_DIFFICULTIES.reduce(
                  (sum, d) => sum + course.quizzes[d].questions.length,
                  0
                )}
                )
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Tab 1: Lessons */}
      {activeTab === 'lessons' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start min-w-0">
          <div className="lg:col-span-4 space-y-4 min-w-0">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3 px-1">
                محاضرات الشرح المكتوبة
              </h3>
              <div className="space-y-2">
                {course.lessons.map((lesson, idx) => (
                  <button
                    key={lesson.id}
                    onClick={() => setActiveLessonIndex(idx)}
                    className={`w-full rounded-xl border p-3.5 text-right transition-all ${
                      idx === activeLessonIndex
                        ? 'border-[#0F2A5F] bg-[#0F2A5F]/5 dark:border-blue-500 dark:bg-blue-950/30'
                        : 'border-slate-100 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                      {lesson.title}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      مدة القراءة: {lesson.duration}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            {courseVideos.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                  فيديوهات الشرح المضافة للمادة ({courseVideos.length})
                </h3>
                <div className="space-y-2">
                  {courseVideos.map((vid) => (
                    <button
                      key={vid.id}
                      onClick={() => onPlayVideo(vid)}
                      className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {vid.title}
                        </p>
                        <p className="text-[11px] text-slate-500">{vid.instructor || 'شرح مسجل'}</p>
                      </div>
                      <PlayCircle className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 md:p-8 shadow-sm space-y-6 min-w-0">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {course.name} · {activeLesson.duration}
              </p>
              <h2 className="mt-1 text-lg sm:text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white text-balance">
                {activeLesson.title}
              </h2>
            </div>

            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
                أهم النقاط الجوهرية في المحاضرة
              </h3>
              <ul className="space-y-2.5">
                {activeLesson.keyPoints.map((pt, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300"
                  >
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-1" />
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-slate-100 dark:border-slate-800 pt-5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-2.5">
                الشرح الأكاديمي المفصل
              </h3>
              <p className="text-sm md:text-[15px] leading-loose text-slate-700 dark:text-slate-300 whitespace-pre-line">
                {activeLesson.detailedExplanation}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 sm:p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white mb-2">
                <Lightbulb className="h-4 w-4 text-amber-600 shrink-0" />
                <span>تطبيق عملي ومثال امتحاني</span>
              </div>
              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200 whitespace-pre-line">
                {activeLesson.practicalExample}
              </p>
            </div>

            {course.lessons.length > 1 && (
              <div className="flex items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
                <button
                  type="button"
                  disabled={activeLessonIndex <= 0}
                  onClick={() => {
                    setActiveLessonIndex((prev) => Math.max(0, prev - 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  المحاضرة السابقة
                </button>
                <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                  {activeLessonIndex + 1} / {course.lessons.length}
                </span>
                <button
                  type="button"
                  disabled={activeLessonIndex >= course.lessons.length - 1}
                  onClick={() => {
                    setActiveLessonIndex((prev) => Math.min(course.lessons.length - 1, prev + 1));
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-40 transition-colors"
                >
                  المحاضرة التالية
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Summaries, Images & PDFs */}
      {activeTab === 'summaries' && (
        <div className="space-y-8">
          {/* Uploaded Summary Images & PDFs Section */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-base md:text-lg font-extrabold text-slate-900 dark:text-white">
                  صور الملخصات وملفات PDF — {course.name}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ملازم PDF وصور التلخيص الخاصة بهذه المادة متاحة للعرض المباشر والتحميل.
                </p>
              </div>
              {isAdminUser && onOpenAdminMaterials && (
                <button
                  onClick={() => onOpenAdminMaterials(course.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
                >
                  <Plus className="h-4 w-4" />
                  إضافة صور أو PDF للمادة
                </button>
              )}
            </div>

            {courseMaterials.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <ImageIcon className="mx-auto h-9 w-9 text-slate-300 dark:text-slate-600" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  لم يتم رفع صور ملخصات أو ملفات PDF لهذه المادة بعد
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ستظهر هنا تلقائياً جميع صور التلخيص والملازم بمجرد إضافتها من لوحة الإدارة.
                </p>
              </div>
            ) : (
              <div className="space-y-6">
                {coursePdfs.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-red-600 dark:text-red-400" />
                      ملازم وملفات PDF ({coursePdfs.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {coursePdfs.map((pdf) => (
                        <div
                          key={pdf.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-4 flex flex-col justify-between gap-4"
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 font-mono-num text-xs font-extrabold">
                              PDF
                            </div>
                            <div className="min-w-0">
                              <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                                {pdf.title}
                              </h4>
                              {pdf.description && (
                                <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                                  {pdf.description}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPreviewPdf(pdf)}
                              className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3.5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
                            >
                              <Maximize2 className="h-3.5 w-3.5" />
                              فتح داخل المنصة
                            </button>
                            <a
                              href={resolveFileDownloadUrl(pdf.fileUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              download
                              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              <Download className="h-3.5 w-3.5" />
                              تحميل
                            </a>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {courseImages.length > 0 && (
                  <div className="space-y-3">
                    <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ImageIcon className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400" />
                      صور الملخصات ({courseImages.length})
                    </h3>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                      {courseImages.map((img) => (
                        <div
                          key={img.id}
                          className="group rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 overflow-hidden flex flex-col justify-between"
                        >
                          <button
                            type="button"
                            onClick={() => setPreviewImage(img)}
                            className="relative aspect-[4/3] w-full overflow-hidden bg-slate-200 dark:bg-slate-800 text-right"
                          >
                            <img
                              src={resolveImageDisplayUrl(img.fileUrl)}
                              alt={img.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                            <span className="absolute bottom-2 left-2 flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900/75 text-white">
                              <Maximize2 className="h-3.5 w-3.5" />
                            </span>
                          </button>
                          <div className="p-3 space-y-1">
                            <h4 className="truncate text-xs font-bold text-slate-900 dark:text-white">
                              {img.title}
                            </h4>
                            {img.description && (
                              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {img.description}
                              </p>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Built-in Structured Summaries */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {course.summaries.map((unit) => (
              <div
                key={unit.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5"
              >
                <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {unit.unitNumber} · ملخص مركز للمراجعة
                  </p>
                  <h3 className="mt-1 text-lg font-extrabold text-slate-900 dark:text-white">
                    {unit.title}
                  </h3>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-2.5">
                    المفاهيم والتعريفات الأساسية
                  </h4>
                  <div className="space-y-2.5">
                    {unit.coreDefinitions.map((def, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs leading-relaxed"
                      >
                        <span className="font-bold text-[#0F2A5F] dark:text-blue-400">
                          {def.term}:{' '}
                        </span>
                        <span className="text-slate-700 dark:text-slate-300">{def.definition}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white mb-2">
                    القواعد والمقارنات الهامة
                  </h4>
                  <ul className="space-y-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300 list-disc list-inside">
                    {unit.rulesAndComparisons.map((rule, idx) => (
                      <li key={idx}>{rule}</li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5">
                  <p className="text-xs font-bold text-amber-900 dark:text-amber-300 mb-1.5">
                    تنبيهات ليلة الامتحان
                  </p>
                  <ul className="space-y-1 text-xs leading-relaxed text-amber-900/90 dark:text-amber-200">
                    {unit.examTips.map((tip, idx) => (
                      <li key={idx}>• {tip}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Graded Quizzes, Final Exam & True/False Quizzes */}
      {activeTab === 'quizzes' && (
        <div className="space-y-8">
          {/* Cumulative Mistakes Bank & Exam Card */}
          <div
            className={`rounded-2xl border p-5 sm:p-6 shadow-sm transition-colors ${
              mistakes.length > 0
                ? 'border-rose-200 dark:border-rose-900/70 bg-rose-50/60 dark:bg-rose-950/20'
                : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/15'
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                    mistakes.length > 0
                      ? 'bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300'
                      : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {mistakes.length > 0 ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5" />
                  )}
                </div>
                <div className="space-y-1">
                  <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                    {mistakes.length > 0
                      ? `بنك الغلطات والامتحان التجميعي (${mistakes.length} ${
                          mistakes.length === 1 ? 'سؤال' : 'أسئلة'
                        })`
                      : 'بنك الغلطات والامتحان التجميعي للمادة'}
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                    {mistakes.length > 0
                      ? 'يجمع هذا القسم كل الأسئلة التي أخطأت فيها في امتحانات هذه المادة مع شرح تفصيلي لكل سؤال. عند إجابتك بشكل صحيح داخل الامتحان التجميعي يُزال السؤال تلقائياً.'
                      : 'ممتاز! لا توجد لديك غلطات مسجلة في هذه المادة حالياً. أي سؤال تخطئ فيه في أي اختبار مستقبلاً سيُحفظ هنا تلقائياً مع شرحه.'}
                  </p>
                </div>
              </div>

              {mistakes.length > 0 && (
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleOpenMistakesReview}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-4 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors min-h-[44px]"
                  >
                    <Lightbulb className="h-4 w-4" />
                    عرض شرح الغلطات ({mistakes.length})
                  </button>
                  <button
                    type="button"
                    onClick={startMistakesExam}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-rose-700 transition-colors min-h-[44px]"
                  >
                    <Play className="h-4 w-4" />
                    ابدأ امتحان الغلطات التجميعي
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                اختبارات الاختيار من متعدد والامتحان النهائي
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                تدرّج من المستوى السهل إلى الصعب والفاينل — تظهر النتيجة وتفسير الأخطاء بعد التسليم، وتُمنح شهادة تقدير عند 100%.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {mcqOrder.map((diff) => {
                const qBank = course.quizzes[diff];
                const best = getBestScore(diff);
                const draft = draftsByDiff[diff];
                const draftAnswered = draft ? Object.keys(draft.answers).length : 0;
                const isFinal = diff === 'final';
                return (
                  <div
                    key={diff}
                    className={`rounded-2xl border p-6 shadow-sm flex flex-col justify-between ${
                      isFinal
                        ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white'
                        : draft
                        ? 'border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className={isFinal ? 'text-amber-300 font-bold' : 'text-slate-500 dark:text-slate-400'}>
                          {DIFFICULTY_LABELS[diff]} · {qBank.questions.length} سؤالاً
                        </span>
                        <span className={`font-mono-num ${isFinal ? 'text-slate-200' : 'text-slate-500 dark:text-slate-400'}`}>
                          {qBank.timeLimitMinutes} دقيقة
                        </span>
                      </div>

                      <h3
                        className={`mt-2 text-lg font-extrabold ${
                          isFinal ? 'text-white' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {qBank.title}
                      </h3>
                      <p
                        className={`mt-2 text-xs leading-relaxed ${
                          isFinal ? 'text-slate-200' : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {qBank.subtitle}
                      </p>

                      {draft && (
                        <div
                          className={`mt-3 rounded-xl border px-3 py-2 text-[11px] font-semibold flex items-center gap-2 ${
                            isFinal
                              ? 'border-amber-300/40 bg-white/10 text-amber-200'
                              : 'border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/35 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            محاولة محفوظة: سؤال {draft.currentIndex + 1} من {qBank.questions.length} · تم حل {draftAnswered} · متبقي{' '}
                            <span className="font-mono-num">{formatDraftTime(draft.secondsLeft)}</span>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-6 pt-4 border-t border-current/10 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs">
                        {best ? (
                          <span className={`font-mono-num font-bold ${isFinal ? 'text-amber-300' : 'text-emerald-600 dark:text-emerald-400'}`}>
                            أعلى درجة لك: {best.correctAnswers}/{best.totalQuestions} ({best.percentage}%)
                          </span>
                        ) : (
                          <span className={isFinal ? 'text-slate-300' : 'text-slate-500 dark:text-slate-400'}>
                            لم يُؤدَّ بعد
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {best && best.percentage === 100 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCertificate({
                                id: best.id,
                                studentName: student.fullName.trim() || best.studentName || 'طالب',
                                department: student.department,
                                courseName: course.name,
                                quizTitle: best.quizTitle || qBank.title,
                                difficulty: diff,
                                correctAnswers: best.correctAnswers,
                                totalQuestions: best.totalQuestions,
                                createdAt: best.createdAt,
                              })
                            }
                            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2.5 text-xs font-bold transition-colors whitespace-nowrap min-h-[44px] ${
                              isFinal
                                ? 'bg-white/15 text-amber-200 hover:bg-white/25 border border-amber-300/40'
                                : 'border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                            }`}
                          >
                            <Award className="h-4 w-4" />
                            شهادة التقدير
                          </button>
                        )}

                        {draft ? (
                          <>
                            <button
                              type="button"
                              onClick={() => startQuiz(diff, 'fresh')}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition-colors whitespace-nowrap min-h-[44px] ${
                                isFinal
                                  ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
                                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                              }`}
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              إعادة من البداية
                            </button>
                            <button
                              type="button"
                              onClick={() => startQuiz(diff, 'resume')}
                              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap min-h-[44px]"
                            >
                              <Play className="h-4 w-4" />
                              استكمال الامتحان
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => startQuiz(diff, 'prompt')}
                            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold transition-colors whitespace-nowrap min-h-[44px] ${
                              isFinal
                                ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                                : 'bg-[#0F2A5F] text-white hover:bg-[#173B82]'
                            }`}
                          >
                            <Sparkles className="h-4 w-4" />
                            {best ? 'إعادة الاختبار' : 'ابدأ الاختبار الآن'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-6">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                اختبارات الصح والغلط المتدرجة (صغير 10 · كبير 20)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                كويزات تفاعلية بنظام صح وخطأ لتثبيت المفاهيم بسرعة قبل الامتحانات الشاملة.
              </p>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {tfOrder.map((diff) => {
                const qBank = course.quizzes[diff];
                const best = getBestScore(diff);
                const draft = draftsByDiff[diff];
                const draftAnswered = draft ? Object.keys(draft.answers).length : 0;
                const isLarge = diff === 'tf_large';
                return (
                  <div
                    key={diff}
                    className={`rounded-2xl border p-6 shadow-sm flex flex-col justify-between ${
                      draft
                        ? 'border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900'
                        : isLarge
                        ? 'border-teal-300 dark:border-teal-900/70 bg-teal-50/40 dark:bg-teal-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-teal-700 dark:text-teal-400">
                          {DIFFICULTY_LABELS[diff]} · {qBank.questions.length} سؤالاً
                        </span>
                        <span className="font-mono-num text-slate-500 dark:text-slate-400">
                          {qBank.timeLimitMinutes} دقيقة
                        </span>
                      </div>

                      <h3 className="mt-2 text-lg font-extrabold text-slate-900 dark:text-white">
                        {qBank.title}
                      </h3>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {qBank.subtitle}
                      </p>

                      {draft && (
                        <div className="mt-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/35 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                          <Clock className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            محاولة محفوظة: سؤال {draft.currentIndex + 1} من {qBank.questions.length} · تم حل {draftAnswered} · متبقي{' '}
                            <span className="font-mono-num">{formatDraftTime(draft.secondsLeft)}</span>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="mt-6 pt-4 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs">
                        {best ? (
                          <span className="font-mono-num font-bold text-emerald-600 dark:text-emerald-400">
                            أعلى درجة لك: {best.correctAnswers}/{best.totalQuestions} ({best.percentage}%)
                          </span>
                        ) : (
                          <span className="text-slate-500 dark:text-slate-400">لم يُؤدَّ بعد</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {best && best.percentage === 100 && (
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedCertificate({
                                id: best.id,
                                studentName: student.fullName.trim() || best.studentName || 'طالب',
                                department: student.department,
                                courseName: course.name,
                                quizTitle: best.quizTitle || qBank.title,
                                difficulty: diff,
                                correctAnswers: best.correctAnswers,
                                totalQuestions: best.totalQuestions,
                                createdAt: best.createdAt,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 transition-colors whitespace-nowrap min-h-[44px]"
                          >
                            <Award className="h-4 w-4" />
                            شهادة التقدير
                          </button>
                        )}

                        {draft ? (
                          <>
                            <button
                              type="button"
                              onClick={() => startQuiz(diff, 'fresh')}
                              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap min-h-[44px]"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              إعادة من البداية
                            </button>
                            <button
                              type="button"
                              onClick={() => startQuiz(diff, 'resume')}
                              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap min-h-[44px]"
                            >
                              <Play className="h-4 w-4" />
                              استكمال الكويز
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => startQuiz(diff, 'prompt')}
                            className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-800 transition-colors whitespace-nowrap min-h-[44px]"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            {best ? 'إعادة الكويز' : 'ابدأ كويز صح وغلط'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
      {/* Image Lightbox Modal */}
      {previewImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl rounded-2xl border border-slate-800 bg-slate-900 text-white overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm md:text-base font-bold">{previewImage.title}</h3>
                {previewImage.description && (
                  <p className="truncate text-xs text-slate-400">{previewImage.description}</p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={resolveFileDownloadUrl(previewImage.fileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#173B82]"
                >
                  <Download className="h-3.5 w-3.5" />
                  حفظ الصورة
                </a>
                <button
                  onClick={() => setPreviewImage(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="max-h-[80vh] overflow-auto bg-black flex items-center justify-center p-2">
              <img
                src={resolveImageDisplayUrl(previewImage.fileUrl)}
                alt={previewImage.title}
                referrerPolicy="no-referrer"
                className="max-h-[76vh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}

      {/* Embedded PDF Viewer Modal */}
      {previewPdf && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 md:p-6"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-5xl rounded-2xl border border-slate-800 bg-slate-900 text-white overflow-hidden shadow-2xl flex flex-col h-[86vh]">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5 shrink-0">
              <div className="min-w-0">
                <h3 className="truncate text-sm md:text-base font-bold">{previewPdf.title}</h3>
                {previewPdf.description && (
                  <p className="truncate text-xs text-slate-400">{previewPdf.description}</p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={resolveFileDownloadUrl(previewPdf.fileUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-slate-800"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  فتح/تحميل
                </a>
                <button
                  onClick={() => setPreviewPdf(null)}
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
                  aria-label="إغلاق"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 bg-slate-950">
              <iframe
                src={resolvePdfPreviewUrl(previewPdf.fileUrl)}
                title={previewPdf.title}
                className="h-full w-full border-0"
              />
            </div>
          </div>
        </div>
      )}
      {/* Earned Appreciation Certificate Modal */}
      {selectedCertificate && (
        <CertificateModal
          certificate={selectedCertificate}
          onClose={() => setSelectedCertificate(null)}
        />
      )}
    </div>
  );
};
