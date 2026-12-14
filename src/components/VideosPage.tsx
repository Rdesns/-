import React, { useState } from 'react';
import { Film, Play, Search, User } from 'lucide-react';
import { COURSE_MAP, COURSES, DEPARTMENT_LABELS } from '../data/subjects';
import { StudentProfile, SubjectId, VideoDepartmentFilter, VideoLecture } from '../types';

interface VideosPageProps {
  videos: VideoLecture[];
  loading: boolean;
  student: StudentProfile;
  onPlayVideo: (video: VideoLecture) => void;
}

export const VideosPage: React.FC<VideosPageProps> = ({
  videos,
  loading,
  student,
  onPlayVideo,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<'all' | SubjectId>('all');
  const [deptFilter, setDeptFilter] = useState<'my' | VideoDepartmentFilter>('my');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredVideos = videos
    .filter((vid) => {
      if (subjectFilter !== 'all' && vid.subjectId !== subjectFilter) return false;
      if (deptFilter === 'my') {
        if (vid.department !== 'all' && vid.department !== student.department) return false;
      } else if (deptFilter !== 'all' && vid.department !== deptFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          (vid.title || '').toLowerCase().includes(q) ||
          (vid.description || '').toLowerCase().includes(q) ||
          (vid.instructor || '').toLowerCase().includes(q)
        );
      }
      return true;
    })
    .sort((a, b) => a.lectureOrder - b.lectureOrder);

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      {/* Studio Hero Header */}
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden shadow-sm items-stretch min-w-0">
        <div className="lg:col-span-7 p-5 sm:p-6 md:p-8 flex flex-col justify-center space-y-3 min-w-0">
          <p className="text-xs font-semibold text-[#0F2A5F] dark:text-blue-400">
            مكتبة المحاضرات المرئية · سيرفر تشغيل داخلي مباشر
          </p>
          <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white text-balance">
            فيديوهات شرح مواد الفرقة الأولى
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            تعمل جميع محاضرات الفيديو المضافة عبر سيرفر المنصة المدمج مباشرة بدون مغادرة التطبيق، ومصنفة حسب المادة والشعبة (نظم معلومات إدارية / علوم إدارية).
          </p>
        </div>
        <div className="lg:col-span-5 relative min-h-[170px] sm:min-h-[190px] bg-slate-900">
          <img
            src="/src/assets/images/video_studio_banner_1797197703196.jpg"
            alt="مكتبة محاضرات الفيديو"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
        </div>
      </div>

      {/* Filter & Search Toolbar */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3.5 min-w-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 min-w-0">
          <div className="relative flex-1 max-w-md min-w-0">
            <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث باسم المحاضرة أو المحاضر..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-4 sm:inline-flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 w-full md:w-auto">
            <button
              onClick={() => setDeptFilter('my')}
              className={`rounded-lg px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-bold whitespace-nowrap truncate ${
                deptFilter === 'my'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              شعبتي
            </button>
            <button
              onClick={() => setDeptFilter('all')}
              className={`rounded-lg px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-bold whitespace-nowrap truncate ${
                deptFilter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              الكل
            </button>
            <button
              onClick={() => setDeptFilter('mis')}
              className={`rounded-lg px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-bold whitespace-nowrap truncate ${
                deptFilter === 'mis'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              نظم
            </button>
            <button
              onClick={() => setDeptFilter('admin')}
              className={`rounded-lg px-2 sm:px-3 py-2 text-[11px] sm:text-xs font-bold whitespace-nowrap truncate ${
                deptFilter === 'admin'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              إدارية
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 max-w-full">
          <button
            onClick={() => setSubjectFilter('all')}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
              subjectFilter === 'all'
                ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            جميع المواد ({videos.length})
          </button>
          {COURSES.map((c) => (
            <button
              key={c.id}
              onClick={() => setSubjectFilter(c.id)}
              className={`rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                subjectFilter === c.id
                  ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              {c.name}
            </button>
          ))}
        </div>
      </div>

      {/* Video List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-52 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse p-5"
            />
          ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-500">
            <Film className="h-7 w-7" />
          </div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            لا توجد فيديوهات مضافة في هذا القسم حالياً
          </h3>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            سيتم نشر المحاضرات المرئية من قبل إدارة المنصة (المطور إسلام) وستفتح تلقائياً هنا داخل مشغل المنصة. يمكنك حالياً مذاكرة الشرح المكتوب والملخصات وحل الكويزات.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredVideos.map((video) => {
            const subject = COURSE_MAP[video.subjectId];
            return (
              <div
                key={video.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-[#0F2A5F] dark:text-blue-400">
                      {subject?.name}
                    </span>
                    <span className="font-mono-num">
                      محاضرة {video.lectureOrder}
                    </span>
                  </div>

                  <h3 className="mt-2.5 text-base font-bold text-slate-900 dark:text-white leading-snug">
                    {video.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-3">
                    {video.description || 'شرح منهجي مدمج لطلاب الفرقة الأولى بمعهد أوسيم.'}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3.5 w-3.5" />
                      {video.instructor || 'هيئة التدريس'}
                    </span>
                    <span>{DEPARTMENT_LABELS[video.department]}</span>
                  </div>

                  <button
                    onClick={() => onPlayVideo(video)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors min-h-[44px]"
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
