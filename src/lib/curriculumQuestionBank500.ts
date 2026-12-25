import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  getCurriculumSubjects,
  SEMESTER_LABELS,
} from '../data/curriculum';
import { CURRICULUM_CONTENT_MAP } from '../data/curriculumContent/map';
import { getFullSubjectPool } from './questionBankRotator';
import {
  CurriculumExamRecord,
  QuizDifficulty,
  QuizQuestion,
} from '../types';

export const SUBJECT_BANK_TARGET_COUNT = 500;

export const LEVEL_POOL_TARGETS: Record<QuizDifficulty, number> = {
  easy: 100,
  medium: 100,
  hard: 100,
  final: 100,
  tf_small: 50,
  tf_large: 50,
};

export const LEVEL_QUIZ_LENGTH: Record<QuizDifficulty, number> = {
  easy: 20,
  medium: 20,
  hard: 20,
  final: 25,
  tf_small: 10,
  tf_large: 20,
};

export const LEVEL_TIME_MINUTES: Record<QuizDifficulty, number> = {
  easy: 20,
  medium: 25,
  hard: 30,
  final: 40,
  tf_small: 10,
  tf_large: 18,
};

const BANK_CACHE = new Map<string, Record<QuizDifficulty, QuizQuestion[]>>();

function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickDistractors(
  correct: string,
  pool: string[],
  rng: () => number,
  fallbackExtras: string[]
): string[] {
  const cleanCorrect = normalizeText(correct);
  const candidates: string[] = [];
  const seen = new Set<string>([cleanCorrect]);

  for (const item of [...pool, ...fallbackExtras]) {
    const trimmed = item.trim();
    const norm = normalizeText(trimmed);
    if (!trimmed || trimmed.length < 3 || seen.has(norm)) continue;
    seen.add(norm);
    candidates.push(trimmed);
  }

  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  return candidates.slice(0, 3);
}

function buildMCQ(
  id: string,
  question: string,
  correctOption: string,
  distractors: string[],
  explanation: string,
  rng: () => number
): QuizQuestion {
  const tagged = [
    { text: correctOption, isCorrect: true },
    ...distractors.map((t) => ({ text: t, isCorrect: false })),
  ];
  for (let i = tagged.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [tagged[i], tagged[j]] = [tagged[j], tagged[i]];
  }
  return {
    id,
    question,
    options: tagged.map((t) => t.text),
    correctIndex: Math.max(0, tagged.findIndex((t) => t.isCorrect)),
    explanation,
  };
}

function splitSentences(text: string): string[] {
  return text
    .split(/[.،؛؟\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 18 && s.length <= 165);
}

function getOtherSubjectTopics(subject: CurriculumSubject): string[] {
  const others = getCurriculumSubjects({
    academicYear: subject.academicYear,
    semester: subject.semester,
    department: subject.department,
  }).filter((s) => s.id !== subject.id);
  const out: string[] = [];
  for (const o of others) {
    out.push(...o.syllabusTopics);
  }
  return out;
}

const GENERIC_DISTRACTORS = [
  'الاعتماد على القرارات العشوائية دون تخطيط أو بيانات',
  'إلغاء جميع ضوابط المتابعة والتقييم المرحلي',
  'تجاهل احتياجات المستفيدين والأهداف التشغيلية',
  'فصل التخطيط تماماً عن إجراءات التنفيذ الفعلي',
  'الاكتفاء بمؤشر واحد فقط مع إهمال بقية المعايير',
  'تأجيل التوثيق والمراجعة إلى ما بعد انتهاء السنة المالية',
  'إيقاف تدفق المعلومات بين الإدارات التنفيذية',
  'تطبيق أسلوب واحد جامد دون مراعاة تغير البيئة',
];

function buildStructuredConcepts(subject: CurriculumSubject): {
  topics: string[];
  lessonTitles: string[];
  keyPoints: string[];
  sentences: string[];
  examples: string[];
  otherTopics: string[];
} {
  const content = CURRICULUM_CONTENT_MAP[subject.id];
  const topics = [...(subject.syllabusTopics || [])];
  const lessonTitles: string[] = [];
  const keyPoints: string[] = [];
  const sentences: string[] = [];
  const examples: string[] = [];

  if (content?.lessons) {
    for (const lesson of content.lessons) {
      if (lesson.title) lessonTitles.push(lesson.title);
      if (lesson.keyPoints) keyPoints.push(...lesson.keyPoints);
      if (lesson.detailedExplanation) {
        sentences.push(...splitSentences(lesson.detailedExplanation));
      }
      if (lesson.practicalExample && lesson.practicalExample.length >= 15) {
        examples.push(lesson.practicalExample.trim().slice(0, 150));
      }
    }
  }

  if (subject.description) {
    sentences.push(...splitSentences(subject.description));
  }

  const unique = (arr: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      const n = normalizeText(item);
      if (!item || seen.has(n)) continue;
      seen.add(n);
      out.push(item.trim());
    }
    return out;
  };

  return {
    topics: unique(topics),
    lessonTitles: unique(lessonTitles),
    keyPoints: unique(keyPoints),
    sentences: unique(sentences),
    examples: unique(examples),
    otherTopics: unique(getOtherSubjectTopics(subject)),
  };
}

