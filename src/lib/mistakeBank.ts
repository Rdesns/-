import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  MistakeBankRecord,
  MistakeQuestionRecord,
  QuizDifficulty,
  QuizLevelBank,
  QuizQuestion,
  SubjectId,
} from '../types';
import { db, logFirestoreError, OperationType } from './firebase';

export const MAX_MISTAKES_PER_SUBJECT = 100;

export function getMistakeBankId(uid: string, subjectId: SubjectId): string {
  return `${uid}_${subjectId}`;
}

export function sanitizeMistakeItem(
  item: Partial<MistakeQuestionRecord> & {
    id: string;
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
    difficulty: QuizDifficulty;
  }
): MistakeQuestionRecord | null {
  const id = String(item.id || '').trim().slice(0, 128);
  const question = String(item.question || '').trim().slice(0, 500);
  if (!id || question.length < 2) return null;

  const rawOptions = Array.isArray(item.options) ? item.options : [];
  const options = rawOptions
    .slice(0, 6)
    .map((opt) => String(opt ?? '').trim().slice(0, 250))
    .filter((opt) => opt.length > 0);
  if (options.length < 2) return null;

  const correctIndex = Math.max(
    0,
    Math.min(options.length - 1, Math.round(Number(item.correctIndex) || 0))
  );

  const rawWrongIdx =
    typeof item.lastWrongIndex === 'number' && Number.isFinite(item.lastWrongIndex)
      ? Math.round(item.lastWrongIndex)
      : -1;
  const lastWrongIndex =
    rawWrongIdx >= 0 && rawWrongIdx < options.length ? rawWrongIdx : -1;

  const explanation =
    String(item.explanation || '').trim().slice(0, 600) ||
    'راجع الإجابة الصحيحة وأعد مراجعة المحاضرة المرتبطة بهذا السؤال.';

  const validDiffs: QuizDifficulty[] = [
    'easy',
    'medium',
    'hard',
    'final',
    'tf_small',
    'tf_large',
  ];
  const difficulty: QuizDifficulty = validDiffs.includes(item.difficulty)
    ? item.difficulty
    : 'medium';

  const wrongCount = Math.max(
    1,
    Math.min(999, Math.round(Number(item.wrongCount) || 1))
  );
  const updatedAtMs = Math.max(
    0,
    Math.round(Number(item.updatedAtMs) || Date.now())
  );

  return {
    id,
    question,
    options,
    correctIndex,
    explanation,
    difficulty,
    lastWrongIndex,
    wrongCount,
    updatedAtMs,
  };
}

/**
 * Normalizes mistakes read from a Firestore document snapshot.
 */
