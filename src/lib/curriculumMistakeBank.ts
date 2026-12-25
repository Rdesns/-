import { CurriculumSubject } from '../data/curriculum';
import {
  CurriculumExamRecord,
  MistakeQuestionRecord,
  QuizDifficulty,
  QuizQuestion,
} from '../types';

const STORAGE_PREFIX = 'awsim_cur_mistakes_v1_';
const MAX_STORED_MISTAKES = 250;

function getStorageKey(uid: string, subjectKey: string): string {
  return `${STORAGE_PREFIX}${uid}_${subjectKey}`;
}

export function loadCurriculumMistakes(
  uid: string,
  subjectKey: string
): MistakeQuestionRecord[] {
  try {
    const raw = localStorage.getItem(getStorageKey(uid, subjectKey));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is MistakeQuestionRecord =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          typeof m.question === 'string' &&
          Array.isArray(m.options) &&
          m.options.length >= 2
      )
      .slice(0, MAX_STORED_MISTAKES);
  } catch {
    return [];
  }
}

function saveCurriculumMistakes(
  uid: string,
  subjectKey: string,
  list: MistakeQuestionRecord[]
): void {
  try {
    const trimmed = list.slice(0, MAX_STORED_MISTAKES);
    localStorage.setItem(getStorageKey(uid, subjectKey), JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function recordCurriculumMistakes(
  uid: string,
  subjectKey: string,
  difficulty: QuizDifficulty,
  questions: QuizQuestion[],
  answers: Record<number, number>
): MistakeQuestionRecord[] {
  const existing = loadCurriculumMistakes(uid, subjectKey);
  const byId = new Map<string, MistakeQuestionRecord>(
    existing.map((m) => [m.id, m])
  );
  const now = Date.now();

  questions.forEach((q, idx) => {
    const chosen = answers[idx];
    const isCorrect = chosen === q.correctIndex;
    if (isCorrect) return;
    const prev = byId.get(q.id);
    byId.set(q.id, {
      id: q.id,
      difficulty,
      question: q.question,
      options: [...q.options],
      correctIndex: q.correctIndex,
      lastWrongIndex: chosen !== undefined ? chosen : -1,
      explanation: q.explanation || '',
      wrongCount: (prev?.wrongCount || 0) + 1,
      updatedAtMs: now,
    });
  });

  const merged = Array.from(byId.values()).sort(
    (a, b) => b.updatedAtMs - a.updatedAtMs
  );
  saveCurriculumMistakes(uid, subjectKey, merged);
  return merged;
}

/**
 * Updates the subject mistake bank after completing a cumulative mistakes review exam:
 * removes every question answered correctly and increments wrongCount on still-missed items.
 */
export function updateCurriculumMistakesAfterReview(
  uid: string,
  subjectKey: string,
  questions: QuizQuestion[],
  answers: Record<number, number>
): MistakeQuestionRecord[] {
  const existing = loadCurriculumMistakes(uid, subjectKey);
  const byId = new Map<string, MistakeQuestionRecord>(
    existing.map((m) => [m.id, m])
  );
  const now = Date.now();

  questions.forEach((q, idx) => {
    const chosen = answers[idx];
    const isCorrect = chosen === q.correctIndex;
    if (isCorrect) {
      byId.delete(q.id);
    } else {
      const prev = byId.get(q.id);
      if (prev) {
        byId.set(q.id, {
          ...prev,
          lastWrongIndex: chosen !== undefined ? chosen : -1,
          wrongCount: prev.wrongCount + 1,
          updatedAtMs: now,
        });
      }
    }
  });

  const remaining = Array.from(byId.values()).sort(
    (a, b) => b.updatedAtMs - a.updatedAtMs
  );
  saveCurriculumMistakes(uid, subjectKey, remaining);
  return remaining;
}

export function removeCurriculumMistake(
  uid: string,
  subjectKey: string,
  questionId: string
): MistakeQuestionRecord[] {
  const next = loadCurriculumMistakes(uid, subjectKey).filter(
    (m) => m.id !== questionId
  );
  saveCurriculumMistakes(uid, subjectKey, next);
  return next;
}

export function clearCurriculumMistakes(
  uid: string,
  subjectKey: string
): MistakeQuestionRecord[] {
  saveCurriculumMistakes(uid, subjectKey, []);
  return [];
}

export function buildCurriculumMistakesExamRecord(
  subject: CurriculumSubject,
  mistakes: MistakeQuestionRecord[]
): CurriculumExamRecord {
  const capped = mistakes.slice(0, 100);
  const questionCount = capped.length;
  return {
    id: `mistakes_${subject.id}`,
    academicYear: subject.academicYear,
    semester: subject.semester,
    department: subject.department,
    curriculumSubjectId: subject.id,
    subjectName: subject.name,
    title: `امتحان بنك الغلطات — ${subject.name}`,
    instructions: `امتحان مخصص يجمع ${questionCount} ${
      questionCount === 1 ? 'سؤال أخطأت فيه سابقاً' : 'سؤالاً أخطأت فيها سابقاً'
    }؛ أي سؤال تجيبه بشكل صحيح يُزال تلقائياً من بنك الغلطات.`,
    timeLimitMinutes: Math.max(5, Math.min(90, Math.ceil(questionCount * 1.5))),
    active: true,
    questionCount,
    questions: capped.map((m) => ({
      id: m.id,
      question: m.question,
      options: [...m.options],
      correctIndex: m.correctIndex,
      explanation: m.explanation,
    })),
  };
}
