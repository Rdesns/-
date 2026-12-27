import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  Code2,
  Cpu,
  Database,
  FileSpreadsheet,
  Globe,
  Landmark,
  Languages,
  Layers,
  LineChart,
  Lock,
  Megaphone,
  Network,
  Scale,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/**
 * Resolves a distinct, domain-accurate Lucide icon for any subject across Years 1–4.
 */
export function resolveSubjectIcon(subjectName: string, englishName = '', code = ''): LucideIcon {
  const hay = `${subjectName} ${englishName} ${code}`.toLowerCase();

  if (/أمن|سيبر|حماية|cyber|security/.test(hay)) return ShieldCheck;
  if (/شبكات|network|اتصالات/.test(hay)) return Network;
  if (/قواعد بيانات|بيانات|database|sql|data/.test(hay)) return Database;
  if (/برمج|خوارزم|تطبيقات|مواقع|ويب|program|software|web|code|oop/.test(hay)) return Code2;
  if (/ذكاء|حاسب|معلومات|نظم|mis|system|computer|ai|erp|dss/.test(hay)) return Cpu;
  if (/قانون|تشريع|دستور|تجاري|ضريب|law|legal|tax/.test(hay)) return Scale;
  if (/محاسب|ميزاني|دفتر|مراجع|تكاليف|accounting|audit|cost/.test(hay)) return Calculator;
  if (/اقتصاد|طلب|عرض|قومي|نقد|econom|macro|micro/.test(hay)) return TrendingUp;
  if (/تمويل|استثمار|بنوك|بورص|مالي|finance|bank|invest|money/.test(hay)) return Wallet;
  if (/إحصاء|رياض|بحوث عمليات|كمي|stat|math|quant|prob/.test(hay)) return BarChart3;
  if (/تسويق|مبيعات|إعلان|تجارة|marketing|sales|commerce|e-commerce/.test(hay)) return Megaphone;
  if (/إنجليز|لغ|ترجم|مصطلحات|english|lang|french/.test(hay)) return Languages;
  if (/بشري|موظف|سلوك|تنظيم|قيادة|hr|human|behavior/.test(hay)) return Users;
  if (/دولي|عالم|تصدير|استيراد|جمرك|global|international/.test(hay)) return Globe;
  if (/مشروع|تخرج|بحث|منهجية|project|research|method/.test(hay)) return Layers;
  if (/إدارة|أعمال|استراتيجي|جودة|عمليات|مشتريات|مخازن|manage|admin|business|strategy|quality/.test(hay)) return Briefcase;
  if (/حكوم|عام|مؤسس|دول|public|gov|institution/.test(hay)) return Landmark;
  if (/تخطيط|رقاب|توقع|تحليل|plan|analysis|forecast/.test(hay)) return LineChart;
  if (/إكسل|جدول|تقارير|excel|sheet|report/.test(hay)) return FileSpreadsheet;
  if (/تأمين|مخاطر|insurance|risk/.test(hay)) return Lock;
  if (/منظم|شركات|بنك|company|corp|enterprise/.test(hay)) return Building2;

  return BookOpen;
}

interface InteractiveSubjectBadgeProps {
  name: string;
  englishName?: string;
  code?: string;
  accentColor: string;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * Interactive icon badge that gently scales and tilts on parent `.group` hover.
 */
export const InteractiveSubjectBadge: React.FC<InteractiveSubjectBadgeProps> = ({
  name,
  englishName = '',
  code = '',
  accentColor,
  size = 'md',
}) => {
  const Icon = useMemo(() => resolveSubjectIcon(name, englishName, code), [name, englishName, code]);

  const sizeClass =
    size === 'sm'
      ? 'h-9 w-9 rounded-xl'
      : size === 'lg'
      ? 'h-14 w-14 rounded-2xl'
      : 'h-11 w-11 rounded-2xl';
  const iconClass =
    size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-7 w-7' : 'h-5 w-5';

  return (
    <div
      className={`${sizeClass} relative shrink-0 flex items-center justify-center overflow-hidden transition-transform duration-200 ease-out group-hover:scale-110 group-hover:-rotate-6 shadow-xs`}
      style={{
        backgroundColor: `${accentColor}18`,
        color: accentColor,
      }}
      aria-hidden="true"
    >
      <span
        className="pointer-events-none absolute -top-2 -left-2 h-6 w-6 rounded-full opacity-25 transition-transform duration-300 group-hover:scale-150"
        style={{ backgroundColor: accentColor }}
      />
      <Icon className={`${iconClass} relative z-10`} strokeWidth={2.2} />
    </div>
  );
};

interface InteractiveProgressRingProps {
  percent: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
}

/**
 * Crisp animated SVG progress ring driven strictly by real student scores/progress.
 */
export const InteractiveProgressRing: React.FC<InteractiveProgressRingProps> = ({
  percent,
  size = 44,
  strokeWidth = 4,
  color = '#32B34A',
  label,
}) => {
  const safePercent = Math.max(0, Math.min(100, Math.round(percent)));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (safePercent / 100) * circumference;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center transition-transform duration-200 group-hover:scale-110"
      style={{ width: size, height: size }}
      aria-label={label || `${safePercent}%`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-slate-200 dark:stroke-slate-700"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
      </svg>
      <span className="absolute font-mono-num text-[10px] font-black text-slate-800 dark:text-white">
        {safePercent}%
      </span>
    </div>
  );
};

interface GeometricCornerMotifProps {
  color?: string;
  className?: string;
}

/**
 * Subtle geometric quarter-arc motif anchored in card corners that gently expands on hover.
 */
export const GeometricCornerMotif: React.FC<GeometricCornerMotifProps> = ({
  color = '#007BFF',
  className = '',
}) => (
  <svg
    viewBox="0 0 120 120"
    fill="none"
    aria-hidden="true"
    className={`pointer-events-none select-none transition-transform duration-300 ease-out group-hover:scale-110 ${className}`}
  >
    <circle cx="0" cy="0" r="88" stroke={color} strokeOpacity="0.14" strokeWidth="1.5" strokeDasharray="6 6" />
    <circle cx="0" cy="0" r="62" fill={color} fillOpacity="0.06" />
    <circle cx="0" cy="0" r="34" stroke={color} strokeOpacity="0.2" strokeWidth="1.5" />
  </svg>
);

interface HeroInteractiveSceneProps {
  imageSrc: string;
  imageAlt: string;
}

/**
 * Interactive floating geometric backdrop surrounding the Home hero visual,
 * responding smoothly to pointer movement with compositor-only transforms.
 */
export const HeroInteractiveScene: React.FC<HeroInteractiveSceneProps> = ({
  imageSrc,
  imageAlt,
}) => {
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const relX = (e.clientX - rect.left) / rect.width - 0.5;
    const relY = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({ x: relX * 14, y: relY * 14 });
  };

