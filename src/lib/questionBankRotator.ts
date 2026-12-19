import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { COURSE_MAP, COURSES, DIFFICULTY_LABELS } from '../data/subjects';
import { QUESTION_BANK_V2 } from '../data/questionBankV2';
import {
  ExamConfigRecord,
  QuizDifficulty,
  QuizLevelBank,
  QuizQuestion,
  SubjectId,
} from '../types';
import {
  getExamConfigId,
  QUIZ_DIFFICULTIES,
  sanitizeExamQuestions,
} from './examConfig';
import {
  db,
  FIELD_LIMITS,
  logFirestoreError,
  OperationType,
} from './firebase';
import { publishPlatformNotification } from './notifications';

const MCQ_DIFFICULTIES: QuizDifficulty[] = ['easy', 'medium', 'hard', 'final'];
const TF_DIFFICULTIES: QuizDifficulty[] = ['tf_small', 'tf_large'];

// Avoid shuffling options if wording references option order/combined choices.
const POSITIONAL_OPTION_RE =
  /(جميع ما سبق|كل ما سبق|كل مما سبق|لا شيء مما سبق|ليس مما سبق|لا توجد إجابة|أ و ب|أ وب|أ وج|ب وج|all of the above|none of the above|both a and b)/i;

function normalizeQText(text: string): string {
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

function shuffleArray<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function shuffleQuestionOptions(
  question: QuizQuestion,
  rng: () => number
): QuizQuestion {
  if (question.options.length <= 2) {
    return {
      ...question,
      options: [question.options[0] || 'صح', question.options[1] || 'خطأ'],
      correctIndex: question.correctIndex === 1 ? 1 : 0,
    };
  }
  const hasPositional = question.options.some((opt) =>
    POSITIONAL_OPTION_RE.test(opt)
  );
  if (hasPositional) {
    return { ...question, options: [...question.options] };
  }

  const tagged = question.options.map((text, idx) => ({
    text,
    isCorrect: idx === question.correctIndex,
  }));
  const shuffled = shuffleArray(tagged, rng);
  const nextCorrectIndex = Math.max(
    0,
    shuffled.findIndex((t) => t.isCorrect)
  );
  return {
    ...question,
    options: shuffled.map((t) => t.text),
    correctIndex: nextCorrectIndex,
  };
}

function dedupeQuestions(list: QuizQuestion[]): QuizQuestion[] {
  const seen = new Set<string>();
  const out: QuizQuestion[] = [];
  for (const q of list) {
    const key = normalizeQText(q.question);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(q);
  }
  return out;
}

export function getFullLevelPool(
  subjectId: SubjectId,
  difficulty: QuizDifficulty
): QuizQuestion[] {
  const course = COURSE_MAP[subjectId];
  const v2 = QUESTION_BANK_V2[subjectId]?.[difficulty] || [];
  const v1 = course.quizzes[difficulty]?.questions || [];
  return dedupeQuestions([...v2, ...v1]);
}

export function getFullSubjectPool(
  subjectId: SubjectId,
  kind: 'mcq' | 'tf' | 'all' = 'all'
): QuizQuestion[] {
  const course = COURSE_MAP[subjectId];
  const v2Map = QUESTION_BANK_V2[subjectId];
  const diffs =
    kind === 'mcq'
      ? MCQ_DIFFICULTIES
      : kind === 'tf'
      ? TF_DIFFICULTIES
      : QUIZ_DIFFICULTIES;

  const combined: QuizQuestion[] = [];
  for (const d of diffs) {
    combined.push(...(v2Map?.[d] || []));
  }
  for (const d of diffs) {
    combined.push(...(course.quizzes[d]?.questions || []));
  }
  return dedupeQuestions(combined);
}

export function getSubjectTotalPoolCount(subjectId: SubjectId): number {
  return getFullSubjectPool(subjectId, 'all').length;
}

export function getTotalPlatformBankCount(): number {
  return COURSES.reduce(
    (sum, c) => sum + getSubjectTotalPoolCount(c.id),
    0
  );
}

/**
 * Builds the default rotated Edition-V2 question set for a subject & level so
 * students immediately get new questions with balanced answer positions even
 * before the admin runs a manual Firestore refresh.
 */
export function buildDefaultUpdatedQuizBank(
  subjectId: SubjectId,
  baseQuiz: QuizLevelBank
): QuizLevelBank {
  const targetCount = baseQuiz.questions.length;
  const difficulty = baseQuiz.difficulty;
  const rng = createRng(hashSeed(`awsim_v2_${subjectId}_${difficulty}`));

  const v2Level = QUESTION_BANK_V2[subjectId]?.[difficulty] || [];
  const v1Level = baseQuiz.questions || [];

  // Put ALL brand-new V2 questions first, then fill the rest from V1 shuffled
  const merged = dedupeQuestions([
    ...shuffleArray(v2Level, rng),
    ...shuffleArray(v1Level, rng),
  ]);

  const picked = merged
    .slice(0, targetCount)
    .map((q) => shuffleQuestionOptions(q, rng));

  return {
    ...baseQuiz,
    questions: picked,
  };
}

/**
 * Generates a fresh set of questions for a level, prioritizing unseen questions
 * not present in `excludedTexts` so refreshing replaces old questions with new ones.
 */
export function generateFreshExamQuestions(
  subjectId: SubjectId,
  difficulty: QuizDifficulty,
  targetCount: number,
  excludedTexts: Set<string>,
  seedInput?: number
): QuizQuestion[] {
  const isTF = difficulty === 'tf_small' || difficulty === 'tf_large';
  const safeTarget = Math.max(
    FIELD_LIMITS.EXAM_QUESTIONS_MIN,
    Math.min(FIELD_LIMITS.EXAM_QUESTIONS_MAX, Math.round(targetCount))
  );
  const rng = createRng(
    seedInput ?? (Date.now() ^ hashSeed(`${subjectId}_${difficulty}_${Math.random()}`))
  );

  const sameLevelPool = getFullLevelPool(subjectId, difficulty);
  const subjectPool = getFullSubjectPool(subjectId, isTF ? 'tf' : 'mcq');

  const sameLevelKeys = new Set(sameLevelPool.map((q) => normalizeQText(q.question)));
  const otherLevelsPool = subjectPool.filter(
    (q) => !sameLevelKeys.has(normalizeQText(q.question))
  );

  // Bucket 1: Unseen questions from matching level
  const freshSame = shuffleArray(
    sameLevelPool.filter((q) => !excludedTexts.has(normalizeQText(q.question))),
    rng
  );
  // Bucket 2: Unseen questions from other levels of the same subject
  const freshOther = shuffleArray(
    otherLevelsPool.filter((q) => !excludedTexts.has(normalizeQText(q.question))),
    rng
  );
  // Bucket 3: Fallback (already-seen) questions shuffled if targetCount > unseen pool
  const recycledSame = shuffleArray(
    sameLevelPool.filter((q) => excludedTexts.has(normalizeQText(q.question))),
    rng
  );
  const recycledOther = shuffleArray(
    otherLevelsPool.filter((q) => excludedTexts.has(normalizeQText(q.question))),
    rng
  );

  const ordered = dedupeQuestions([
    ...freshSame,
    ...freshOther,
    ...recycledSame,
    ...recycledOther,
  ]);

  const picked = ordered.slice(0, safeTarget).map((q) => {
    const shuffled = shuffleQuestionOptions(q, rng);
    return {
      ...shuffled,
      // Keep original ID if it matches schema so mistakeBanks can recognize repeats cleanly
      id: FIELD_LIMITS.ID_PATTERN.test(q.id) ? q.id : `q_${subjectId}_${Date.now()}`,
    };
  });

  return sanitizeExamQuestions(picked, difficulty);
}

export async function replaceSingleLevelQuestionsInFirestore(
  subjectId: SubjectId,
  difficulty: QuizDifficulty,
  firebaseUid: string,
  examConfigs: Record<string, ExamConfigRecord>,
  currentQuestionsOverride?: QuizQuestion[]
): Promise<{ savedQuestions: QuizQuestion[]; count: number; newlyAddedCount: number }> {
  const course = COURSE_MAP[subjectId];
  const examId = getExamConfigId(subjectId, difficulty);
  const existing = examConfigs[examId];
  const baseQuiz = buildDefaultUpdatedQuizBank(subjectId, course.quizzes[difficulty]);

  const currentList =
    currentQuestionsOverride && currentQuestionsOverride.length > 0
      ? currentQuestionsOverride
      : existing?.questions?.length
      ? existing.questions
      : baseQuiz.questions;

  const targetCount = Math.max(
    FIELD_LIMITS.EXAM_QUESTIONS_MIN,
    Math.min(
      FIELD_LIMITS.EXAM_QUESTIONS_MAX,
      Math.round(Number(existing?.questionCount) || currentList.length || baseQuiz.questions.length)
    )
  );

  const oldSet = new Set(currentList.map((q) => normalizeQText(q.question)));
  const freshQuestions = generateFreshExamQuestions(
    subjectId,
    difficulty,
    targetCount,
    oldSet
  );

  const newlyAddedCount = freshQuestions.filter(
    (q) => !oldSet.has(normalizeQText(q.question))
  ).length;

  const title = (existing?.title || baseQuiz.title).trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);
  const subtitle = (existing?.subtitle || baseQuiz.subtitle).trim().slice(0, FIELD_LIMITS.EXAM_SUBTITLE_MAX);
  const timeLimitMinutes = Math.max(
    FIELD_LIMITS.EXAM_TIME_MIN,
    Math.min(
      FIELD_LIMITS.EXAM_TIME_MAX,
      Math.round(Number(existing?.timeLimitMinutes) || baseQuiz.timeLimitMinutes)
    )
  );

  const path = `examConfigs/${examId}`;
  try {
    await setDoc(doc(db, 'examConfigs', examId), {
      id: examId,
      subjectId,
      difficulty,
      title,
      subtitle,
      timeLimitMinutes,
      questionCount: freshQuestions.length,
      questions: freshQuestions,
      updatedByUid: firebaseUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    logFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }

  await publishPlatformNotification({
    type: 'exam',
    title: `أسئلة جديدة: ${course.name} — ${DIFFICULTY_LABELS[difficulty]}`,
    body: `تم تحديث الأسئلة واستبدالها بأسئلة جديدة مختلفة (${freshQuestions.length} سؤالاً · ${timeLimitMinutes} دقيقة).`,
    subjectId,
    department: 'all',
    targetPage: 'course',
    createdByUid: firebaseUid,
  });

  return {
    savedQuestions: freshQuestions,
    count: freshQuestions.length,
    newlyAddedCount,
  };
}

export interface SubjectRefreshResult {
  subjectId: SubjectId;
  levelsUpdated: number;
  totalQuestionsWritten: number;
  distinctNewQuestions: number;
}

/**
 * Replaces ALL 6 levels of a single subject in Firestore with fresh, distinct
 * questions drawn from the subject's full 200-question pool (zero overlap across
 * the 4 MCQ levels when totals fit, and zero overlap across T/F levels).
 */
export async function replaceSubjectQuestionsInFirestore(
  subjectId: SubjectId,
  firebaseUid: string,
  examConfigs: Record<string, ExamConfigRecord>,
  options?: { sendNotification?: boolean }
): Promise<SubjectRefreshResult> {
  const course = COURSE_MAP[subjectId];
  const sendNotification = options?.sendNotification ?? true;

  // Track old displayed questions across all levels of this subject to maximize novelty
  const previouslyDisplayedMcq = new Set<string>();
  const previouslyDisplayedTf = new Set<string>();
  for (const diff of QUIZ_DIFFICULTIES) {
    const existing = examConfigs[getExamConfigId(subjectId, diff)];
    const source = existing?.questions?.length
      ? existing.questions
      : buildDefaultUpdatedQuizBank(subjectId, course.quizzes[diff]).questions;
    const bucket = TF_DIFFICULTIES.includes(diff)
      ? previouslyDisplayedTf
      : previouslyDisplayedMcq;
    for (const q of source) {
      bucket.add(normalizeQText(q.question));
    }
  }

  // Also prevent duplicates between levels within this single refresh run
  const usedThisRunMcq = new Set<string>();
  const usedThisRunTf = new Set<string>();

  let totalQuestionsWritten = 0;
  let distinctNewQuestions = 0;

  for (const diff of QUIZ_DIFFICULTIES) {
    const isTF = TF_DIFFICULTIES.includes(diff);
    const examId = getExamConfigId(subjectId, diff);
    const existing = examConfigs[examId];
    const baseQuiz = course.quizzes[diff];
    const targetCount = Math.max(
      FIELD_LIMITS.EXAM_QUESTIONS_MIN,
      Math.min(
        FIELD_LIMITS.EXAM_QUESTIONS_MAX,
        Math.round(Number(existing?.questionCount) || baseQuiz.questions.length)
      )
    );

    const prevSet = isTF ? previouslyDisplayedTf : previouslyDisplayedMcq;
    const runSet = isTF ? usedThisRunTf : usedThisRunMcq;

    // Exclude both previously shown AND already assigned to earlier levels in this refresh
    const combinedExcluded = new Set<string>([...prevSet, ...runSet]);
    let fresh = generateFreshExamQuestions(
      subjectId,
      diff,
      targetCount,
      combinedExcluded
    );

    // Ensure no accidental duplicates inside this refresh run if target fits pool
    const fullPoolSize = getFullSubjectPool(subjectId, isTF ? 'tf' : 'mcq').length;
    if (runSet.size + targetCount <= fullPoolSize) {
      const noDupes = fresh.filter((q) => !runSet.has(normalizeQText(q.question)));
      if (noDupes.length < targetCount) {
        const refill = generateFreshExamQuestions(
          subjectId,
          diff,
          targetCount,
          runSet
        );
        fresh = refill.slice(0, targetCount);
      }
    }

    for (const q of fresh) {
      const key = normalizeQText(q.question);
      if (!prevSet.has(key)) distinctNewQuestions += 1;
      runSet.add(key);
    }

    const title = (existing?.title || baseQuiz.title).trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);
    const subtitle = (existing?.subtitle || baseQuiz.subtitle).trim().slice(0, FIELD_LIMITS.EXAM_SUBTITLE_MAX);
    const timeLimitMinutes = Math.max(
      FIELD_LIMITS.EXAM_TIME_MIN,
      Math.min(
        FIELD_LIMITS.EXAM_TIME_MAX,
        Math.round(Number(existing?.timeLimitMinutes) || baseQuiz.timeLimitMinutes)
      )
    );

    const path = `examConfigs/${examId}`;
    try {
      await setDoc(doc(db, 'examConfigs', examId), {
        id: examId,
        subjectId,
        difficulty: diff,
        title,
        subtitle,
        timeLimitMinutes,
        questionCount: fresh.length,
        questions: fresh,
        updatedByUid: firebaseUid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, path);
      throw err;
    }

    totalQuestionsWritten += fresh.length;
  }

  if (sendNotification) {
    await publishPlatformNotification({
      type: 'exam',
      title: `تحديث كامل لأسئلة مادة ${course.name}`,
      body: `تم استبدال الأسئلة القديمة بأسئلة جديدة مختلفة في جميع المستويات (${totalQuestionsWritten} سؤالاً). جرّب الاختبارات الآن!`,
      subjectId,
      department: 'all',
      targetPage: 'course',
      createdByUid: firebaseUid,
    });
  }

  return {
    subjectId,
    levelsUpdated: QUIZ_DIFFICULTIES.length,
    totalQuestionsWritten,
    distinctNewQuestions,
  };
}

export async function replaceAllSubjectsQuestionsInFirestore(
  firebaseUid: string,
  examConfigs: Record<string, ExamConfigRecord>,
  onProgress?: (completed: number, total: number, currentName: string) => void
): Promise<{ totalSubjects: number; totalQuestionsWritten: number }> {
  let totalQuestionsWritten = 0;
  for (let i = 0; i < COURSES.length; i++) {
    const course = COURSES[i];
    onProgress?.(i, COURSES.length, course.name);
    const res = await replaceSubjectQuestionsInFirestore(
      course.id,
      firebaseUid,
      examConfigs,
      { sendNotification: false }
    );
    totalQuestionsWritten += res.totalQuestionsWritten;
    onProgress?.(i + 1, COURSES.length, course.name);
  }

  await publishPlatformNotification({
    type: 'exam',
    title: 'تحديث شامل لأسئلة جميع المواد!',
    body: `تم استبدال الأسئلة القديمة بأسئلة جديدة مختلفة عبر الـ 5 مواد الدراسية من بنك الـ ${getTotalPlatformBankCount()} سؤال. ابدأ الحل الآن!`,
    subjectId: 'all',
    department: 'all',
    targetPage: 'home',
    createdByUid: firebaseUid,
  });

  return {
    totalSubjects: COURSES.length,
    totalQuestionsWritten,
  };
}
