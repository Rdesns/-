import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, RefreshCw, Sparkles } from 'lucide-react';
import { COURSES } from '../data/subjects';
import { SubjectCourse, SubjectId } from '../types';

interface StudyWheelSectionProps {
  onSelectCourse: (subjectId: SubjectId) => void;
}

const SLICE_CONFIG: Record<
  SubjectId,
  { shortLabel: string; fill: string; motivationalLine: string }
> = {
  law: {
    shortLabel: 'مبادئ القانون',
    fill: '#123472',
    motivationalLine:
      'القانون عايز تركيز هادي — ابدأ بمحاضرة شرح سريعة واختم بكويز تثبّت بيه القواعد.',
  },
  economics: {
    shortLabel: 'مبادئ اقتصاد',
    fill: '#0F6B5E',
    motivationalLine:
      'افهم فكرة الطلب والعرض والمرونة ببساطة، وبعدها حل كويز تضمن بيه الدرجة النهائية.',
  },
  accounting: {
    shortLabel: 'مبادئ المحاسبة',
    fill: '#B4690E',
    motivationalLine:
      'المحاسبة لعبة توازن وأرقام! راجع المعادلة والقيود دلوقتي وحل عليها تطبيق عملي.',
  },
  management: {
    shortLabel: 'إدارة الأعمال',
    fill: '#4338CA',
    motivationalLine:
      'التخطيط والتنظيم والقيادة مادة تقدر تلمّها في جلسة واحدة — افتح الملخص وابدأ فوراً.',
  },
  english1: {
    shortLabel: 'إنجليزي (1)',
    fill: '#9F2D49',
    motivationalLine:
      'مصطلحات الإدارة والتجارة بالإنجليزي سهلة لو قرأت محاضرة واحدة النهاردة واختبرت نفسك.',
  },
};

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

