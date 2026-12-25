import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, CheckCircle2, Download, Share2, X } from 'lucide-react';
import { DEPARTMENT_LABELS, DIFFICULTY_LABELS } from '../data/subjects';
import { ACADEMIC_YEAR_LABELS, INSTITUTE_NAME, INSTITUTE_SHORT_NAME } from '../data/curriculum';
import { AcademicYearId, DepartmentId, QuizDifficulty } from '../types';

export interface CertificateData {
  id?: string;
  studentName: string;
  department: DepartmentId;
  academicYear?: AcademicYearId;
  courseName: string;
  quizTitle: string;
  difficulty: QuizDifficulty;
  correctAnswers: number;
  totalQuestions: number;
  createdAt?: unknown;
}

interface CertificateCardProps {
  certificate: CertificateData;
  compactHeader?: boolean;
}

function formatCertificateDate(createdAt: unknown): string {
  try {
    let dateObj: Date;
    if (createdAt instanceof Date) {
      dateObj = createdAt;
    } else if (
      createdAt &&
      typeof createdAt === 'object' &&
      typeof (createdAt as { seconds?: number }).seconds === 'number'
    ) {
      dateObj = new Date(((createdAt as { seconds: number }).seconds || 0) * 1000);
    } else {
      dateObj = new Date();
    }
    return new Intl.DateTimeFormat('ar-EG', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }).format(dateObj);
  } catch {
    return new Intl.DateTimeFormat('ar-EG').format(new Date());
  }
}

function getCertificateSerial(id?: string): string {
  if (!id) return 'AWS-100';
  const tail = id.replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase();
  return `AWS-${tail || '100'}`;
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const words = text.split(' ');
  let line = '';
  let currentY = y;

  for (let i = 0; i < words.length; i++) {
    const testLine = line ? `${line} ${words[i]}` : words[i];
    const metrics = ctx.measureText(testLine);
    if (metrics.width > maxWidth && line) {
      ctx.fillText(line, x, currentY);
      line = words[i];
      currentY += lineHeight;
    } else {
      line = testLine;
    }
  }
  if (line) {
    ctx.fillText(line, x, currentY);
  }
  return currentY;
}

async function renderCertificateToBlob(
  certificate: CertificateData
): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;

  try {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
  } catch {
    // proceed with system fonts
  }

  const width = 1600;
  const height = 1120;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // Archival parchment background
  ctx.fillStyle = '#FFFDF7';
  ctx.fillRect(0, 0, width, height);

  // Subtle corner radial warmth
  const radial = ctx.createRadialGradient(width / 2, height / 2, 120, width / 2, height / 2, 920);
  radial.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
  radial.addColorStop(1, 'rgba(217, 119, 6, 0.06)');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, width, height);

  // Outer Navy Frame
  ctx.strokeStyle = '#0F2A5F';
  ctx.lineWidth = 10;
  ctx.strokeRect(42, 42, width - 84, height - 84);

  // Inner Gold Frame
  ctx.strokeStyle = '#C58B1B';
  ctx.lineWidth = 3;
  ctx.strokeRect(62, 62, width - 124, height - 124);

  // Corner Gold Brackets
  const cornerLen = 46;
  const corners: [number, number, number, number][] = [
    [76, 76, 1, 1],
    [width - 76, 76, -1, 1],
    [76, height - 76, 1, -1],
    [width - 76, height - 76, -1, -1],
  ];
  ctx.strokeStyle = '#B45309';
  ctx.lineWidth = 4;
  for (const [cx, cy, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(cx, cy + dy * cornerLen);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + dx * cornerLen, cy);
    ctx.stroke();
  }

  // Top Seal Emblem
  const sealX = width / 2;
  const sealY = 165;
  ctx.fillStyle = '#0F2A5F';
  ctx.beginPath();
  ctx.arc(sealX, sealY, 52, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(sealX, sealY, 44, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#FCD34D';
  ctx.font = '800 32px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('100%', sealX, sealY + 2);

  // Set RTL text defaults
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';

  // Institution Name
  ctx.fillStyle = '#475569';
  ctx.font = '600 24px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillText(INSTITUTE_NAME, width / 2, 265);

  // Main Certificate Heading
  ctx.fillStyle = '#0F2A5F';
  ctx.font = '800 62px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('شهادة تقدير وتفوق', width / 2, 355);

  // Thin Gold Divider
  ctx.strokeStyle = '#D97706';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(width / 2 - 220, 388);
  ctx.lineTo(width / 2 + 220, 388);
  ctx.stroke();

  // Granting line
  ctx.fillStyle = '#334155';
  ctx.font = '600 28px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillText('تُمنح هذه الشهادة بكل فخر واعتزاز إلى الطالب:', width / 2, 460);

  // Student Full Name
  ctx.fillStyle = '#0F2A5F';
  ctx.font = '800 58px "Cairo", "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(certificate.studentName.trim(), width / 2, 548);

  // Underline under Student Name
  const nameWidth = Math.min(820, Math.max(360, ctx.measureText(certificate.studentName.trim()).width + 80));
  ctx.strokeStyle = '#C58B1B';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(width / 2 - nameWidth / 2, 574);
  ctx.lineTo(width / 2 + nameWidth / 2, 574);
  ctx.stroke();

  // Department
  ctx.fillStyle = '#B45309';
  ctx.font = '700 25px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  ctx.fillText(
    `${DEPARTMENT_LABELS[certificate.department]} · ${ACADEMIC_YEAR_LABELS[certificate.academicYear || 'first']}`,
    width / 2,
    622
  );

  // Achievement Body
  ctx.fillStyle = '#1E293B';
  ctx.font = '500 29px "IBM Plex Sans Arabic", "Cairo", sans-serif';
  const bodyLine = `تقديراً لتفوقه العلمي وحصوله على الدرجة النهائية الكاملة (${certificate.correctAnswers} من ${certificate.totalQuestions} سؤال — 100%) في «${certificate.quizTitle}» لمادة ${certificate.courseName} (${DIFFICULTY_LABELS[certificate.difficulty]}).`;
  wrapCanvasText(ctx, bodyLine, width / 2, 705, 1180, 50);

  // Footer Bar
  const dateText = formatCertificateDate(certificate.createdAt);
  const serialText = getCertificateSerial(certificate.id);

  // Right column in RTL (visual right)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 21px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('تاريخ الإصدار والرقم المرجعي', 1230, 905);
  ctx.fillStyle = '#0F2A5F';
  ctx.font = '700 24px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText(`${dateText} · ${serialText}`, 1230, 948);

  // Center Stamp
  ctx.strokeStyle = '#B45309';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(width / 2, 925, 62, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = '#0F2A5F';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(width / 2, 925, 53, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#0F2A5F';
  ctx.font = '800 18px "Cairo", sans-serif';
  ctx.fillText('معتمد 100%', width / 2, 920);
  ctx.fillStyle = '#B45309';
  ctx.font = '700 16px "Cairo", sans-serif';
  ctx.fillText(INSTITUTE_SHORT_NAME, width / 2, 948);

  // Left column in RTL (visual left)
  ctx.fillStyle = '#64748B';
  ctx.font = '600 21px "IBM Plex Sans Arabic", sans-serif';
  ctx.fillText('إدارة المنصة والتطوير', 370, 905);
  ctx.fillStyle = '#0F2A5F';
  ctx.font = '800 28px "Cairo", sans-serif';
  ctx.fillText(`إسلام · ${INSTITUTE_SHORT_NAME}`, 370, 948);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png', 1.0);
  });
}

