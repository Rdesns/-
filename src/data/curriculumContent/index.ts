import {
  ACADEMIC_YEAR_LABELS,
  ACADEMIC_YEAR_SHORT_LABELS,
  CurriculumSubject,
  SEMESTER_LABELS,
} from '../curriculum';
import { getSubject500Questions } from '../../lib/curriculumQuestionBank500';
import {
  AcademicYearId,
  CurriculumExamRecord,
  DepartmentId,
  QuizQuestion,
  SemesterId,
} from '../../types';
import { CURRICULUM_CONTENT_MAP } from './map';
import { CurriculumSubjectContent } from './types';

export type { CurriculumLesson, CurriculumSubjectContent } from './types';
export { CURRICULUM_CONTENT_MAP } from './map';

export function getCurriculumSubjectContent(
  subjectId: string
): CurriculumSubjectContent | undefined {
  return CURRICULUM_CONTENT_MAP[subjectId];
}

export function getCurriculumExtraBankCount(): number {
  return Object.keys(CURRICULUM_CONTENT_MAP).length * 500;
}

export function getSubjectBankExamId(subjectId: string): string {
  return `bank_${subjectId}`;
}

export function getTermBankExamId(
  academicYear: AcademicYearId,
  semester: SemesterId,
  department: DepartmentId
): string {
  return `term_bank_${academicYear}_${semester}_${department}`;
}

export function getSubjectQuestionBankQuestions(
  subject: CurriculumSubject
): QuizQuestion[] {
  return getSubject500Questions(subject);
}

export function getTermQuestionBankTotalCount(subjects: CurriculumSubject[]): number {
  return subjects.reduce(
    (sum, sub) => sum + getSubjectQuestionBankQuestions(sub).length,
    0
  );
}

function shuffleWithRandom<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildBuiltInBankExamRecord(
  subject: CurriculumSubject,
  _content?: CurriculumSubjectContent,
  maxQuestions = 50
): CurriculumExamRecord {
  const fullPool = getSubject500Questions(subject);
  const cap = Math.max(5, Math.min(100, Math.floor(maxQuestions)));
  const selected = shuffleWithRandom(fullPool).slice(0, cap);
  return {
    id: getSubjectBankExamId(subject.id),
    academicYear: subject.academicYear,
    semester: subject.semester,
    department: subject.department,
    curriculumSubjectId: subject.id,
    subjectName: subject.name,
    title: `اختبار بنك الأسئلة الشامل — ${subject.name}`.slice(0, 150),
    instructions:
      `اختبار تدريبي تفاعلي من بنك الـ 500 سؤال الخاص بمادة ${subject.name} (اختيار من متعدد وصح/خطأ) مع تصحيح فوري وشرح كل إجابة وحفظ الدرجة والغلطات تلقائياً.`,
    timeLimitMinutes: Math.max(15, Math.min(90, Math.ceil(selected.length * 1.2))),
    active: true,
    questionCount: selected.length,
    questions: selected,
  };
}

/**
 * Compiles a balanced term-wide question bank exam spanning every subject in the
 * selected academic year, semester, and department (capped at 100 questions to match
 * Firestore validation rules).
 */
export function buildTermQuestionBankExamRecord(
  academicYear: AcademicYearId,
  semester: SemesterId,
  department: DepartmentId,
  subjects: CurriculumSubject[],
  maxQuestions = 50
): CurriculumExamRecord | null {
  const cap = Math.max(5, Math.min(100, Math.floor(maxQuestions)));
  const subjectPools = subjects
    .map((sub) => ({
      subject: sub,
      pool: shuffleWithRandom(getSubjectQuestionBankQuestions(sub)),
    }))
    .filter((entry) => entry.pool.length > 0);

  if (subjectPools.length === 0) return null;

  const picked: QuizQuestion[] = [];
  const cursor: number[] = subjectPools.map(() => 0);

  // Round-robin pick so every subject in the term is fairly represented
  let madeProgress = true;
  while (picked.length < cap && madeProgress) {
    madeProgress = false;
    for (let i = 0; i < subjectPools.length && picked.length < cap; i += 1) {
      const idx = cursor[i];
      const pool = subjectPools[i].pool;
      if (idx < pool.length) {
        const q = pool[idx];
        const prefix = `[${subjectPools[i].subject.name}] `;
        picked.push({
          ...q,
          question: q.question.startsWith('[') ? q.question : `${prefix}${q.question}`,
        });
        cursor[i] = idx + 1;
        madeProgress = true;
      }
    }
  }

  const finalQuestions = shuffleWithRandom(picked);
  const questionCount = finalQuestions.length;
  const yearLabel = ACADEMIC_YEAR_LABELS[academicYear];
  const shortYearLabel = ACADEMIC_YEAR_SHORT_LABELS[academicYear];
  const semLabel = SEMESTER_LABELS[semester];

  return {
    id: getTermBankExamId(academicYear, semester, department),
    academicYear,
    semester,
    department,
    curriculumSubjectId: `term_bank_${academicYear}_${semester}`,
    subjectName: `بنك أسئلة ${shortYearLabel} · ${semLabel}`.slice(0, 120),
    title: `اختبار بنك الأسئلة الشامل — ${yearLabel} (${semLabel})`.slice(0, 150),
    instructions: `اختبار تفاعلي شامل يجمع أسئلة متوازنة من جميع مواد ${yearLabel} (${semLabel}) — بنك 500 سؤال لكل مادة — مع تصحيح فوري وشرح كل إجابة وحفظ الدرجة تلقائياً.`,
    timeLimitMinutes: Math.max(15, Math.min(90, Math.ceil(questionCount * 1.2))),
    active: true,
    questionCount,
    questions: finalQuestions,
  };
}