export function parseMistakeBankDoc(data: unknown): MistakeQuestionRecord[] {
  if (!data || typeof data !== 'object') return [];
  const rawList = (data as MistakeBankRecord).mistakes;
  if (!Array.isArray(rawList)) return [];

  const cleaned: MistakeQuestionRecord[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const item = sanitizeMistakeItem(raw as MistakeQuestionRecord);
    if (item) cleaned.push(item);
  }
  return cleaned.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

/**
 * Merges newly wrong/unanswered questions from a regular exam into the student's
 * per-subject mistake bank document in Firestore (1 read + 1 write per submission).
 */
export async function recordQuizMistakes(
  uid: string,
  subjectId: SubjectId,
  difficulty: QuizDifficulty,
  questions: QuizQuestion[],
  answers: Record<string, number>
): Promise<number> {
  const wrongEntries = questions.filter((q) => answers[q.id] !== q.correctIndex);
  if (wrongEntries.length === 0) return 0;

  const bankId = getMistakeBankId(uid, subjectId);
  const bankRef = doc(db, 'mistakeBanks', bankId);
  const path = `mistakeBanks/${bankId}`;

  try {
    const snap = await getDoc(bankRef);
    const exists = snap.exists();
    const existingList = exists ? parseMistakeBankDoc(snap.data()) : [];
    const byId = new Map<string, MistakeQuestionRecord>();
    for (const item of existingList) {
      byId.set(item.id, item);
    }

    const nowMs = Date.now();
    for (const q of wrongEntries) {
      const prev = byId.get(q.id);
      const chosen = answers[q.id];
      const sanitized = sanitizeMistakeItem({
        id: q.id,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        difficulty,
        lastWrongIndex: typeof chosen === 'number' ? chosen : -1,
        wrongCount: prev ? prev.wrongCount + 1 : 1,
        updatedAtMs: nowMs,
      });
      if (sanitized) {
        byId.set(sanitized.id, sanitized);
      }
    }

    const merged = Array.from(byId.values())
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, MAX_MISTAKES_PER_SUBJECT);

    if (exists) {
      await updateDoc(bankRef, {
        mistakes: merged,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(bankRef, {
        id: bankId,
        studentUid: uid,
        subjectId,
        mistakes: merged,
        updatedAt: serverTimestamp(),
      });
    }

    return wrongEntries.length;
  } catch (err) {
    logFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export interface ReviewExamUpdateResult {
  masteredCount: number;
  remainingWrongCount: number;
  totalBankRemaining: number;
}

/**
 * Updates the mistake bank after completing a cumulative mistakes exam:
 * questions answered correctly are removed (mastered), while still-wrong ones
 * stay in the bank with an updated repeat count and last wrong choice.
 */
export async function updateMistakesAfterReviewExam(
  uid: string,
  subjectId: SubjectId,
  questions: QuizQuestion[],
  answers: Record<string, number>,
  sourceDifficultyById?: Record<string, QuizDifficulty>
): Promise<ReviewExamUpdateResult> {
  const masteredIds = new Set<string>();
  const stillWrong: QuizQuestion[] = [];

  for (const q of questions) {
    if (answers[q.id] === q.correctIndex) {
      masteredIds.add(q.id);
    } else {
      stillWrong.push(q);
    }
  }

  const bankId = getMistakeBankId(uid, subjectId);
  const bankRef = doc(db, 'mistakeBanks', bankId);
  const path = `mistakeBanks/${bankId}`;

  try {
    const snap = await getDoc(bankRef);
    if (!snap.exists()) {
      return {
        masteredCount: masteredIds.size,
        remainingWrongCount: stillWrong.length,
        totalBankRemaining: 0,
      };
    }

    const existingList = parseMistakeBankDoc(snap.data());
    const byId = new Map<string, MistakeQuestionRecord>();
    for (const item of existingList) {
      if (!masteredIds.has(item.id)) {
        byId.set(item.id, item);
      }
    }

    const nowMs = Date.now();
    for (const q of stillWrong) {
      const prev = byId.get(q.id);
      const chosen = answers[q.id];
      const sanitized = sanitizeMistakeItem({
        id: q.id,
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
        difficulty: prev?.difficulty || sourceDifficultyById?.[q.id] || 'medium',
        lastWrongIndex: typeof chosen === 'number' ? chosen : -1,
        wrongCount: prev ? prev.wrongCount + 1 : 1,
        updatedAtMs: nowMs,
      });
      if (sanitized) {
        byId.set(sanitized.id, sanitized);
      }
    }

    const remaining = Array.from(byId.values())
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, MAX_MISTAKES_PER_SUBJECT);

    if (remaining.length === 0) {
      await deleteDoc(bankRef);
    } else {
      await updateDoc(bankRef, {
        mistakes: remaining,
        updatedAt: serverTimestamp(),
      });
    }

    return {
      masteredCount: masteredIds.size,
      remainingWrongCount: stillWrong.length,
      totalBankRemaining: remaining.length,
    };
  } catch (err) {
    logFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export async function removeSingleMistake(
  uid: string,
  subjectId: SubjectId,
  questionId: string,
  currentMistakes: MistakeQuestionRecord[]
): Promise<void> {
  const bankId = getMistakeBankId(uid, subjectId);
  const bankRef = doc(db, 'mistakeBanks', bankId);
  const path = `mistakeBanks/${bankId}`;

  const next = currentMistakes.filter((m) => m.id !== questionId);

  try {
    if (next.length === 0) {
      await deleteDoc(bankRef);
    } else {
      await updateDoc(bankRef, {
        mistakes: next,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    logFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export async function clearSubjectMistakes(
  uid: string,
  subjectId: SubjectId
): Promise<void> {
  const bankId = getMistakeBankId(uid, subjectId);
  const bankRef = doc(db, 'mistakeBanks', bankId);
  const path = `mistakeBanks/${bankId}`;

  try {
    await deleteDoc(bankRef);
  } catch (err) {
    logFirestoreError(err, OperationType.DELETE, path);
    throw err;
  }
}

export function buildMistakesQuizBank(
  subjectName: string,
  mistakes: MistakeQuestionRecord[]
): QuizLevelBank {
  const timeLimitMinutes = Math.min(120, Math.max(5, Math.ceil(mistakes.length * 1.5)));
  return {
    difficulty: 'final',
    title: `امتحان الغلطات التجميعي — ${subjectName}`,
    subtitle: `امتحان مخصص يجمع ${mistakes.length} ${
      mistakes.length === 1 ? 'سؤال أخطأت فيه سابقاً' : 'سؤالاً أخطأت فيها سابقاً'
    }؛ أي سؤال تجيبه بشكل صحيح يُزال تلقائياً من بنك الغلطات.`,
    timeLimitMinutes,
    questions: mistakes.map((m) => ({
      id: m.id,
      question: m.question,
      options: m.options,
      correctIndex: m.correctIndex,
      explanation: m.explanation,
    })),
  };
}