function generateCurriculumBank500(
  subject: CurriculumSubject
): Record<QuizDifficulty, QuizQuestion[]> {
  const rng = createRng(hashSeed(`bank500_${subject.id}_${subject.code}`));
  const seenQuestions = new Set<string>();

  const result: Record<QuizDifficulty, QuizQuestion[]> = {
    easy: [],
    medium: [],
    hard: [],
    final: [],
    tf_small: [],
    tf_large: [],
  };

  const pushUnique = (diff: QuizDifficulty, q: QuizQuestion): boolean => {
    if (result[diff].length >= LEVEL_POOL_TARGETS[diff]) return false;
    const key = normalizeText(q.question);
    if (!key || seenQuestions.has(key)) return false;
    seenQuestions.add(key);
    result[diff].push(q);
    return true;
  };

  // 1) Seed with ALL handcrafted existing questions first!
  if (subject.interactiveSubjectId) {
    const existing = getFullSubjectPool(subject.interactiveSubjectId, 'all');
    const mcqs = existing.filter((q) => q.options.length > 2);
    const tfs = existing.filter((q) => q.options.length <= 2);

    const mcqDiffs: QuizDifficulty[] = ['easy', 'medium', 'hard', 'final'];
    mcqs.forEach((q, idx) => {
      const diff = mcqDiffs[idx % mcqDiffs.length];
      pushUnique(diff, { ...q, id: `${subject.id}_hc_${q.id}` });
    });
    tfs.forEach((q, idx) => {
      const diff: QuizDifficulty = idx % 2 === 0 ? 'tf_small' : 'tf_large';
      pushUnique(diff, { ...q, id: `${subject.id}_hctf_${q.id}` });
    });
  } else {
    const existing = CURRICULUM_CONTENT_MAP[subject.id]?.questionBank || [];
    const mcqs = existing.filter((q) => q.options.length > 2);
    const tfs = existing.filter((q) => q.options.length <= 2);

    const mcqDiffs: QuizDifficulty[] = ['easy', 'medium', 'hard', 'final'];
    mcqs.forEach((q, idx) => {
      const diff = mcqDiffs[idx % mcqDiffs.length];
      pushUnique(diff, { ...q, id: `${subject.id}_hc_${q.id}` });
    });
    tfs.forEach((q, idx) => {
      const diff: QuizDifficulty = idx % 2 === 0 ? 'tf_small' : 'tf_large';
      pushUnique(diff, { ...q, id: `${subject.id}_hctf_${q.id}` });
    });
  }

  // 2) Generate rich syllabus-grounded questions to fill EVERY level up to exact targets (total 500!)
  const { topics, lessonTitles, keyPoints, sentences, examples, otherTopics } =
    buildStructuredConcepts(subject);
  const allSubjectConcepts = [...topics, ...lessonTitles, ...keyPoints];
  const fallbackConcepts =
    allSubjectConcepts.length > 0 ? allSubjectConcepts : [subject.name];

  const shortYear = ACADEMIC_YEAR_LABELS[subject.academicYear];
  const semLabel = SEMESTER_LABELS[subject.semester];

  const easyMCQTemplates = [
    (t: string, i: number) => `(${i}) في مادة ${subject.name}، أي من العناصر التالية يُعد محوراً أساسياً مقرراً في المنهج؟`,
    (t: string, i: number) => `(${i}) من الموضوعات الجوهرية التي يدرسها طلاب ${shortYear} ضمن ${subject.name}:`,
    (t: string, i: number) => `(${i}) أي مفهوم مما يلي يرتبط مباشرة بمحتوى ${subject.name} (${subject.code})؟`,
    (t: string, i: number) => `(${i}) عند مراجعة أساسيات ${subject.name}، أي عبارة تمثل محوراً علمياً صحيحاً بالمقرر؟`,
    (t: string, i: number) => `(${i}) يُصنف العنصر التالي ضمن الركائز التعليمية الأساسية في ${subject.name}:`,
    (t: string, i: number) => `(${i}) أي من الخيارات الآتية يندرج بصورة مباشرة تحت موضوعات ${subject.name}؟`,
  ];

  const mediumMCQTemplates = [
    (t: string, i: number) => `(${i}) عند تطبيق مفاهيم ${subject.name} عملياً، ما المبدأ الذي يضمن صحة التنفيذ في موضوع «${t}»؟`,
    (t: string, i: number) => `(${i}) لتقييم مستوى الفهم التطبيقي لموضوع «${t}» في ${subject.name}، أي من التالي يُعد الأدق؟`,
    (t: string, i: number) => `(${i}) ما الوظيفة الرئيسية المرتبطة بدراسة «${t}» ضمن مقررات ${semLabel}؟`,
    (t: string, i: number) => `(${i}) أي مما يلي يعكس فهماً صحيحاً لعلاقة «${t}» بأهداف ${subject.name}؟`,
    (t: string, i: number) => `(${i}) إذا طُلب منك إعداد تقرير تطبيقي في «${t}»، فأي قاعدة علمية يجب الالتزام بها؟`,
    (t: string, i: number) => `(${i}) أي من المعايير التالية يدعم جودة الممارسة المهنية عند تناول «${t}»؟`,
  ];

  const hardMCQTemplates = [
    (t: string, i: number) => `(${i}) [تحليل متقدم] في حالة عملية مركبة تتعلق بـ «${t}»، أي قرار يُعد الأكثر كفاءة وفق منهج ${subject.name}؟`,
    (t: string, i: number) => `(${i}) [موقف تطبيقي] إذا واجهت المؤسسة تحدياً في «${t}»، فأي استجابة علمية يتبناها المختص في ${subject.name}؟`,
    (t: string, i: number) => `(${i}) [تفكير نقدي] ما النتيجة الأرجح عند إهمال تطبيق قواعد «${t}» داخل بيئة العمل المؤسسي؟`,
    (t: string, i: number) => `(${i}) [مقارنة وتحليل] أي اختيار يحقق التوازن الأمثل عند تحليل أبعاد «${t}» في ${subject.name}؟`,
    (t: string, i: number) => `(${i}) [حالة دراسية] ما الأولوية العلمية عند إعادة تقييم منظومة «${t}» طبقاً لأصول ${subject.name}؟`,
  ];

  const finalMCQTemplates = [
    (t: string, i: number) => `(${i}) [مراجعة فاينل] من أكثر النقاط تكراراً في امتحانات ${subject.name} حول «${t}»:`,
    (t: string, i: number) => `(${i}) [سؤال امتحاني] أي العبارات التالية تصح تماماً كقاعدة ختامية لموضوع «${t}» في ${subject.name}؟`,
    (t: string, i: number) => `(${i}) [تقييم نهائي] عند الإجابة عن سؤال شامل يغطي «${t}»، أي خلاصة تمثل الإجابة النموذجية؟`,
    (t: string, i: number) => `(${i}) [بنك الفاينل] أي عنصر مما يلي يلخص المبدأ المعتمد في موضوع «${t}» بمادة ${subject.name}؟`,
    (t: string, i: number) => `(${i}) [شامل المنهج] أي خيار يعبر بدقة عن التكامل العلمي لموضوع «${t}» مع باقي وحدات المقرر؟`,
  ];

  const mcqPools: { diff: QuizDifficulty; templates: ((t: string, i: number) => string)[] }[] = [
    { diff: 'easy', templates: easyMCQTemplates },
    { diff: 'medium', templates: mediumMCQTemplates },
    { diff: 'hard', templates: hardMCQTemplates },
    { diff: 'final', templates: finalMCQTemplates },
  ];

  for (const { diff, templates } of mcqPools) {
    let counter = 1;
    let safety = 0;
    while (result[diff].length < LEVEL_POOL_TARGETS[diff] && safety < 400) {
      safety += 1;
      const idx = result[diff].length;
      const topic = fallbackConcepts[(idx + safety) % fallbackConcepts.length];
      const tpl = templates[(idx + safety) % templates.length];

      // Vary correct answers between topics, key points, and real sentences
      let correctText = '';
      let explanation = '';
      if (diff === 'easy') {
        correctText = topic;
        explanation = `«${topic}» من المحاور الأساسية المقررة في مادة ${subject.name} (${subject.code}).`;
      } else {
        const sentencePool = sentences.length > 0 ? sentences : keyPoints;
        if (sentencePool.length > 0 && idx % 2 === 0) {
          correctText = sentencePool[(idx + safety) % sentencePool.length];
          explanation = `يؤكد منهج ${subject.name} في محور «${topic}» أن: ${correctText}.`;
        } else if (examples.length > 0 && idx % 5 === 0) {
          correctText = examples[(idx + safety) % examples.length];
          explanation = `تطبيق عملي مباشر على «${topic}» ضمن دراسة ${subject.name}.`;
        } else {
          correctText = `الالتزام بالمنهجية العلمية المنظمة في ${topic} بما يخدم أهداف ${subject.name}`;
          explanation = `في ${subject.name}، يُعد التطبيق المنهجي السليم لمحور «${topic}» الأساس لتحقيق النتائج المطلوبة.`;
        }
      }

      const distSource =
        diff === 'easy'
          ? [...otherTopics, ...GENERIC_DISTRACTORS]
          : [...GENERIC_DISTRACTORS, ...otherTopics];
      const distractors = pickDistractors(
        correctText,
        distSource,
        rng,
        GENERIC_DISTRACTORS
      );
      if (distractors.length < 3) continue;

      const qText = tpl(topic, counter);
      counter += 1;
      pushUnique(
        diff,
        buildMCQ(
          `${subject.id}_${diff}_${result[diff].length + 1}`,
          qText,
          correctText,
          distractors,
          explanation,
          rng
        )
      );
    }
  }

  // 3) True / False pools (`tf_small`: 50, `tf_large`: 50)
  const tfTruePrefixes = [
    (t: string, i: number) => `(${i}) في مادة ${subject.name}، يُعد محور «${t}» من الموضوعات الأساسية المقررة على طلاب ${shortYear}.`,
    (t: string, i: number) => `(${i}) يسهم الإتقان العلمي لموضوع «${t}» في رفع جودة اتخاذ القرار وتطبيق مفاهيم ${subject.name}.`,
    (t: string, i: number) => `(${i}) يُصنف موضوع «${t}» ضمن المهارات والمعارف المرتبطة بأهداف ${subject.name} (${subject.code}).`,
    (t: string, i: number) => `(${i}) يساعد ربط «${t}» بالتطبيقات العملية على ترسيخ الفهم الصحيح لمقرر ${subject.name}.`,
  ];

  const tfFalsePrefixes = [
    (t: string, i: number) => `(${i}) يُعد موضوع «${t}» خارج نطاق مادة ${subject.name} ولا يرتبط بأي هدف من أهداف المقرر.`,
    (t: string, i: number) => `(${i}) عند دراسة «${t}» في ${subject.name}، يجب إهمال البيانات والأدلة والاعتماد على التخمين العشوائي.`,
    (t: string, i: number) => `(${i}) لا توجد أي علاقة بين الفهم النظري لمحور «${t}» والتطبيق المهني في الواقع العملي.`,
    (t: string, i: number) => `(${i}) يوصي منهج ${subject.name} بتجاهل مبادئ «${t}» تماماً عند التقييم واتخاذ القرارات.`,
  ];

  for (const tfDiff of ['tf_small', 'tf_large'] as QuizDifficulty[]) {
    let counter = 1;
    let safety = 0;
    while (result[tfDiff].length < LEVEL_POOL_TARGETS[tfDiff] && safety < 250) {
      safety += 1;
      const idx = result[tfDiff].length;
      const topic = fallbackConcepts[(idx + safety) % fallbackConcepts.length];
      const isTrue = idx % 2 === 0;
      const qText = isTrue
        ? tfTruePrefixes[(idx + safety) % tfTruePrefixes.length](topic, counter)
        : tfFalsePrefixes[(idx + safety) % tfFalsePrefixes.length](topic, counter);
      const explanation = isTrue
        ? `العبارة صحيحة؛ يُعد «${topic}» ركيزة معتمدة في مقرر ${subject.name} (${semLabel}).`
        : `العبارة خاطئة؛ لأن منهج ${subject.name} يؤكد أهمية «${topic}» والاعتماد على الأسس العلمية والبيانات الدقيقة.`;
      counter += 1;
      pushUnique(tfDiff, {
        id: `${subject.id}_${tfDiff}_${result[tfDiff].length + 1}`,
        question: qText,
        options: ['صح', 'خطأ'],
        correctIndex: isTrue ? 0 : 1,
        explanation,
      });
    }
  }

  return result;
}

