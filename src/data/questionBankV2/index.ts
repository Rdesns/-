import { QuizDifficulty, QuizQuestion, SubjectId } from '../../types';
import { ACCOUNTING_BANK_V2 } from './accounting';
import { ECONOMICS_BANK_V2 } from './economics';
import { ENGLISH1_BANK_V2 } from './english1';
import { LAW_BANK_V2 } from './law';
import { MANAGEMENT_BANK_V2 } from './management';

export const QUESTION_BANK_V2: Record<
  SubjectId,
  Record<QuizDifficulty, QuizQuestion[]>
> = {
  law: LAW_BANK_V2,
  economics: ECONOMICS_BANK_V2,
  accounting: ACCOUNTING_BANK_V2,
  management: MANAGEMENT_BANK_V2,
  english1: ENGLISH1_BANK_V2,
};