function createWedgePath(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, startAngle);
  const end = polarToCartesian(cx, cy, r, endAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)} Z`;
}

export const StudyWheelSection: React.FC<StudyWheelSectionProps> = ({ onSelectCourse }) => {
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [landedCourse, setLandedCourse] = useState<SubjectCourse | null>(null);
  const [liveHoverCourse, setLiveHoverCourse] = useState<SubjectCourse>(COURSES[0]);

  const rotationRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const sliceCount = COURSES.length;
  const sliceAngle = 360 / sliceCount;

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const getCourseAtRotation = (deg: number): SubjectCourse => {
    const normalized = ((deg % 360) + 360) % 360;
    // Slice i center starts at i * sliceAngle clockwise from 12 o'clock; after rotating +deg clockwise,
    // the slice at 12 o'clock corresponds to (-deg) mod 360.
    const pointerAngle = (360 - normalized + sliceAngle / 2) % 360;
    const index = Math.floor(pointerAngle / sliceAngle) % sliceCount;
    return COURSES[index];
  };

  const handleSpin = () => {
    if (isSpinning) return;

    const targetIndex = Math.floor(Math.random() * sliceCount);
    const chosenCourse = COURSES[targetIndex];
    const jitter = (Math.random() - 0.5) * (sliceAngle * 0.48); // stays safely inside the chosen slice
    const desiredMod = (360 - targetIndex * sliceAngle + jitter + 360) % 360;

    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % 360) + 360) % 360;
    const deltaMod = (desiredMod - currentMod + 360) % 360;
    const extraSpins = 5 + Math.floor(Math.random() * 2); // 5 to 6 full turns
    const targetRotation = startRotation + extraSpins * 360 + deltaMod;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      rotationRef.current = targetRotation;
      setRotation(targetRotation);
      setLiveHoverCourse(chosenCourse);
      setLandedCourse(chosenCourse);
      return;
    }

    setIsSpinning(true);
    setLandedCourse(null);

    const durationMs = 4200;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // Smooth quintic ease-out for natural roulette deceleration
      const eased = 1 - Math.pow(1 - progress, 4);
      const current = startRotation + (targetRotation - startRotation) * eased;

      rotationRef.current = current;
      setRotation(current);
      setLiveHoverCourse(getCourseAtRotation(current));

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        rotationRef.current = targetRotation;
        setRotation(targetRotation);
        setLiveHoverCourse(chosenCourse);
        setLandedCourse(chosenCourse);
        setIsSpinning(false);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const cx = 180;
  const cy = 180;
  const radius = 158;
  const activeMeta = landedCourse ? SLICE_CONFIG[landedCourse.id] : null;

  return (
    <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 md:p-8 shadow-sm min-w-0">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center min-w-0">
        {/* Wheel Column */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center min-w-0">
          <div className="relative w-full max-w-[300px] sm:max-w-[330px] aspect-square flex items-center justify-center">
            {/* Fixed Top Pointer Pin */}
            <div
              className="pointer-events-none absolute -top-1.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center"
              aria-hidden="true"
            >
              <svg width="28" height="32" viewBox="0 0 28 32" className="drop-shadow-md">
                <path
                  d="M14 31L2 7C1 4 3 1 6 1H22C25 1 27 4 26 7L14 31Z"
                  fill="#F59E0B"
                  stroke="#0F172A"
                  strokeWidth="2"
                />
                <circle cx="14" cy="9" r="3" fill="#0F172A" />
              </svg>
            </div>

            {/* Interactive SVG Wheel */}
            <svg
              viewBox="0 0 360 360"
              className="h-full w-full drop-shadow-lg select-none"
              role="img"
              aria-label="عجلة اختيار المادة الدراسية"
            >
              {/* Outer Frame */}
              <circle
                cx={cx}
                cy={cy}
                r={172}
                className="fill-slate-100 dark:fill-slate-800 stroke-slate-300 dark:stroke-slate-700"
                strokeWidth="2"
              />

              {/* Perimeter Studs */}
              {Array.from({ length: 20 }).map((_, idx) => {
                const pos = polarToCartesian(cx, cy, 165, idx * 18 - 90);
                return (
                  <circle
                    key={idx}
                    cx={pos.x}
                    cy={pos.y}
                    r="2.3"
                    className={
                      idx % 2 === 0
                        ? 'fill-amber-500'
                        : 'fill-slate-400 dark:fill-slate-600'
                    }
                  />
                );
              })}

              {/* Rotating Wheel Group */}
              <g transform={`rotate(${rotation.toFixed(2)} ${cx} ${cy})`}>
                {COURSES.map((course, idx) => {
                  const centerAngle = idx * sliceAngle - 90;
                  const startAngle = centerAngle - sliceAngle / 2;
                  const endAngle = centerAngle + sliceAngle / 2;
                  const meta = SLICE_CONFIG[course.id];
                  const labelPos = polarToCartesian(cx, cy, radius * 0.61, centerAngle);
                  const textRotation = centerAngle + 90;

                  return (
                    <g key={course.id}>
                      <path
                        d={createWedgePath(cx, cy, radius, startAngle, endAngle)}
                        fill={meta.fill}
                        stroke="#FFFFFF"
                        strokeOpacity="0.28"
                        strokeWidth="2"
                      />
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        fill="#FFFFFF"
                        textAnchor="middle"
                        dominantBaseline="central"
                        transform={`rotate(${textRotation} ${labelPos.x.toFixed(2)} ${labelPos.y.toFixed(2)})`}
                        className="text-[13px] font-extrabold pointer-events-none"
                      >
                        {meta.shortLabel}
                      </text>
                    </g>
                  );
                })}
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke="#0F172A"
                  strokeOpacity="0.25"
                  strokeWidth="3"
                />
              </g>
            </svg>

            {/* Center Spin Hub Button */}
            <button
              type="button"
              onClick={handleSpin}
              disabled={isSpinning}
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex h-16 w-16 sm:h-[70px] sm:w-[70px] flex-col items-center justify-center rounded-full border-4 border-white dark:border-slate-900 bg-[#0F2A5F] text-white shadow-xl hover:bg-[#173B82] active:scale-95 disabled:opacity-80 transition-all"
              aria-label="لف عجلة المواد"
            >
              <RefreshCw className={`h-4 w-4 ${isSpinning ? 'animate-spin' : ''}`} />
              <span className="mt-0.5 text-[11px] font-extrabold">
                {isSpinning ? 'تلف...' : 'لف'}
              </span>
            </button>
          </div>
        </div>

        {/* Copy & Action Column */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          <div className="space-y-2">
            <p className="text-xs font-bold text-amber-600 dark:text-amber-400">
              تحدي المذاكرة السريع · عجلة الخمس مواد
            </p>
            <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white text-balance">
              محتار تبدأ بأي مادة النهاردة؟ لف العجلة وسيب الاختيار عليها
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              أصعب خطوة في المذاكرة دايماً هي البداية. اضغط على «لف العجلة الآن»، وأول ما تقف على مادة ادخل ذاكر محاضرة واحدة أو حل كويز سريع عليها.
            </p>
          </div>

          {/* Dynamic Result / Status Panel */}
          {isSpinning ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-4 sm:p-5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">العجلة بتختارلك دلوقتي...</p>
                <p className="mt-1 truncate text-lg font-extrabold text-[#0F2A5F] dark:text-blue-400">
                  {liveHoverCourse.name}
                </p>
              </div>
              <span className="font-mono-num text-xs font-bold text-slate-400 shrink-0">
                {liveHoverCourse.code}
              </span>
            </div>
          ) : landedCourse && activeMeta ? (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    العجلة وقفت عند مادتك الجاية:
                  </p>
                  <h3 className="mt-1 text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                    {landedCourse.name}
                  </h3>
                </div>
                <span className="font-mono-num text-xs font-bold text-slate-500 dark:text-slate-400">
                  {landedCourse.code} · {landedCourse.lessons.length} محاضرات
                </span>
              </div>

              <p className="text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {activeMeta.motivationalLine}
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => onSelectCourse(landedCourse.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-3 text-xs sm:text-sm font-bold text-white hover:bg-[#173B82] transition-colors min-h-[44px]"
                >
                  <BookOpen className="h-4 w-4" />
                  <span>ادخل ذاكر {landedCourse.name} دلوقتي</span>
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={handleSpin}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors min-h-[44px]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>لف مرة تانية</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSpin}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-6 py-3.5 text-sm font-bold text-white hover:bg-[#173B82] transition-colors min-h-[46px]"
              >
                <Sparkles className="h-4 w-4 text-amber-300" />
                <span>لف العجلة الآن</span>
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                تشمل الـ 5 مواد: القانون · الاقتصاد · المحاسبة · الإدارة · الإنجليزي
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
