import { FIELD_LIMITS } from './firebase';
import {
  ExamConfigRecord,
  QuizDifficulty,
  QuizLevelBank,
  QuizQuestion,
  SubjectCourse,
  SubjectId,
} from '../types';

export const QUIZ_DIFFICULTIES: QuizDifficulty[] = ['easy', 'medium', 'hard', 'final'];

export function getExamConfigId(subjectId: SubjectId, difficulty: QuizDifficulty): string {
  return `${subjectId}_${difficulty}`;
}

export function sanitizeExamQuestions(rawQuestions: QuizQuestion[]): QuizQuestion[] {
  const cleaned: QuizQuestion[] = [];
  for (let i = 0; i < rawQuestions.length && cleaned.length < FIELD_LIMITS.EXAM_QUESTIONS_MAX; i++) {
    const q = rawQuestions[i];
    if (!q || typeof q.question !== 'string') continue;
    const questionText = q.question.trim().slice(0, 600);
    if (!questionText) continue;

    const rawOpts = Array.isArray(q.options) ? q.options : [];
    const opt0 = String(rawOpts[0] ?? '').trim().slice(0, 260) || 'الخيار الأول';
    const opt1 = String(rawOpts[1] ?? '').trim().slice(0, 260) || 'الخيار الثاني';
    const opt2 = String(rawOpts[2] ?? '').trim().slice(0, 260) || 'الخيار الثالث';
    const opt3 = String(rawOpts[3] ?? '').trim().slice(0, 260) || 'الخيار الرابع';

    const rawIdx = Number(q.correctIndex);
    const correctIndex = Number.isFinite(rawIdx) ? Math.max(0, Math.min(3, Math.floor(rawIdx))) : 0;

    const idBase =
      typeof q.id === 'string' && FIELD_LIMITS.ID_PATTERN.test(q.id.trim())
        ? q.id.trim().slice(0, 100)
        : `q_${Date.now()}_${i + 1}`;

    cleaned.push({
      id: idBase,
      question: questionText,
      options: [opt0, opt1, opt2, opt3],
      correctIndex,
      explanation: String(q.explanation ?? '').trim().slice(0, 600),
    });
  }
  return cleaned;
}

export function resolveEffectiveQuiz(
  baseQuiz: QuizLevelBank,
  override?: ExamConfigRecord
): QuizLevelBank {
  if (!override) return baseQuiz;

  const bank = sanitizeExamQuestions(
    Array.isArray(override.questions) && override.questions.length > 0
      ? override.questions
      : baseQuiz.questions
  );
  const effectiveBank = bank.length > 0 ? bank : baseQuiz.questions;

  const desiredCount = Math.max(
    FIELD_LIMITS.EXAM_QUESTIONS_MIN,
    Math.min(
      FIELD_LIMITS.EXAM_QUESTIONS_MAX,
      Math.round(Number(override.questionCount) || effectiveBank.length)
    )
  );

  const selectedQuestions = effectiveBank.slice(0, Math.min(desiredCount, effectiveBank.length));
  const timeLimit = Math.max(
    FIELD_LIMITS.EXAM_TIME_MIN,
    Math.min(
      FIELD_LIMITS.EXAM_TIME_MAX,
      Math.round(Number(override.timeLimitMinutes) || baseQuiz.timeLimitMinutes)
    )
  );

  return {
    difficulty: baseQuiz.difficulty,
    title:
      typeof override.title === 'string' && override.title.trim().length >= 2
        ? override.title.trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX)
        : baseQuiz.title,
    subtitle:
      typeof override.subtitle === 'string'
        ? override.subtitle.trim().slice(0, FIELD_LIMITS.EXAM_SUBTITLE_MAX)
        : baseQuiz.subtitle,
    timeLimitMinutes: timeLimit,
    questions: selectedQuestions,
  };
}

export function resolveCourseWithConfigs(
  course: SubjectCourse,
  examConfigs: Record<string, ExamConfigRecord>
): SubjectCourse {
  return {
    ...course,
    quizzes: {
      easy: resolveEffectiveQuiz(
        course.quizzes.easy,
        examConfigs[getExamConfigId(course.id, 'easy')]
      ),
      medium: resolveEffectiveQuiz(
        course.quizzes.medium,
        examConfigs[getExamConfigId(course.id, 'medium')]
      ),
      hard: resolveEffectiveQuiz(
        course.quizzes.hard,
        examConfigs[getExamConfigId(course.id, 'hard')]
      ),
      final: resolveEffectiveQuiz(
        course.quizzes.final,
        examConfigs[getExamConfigId(course.id, 'final')]
      ),
    },
  };
}

export function getCourseTotalQuestions(
  course: SubjectCourse,
  examConfigs: Record<string, ExamConfigRecord>
): number {
  const resolved = resolveCourseWithConfigs(course, examConfigs);
  return QUIZ_DIFFICULTIES.reduce((sum, diff) => sum + resolved.quizzes[diff].questions.length, 0);
}
