import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ListVideo,
  Maximize2,
  Minimize2,
  MonitorPlay,
  Play,
  RotateCcw,
  RotateCw,
  ShieldAlert,
  X,
} from 'lucide-react';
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

    return { mode: 'iframe', src: trimmed };
  } catch {
    return { mode: 'invalid', src: '' };
  }
}

interface OrientationLockApi {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export const VideoPlayerModal: React.FC<{
  video: VideoLecture;
  playlist?: VideoLecture[];
  onSelectVideo?: (video: VideoLecture) => void;
  onClose: () => void;
}> = ({ video, playlist = [], onSelectVideo, onClose }) => {
  const playerShellRef = useRef<HTMLDivElement | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rotatedLandscape, setRotatedLandscape] = useState(false);
  const [showPlaylist, setShowPlaylist] = useState(false);

  const media = resolveEmbedMedia(video.videoUrl, video.serverType);
  const subject = COURSE_MAP[video.subjectId];

  const orderedPlaylist = useMemo(() => {
    const map = new Map<string, VideoLecture>();
    const sameSubject = playlist
      .filter((item) => item.subjectId === video.subjectId)
      .sort((a, b) => a.lectureOrder - b.lectureOrder);
    const otherSubjects = playlist
      .filter((item) => item.subjectId !== video.subjectId)
      .sort((a, b) => a.lectureOrder - b.lectureOrder);

    for (const item of [...sameSubject, video, ...otherSubjects]) {
      if (!map.has(item.id)) {
        map.set(item.id, item);
      }
    }
    return Array.from(map.values());
  }, [playlist, video]);

  const currentIndex = orderedPlaylist.findIndex((item) => item.id === video.id);
  const prevVideo = currentIndex > 0 ? orderedPlaylist[currentIndex - 1] : null;
  const nextVideo =
    currentIndex >= 0 && currentIndex < orderedPlaylist.length - 1
      ? orderedPlaylist[currentIndex + 1]
      : null;

  const canSwitchLectures = Boolean(onSelectVideo && orderedPlaylist.length > 1);

  const unlockScreenOrientation = () => {
    try {
      const orientation = screen.orientation as OrientationLockApi | undefined;
      orientation?.unlock?.();
    } catch {
      // ignore on browsers that do not support unlock
    }
  };