  const resetTilt = () => setTilt({ x: 0, y: 0 });

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerLeave={resetTilt}
      className="relative w-full h-full flex items-center justify-center overflow-hidden p-5 sm:p-7"
    >
      {/* Subtle geometric dot grid */}
      <svg
        className="pointer-events-none absolute inset-0 h-full w-full opacity-40 dark:opacity-20"
        aria-hidden="true"
      >
        <defs>
          <pattern id="awsim-dot-grid" width="22" height="22" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="1.4" className="fill-[#007BFF]/45 dark:fill-sky-400/40" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#awsim-dot-grid)" />
      </svg>

      {/* Slow orbiting dashed ring */}
      <svg
        viewBox="0 0 360 360"
        className="pointer-events-none absolute h-[320px] w-[320px] sm:h-[360px] sm:w-[360px] anim-orbit-slow opacity-60"
        aria-hidden="true"
      >
        <circle
          cx="180"
          cy="180"
          r="166"
          fill="none"
          stroke="#007BFF"
          strokeOpacity="0.3"
          strokeWidth="1.5"
          strokeDasharray="8 10"
        />
        <circle cx="180" cy="14" r="5" fill="#32B34A" />
        <circle cx="346" cy="180" r="4" fill="#F59E0B" />
        <circle cx="180" cy="346" r="4.5" fill="#007BFF" />
      </svg>

      {/* Floating geometric accent tiles */}
      <div
        className="pointer-events-none absolute top-6 right-6 h-10 w-10 rounded-2xl bg-[#32B34A]/15 border border-[#32B34A]/30 flex items-center justify-center text-[#32B34A] anim-float-soft"
        style={{
          transform: `translate3d(${(-tilt.x * 0.7).toFixed(1)}px, ${(-tilt.y * 0.7).toFixed(1)}px, 0)`,
        }}
        aria-hidden="true"
      >
        <TrendingUp className="h-5 w-5" />
      </div>

      <div
        className="pointer-events-none absolute bottom-7 left-6 h-11 w-11 rounded-2xl bg-amber-400/20 border border-amber-400/40 flex items-center justify-center text-amber-600 dark:text-amber-300 anim-float-soft-delayed"
        style={{
          transform: `translate3d(${(tilt.x * 0.9).toFixed(1)}px, ${(tilt.y * 0.9).toFixed(1)}px, 0)`,
        }}
        aria-hidden="true"
      >
        <Calculator className="h-5 w-5" />
      </div>

      <div
        className="pointer-events-none absolute top-14 left-8 h-9 w-9 rounded-full bg-[#007BFF]/15 border border-[#007BFF]/30 flex items-center justify-center text-[#007BFF] dark:text-sky-300 anim-float-soft-delayed"
        style={{
          transform: `translate3d(${(tilt.x * 0.6).toFixed(1)}px, ${(-tilt.y * 0.5).toFixed(1)}px, 0)`,
        }}
        aria-hidden="true"
      >
        <Cpu className="h-4 w-4" />
      </div>

      {/* Main Hero Image with subtle interactive parallax */}
      <div
        className="relative z-10 w-full max-w-[330px] rounded-3xl overflow-hidden shadow-xl shadow-[#007BFF]/15 ring-4 ring-white/80 dark:ring-slate-900/80 transition-transform duration-200 ease-out bg-gradient-to-br from-[#007BFF]/15 to-[#32B34A]/15"
        style={{
          transform: `translate3d(${(tilt.x * 0.45).toFixed(1)}px, ${(tilt.y * 0.45).toFixed(1)}px, 0)`,
        }}
      >
        <img
          src={imageSrc}
          alt={imageAlt}
          referrerPolicy="no-referrer"
          className="w-full h-auto aspect-square sm:aspect-[4/3] object-cover"
        />
      </div>
    </div>
  );
};