export const CertificateCard: React.FC<CertificateCardProps> = ({
  certificate,
  compactHeader = false,
}) => {
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [feedback, setFeedback] = useState('');

  const dateText = formatCertificateDate(certificate.createdAt);
  const serialText = getCertificateSerial(certificate.id);
  const safeFileBase = `شهادة-تقدير-${certificate.studentName.trim().replace(/\s+/g, '-')}`;

  const handleDownload = async () => {
    setDownloading(true);
    setFeedback('');
    try {
      const blob = await renderCertificateToBlob(certificate);
      if (!blob) {
        setFeedback('تعذر إنشاء صورة الشهادة في المتصفح الحالي.');
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${safeFileBase}.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setFeedback('تم تحميل شهادة التقدير كصورة على جهازك بنجاح.');
    } catch {
      setFeedback('تعذر تحميل الشهادة، حاول مرة أخرى.');
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    setSharing(true);
    setFeedback('');
    try {
      const blob = await renderCertificateToBlob(certificate);
      if (!blob) {
        setFeedback('تعذر تجهيز الشهادة للمشاركة.');
        return;
      }
      const file = new File([blob], `${safeFileBase}.png`, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (nav.share && (!nav.canShare || nav.canShare({ files: [file] }))) {
        await nav.share({
          title: `شهادة تقدير — ${certificate.studentName}`,
          text: `حصلت على الدرجة النهائية (100%) في ${certificate.courseName} على منصة ${INSTITUTE_NAME}!`,
          files: [file],
        });
        setFeedback('تمت مشاركة الشهادة بنجاح.');
      } else {
        await handleDownload();
      }
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        await handleDownload();
      }
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="space-y-4">
      {!compactHeader && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <p className="text-sm font-extrabold">
              مبروك! قفّلت الامتحان بنسبة 100% واستحققت شهادة تقدير باسمك
            </p>
          </div>
        </div>
      )}

      {/* Certificate Document Surface (Archival Ivory Paper) */}
      <div className="rounded-2xl bg-[#FFFDF7] p-3 sm:p-5 shadow-md border border-amber-300/80 text-slate-900">
        <div className="relative rounded-xl border-2 border-[#0F2A5F] p-1.5 sm:p-2">
          <div className="relative rounded-lg border border-amber-600/80 px-4 py-6 sm:px-10 sm:py-9 text-center space-y-5">
            {/* Academic Seal Crest */}
            <div className="flex flex-col items-center space-y-2.5">
              <div className="relative flex h-16 w-16 items-center justify-center rounded-full bg-[#0F2A5F] text-amber-300 ring-4 ring-amber-500/30">
                <Award className="h-8 w-8" />
              </div>
              <p className="text-[11px] sm:text-xs font-semibold text-slate-600">
                {INSTITUTE_NAME}
              </p>
            </div>

            {/* Formal Title */}
            <div className="space-y-2">
              <h2 className="text-2xl sm:text-3xl md:text-4xl font-extrabold text-[#0F2A5F] tracking-tight">
                شهادة تقدير وتفوق
              </h2>
              <div className="mx-auto h-0.5 w-36 bg-amber-600/75" />
            </div>

            {/* Recipient Name */}
            <div className="space-y-2 pt-1">
              <p className="text-xs sm:text-sm font-medium text-slate-600">
                تُمنح هذه الشهادة بكل فخر واعتزاز إلى الطالب / الطالبة:
              </p>
              <p className="inline-block border-b-2 border-amber-600/70 px-4 pb-1.5 text-xl sm:text-3xl font-extrabold text-[#0F2A5F]">
                {certificate.studentName}
              </p>
              <p className="text-xs sm:text-sm font-bold text-amber-700">
                {DEPARTMENT_LABELS[certificate.department]} · {ACADEMIC_YEAR_LABELS[certificate.academicYear || 'first']}
              </p>
            </div>

            {/* Achievement Citation */}
            <p className="mx-auto max-w-2xl text-xs sm:text-base leading-loose text-slate-800">
              وذلك لتفوقه العلمي وحصوله على{' '}
              <strong className="text-[#0F2A5F]">
                الدرجة النهائية الكاملة (100% —{' '}
                <span className="font-mono-num">
                  {certificate.correctAnswers}/{certificate.totalQuestions}
                </span>
                )
              </strong>{' '}
              في <strong>«{certificate.quizTitle}»</strong> — مادة{' '}
              <strong className="text-[#0F2A5F]">{certificate.courseName}</strong> (
              {DIFFICULTY_LABELS[certificate.difficulty]}).
            </p>

            {/* Bottom Signature & Seal Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 items-center gap-4 pt-5 border-t border-amber-200/80 text-xs">
              <div className="space-y-0.5">
                <p className="text-slate-500">تاريخ الإصدار والمرجع</p>
                <p className="font-bold text-[#0F2A5F]">
                  {dateText} · <span className="font-mono-num">{serialText}</span>
                </p>
              </div>

              <div className="flex justify-center">
                <div className="flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 border-amber-600 bg-amber-50/70 text-[#0F2A5F]">
                  <span className="font-mono-num text-sm font-extrabold">100%</span>
                  <span className="text-[10px] font-bold text-amber-800">{INSTITUTE_SHORT_NAME}</span>
                </div>
              </div>

              <div className="space-y-0.5">
                <p className="text-slate-500">إدارة المنصة والتطوير</p>
                <p className="text-sm font-extrabold text-[#0F2A5F]">إسلام · {INSTITUTE_SHORT_NAME}</p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-600 dark:text-slate-300">
          {feedback || 'يمكنك حفظ الشهادة كصورة عالية الجودة على هاتفك أو مشاركتها.'}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={downloading || sharing}
            onClick={() => void handleDownload()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors whitespace-nowrap min-h-[42px]"
          >
            <Download className="h-4 w-4" />
            {downloading ? 'جاري تجهيز الصورة...' : 'حفظ الشهادة كصورة'}
          </button>

          <button
            type="button"
            disabled={downloading || sharing}
            onClick={() => void handleShare()}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-60 transition-colors whitespace-nowrap min-h-[42px]"
          >
            <Share2 className="h-4 w-4" />
            {sharing ? 'جاري المشاركة...' : 'مشاركة الشهادة'}
          </button>
        </div>
      </div>
    </div>
  );
};

interface CertificateModalProps {
  certificate: CertificateData;
  onClose: () => void;
}

export const CertificateModal: React.FC<CertificateModalProps> = ({
  certificate,
  onClose,
}) => {
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 sm:p-6 overflow-y-auto anim-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="شهادة التقدير"
      dir="rtl"
    >
      <div
        className="w-full max-w-4xl max-h-[90dvh] overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 shadow-2xl space-y-4 my-auto anim-modal-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="min-w-0">
            <h3 className="truncate text-base font-extrabold text-slate-900 dark:text-white">
              شهادة التقدير — {certificate.courseName}
            </h3>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {certificate.quizTitle} · {DIFFICULTY_LABELS[certificate.difficulty]}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 dark:text-slate-300"
            aria-label="إغلاق نافذة الشهادة"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <CertificateCard certificate={certificate} compactHeader />
      </div>
    </div>,
    document.body
  );
};
