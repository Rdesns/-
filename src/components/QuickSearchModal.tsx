import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, BookOpen, ChevronLeft, Film, Search, X } from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  SEMESTER_LABELS,
} from '../data/curriculum';
import { AcademicYearId, SemesterId, TextbookRecord, VideoLecture } from '../types';

interface QuickSearchModalProps {
  academicYear: AcademicYearId;
  semester: SemesterId;
  subjects: CurriculumSubject[];
  textbooks: TextbookRecord[];
  videos: VideoLecture[];
  onSelectSubject: (subject: CurriculumSubject) => void;
  onSelectTextbooks: () => void;
  onSelectVideo: (video: VideoLecture) => void;
  onClose: () => void;
}

export const QuickSearchModal: React.FC<QuickSearchModalProps> = ({
  academicYear,
  semester,
  subjects,
  textbooks,
  videos,
  onSelectSubject,
  onSelectTextbooks,
  onSelectVideo,
  onClose,
}) => {
  const [queryText, setQueryText] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const normalized = queryText.trim().toLowerCase();

  const matchedSubjects = useMemo(() => {
    if (!normalized) return subjects.slice(0, 6);
    return subjects.filter(
      (s) =>
        s.name.toLowerCase().includes(normalized) ||
        s.englishName.toLowerCase().includes(normalized) ||
        s.code.toLowerCase().includes(normalized) ||
        s.description.toLowerCase().includes(normalized)
    );
  }, [subjects, normalized]);

  const matchedTextbooks = useMemo(() => {
    if (!normalized) return textbooks.slice(0, 4);
    return textbooks.filter(
      (b) =>
        b.title.toLowerCase().includes(normalized) ||
        b.subjectName.toLowerCase().includes(normalized) ||
        (b.description || '').toLowerCase().includes(normalized)
    );
  }, [textbooks, normalized]);

  const matchedVideos = useMemo(() => {
    if (!normalized) return videos.slice(0, 4);
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(normalized) ||
        (v.description || '').toLowerCase().includes(normalized)
    );
  }, [videos, normalized]);

  const totalMatches =
    matchedSubjects.length + matchedTextbooks.length + matchedVideos.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-6 pt-16 sm:pt-20 anim-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="البحث السريع في المنهج"
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-3xl border border-sky-200/80 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl anim-modal-pop"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Header */}
        <div className="flex items-center gap-3 border-b border-slate-100 dark:border-slate-800 px-4 sm:px-5 py-3.5 bg-[#EBF5FF]/70 dark:bg-slate-900/80">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#007BFF] text-white">
            <Search className="h-5 w-5" />
          </div>
          <input
            ref={inputRef}
            type="text"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="ابحث عن مادة، كتاب، أو فيديو شرح..."
            className="flex-1 bg-transparent text-sm sm:text-base font-medium text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none"
          />
          {queryText && (
            <button
              type="button"
              onClick={() => setQueryText('')}
              className="text-xs font-bold text-[#007BFF] hover:underline whitespace-nowrap shrink-0"
            >
              مسح
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white border border-slate-200 dark:border-slate-700"
            aria-label="إغلاق البحث"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Context strip */}
        <div className="flex items-center justify-between gap-2 px-5 py-2.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800">
          <span>
            نطاق البحث: {ACADEMIC_YEAR_LABELS[academicYear]} · {SEMESTER_LABELS[semester]}
          </span>
          <span className="font-mono-num text-[#007BFF] dark:text-sky-400">
            {totalMatches} نتيجة
          </span>
        </div>

        {/* Results */}
        <div className="max-h-[60vh] overflow-y-auto p-4 sm:p-5 space-y-5">
          {totalMatches === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                لم يتم العثور على نتائج مطابقة لـ «{queryText}»
              </p>
              <p className="text-xs text-slate-400">
                جرّب البحث باسم المادة أو جزء منه مثل: محاسبة، إدارة، قانون، نظم
              </p>
            </div>
          ) : (
            <>
              {matchedSubjects.length > 0 && (
                <div className="space-y-2">
                  <p className="px-1 text-xs font-extrabold text-[#0D3B8E] dark:text-sky-300">
                    المقررات الدراسية ({matchedSubjects.length})
                  </p>
                  <div className="space-y-2">
                    {matchedSubjects.map((subject) => (
                      <button
                        key={subject.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectSubject(subject);
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 px-4 py-3 text-right hover:border-[#007BFF] hover:bg-[#EBF5FF]/80 dark:hover:bg-sky-950/30 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white"
                            style={{ backgroundColor: subject.accentColor || '#007BFF' }}
                          >
                            <BookOpen className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-extrabold text-slate-900 dark:text-white">
                              {subject.name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {subject.code} · {subject.englishName}
                            </p>
                          </div>
                        </div>
                        <ChevronLeft className="h-4 w-4 text-[#007BFF] shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedTextbooks.length > 0 && (
                <div className="space-y-2">
                  <p className="px-1 text-xs font-extrabold text-[#0D3B8E] dark:text-sky-300">
                    الكتب الدراسية ({matchedTextbooks.length})
                  </p>
                  <div className="space-y-2">
                    {matchedTextbooks.map((book) => (
                      <button
                        key={book.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectTextbooks();
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/40 px-4 py-3 text-right hover:border-[#007BFF] hover:bg-[#EBF5FF]/70 dark:hover:bg-sky-950/30 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#C8ECFF] text-[#0D3B8E] dark:bg-sky-900/60 dark:text-sky-300">
                            <BookMarked className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                              {book.title}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {book.subjectName}
                            </p>
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-[#007BFF] shrink-0">
                          فتح الكتب
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {matchedVideos.length > 0 && (
                <div className="space-y-2">
                  <p className="px-1 text-xs font-extrabold text-[#0D3B8E] dark:text-sky-300">
                    فيديوهات الشرح ({matchedVideos.length})
                  </p>
                  <div className="space-y-2">
                    {matchedVideos.map((video) => (
                      <button
                        key={video.id}
                        type="button"
                        onClick={() => {
                          onClose();
                          onSelectVideo(video);
                        }}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/40 px-4 py-3 text-right hover:border-[#32B34A] hover:bg-emerald-50/60 dark:hover:bg-emerald-950/20 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#32B34A]/15 text-[#228B37] dark:text-emerald-400">
                            <Film className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                              {video.title}
                            </p>
                            {video.duration && (
                              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                                المدة: {video.duration}
                              </p>
                            )}
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-[#32B34A] shrink-0">
                          تشغيل
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