export function getSubject500BankByLevel(
  subject: CurriculumSubject
): Record<QuizDifficulty, QuizQuestion[]> {
  const cached = BANK_CACHE.get(subject.id);
  if (cached) return cached;
  const built = generateCurriculumBank500(subject);
  BANK_CACHE.set(subject.id, built);
  return built;
}

export function getSubject500Questions(subject: CurriculumSubject): QuizQuestion[] {
  const byLevel = getSubject500BankByLevel(subject);
  return [
    ...byLevel.easy,
    ...byLevel.medium,
    ...byLevel.hard,
    ...byLevel.final,
    ...byLevel.tf_small,
    ...byLevel.tf_large,
  ];
}

export function getSubjectLevelCount(
  subject: CurriculumSubject,
  difficulty: QuizDifficulty
): number {
  return getSubject500BankByLevel(subject)[difficulty].length;
}

const LEVEL_TITLES: Record<QuizDifficulty, string> = {
  easy: 'المستوى السهل',
  medium: 'المستوى المتوسط',
  hard: 'المستوى الصعب',
  final: 'امتحان الفاينل الشامل',
  tf_small: 'صح وغلط صغير (10 أسئلة)',
  tf_large: 'صح وغلط كبير (20 سؤالاً)',
};

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildSubjectLevelExamRecord(
  subject: CurriculumSubject,
  difficulty: QuizDifficulty
): CurriculumExamRecord {
  const pool = getSubject500BankByLevel(subject)[difficulty];
  const quizLen = Math.min(pool.length, LEVEL_QUIZ_LENGTH[difficulty]);
  const selected = shuffleArray(pool).slice(0, quizLen);

  return {
    id: `lvl_${subject.id}_${difficulty}`,
    academicYear: subject.academicYear,
    semester: subject.semester,
    department: subject.department,
    curriculumSubjectId: subject.id,
    subjectName: subject.name,
    title: `${LEVEL_TITLES[difficulty]} — ${subject.name}`.slice(0, 150),
    instructions: `اختبار ${LEVEL_TITLES[difficulty]} من بنك الـ 500 سؤال الخاص بمادة ${subject.name} (${ACADEMIC_YEAR_LABELS[subject.academicYear]} · ${SEMESTER_LABELS[subject.semester]}). الأسئلة التي تخطئ فيها تُضاف تلقائياً إلى بنك الغلطات للمراجعة وإعادة الاختبار.`,
    timeLimitMinutes: LEVEL_TIME_MINUTES[difficulty],
    active: true,
    questionCount: selected.length,
    questions: selected,
  };
}
