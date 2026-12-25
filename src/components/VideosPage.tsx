import React, { useEffect, useMemo, useState } from 'react';
import { Film, Layers, Play, Plus, Search, User } from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  DEPARTMENT_DISPLAY_LABELS,
  INSTITUTE_NAME,
  SEMESTER_LABELS,
} from '../data/curriculum';
import { DEPARTMENT_LABELS } from '../data/subjects';
import {
  getRecordAcademicYear,
  getRecordSemester,
  getRecordSubjectDisplayName,
  getSubjectsForYearTermDept,
  matchesCurriculumSubject,
  matchesStudentScope,
} from '../lib/curriculumScope';
import {
  AcademicYearId,
  SemesterId,
  StudentProfile,
  VideoLecture,
} from '../types';

interface VideosPageProps {
  videos: VideoLecture[];
  loading: boolean;
  student: StudentProfile;
  isAdminUser?: boolean;
  onOpenAdminVideos?: () => void;
  onPlayVideo: (video: VideoLecture) => void;
}

export const VideosPage: React.FC<VideosPageProps> = ({
  videos,
  loading,
  student,
  isAdminUser = false,
  onOpenAdminVideos,
  onPlayVideo,
}) => {
  const studentYear: AcademicYearId = student.academicYear || 'first';
  const studentSemester: SemesterId = student.semester || 'term1';

  const [subjectFilterId, setSubjectFilterId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Reset subject chip filter whenever the active student year/term/dept changes
  useEffect(() => {
    setSubjectFilterId('all');
  }, [studentYear, studentSemester, student.department]);

  const subjectChips = useMemo(
    () => getSubjectsForYearTermDept(studentYear, studentSemester, student.department),
    [studentYear, studentSemester, student.department]
  );

  // Strict zero-leak isolation: show ONLY videos matching the selected year, term & dept
  const scopedVideos = useMemo(() => {
    return videos
      .filter((vid) =>
        matchesStudentScope(vid, studentYear, studentSemester, student.department)
      )
      .sort((a, b) => a.lectureOrder - b.lectureOrder);
  }, [videos, studentYear, studentSemester, student.department]);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedVideos.filter((vid) => {
      if (subjectFilterId !== 'all') {
        const targetSubject = subjectChips.find((s) => s.id === subjectFilterId);
        if (targetSubject && !matchesCurriculumSubject(vid, targetSubject)) {
          return false;
        }
      }
      if (q) {
        const subjName = getRecordSubjectDisplayName(vid).toLowerCase();
        return (
          (vid.title || '').toLowerCase().includes(q) ||
          (vid.description || '').toLowerCase().includes(q) ||
          (vid.instructor || '').toLowerCase().includes(q) ||
          subjName.includes(q)
        );
      }
      return true;
    });
  }, [scopedVideos, subjectFilterId, subjectChips, searchQuery]);

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      {/* Studio Hero Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden shadow-sm items-stretch min-w-0">
        <div className="lg:col-span-7 p-5 sm:p-7 md:p-8 flex flex-col justify-center space-y-3 min-w-0">
          <div className="inline-flex w-fit items-center gap-2 rounded-full bg-[#EBF5FF] dark:bg-blue-950/60 px-3.5 py-1.5 text-xs font-bold text-[#007BFF] dark:text-blue-300">
            <Film className="h-3.5 w-3.5" />
            <span>مكتبة المحاضرات المرئية · {INSTITUTE_NAME}</span>
          </div>
          <h1 className="text-xl sm:text-2xl md:text-3xl font-black text-[#0F1E36] dark:text-white text-balance">
            فيديوهات الشرح — {ACADEMIC_YEAR_LABELS[studentYear]} ({SEMESTER_LABELS[studentSemester]})
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            تظهر لك هنا المحاضرات المرئية الخاصة بـ{' '}
            <strong>
              {ACADEMIC_YEAR_LABELS[studentYear]} · {SEMESTER_LABELS[studentSemester]}
            </strong>{' '}
            ({DEPARTMENT_DISPLAY_LABELS[student.department]}) فقط وتعمل مباشرة داخل المنصة.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs font-bold">
            <span className="rounded-full bg-[#C8ECFF] dark:bg-sky-950/70 px-3 py-1 text-[#0D3B8E] dark:text-sky-200 font-mono-num">
              {scopedVideos.length} محاضرة متاحة
            </span>
            <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1 text-emerald-700 dark:text-emerald-300">
              مخصصة لفرقتك والترم الحالي فقط
            </span>
            {isAdminUser && onOpenAdminVideos && (
              <button
                type="button"
                onClick={onOpenAdminVideos}
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-500 px-3.5 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-400 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة فيديو من لوحة الأدمن
              </button>
            )}
          </div>
        </div>
        <div className="lg:col-span-5 relative min-h-[170px] sm:min-h-[200px] bg-[#0D3B8E]">
          <img
            src="/src/assets/images/video_studio_banner_1797197703196.jpg"
            alt="مكتبة محاضرات الفيديو"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      </div>

      {/* Search & Subject Chips Toolbar (Strictly scoped — NO cross-year selector) */}
      <div className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5 space-y-4 shadow-sm min-w-0">
        <div className="relative max-w-md min-w-0">
          <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم المحاضرة أو المادة أو المحاضر..."
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#007BFF] focus:outline-none"
          />
        </div>

        {subjectChips.length > 0 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 max-w-full">
            <button
              type="button"
              onClick={() => setSubjectFilterId('all')}
              className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                subjectFilterId === 'all'
                  ? 'border-[#007BFF] bg-[#007BFF] text-white shadow-sm'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:bg-[#EBF5FF] dark:hover:bg-slate-800'
              }`}
            >
              جميع المواد ({scopedVideos.length})
            </button>
            {subjectChips.map((subj) => {
              const count = scopedVideos.filter((v) => matchesCurriculumSubject(v, subj)).length;
              return (
                <button
                  key={subj.id}
                  type="button"
                  onClick={() => setSubjectFilterId(subj.id)}
                  className={`rounded-full px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0 border transition-colors ${
                    subjectFilterId === subj.id
                      ? 'border-[#007BFF] bg-[#007BFF] text-white shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 hover:bg-[#EBF5FF] dark:hover:bg-slate-800'
                  }`}
                >
                  {subj.name} {count > 0 ? `(${count})` : ''}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Video List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-56 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse p-5"
            />
          ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#007BFF]/30 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-2.5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EBF5FF] dark:bg-blue-950/60 text-[#007BFF]">
            <Film className="h-7 w-7" />
          </div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            لا توجد فيديوهات شرح مضافة لـ {ACADEMIC_YEAR_LABELS[studentYear]} ({SEMESTER_LABELS[studentSemester]}) حالياً
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            فور نشر محاضرات مرئية من إدارة المنصة لـ{' '}
            <strong>
              {ACADEMIC_YEAR_LABELS[studentYear]} · {SEMESTER_LABELS[studentSemester]}
            </strong>{' '}
            ستظهر لك هنا مباشرة وتعمل داخل مشغل المنصة.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredVideos.map((video) => {
            const vidYear = getRecordAcademicYear(video);
            const vidSem = getRecordSemester(video);
            const vidSubjName = getRecordSubjectDisplayName(video);
            return (
              <div
                key={video.id}
                className="group rounded-3xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:shadow-md hover:border-[#007BFF]/40 transition-all flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF5FF] dark:bg-blue-950/60 px-2.5 py-1 font-bold text-[#007BFF] dark:text-blue-300">
                      <Layers className="h-3 w-3" />
                      {vidSubjName}
                    </span>
                    <span className="font-mono-num font-bold text-slate-500 dark:text-slate-400">
                      محاضرة {video.lectureOrder}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
                    <span>{ACADEMIC_YEAR_LABELS[vidYear]}</span>
                    <span>·</span>
                    <span>{SEMESTER_LABELS[vidSem]}</span>
                  </div>

                  <h3 className="text-base font-extrabold text-[#0F1E36] dark:text-white leading-snug">
                    {video.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-3">
                    {video.description || `شرح منهجي مدمج لطلاب ${INSTITUTE_NAME}.`}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <User className="h-3.5 w-3.5" />
                      {video.instructor || 'هيئة التدريس'}
                    </span>
                    <span>{DEPARTMENT_LABELS[video.department]}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onPlayVideo(video)}
                    className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#32B34A] py-2.5 text-xs font-extrabold text-white hover:bg-[#289a3e] transition-colors min-h-[44px] shadow-sm"
                  >
                    <Play className="h-4 w-4 fill-current" />
                    تشغيل داخل المنصة {video.duration ? `(${video.duration})` : ''}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
