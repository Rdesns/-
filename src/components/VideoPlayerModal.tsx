import React from 'react';
import { MonitorPlay, ShieldAlert, X } from 'lucide-react';
import { COURSE_MAP, DEPARTMENT_LABELS } from '../data/subjects';
import { VideoLecture, VideoServerType } from '../types';

export function resolveEmbedMedia(
  url: string,
  serverType: VideoServerType
): { mode: 'iframe' | 'video' | 'invalid'; src: string } {
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) {
    return { mode: 'invalid', src: '' };
  }

  try {
    const parsed = new URL(trimmed);

    if (serverType === 'mp4' || /\.(mp4|webm|ogg)(\?.*)?$/i.test(parsed.pathname)) {
      return { mode: 'video', src: trimmed };
    }

    if (
      serverType === 'youtube' ||
      parsed.hostname.includes('youtube.com') ||
      parsed.hostname.includes('youtu.be')
    ) {
      let videoId = '';
      if (parsed.hostname.includes('youtu.be')) {
        videoId = parsed.pathname.replace('/', '').split('/')[0] || '';
      } else if (parsed.pathname.includes('/embed/')) {
        videoId = parsed.pathname.split('/embed/')[1]?.split('/')[0] || '';
      } else if (parsed.pathname.includes('/shorts/')) {
        videoId = parsed.pathname.split('/shorts/')[1]?.split('/')[0] || '';
      } else {
        videoId = parsed.searchParams.get('v') || '';
      }
      if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
        return {
          mode: 'iframe',
          src: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
        };
      }
    }

    if (serverType === 'gdrive' || parsed.hostname.includes('drive.google.com')) {
      const match = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (match?.[1]) {
        return {
          mode: 'iframe',
          src: `https://drive.google.com/file/d/${match[1]}/preview`,
        };
      }
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^[a-zA-Z0-9_-]+$/.test(idParam)) {
        return {
          mode: 'iframe',
          src: `https://drive.google.com/file/d/${idParam}/preview`,
        };
      }
    }

    if (serverType === 'vimeo' || parsed.hostname.includes('vimeo.com')) {
      const match = parsed.pathname.match(/\/(\d+)/);
      if (match?.[1]) {
        return {
          mode: 'iframe',
          src: `https://player.vimeo.com/video/${match[1]}`,
        };
      }
    }

    // Fallback for generic HTTPS embed servers (Bunny, Streamable, Cloudflare Stream, OneDrive embed, etc.)
    return { mode: 'iframe', src: trimmed };
  } catch {
    return { mode: 'invalid', src: '' };
  }
}

export const VideoPlayerModal: React.FC<{
  video: VideoLecture;
  onClose: () => void;
}> = ({ video, onClose }) => {
  const media = resolveEmbedMedia(video.videoUrl, video.serverType);
  const subject = COURSE_MAP[video.subjectId];

  const serverLabelMap: Record<VideoServerType, string> = {
    youtube: 'سيرفر يوتيوب المدمج',
    gdrive: 'سيرفر جوجل درايف المدمج',
    vimeo: 'سيرفر Vimeo المدمج',
    mp4: 'سيرفر البث المباشر MP4',
    embed: 'سيرفر العرض الداخلي',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 backdrop-blur-sm p-3 md:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-5xl rounded-2xl border border-slate-800 bg-slate-900 text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <span>{subject?.name || video.subjectId}</span>
              <span aria-hidden="true">·</span>
              <span>{DEPARTMENT_LABELS[video.department]}</span>
              <span aria-hidden="true">·</span>
              <span>{serverLabelMap[video.serverType]}</span>
            </div>
            <h3 className="mt-1 truncate text-base md:text-lg font-bold text-white">
              {video.title}
            </h3>
          </div>
          <button
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
            aria-label="إغلاق المشغل"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="relative aspect-video w-full bg-black">
          {media.mode === 'iframe' && (
            <iframe
              src={media.src}
              title={video.title}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
              allowFullScreen
              referrerPolicy="no-referrer-when-downgrade"
            />
          )}

          {media.mode === 'video' && (
            <video
              src={media.src}
              controls
              playsInline
              className="h-full w-full bg-black"
            />
          )}

          {media.mode === 'invalid' && (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center">
              <ShieldAlert className="h-10 w-10 text-amber-400" />
              <p className="mt-3 text-sm font-semibold text-white">
                تعذر تشغيل رابط السيرفر داخل المشغل. يرجى التأكد من أن الرابط يبدأ بـ https://
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-900 px-5 py-4 border-t border-slate-800">
          <div className="text-xs text-slate-300 leading-relaxed">
            <span className="font-semibold text-white">المحاضر: {video.instructor || 'هيئة التدريس'}</span>
            {video.duration && (
              <>
                <span className="mx-2 text-slate-600">·</span>
                <span>المدة: {video.duration}</span>
              </>
            )}
            {video.description && (
              <p className="mt-1 text-slate-400 line-clamp-2">{video.description}</p>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs text-emerald-400">
            <MonitorPlay className="h-4 w-4" />
            <span>سيرفر التشغيل الداخلي للمنصة</span>
          </div>
        </div>
      </div>
    </div>
  );
};
