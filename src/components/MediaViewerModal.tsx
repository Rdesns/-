import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Loader2,
  Maximize,
  Minimize,
  RotateCcw,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  resolveFileDownloadUrl,
  resolveImageDisplayUrl,
  resolvePdfPreviewUrl,
} from '../lib/mediaUrls';
import { StudyMaterial } from '../types';

interface PdfFullPageViewerProps {
  material: StudyMaterial;
  onClose: () => void;
}

export const PdfFullPageViewer: React.FC<PdfFullPageViewerProps> = ({
  material,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
        } else {
          onClose();
        }
      }
    };
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [onClose]);

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (containerRef.current?.requestFullscreen) {
        await containerRef.current.requestFullscreen();
      }
    } catch {
      // Fullscreen API may be restricted inside some iframes/browsers
    }
  };

  const canUseFullscreen =
    typeof document !== 'undefined' && Boolean(document.fullscreenEnabled);

  const previewUrl = resolvePdfPreviewUrl(material.fileUrl);
  const downloadUrl = resolveFileDownloadUrl(material.fileUrl);

  return createPortal(
    <div
      ref={containerRef}
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={material.title}
      dir="rtl"
    >
      {/* Slim Full-Width Toolbar */}
      <header className="flex shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-slate-800 bg-slate-900 px-2.5 sm:px-4 py-2 sm:py-2.5">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-2.5 sm:px-3 text-xs font-bold text-slate-100 hover:bg-slate-700 transition-colors"
            aria-label="رجوع"
          >
            <ArrowRight className="h-4 w-4" />
            <span className="hidden sm:inline">رجوع</span>
          </button>

          <div className="min-w-0">
            <h2 className="truncate text-xs sm:text-sm md:text-base font-bold text-white">
              {material.title}
            </h2>
            {material.description && (
              <p className="hidden sm:block truncate text-[11px] text-slate-400">
                {material.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {canUseFullscreen && (
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white transition-colors"
              aria-label={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? (
                <Minimize className="h-4 w-4" />
              ) : (
                <Maximize className="h-4 w-4" />
              )}
            </button>
          )}

          <a
            href={downloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#0F2A5F] px-2.5 sm:px-3 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
            title="فتح في تبويب جديد أو تحميل"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">فتح / تحميل</span>
            <span className="sm:hidden">تحميل</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-800 text-slate-300 hover:bg-rose-600 hover:text-white transition-colors"
            aria-label="إغلاق"
            title="إغلاق (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Full-Page PDF Viewport */}
      <div className="relative flex-1 min-h-0 w-full bg-slate-950">
        {loading && (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-slate-950/90 text-slate-300">
            <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
            <p className="text-xs sm:text-sm font-semibold">جاري تحميل ملف PDF بملء الصفحة...</p>
          </div>
        )}
        <iframe
          src={previewUrl}
          title={material.title}
          onLoad={() => setLoading(false)}
          allow="autoplay; fullscreen"
          allowFullScreen
          className="absolute inset-0 h-full w-full border-0 bg-white"
        />
      </div>
    </div>,
    document.body
  );
};

interface ImageFullPageViewerProps {
  images: StudyMaterial[];
  currentIndex: number;
  onChangeIndex: (index: number) => void;
  onClose: () => void;
}

const ZOOM_STEPS = [1, 1.5, 2, 2.5, 3];

export const ImageFullPageViewer: React.FC<ImageFullPageViewerProps> = ({
  images,
  currentIndex,
  onChangeIndex,
  onClose,
}) => {
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const safeIndex = Math.max(0, Math.min(images.length - 1, currentIndex));
  const current = images[safeIndex];
  const hasMultiple = images.length > 1;

  useEffect(() => {
    setZoom(1);
    setLoading(true);
  }, [safeIndex]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (hasMultiple && e.key === 'ArrowLeft') {
        // In RTL, left arrow advances to next image
        onChangeIndex((safeIndex + 1) % images.length);
      } else if (hasMultiple && e.key === 'ArrowRight') {
        // In RTL, right arrow goes back to previous image
        onChangeIndex((safeIndex - 1 + images.length) % images.length);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))));
      } else if (e.key === '0') {
        setZoom(1);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose, onChangeIndex, safeIndex, images.length, hasMultiple]);

  if (!current) return null;

  const zoomIn = () => {
    const next = ZOOM_STEPS.find((s) => s > zoom) ?? 3;
    setZoom(next);
  };

  const zoomOut = () => {
    const prev = [...ZOOM_STEPS].reverse().find((s) => s < zoom) ?? 1;
    setZoom(prev);
  };

  const goPrev = () => {
    if (!hasMultiple) return;
    onChangeIndex((safeIndex - 1 + images.length) % images.length);
  };

  const goNext = () => {
    if (!hasMultiple) return;
    onChangeIndex((safeIndex + 1) % images.length);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex h-[100dvh] w-screen flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label={current.title}
      dir="rtl"
    >
      {/* Slim Full-Width Toolbar */}
      <header className="flex shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-slate-800/90 bg-slate-950/95 px-2.5 sm:px-4 py-2 sm:py-2.5">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 sm:px-3 text-xs font-bold text-slate-100 hover:bg-slate-800 transition-colors"
            aria-label="رجوع"
          >
            <ArrowRight className="h-4 w-4" />
            <span className="hidden sm:inline">رجوع</span>
          </button>

          <div className="min-w-0">
            <h2 className="truncate text-xs sm:text-sm md:text-base font-bold text-white">
              {current.title}
            </h2>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              {hasMultiple && (
                <span className="font-mono-num shrink-0">
                  {safeIndex + 1} / {images.length}
                </span>
              )}
              {current.description && (
                <span className="hidden sm:inline truncate">{current.description}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {/* Zoom Controls */}
          <div className="hidden sm:inline-flex items-center gap-0.5 rounded-lg border border-slate-700 bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={zoomOut}
              disabled={zoom <= 1}
              className="flex h-8 w-8 items-center justify-center rounded-md text-slate-200 hover:bg-slate-800 disabled:opacity-35"
              aria-label="تصغير"
              title="تصغير"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <span className="font-mono-num min-w-[44px] text-center text-[11px] font-bold text-slate-200">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={zoomIn}
              disabled={zoom >= 3}
              className="flex h-8 w-8 items-center justify-center rounded-md text-slate-200 hover:bg-slate-800 disabled:opacity-35"
              aria-label="تكبير"
              title="تكبير"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
                aria-label="إعادة الضبط"
                title="إعادة الحجم الطبيعي"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <a
            href={resolveFileDownloadUrl(current.fileUrl)}
            target="_blank"
            rel="noopener noreferrer"
            download
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-[#0F2A5F] px-2.5 sm:px-3 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">حفظ الصورة</span>
            <span className="sm:hidden">حفظ</span>
          </a>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 border border-slate-700 text-slate-300 hover:bg-rose-600 hover:border-rose-600 hover:text-white transition-colors"
            aria-label="إغلاق"
            title="إغلاق (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Full-Page Image Canvas */}
      <div
        className={`relative flex-1 min-h-0 w-full bg-black ${
          zoom > 1 ? 'overflow-auto' : 'overflow-hidden flex items-center justify-center'
        }`}
        onClick={(e) => {
          if (e.target === e.currentTarget && zoom === 1) {
            onClose();
          }
        }}
      >
        {loading && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black/80">
            <Loader2 className="h-8 w-8 animate-spin text-blue-400" />
          </div>
        )}

        <div
          className={`flex items-center justify-center ${
            zoom > 1 ? 'min-h-full min-w-full p-4' : 'h-full w-full p-2 sm:p-4'
          }`}
          onClick={(e) => {
            if (e.target === e.currentTarget && zoom === 1) {
              onClose();
            }
          }}
        >
          <img
            src={resolveImageDisplayUrl(current.fileUrl)}
            alt={current.title}
            referrerPolicy="no-referrer"
            onLoad={() => setLoading(false)}
            onError={() => setLoading(false)}
            onClick={() => setZoom((z) => (z === 1 ? 2 : 1))}
            style={
              zoom > 1
                ? { width: `${Math.round(zoom * 100)}%`, maxWidth: 'none' }
                : undefined
            }
            className={`select-none rounded-sm object-contain transition-all duration-200 ${
              zoom > 1
                ? 'h-auto cursor-zoom-out'
                : 'max-h-full max-w-full w-auto h-auto cursor-zoom-in'
            }`}
          />
        </div>

        {/* Side Navigation Arrows when multiple images exist */}
        {hasMultiple && zoom === 1 && (
          <>
            <button
              type="button"
              onClick={goPrev}
              className="fixed right-2 sm:right-4 top-1/2 -translate-y-1/2 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/75 border border-white/15 text-white hover:bg-slate-800 backdrop-blur-sm transition-colors"
              aria-label="الصورة السابقة"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={goNext}
              className="fixed left-2 sm:left-4 top-1/2 -translate-y-1/2 z-20 flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/75 border border-white/15 text-white hover:bg-slate-800 backdrop-blur-sm transition-colors"
              aria-label="الصورة التالية"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          </>
        )}
      </div>

      {/* Mobile Compact Bottom Zoom Bar */}
      <div className="flex sm:hidden shrink-0 items-center justify-between gap-2 border-t border-slate-800/90 bg-slate-950/95 px-3 py-2">
        <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 p-0.5">
          <button
            type="button"
            onClick={zoomOut}
            disabled={zoom <= 1}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-200 disabled:opacity-35"
            aria-label="تصغير"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <span className="font-mono-num min-w-[40px] text-center text-[11px] font-bold text-slate-200">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={zoom >= 3}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-200 disabled:opacity-35"
            aria-label="تكبير"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        <span className="text-[11px] text-slate-400">
          {zoom > 1 ? 'اسحب للتحريك · اضغط للتصغير' : 'اضغط على الصورة للتكبير'}
        </span>
      </div>
    </div>,
    document.body
  );
};