  useEffect(() => {
    const handleFsChange = () => {
      const docWithWebkit = document as WebkitDocument;
      const active = Boolean(document.fullscreenElement || docWithWebkit.webkitFullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        unlockScreenOrientation();
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (rotatedLandscape) {
          setRotatedLandscape(false);
        } else if (!document.fullscreenElement) {
          onClose();
        }
      }
    };

    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
      window.removeEventListener('keydown', handleKeyDown);
      unlockScreenOrientation();
    };
  }, [onClose, rotatedLandscape]);

  const enterNativeFullscreen = async (lockLandscape: boolean): Promise<boolean> => {
    const el = playerShellRef.current as WebkitFullscreenElement | null;
    if (!el) return false;
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      } else {
        return false;
      }

      if (lockLandscape) {
        try {
          const orientation = screen.orientation as OrientationLockApi | undefined;
          if (orientation?.lock) {
            await orientation.lock('landscape');
            return true;
          }
        } catch {
          return false;
        }
      }
      return true;
    } catch {
      return false;
    }
  };

  const exitNativeFullscreen = async () => {
    const docWithWebkit = document as WebkitDocument;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (docWithWebkit.webkitFullscreenElement && docWithWebkit.webkitExitFullscreen) {
        await docWithWebkit.webkitExitFullscreen();
      }
    } catch {
      // ignore
    }
    unlockScreenOrientation();
  };

  const handleToggleFullscreen = async () => {
    if (isFullscreen) {
      await exitNativeFullscreen();
      return;
    }
    setRotatedLandscape(false);
    await enterNativeFullscreen(true);
  };

  const handleToggleRotateScreen = async () => {
    if (rotatedLandscape) {
      setRotatedLandscape(false);
      await exitNativeFullscreen();
      return;
    }

    if (isFullscreen) {
      await exitNativeFullscreen();
    }

    // Attempt native landscape lock first; if blocked by mobile browser/WebAPK, use CSS 90deg stage
    const nativeLocked = await enterNativeFullscreen(true);
    if (!nativeLocked) {
      if (document.fullscreenElement) {
        await exitNativeFullscreen();
      }
      setRotatedLandscape(true);
    }
  };

  const handleSwitchLecture = (target: VideoLecture) => {
    if (!onSelectVideo) return;
    onSelectVideo(target);
  };

  const serverLabelMap: Record<VideoServerType, string> = {
    youtube: 'سيرفر يوتيوب المدمج',
    gdrive: 'سيرفر جوجل درايف المدمج',
    vimeo: 'سيرفر Vimeo المدمج',
    mp4: 'سيرفر البث المباشر MP4',
    embed: 'سيرفر العرض الداخلي',
  };

  const renderMediaViewport = () => (
    <>
      {media.mode === 'iframe' && (
        <iframe
          key={media.src}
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
          key={media.src}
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
    </>
  );

  // Rotated Landscape Stage (Mobile WebAPK & Portrait-Locked Device Support)
  if (rotatedLandscape) {
    return (
      <div
        className="fixed inset-0 z-50 bg-black overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-label={video.title}
      >
        <div className="video-landscape-stage flex flex-col bg-black text-white">
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-slate-800/80 bg-slate-950/95 px-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="truncate text-xs font-bold text-white">{video.title}</span>
              {canSwitchLectures && (
                <span className="font-mono-num text-[11px] text-slate-400 shrink-0">
                  ({currentIndex + 1}/{orderedPlaylist.length})
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {canSwitchLectures && (
                <>
                  <button
                    type="button"
                    disabled={!prevVideo}
                    onClick={() => prevVideo && handleSwitchLecture(prevVideo)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-800 px-2.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={!nextVideo}
                    onClick={() => nextVideo && handleSwitchLecture(nextVideo)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#0F2A5F] px-2.5 text-[11px] font-bold text-white hover:bg-[#173B82] disabled:opacity-40"
                  >
                    التالي
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => void handleToggleRotateScreen()}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-800 px-2.5 text-[11px] font-bold text-amber-300 hover:bg-slate-700"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                إرجاع الشاشة
              </button>

              <button
                type="button"
                onClick={() => {
                  setRotatedLandscape(false);
                  onClose();
                }}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
                aria-label="إغلاق المشغل"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 bg-black overflow-hidden">{renderMediaViewport()}</div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 backdrop-blur-sm p-2.5 sm:p-4 md:p-6 overflow-y-auto anim-backdrop"
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={playerShellRef}
        className={`w-full max-w-5xl rounded-2xl border border-slate-800 bg-[#0F172A] text-white shadow-2xl overflow-hidden flex flex-col anim-modal-pop ${
          isFullscreen ? 'h-full max-w-none rounded-none border-0' : 'max-h-[92vh]'
        }`}
      >
        {/* Top Modal Bar */}
        <div className="flex items-center justify-between gap-2.5 border-b border-slate-800 px-3.5 sm:px-5 py-3 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] sm:text-xs text-slate-400">
              <span className="truncate">{subject?.name || video.subjectId}</span>
              <span aria-hidden="true">·</span>
              <span>{DEPARTMENT_LABELS[video.department]}</span>
              <span className="hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline">{serverLabelMap[video.serverType]}</span>
            </div>
            <h3 className="mt-0.5 truncate text-sm sm:text-base md:text-lg font-bold text-white">
              {video.title}
            </h3>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleRotateScreen()}
              className="inline-flex h-9 sm:h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/90 px-2.5 sm:px-3 text-xs font-bold text-amber-300 hover:bg-slate-700 transition-colors whitespace-nowrap"
              title="قلب الشاشة للعرض الأفقي"
            >
              <RotateCw className="h-4 w-4 shrink-0" />
              <span className="hidden xs:inline sm:inline">قلب الشاشة</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl border border-slate-700 bg-slate-800/90 text-slate-200 hover:bg-slate-700 transition-colors"
              aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                void exitNativeFullscreen();
                onClose();
              }}
              className="flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
              aria-label="إغلاق المشغل"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Video Viewport */}
        <div
          className={`relative w-full bg-black ${
            isFullscreen ? 'flex-1 min-h-0' : 'aspect-video shrink-0'
          }`}
        >
          {renderMediaViewport()}
        </div>

        {/* Controls & Lecture Switching Bar */}
        <div className="border-t border-slate-800 bg-[#0F172A] px-3.5 sm:px-5 py-3 space-y-3 overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0 text-xs text-slate-300">
              <span className="font-semibold text-white">
                المحاضر: {video.instructor || 'هيئة التدريس'}
              </span>
              {video.duration && (
                <>
                  <span className="mx-1.5 text-slate-600">·</span>
                  <span className="font-mono-num">{video.duration}</span>
                </>
              )}
              <span className="hidden md:inline mx-1.5 text-slate-600">·</span>
              <span className="hidden md:inline-flex items-center gap-1 text-emerald-400">
                <MonitorPlay className="h-3.5 w-3.5" />
                تشغيل داخلي
              </span>
            </div>

            {canSwitchLectures && (
              <div className="flex flex-wrap items-center gap-1.5 w-full sm:w-auto justify-between sm:justify-end">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!prevVideo}
                    onClick={() => prevVideo && handleSwitchLecture(prevVideo)}
                    className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-slate-200 hover:bg-slate-700 disabled:opacity-40 transition-colors"
                  >
                    <ChevronRight className="h-4 w-4" />
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={!nextVideo}
                    onClick={() => nextVideo && handleSwitchLecture(nextVideo)}
                    className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#0F2A5F] px-3 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-40 transition-colors"
                  >
                    التالي
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowPlaylist((prev) => !prev)}
                  className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
                    showPlaylist
                      ? 'border-blue-500 bg-blue-950/60 text-blue-300'
                      : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <ListVideo className="h-4 w-4" />
                  <span>التبديل ({orderedPlaylist.length})</span>
                </button>
              </div>
            )}
          </div>

          {video.description && !showPlaylist && (
            <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
              {video.description}
            </p>
          )}

          {/* Switchable Lecture List */}
          {canSwitchLectures && showPlaylist && (
            <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/60 p-2">
              {orderedPlaylist.map((item, idx) => {
                const isCurrent = item.id === video.id;
                const itemCourse = COURSE_MAP[item.subjectId];
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSwitchLecture(item)}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-right transition-colors ${
                      isCurrent
                        ? 'bg-[#0F2A5F] text-white'
                        : 'bg-slate-900/70 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-black/30 font-mono-num text-[11px] font-bold">
                        {isCurrent ? <Play className="h-3.5 w-3.5 fill-current" /> : idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{item.title}</p>
                        <p className="truncate text-[11px] opacity-75">
                          {itemCourse?.name || item.subjectId} · محاضرة {item.lectureOrder}
                        </p>
                      </div>
                    </div>
                    {item.duration && (
                      <span className="font-mono-num text-[11px] opacity-75 shrink-0">
                        {item.duration}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
