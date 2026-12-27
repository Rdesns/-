import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpen, RefreshCw, Shuffle } from 'lucide-react';
import { CurriculumSubject } from '../data/curriculum';
import { SubjectId } from '../types';
import { GeometricCornerMotif, InteractiveSubjectBadge } from './InteractiveShapes';

interface StudyWheelSectionProps {
  subjects: CurriculumSubject[];
  yearLabel: string;
  semesterLabel: string;
  onSelectCourse: (subjectId: SubjectId) => void;
  onSelectCurriculumSubject: (subject: CurriculumSubject) => void;
}

const SLICE_PALETTE = [
  '#0D3B8E',
  '#0F766E',
  '#B45309',
  '#4338CA',
  '#9F1239',
  '#0369A1',
  '#15803D',
  '#6D28D9',
  '#C2410C',
  '#1E40AF',
];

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

function getShortSliceLabel(name: string, maxLen: number): string {
  const cleaned = name
    .replace(/^مبادئ\s+/, '')
    .replace(/^مقدمة في\s+/, '')
    .replace(/^أساسيات\s+/, '')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  const words = cleaned.split(/\s+/);
  let out = '';
  for (const w of words) {
    const candidate = out ? `${out} ${w}` : w;
    if (candidate.length > maxLen) break;
    out = candidate;
  }
  return out || cleaned.slice(0, maxLen);
}

function getMotivationalLine(subject: CurriculumSubject): string {
  const hay = `${subject.name} ${subject.englishName}`.toLowerCase();
  if (/قانون|تشريع|law/.test(hay)) {
    return 'مادة القواعد والتركيز الهادي — اقرأ ملخص الدرس بسرعة واختم بـ 10 أسئلة من بنك الـ 500 سؤال.';
  }
  if (/محاسب|مراجع|account|audit|cost/.test(hay)) {
    return 'المحاسبة لعبة توازن وأرقام! راجع المعادلة والقيود دلوقتي وحل تطبيق عملي يثبّت الفكرة.';
  }
  if (/اقتصاد|econ/.test(hay)) {
    return 'افهم العلاقة بين العرض والطلب والأسواق ببساطة، وبعدها حل مستوى سهل ثم متوسط.';
  }
  if (/برمج|قواعد بيانات|شبكات|أمن|نظم|mis|data|cyber|network/.test(hay)) {
    return 'مادة التخصص العملي! ادخل ذاكر المفاهيم الأساسية واختبر نفسك عشان تثبت المصطلحات التقنية.';
  }
  if (/إنجليز|لغ|english/.test(hay)) {
    return 'مصطلحات التخصص بالإنجليزي أسهل مما تتخيل — جلسة قصيرة النهاردة وهتحس بفرق كبير.';
  }
  if (/إحصاء|رياض|كمي|stat|math/.test(hay)) {
    return 'الرياضيات والإحصاء بتتحفظ بالحل! ابدأ بمسألتين وجرّب مستوى صح وغلط السريع.';
  }
  if (/إدارة|تسويق|بشري|تمويل|manage|market|finance|hr/.test(hay)) {
    return 'مادة الفهم والتطبيق الإداري — افتح الشرح التفصيلي وبعدها اختبر نفسك في المستوى المتوسط.';
  }
  return 'أصعب خطوة في المذاكرة دايماً هي البداية — افتح الدرس الأول وحل اختبار قصير من بنك الأسئلة.';
}

