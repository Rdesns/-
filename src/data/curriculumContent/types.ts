import { QuizQuestion } from '../../types';

export interface CurriculumLesson {
  id: string;
  title: string;
  duration: string;
  keyPoints: string[];
  detailedExplanation: string;
  practicalExample: string;
}

export interface CurriculumSubjectContent {
  subjectId: string;
  lessons: CurriculumLesson[];
  questionBank: QuizQuestion[];
}

export function makeQ(
  id: string,
  question: string,
  options: string[],
  correctIndex: number,
  explanation: string
): QuizQuestion {
  return { id, question, options, correctIndex, explanation };
}

export function makeTF(
  id: string,
  question: string,
  isTrue: boolean,
  explanation: string
): QuizQuestion {
  return {
    id,
    question,
    options: ['صح', 'خطأ'],
    correctIndex: isTrue ? 0 : 1,
    explanation,
  };
}
