import { QuizDifficulty, SubjectId } from '../types';

export interface QuizDraft {
  subjectId: SubjectId;
  difficulty: QuizDifficulty;
  currentIndex: number;
  answers: Record<string, number>;
  secondsLeft: number;
  elapsedSeconds: number;
  totalQuestions: number;
  updatedAtMs: number;
}

const DRAFT_PREFIX = 'awsim_quiz_draft_';
const MAX_DRAFT_AGE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const ALL_SUBJECT_IDS: SubjectId[] = [
  'law',
  'economics',
  'accounting',
  'management',
  'english1',
];

const ALL_DIFFICULTIES: QuizDifficulty[] = [
  'easy',
  'medium',
  'hard',
  'final',
  'tf_small',
  'tf_large',
];

export function getQuizDraftKey(
  uid: string,
  subjectId: SubjectId,
  difficulty: QuizDifficulty
): string {
  return `${DRAFT_PREFIX}${uid}_${subjectId}_${difficulty}`;
}

export function formatDraftTime(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function saveQuizDraft(uid: string, draft: QuizDraft): void {
  if (!uid) return;
  try {
    const key = getQuizDraftKey(uid, draft.subjectId, draft.difficulty);
    localStorage.setItem(key, JSON.stringify(draft));
  } catch {
    // ignore storage quota/privacy failures
  }
}

export function clearQuizDraft(
  uid: string,
  subjectId: SubjectId,
  difficulty: QuizDifficulty
): void {
  if (!uid) return;
  try {
    localStorage.removeItem(getQuizDraftKey(uid, subjectId, difficulty));
  } catch {
    // ignore storage errors
  }
}

export function loadQuizDraft(
  uid: string,
  subjectId: SubjectId,
  difficulty: QuizDifficulty,
  options?: {
    validQuestionIds?: Set<string>;
    maxDurationSeconds?: number;
  }
): QuizDraft | null {
  if (!uid) return null;
  try {
    const key = getQuizDraftKey(uid, subjectId, difficulty);
    const raw = localStorage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<QuizDraft>;
    if (!parsed || typeof parsed !== 'object') {
      localStorage.removeItem(key);
      return null;
    }

    const updatedAtMs = Number(parsed.updatedAtMs) || 0;
    if (!updatedAtMs || Date.now() - updatedAtMs > MAX_DRAFT_AGE_MS) {
      localStorage.removeItem(key);
      return null;
    }

    const secondsLeft = Math.floor(Number(parsed.secondsLeft) || 0);
    if (secondsLeft <= 0) {
      localStorage.removeItem(key);
      return null;
    }

    const rawAnswers = parsed.answers && typeof parsed.answers === 'object' ? parsed.answers : {};
    const sanitizedAnswers: Record<string, number> = {};
    for (const [qId, optIdx] of Object.entries(rawAnswers)) {
      if (typeof optIdx !== 'number' || !Number.isFinite(optIdx) || optIdx < 0) continue;
      if (options?.validQuestionIds && !options.validQuestionIds.has(qId)) continue;
      sanitizedAnswers[qId] = Math.floor(optIdx);
    }

    const totalQuestions = Math.max(
      1,
      Math.floor(Number(parsed.totalQuestions) || options?.validQuestionIds?.size || 1)
    );
    const maxIndex = Math.max(0, (options?.validQuestionIds?.size ?? totalQuestions) - 1);
    const currentIndex = Math.max(0, Math.min(maxIndex, Math.floor(Number(parsed.currentIndex) || 0)));
    const elapsedSeconds = Math.max(0, Math.floor(Number(parsed.elapsedSeconds) || 0));

    // Only treat as meaningful draft if student actually answered something, moved forward, or spent time
    const hasProgress =
      Object.keys(sanitizedAnswers).length > 0 || currentIndex > 0 || elapsedSeconds >= 3;
    if (!hasProgress) {
      return null;
    }

    const clampedSecondsLeft = options?.maxDurationSeconds
      ? Math.max(1, Math.min(options.maxDurationSeconds, secondsLeft))
      : secondsLeft;

    return {
      subjectId,
      difficulty,
      currentIndex,
      answers: sanitizedAnswers,
      secondsLeft: clampedSecondsLeft,
      elapsedSeconds,
      totalQuestions: options?.validQuestionIds?.size ?? totalQuestions,
      updatedAtMs,
    };
  } catch {
    return null;
  }
}

export function getCourseQuizDrafts(
  uid: string,
  subjectId: SubjectId
): Partial<Record<QuizDifficulty, QuizDraft>> {
  const result: Partial<Record<QuizDifficulty, QuizDraft>> = {};
  if (!uid) return result;
  for (const diff of ALL_DIFFICULTIES) {
    const draft = loadQuizDraft(uid, subjectId, diff);
    if (draft) {
      result[diff] = draft;
    }
  }
  return result;
}

export function getAllUserQuizDrafts(uid: string): QuizDraft[] {
  if (!uid) return [];
  const drafts: QuizDraft[] = [];
  for (const subjectId of ALL_SUBJECT_IDS) {
    for (const diff of ALL_DIFFICULTIES) {
      const draft = loadQuizDraft(uid, subjectId, diff);
      if (draft) {
        drafts.push(draft);
      }
    }
  }
  drafts.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  return drafts;
}