export const StudyWheelSection: React.FC<StudyWheelSectionProps> = ({
  subjects,
  yearLabel,
  semesterLabel,
  onSelectCourse,
  onSelectCurriculumSubject,
}) => {
  const wheelSubjects = useMemo(() => subjects.slice(0, 12), [subjects]);
  const [rotation, setRotation] = useState(0);
  const [isSpinning, setIsSpinning] = useState(false);
  const [landedSubject, setLandedSubject] = useState<CurriculumSubject | null>(null);
  const [liveHoverSubject, setLiveHoverSubject] = useState<CurriculumSubject | null>(
    wheelSubjects[0] ?? null
  );
  const [tickKey, setTickKey] = useState(0);
  const [burstKey, setBurstKey] = useState(0);

  const rotationRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const lastIndexRef = useRef(0);

  const sliceCount = wheelSubjects.length;
  const sliceAngle = sliceCount > 0 ? 360 / sliceCount : 360;
  const maxLabelChars = sliceCount >= 9 ? 11 : sliceCount >= 7 ? 13 : 16;

  // Reset cleanly whenever student switches year/semester/department subjects
  useEffect(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setIsSpinning(false);
    setLandedSubject(null);
    setLiveHoverSubject(wheelSubjects[0] ?? null);
    rotationRef.current = 0;
    lastIndexRef.current = 0;
    setRotation(0);
  }, [wheelSubjects]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  if (sliceCount < 2) {
    return null;
  }

  const getIndexAtRotation = (deg: number): number => {
    const normalized = ((deg % 360) + 360) % 360;
    const pointerAngle = (360 - normalized + sliceAngle / 2) % 360;
    return Math.floor(pointerAngle / sliceAngle) % sliceCount;
  };

  const openSubject = (subject: CurriculumSubject) => {
    if (subject.interactiveSubjectId) {
      onSelectCourse(subject.interactiveSubjectId);
    } else {
      onSelectCurriculumSubject(subject);
    }
  };

  const handleSpin = (forcedIndex?: number) => {
    if (isSpinning) return;

    const targetIndex =
      typeof forcedIndex === 'number' && forcedIndex >= 0 && forcedIndex < sliceCount
        ? forcedIndex
        : Math.floor(Math.random() * sliceCount);
    const chosenSubject = wheelSubjects[targetIndex];
    const jitter = (Math.random() - 0.5) * (sliceAngle * 0.42);
    const desiredMod = (360 - targetIndex * sliceAngle + jitter + 360) % 360;

    const startRotation = rotationRef.current;
    const currentMod = ((startRotation % 360) + 360) % 360;
    const deltaMod = (desiredMod - currentMod + 360) % 360;
    const extraSpins = 5 + Math.floor(Math.random() * 2);
    const targetRotation = startRotation + extraSpins * 360 + deltaMod;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      rotationRef.current = targetRotation;
      setRotation(targetRotation);
      setLiveHoverSubject(chosenSubject);
      setLandedSubject(chosenSubject);
      return;
    }

    setIsSpinning(true);
    setLandedSubject(null);

    const durationMs = 4000;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 4);
      const current = startRotation + (targetRotation - startRotation) * eased;

      rotationRef.current = current;
      setRotation(current);

      const currentIdx = getIndexAtRotation(current);
      if (currentIdx !== lastIndexRef.current) {
        lastIndexRef.current = currentIdx;
        setLiveHoverSubject(wheelSubjects[currentIdx]);
        setTickKey((k) => k + 1);
      }

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        rotationRef.current = targetRotation;
        setRotation(targetRotation);
        setLiveHoverSubject(chosenSubject);
        setLandedSubject(chosenSubject);
        setIsSpinning(false);
        setBurstKey((k) => k + 1);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  };

  const cx = 180;
  const cy = 180;
  const radius = 156;
  const activeColor = landedSubject
    ? SLICE_PALETTE[
        Math.max(0, wheelSubjects.findIndex((s) => s.id === landedSubject.id)) %
          SLICE_PALETTE.length
      ]
    : '#007BFF';

  return (
    <section className="group relative overflow-hidden rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-7 md:p-8 shadow-sm min-w-0">
      <GeometricCornerMotif
        color="#007BFF"
        className="absolute -top-6 -left-6 h-32 w-32 opacity-70"
      />
      <GeometricCornerMotif
        color="#32B34A"
        className="absolute -bottom-8 -right-8 h-36 w-36 opacity-60 rotate-180"
      />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-9 items-center min-w-0">
        {/* Wheel Stage */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center min-w-0">
          <div className="relative w-full max-w-[300px] sm:max-w-[336px] aspect-square flex items-center justify-center">
            {/* Soft outer glow halo */}
            <div
              className="pointer-events-none absolute inset-4 rounded-full opacity-20 blur-xl transition-colors duration-500"
              style={{ backgroundColor: activeColor }}
              aria-hidden="true"
            />

            {/* Landing burst ring */}
            {burstKey > 0 && !isSpinning && (
              <div
                key={burstKey}
                className="pointer-events-none absolute inset-0 rounded-full border-4 anim-land-burst"
                style={{ borderColor: activeColor }}
                aria-hidden="true"
              />
            )}

            {/* Fixed Top Pointer Pin with real slice-crossing tick bounce */}
            <div
              key={tickKey}
              className={`pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center ${
                isSpinning ? 'anim-pointer-tick' : ''
              }`}
              aria-hidden="true"
            >
              <svg width="30" height="34" viewBox="0 0 28 32" className="drop-shadow-md">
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
              className="relative z-10 h-full w-full drop-shadow-lg select-none"
              role="img"
              aria-label="عجلة اختيار المادة الدراسية"
            >
              {/* Outer Frame */}
              <circle
                cx={cx}
                cy={cy}
                r={172}
                className="fill-slate-100 dark:fill-slate-800 stroke-slate-200 dark:stroke-slate-700"
                strokeWidth="3"
              />

              {/* Perimeter Studs */}
              {Array.from({ length: Math.max(16, sliceCount * 3) }).map((_, idx, arr) => {
                const pos = polarToCartesian(cx, cy, 164.5, (idx * 360) / arr.length - 90);
                return (
                  <circle
                    key={idx}
                    cx={pos.x}
                    cy={pos.y}
                    r={idx % 2 === 0 ? 2.8 : 1.9}
                    className={
                      idx % 2 === 0
                        ? isSpinning
                          ? 'fill-amber-400'
                          : 'fill-[#007BFF] dark:fill-sky-400'
                        : 'fill-slate-400/70 dark:fill-slate-600'
                    }
                  />
                );
              })}

              {/* Rotating Wheel Group */}
              <g transform={`rotate(${rotation.toFixed(2)} ${cx} ${cy})`}>
                {wheelSubjects.map((subject, idx) => {
                  const centerAngle = idx * sliceAngle - 90;
                  const startAngle = centerAngle - sliceAngle / 2;
                  const endAngle = centerAngle + sliceAngle / 2;
                  const fill = SLICE_PALETTE[idx % SLICE_PALETTE.length];
                  const isWinner = landedSubject?.id === subject.id;
                  const labelPos = polarToCartesian(
                    cx,
                    cy,
                    radius * (sliceCount >= 8 ? 0.65 : 0.6),
                    centerAngle
                  );
                  const textRotation = centerAngle + 90;
                  const shortLabel = getShortSliceLabel(subject.name, maxLabelChars);

                  return (
                    <g
                      key={subject.id}
                      className="cursor-pointer transition-opacity duration-200"
                      opacity={landedSubject && !isWinner ? 0.72 : 1}
                      onClick={() => handleSpin(idx)}
                    >
                      <path
                        d={createWedgePath(cx, cy, radius, startAngle, endAngle)}
                        fill={fill}
                        stroke={isWinner ? '#FDE047' : '#FFFFFF'}
                        strokeOpacity={isWinner ? 1 : 0.35}
                        strokeWidth={isWinner ? 3.5 : 2}
                      />
                      <text
                        x={labelPos.x}
                        y={labelPos.y}
                        fill="#FFFFFF"
                        textAnchor="middle"
                        dominantBaseline="central"
                        transform={`rotate(${textRotation} ${labelPos.x.toFixed(2)} ${labelPos.y.toFixed(2)})`}
                        className={`${
                          sliceCount >= 9 ? 'text-[10.5px]' : sliceCount >= 7 ? 'text-[11.5px]' : 'text-[12.5px]'
                        } font-extrabold pointer-events-none`}
                      >
                        {shortLabel}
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
                  strokeOpacity="0.22"
                  strokeWidth="3"
                />
              </g>
            </svg>

            {/* Center Spin Hub Button */}
            <button
              type="button"
              onClick={() => handleSpin()}
              disabled={isSpinning}
              className="interactive-icon-btn absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex h-16 w-16 sm:h-[74px] sm:w-[74px] flex-col items-center justify-center rounded-full border-4 border-white dark:border-slate-900 bg-[#007BFF] text-white shadow-xl shadow-[#007BFF]/35 hover:bg-[#0066DB] active:scale-95 disabled:opacity-85 transition-all"
              aria-label="لف عجلة المواد"
            >
              <RefreshCw
                className={`h-4 w-4 sm:h-5 sm:w-5 ${isSpinning ? 'animate-spin' : 'interactive-icon'}`}
              />
              <span className="mt-0.5 text-[11px] font-black">
                {isSpinning ? 'تلف...' : 'لف'}
              </span>
            </button>
          </div>
        </div>

        {/* Copy, Result & Interactive Subject Selector */}
        <div className="lg:col-span-7 space-y-5 min-w-0">
          <div className="space-y-2">
            <p className="text-xs font-extrabold text-[#007BFF] dark:text-sky-400">
              عجلة المواد التفاعلية · {yearLabel} ({semesterLabel}) · {sliceCount} مواد
            </p>
            <h2 className="text-xl sm:text-2xl font-black text-[#0F1E36] dark:text-white text-balance">
              محتار تبدأ بأي مادة النهاردة؟ لف العجلة وسيب الاختيار عليها
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
              اضغط على زر «لف العجلة الآن» أو اضغط مباشرة على أي شريحة في العجلة، وأول ما تقف على مادة ادخل ذاكر الدرس أو حل كويز من بنك الـ 500 سؤال.
            </p>
          </div>

          {/* Live Spinning / Result / Idle Panel */}
          {isSpinning && liveHoverSubject ? (
            <div className="rounded-2xl border border-[#007BFF]/30 bg-[#EBF5FF]/80 dark:bg-blue-950/35 p-4 sm:p-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <InteractiveSubjectBadge
                  name={liveHoverSubject.name}
                  englishName={liveHoverSubject.englishName}
                  code={liveHoverSubject.code}
                  accentColor={liveHoverSubject.accentColor}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-[#007BFF] dark:text-sky-300">
                    العجلة بتختارلك دلوقتي...
                  </p>
                  <p className="mt-0.5 truncate text-base sm:text-lg font-black text-[#0F1E36] dark:text-white">
                    {liveHoverSubject.name}
                  </p>
                </div>
              </div>
              <span className="font-mono-num text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
                {liveHoverSubject.code}
              </span>
            </div>
          ) : landedSubject ? (
            <div className="anim-modal-pop rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/30 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <InteractiveSubjectBadge
                    name={landedSubject.name}
                    englishName={landedSubject.englishName}
                    code={landedSubject.code}
                    accentColor={activeColor}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                      العجلة وقفت عند مادتك الجاية
                    </p>
                    <h3 className="mt-0.5 text-lg sm:text-xl font-black text-[#0F1E36] dark:text-white">
                      {landedSubject.name}
                    </h3>
                    <p className="font-mono-num text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {landedSubject.code} · {landedSubject.creditHours} ساعات معتمدة
                    </p>
                  </div>
                </div>
              </div>

              <p className="text-xs sm:text-sm leading-relaxed text-slate-700 dark:text-slate-200">
                {getMotivationalLine(landedSubject)}
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openSubject(landedSubject)}
                  className="interactive-icon-btn inline-flex items-center gap-2 rounded-2xl bg-[#32B34A] px-5 py-3 text-xs sm:text-sm font-extrabold text-white shadow-sm shadow-[#32B34A]/25 hover:bg-[#289A3D] transition-colors min-h-[44px]"
                >
                  <BookOpen className="h-4 w-4 interactive-icon" />
                  <span>ادخل ذاكر {landedSubject.name}</span>
                  <ArrowLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => handleSpin()}
                  className="interactive-icon-btn inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#007BFF] transition-colors min-h-[44px]"
                >
                  <RefreshCw className="h-3.5 w-3.5 interactive-icon" />
                  <span>لف مرة تانية</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => handleSpin()}
                className="interactive-icon-btn inline-flex items-center gap-2 rounded-2xl bg-[#007BFF] px-6 py-3.5 text-sm font-extrabold text-white shadow-md shadow-[#007BFF]/25 hover:bg-[#0066DB] transition-colors min-h-[46px]"
              >
                <Shuffle className="h-4 w-4 interactive-icon" />
                <span>لف العجلة الآن</span>
              </button>
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                أو اضغط على أي مادة من القائمة بالأسفل
              </span>
            </div>
          )}

          {/* Interactive Subject Color Legend (Clickable to Spin to Subject) */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {wheelSubjects.map((subject, idx) => {
              const dotColor = SLICE_PALETTE[idx % SLICE_PALETTE.length];
              const isSelected = landedSubject?.id === subject.id;
              return (
                <button
                  key={subject.id}
                  type="button"
                  onClick={() => (isSelected ? openSubject(subject) : handleSpin(idx))}
                  disabled={isSpinning}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-bold transition-all min-h-[34px] disabled:opacity-60 ${
                    isSelected
                      ? 'bg-[#0F1E36] text-white dark:bg-sky-500 dark:text-slate-950 shadow-xs'
                      : 'bg-[#F4F9FF] dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-700'
                  }`}
                  title={isSelected ? 'دخول المادة' : 'وجّه العجلة إلى هذه المادة'}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: dotColor }}
                    aria-hidden="true"
                  />
                  <span className="whitespace-nowrap">
                    {getShortSliceLabel(subject.name, 18)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
};
