import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookMarked,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Film,
  HelpCircle,
  Image as ImageIcon,
  Lightbulb,
  Maximize2,
  Play,
  Plus,
  X,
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
import { matchesCurriculumSubject } from '../lib/curriculumScope';
import { resolveFileDownloadUrl, resolveImageDisplayUrl } from '../lib/mediaUrls';
import {
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  StudyMaterial,
  TextbookRecord,
  VideoLecture,
} from '../types';
import { PdfFullPageViewer } from './MediaViewerModal';

interface CurriculumSubjectModalProps {
  subject: CurriculumSubject;
  textbooks: TextbookRecord[];
  videos?: VideoLecture[];
  materials?: StudyMaterial[];
  exams?: CurriculumExamRecord[];
  examResults?: CurriculumExamResultRecord[];
  isAdminUser?: boolean;
  onPlayVideo?: (video: VideoLecture) => void;
  onStartExam?: (exam: CurriculumExamRecord) => void;
  onOpenAdminVideos?: () => void;
  onOpenAdminExams?: () => void;
  onOpenTextbooksPage: () => void;
  onOpenAdminTextbooks?: () => void;
  onClose: () => void;
}

type ModalTab = 'lessons' | 'videos' | 'exams' | 'books';

export const CurriculumSubjectModal: React.FC<CurriculumSubjectModalProps> = ({
  subject,
  textbooks,
  videos = [],
  materials = [],
  exams = [],
  examResults = [],
  isAdminUser = false,
  onPlayVideo,
  onStartExam,
  onOpenAdminVideos,
  onOpenAdminExams,
  onOpenTextbooksPage,
  onOpenAdminTextbooks,
  onClose,
}) => {
  const subjectContent = getCurriculumSubjectContent(subject.id);
  const lessons = subjectContent?.lessons ?? [];
  const questionBank = subjectContent?.questionBank ?? [];

  const [activeTab, setActiveTab] = useState<ModalTab>(
    lessons.length > 0 ? 'lessons' : 'exams'
  );
  const [selectedLessonIndex, setSelectedLessonIndex] = useState(0);
  const [showBankAnswers, setShowBankAnswers] = useState(false);
  const [previewBook, setPreviewBook] = useState<TextbookRecord | null>(null);
  const [previewStudyPdf, setPreviewStudyPdf] = useState<StudyMaterial | null>(null);

  useEffect(() => {
    setSelectedLessonIndex(0);
    setShowBankAnswers(false);
    setPreviewStudyPdf(null);
    setActiveTab(lessons.length > 0 ? 'lessons' : 'exams');
  }, [subject.id, lessons.length]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !previewBook && !previewStudyPdf) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, previewBook, previewStudyPdf]);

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

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4 anim-backdrop"
        role="dialog"
        aria-modal="true"
        dir="rtl"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden anim-modal-pop">
          {/* Header */}
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 p-5">
            <div className="min-w-0 space-y-1">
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
              <h2 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                {subject.name}
              </h2>
              <p className="text-xs text-slate-400">
                {subject.englishName} · {DEPARTMENT_DISPLAY_LABELS[subject.department]}
              </p>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              aria-label="إغلاق"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* 4-Tab Switcher */}
          <div className="shrink-0 grid grid-cols-4 border-b border-slate-100 dark:border-slate-800 bg-[#EBF5FF]/70 dark:bg-slate-900 px-2 sm:px-3 pt-2 gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('lessons')}
              className={`flex items-center justify-center gap-1 rounded-t-xl px-1.5 py-2.5 text-[11px] sm:text-xs font-extrabold border-b-2 transition-colors ${
                activeTab === 'lessons'
                  ? 'border-[#007BFF] bg-white dark:bg-slate-800 text-[#007BFF] dark:text-blue-400 dark:border-blue-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">الشرح ({lessons.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('videos')}
              className={`flex items-center justify-center gap-1 rounded-t-xl px-1.5 py-2.5 text-[11px] sm:text-xs font-extrabold border-b-2 transition-colors ${
                activeTab === 'videos'
                  ? 'border-[#00B8C8] bg-white dark:bg-slate-800 text-[#008e9b] dark:text-cyan-400 dark:border-cyan-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <Film className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                فيديو ({matchedVideos.length + matchedMaterials.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('exams')}
              className={`flex items-center justify-center gap-1 rounded-t-xl px-1.5 py-2.5 text-[11px] sm:text-xs font-extrabold border-b-2 transition-colors ${
                activeTab === 'exams'
                  ? 'border-[#32B34A] bg-white dark:bg-slate-800 text-[#289a3e] dark:text-emerald-400 dark:border-emerald-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                الأسئلة ({questionBank.length > 0 ? `${questionBank.length}س` : matchedExams.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('books')}
              className={`flex items-center justify-center gap-1 rounded-t-xl px-1.5 py-2.5 text-[11px] sm:text-xs font-extrabold border-b-2 transition-colors ${
                activeTab === 'books'
                  ? 'border-[#0D3B8E] bg-white dark:bg-slate-800 text-[#0D3B8E] dark:text-sky-400 dark:border-sky-400'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <BookMarked className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">الكتب ({matchedBooks.length})</span>
            </button>
          </div>

          {/* Tab Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {activeTab === 'lessons' && (
              <div className="space-y-5">
                <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  {subject.description}
                </p>

                {lessons.length > 0 && activeLesson ? (
                  <div className="space-y-4">
                    {/* Lesson Selector */}
                    <div className="flex flex-wrap gap-2">
                      {lessons.map((lesson, idx) => (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => setSelectedLessonIndex(idx)}
                          className={`rounded-xl px-3.5 py-2 text-xs font-bold transition-colors text-right ${
                            selectedLessonIndex === idx
                              ? 'bg-[#0F2A5F] text-white'
                              : 'border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-[#0F2A5F]'
                          }`}
                        >
                          الدرس {idx + 1}: {lesson.title}
                        </button>
                      ))}
                    </div>

                    {/* Active Lesson Content */}
                    <article className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-5 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-700 pb-3">
                        <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                          {activeLesson.title}
                        </h3>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                          <Clock className="h-3.5 w-3.5" />
                          {activeLesson.duration}
                        </span>
                      </div>

                      <div className="space-y-2">
                        <h4 className="text-xs font-extrabold text-[#0F2A5F] dark:text-blue-400">
                          النقاط الرئيسية في الدرس
                        </h4>
                        <ul className="space-y-1.5">
                          {activeLesson.keyPoints.map((pt, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 text-xs sm:text-sm text-slate-700 dark:text-slate-200"
                            >
                              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                              <span>{pt}</span>
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-1.5">
                        <h4 className="text-xs font-extrabold text-[#0F2A5F] dark:text-blue-400">
                          الشرح التفصيلي
                        </h4>
                        <p className="text-sm leading-7 text-slate-700 dark:text-slate-200">
                          {activeLesson.detailedExplanation}
                        </p>
                      </div>

                      <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-1">
                        <p className="flex items-center gap-1.5 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                          <Lightbulb className="h-4 w-4 shrink-0" />
                          مثال تطبيقي عملي
                        </p>
                        <p className="text-xs sm:text-sm leading-relaxed text-amber-950 dark:text-amber-100">
                          {activeLesson.practicalExample}
                        </p>
                      </div>
                    </article>

                    {/* Next Action Hint */}
                    {questionBank.length > 0 && (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/25 p-4">
                        <p className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                          أنهيت قراءة الشرح؟ اختبر فهمك الآن عبر بنك الأسئلة ({questionBank.length} سؤالاً).
                        </p>
                        <button
                          type="button"
                          onClick={() => setActiveTab('exams')}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                        >
                          <Play className="h-3.5 w-3.5" />
                          الانتقال لبنك الأسئلة
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center text-xs text-slate-500 dark:text-slate-400">
                    تم إعداد ملخص محاور المقرر أدناه، وستُضاف شروحات تفصيلية إضافية قريباً.
                  </div>
                )}

                {/* Syllabus Topics */}
                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    أبرز محاور وموضوعات المقرر
                  </h3>
                  <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {subject.syllabusTopics.map((topic, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2.5 text-xs text-slate-700 dark:text-slate-200"
                      >
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                        <span>{topic}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {activeTab === 'videos' && (
              <div className="space-y-5">
                {/* Video Lectures Section */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Film className="h-4 w-4 text-[#007BFF]" />
                      فيديوهات شرح المادة ({matchedVideos.length})
                    </h3>
                    {isAdminUser && onOpenAdminVideos && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAdminVideos();
                        }}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#007BFF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0066D6]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة فيديو للمادة
                      </button>
                    )}
                  </div>

                  {matchedVideos.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      لا توجد فيديوهات شرح مضافة لهذه المادة بعد. ستظهر هنا فور رفعها من الإدارة.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {matchedVideos.map((vid) => (
                        <div
                          key={vid.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800/50 p-3.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                              {vid.title}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              محاضرة {vid.lectureOrder} · {vid.instructor || 'هيئة التدريس'}
                              {vid.duration ? ` · ${vid.duration}` : ''}
                            </p>
                          </div>
                          {onPlayVideo && (
                            <button
                              type="button"
                              onClick={() => onPlayVideo(vid)}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-[#32B34A] px-3.5 py-2 text-xs font-extrabold text-white hover:bg-[#289a3e] shrink-0"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                              تشغيل
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Linked Summary Materials Section */}
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-amber-600" />
                    صور الملخصات وملفات PDF ({matchedMaterials.length})
                  </h3>

                  {matchedMaterials.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                      لا توجد ملخصات أو ملفات PDF مضافة لهذه المادة حتى الآن.
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {matchedMaterials.map((mat) => (
                        <div
                          key={mat.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {mat.materialType === 'image' ? (
                              <img
                                src={resolveImageDisplayUrl(mat.fileUrl)}
                                alt={mat.title}
                                referrerPolicy="no-referrer"
                                className="h-11 w-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                              />
                            ) : (
                              <div className="flex h-11 w-12 items-center justify-center rounded-xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 text-[11px] font-extrabold shrink-0">
                                PDF
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {mat.title}
                              </p>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                                {mat.materialType === 'pdf' ? (
                                  <FileText className="h-3 w-3" />
                                ) : (
                                  <ImageIcon className="h-3 w-3" />
                                )}
                                {mat.materialType === 'pdf' ? 'ملف PDF' : 'صورة ملخص'}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {mat.materialType === 'pdf' ? (
                              <button
                                type="button"
                                onClick={() => setPreviewStudyPdf(mat)}
                                className="inline-flex items-center gap-1 rounded-xl bg-[#007BFF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0066D6]"
                              >
                                <Maximize2 className="h-3.5 w-3.5" />
                                فتح
                              </button>
                            ) : (
                              <a
                                href={resolveImageDisplayUrl(mat.fileUrl)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-xl bg-[#007BFF] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#0066D6]"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                عرض
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'exams' && (
              <div className="space-y-5">
                {/* Built-in Question Bank Exam */}
                {questionBank.length > 0 && subjectContent && (
                  <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/25 p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <HelpCircle className="h-4 w-4 text-emerald-700 dark:text-emerald-400" />
                          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                            بنك أسئلة المادة ({questionBank.length} سؤالاً)
                          </h3>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          أسئلة اختيار من متعدد وصح/خطأ مع تصحيح فوري وشرح كل إجابة وحفظ نتيجتك في سجل درجاتك.
                          {bestBankPct !== null && (
                            <span className="font-bold text-emerald-700 dark:text-emerald-400 mr-1">
                              · أعلى درجة لك: {bestBankPct}%
                            </span>
                          )}
                        </p>
                      </div>

                      {onStartExam && (
                        <button
                          type="button"
                          onClick={() =>
                            onStartExam(buildBuiltInBankExamRecord(subject, subjectContent))
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 shrink-0"
                        >
                          <Play className="h-3.5 w-3.5" />
                          ابدأ اختبار بنك الأسئلة
                        </button>
                      )}
                    </div>

                    {/* Toggle Study Preview of Bank Questions */}
                    <button
                      type="button"
                      onClick={() => setShowBankAnswers((prev) => !prev)}
                      className="flex w-full items-center justify-between rounded-xl border border-emerald-200/80 dark:border-emerald-900 bg-white/80 dark:bg-slate-900/70 px-3.5 py-2.5 text-xs font-bold text-emerald-900 dark:text-emerald-300 hover:bg-white dark:hover:bg-slate-900 transition-colors"
                    >
                      <span>مراجعة أسئلة البنك بالإجابات والشرح</span>
                      {showBankAnswers ? (
                        <ChevronUp className="h-4 w-4" />
                      ) : (
                        <ChevronDown className="h-4 w-4" />
                      )}
                    </button>

                    {showBankAnswers && (
                      <div className="space-y-3 pt-1">
                        {questionBank.map((q, i) => (
                          <div
                            key={q.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-2"
                          >
                            <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                              <span className="font-mono-num text-[#0F2A5F] dark:text-blue-400 ml-1">
                                {i + 1}.
                              </span>
                              {q.question}
                            </p>
                            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                              الإجابة الصحيحة: {q.options[q.correctIndex]}
                            </p>
                            {q.explanation && (
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                {q.explanation}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Admin-Added Subject Exams */}
                <div className="space-y-2.5 pt-1">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ClipboardCheck className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400" />
                      امتحانات الإدارة للمادة ({matchedExams.length})
                    </h3>
                    {isAdminUser && onOpenAdminExams && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAdminExams();
                        }}
                        className="text-xs font-bold text-[#0F2A5F] dark:text-blue-400 hover:underline"
                      >
                        إدارة امتحانات الفرقة
                      </button>
                    )}
                  </div>

                  {matchedExams.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-4 text-center space-y-2">
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        لم يتم إضافة امتحانات إضافية من الإدارة لهذه المادة بعد. يمكنك الحل الآن من بنك الأسئلة أعلاه.
                      </p>
                      {isAdminUser && onOpenAdminExams && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenAdminExams();
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#173B82]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          إضافة امتحان للمادة
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {matchedExams.map((exam) => {
                        const attempts = examResults.filter((r) => r.examId === exam.id);
                        const bestPct =
                          attempts.length > 0
                            ? Math.max(...attempts.map((a) => a.percentage))
                            : null;
                        return (
                          <div
                            key={exam.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {exam.title}
                              </p>
                              <p className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                <span>{exam.questionCount || exam.questions?.length || 0} سؤالاً</span>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3 w-3" />
                                  {exam.timeLimitMinutes} دقيقة
                                </span>
                                {bestPct !== null && (
                                  <>
                                    <span>·</span>
                                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                      أعلى درجة {bestPct}%
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                            {onStartExam && (
                              <button
                                type="button"
                                onClick={() => onStartExam(exam)}
                                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#173B82] shrink-0"
                              >
                                <Play className="h-3.5 w-3.5" />
                                ابدأ الامتحان
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'books' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <BookMarked className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400" />
                    الكتب الدراسية المرتبطة ({matchedBooks.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenTextbooksPage();
                    }}
                    className="text-xs font-bold text-[#0F2A5F] dark:text-blue-400 hover:underline"
                  >
                    فتح مكتبة الترم
                  </button>
                </div>

                {matchedBooks.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لم يتم رفع كتاب PDF لهذه المادة حتى الآن. سيتم إضافته من لوحة الإدارة قريباً.
                    </p>
                    {isAdminUser && onOpenAdminTextbooks && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenAdminTextbooks();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        إضافة كتاب المادة الآن
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {matchedBooks.map((book) => (
                      <div
                        key={book.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-3.5"
                      >
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                            {book.title}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {book.author || 'هيئة التدريس'}
                            {book.editionYear ? ` · طبعة ${book.editionYear}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setPreviewBook(book)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#0F2A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#173B82]"
                          >
                            <Maximize2 className="h-3.5 w-3.5" />
                            قراءة الكتاب
                          </button>
                          <a
                            href={resolveFileDownloadUrl(book.fileUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200"
                            title="تحميل"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {(previewStudyPdf || previewMaterial) && (
        <PdfFullPageViewer
          material={(previewStudyPdf || previewMaterial)!}
          onClose={() => {
            setPreviewStudyPdf(null);
            setPreviewBook(null);
          }}
        />
      )}
    </>,
    document.body
  );
};
