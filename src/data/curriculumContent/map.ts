import { CurriculumSubjectContent } from './types';
import { YEAR1_TERM2_CONTENT } from './year1';
import { YEAR2_CONTENT } from './year2';
import { YEAR3_CONTENT } from './year3';
import { YEAR4_CONTENT } from './year4';

const ALL_CURRICULUM_CONTENT: CurriculumSubjectContent[] = [
  ...YEAR1_TERM2_CONTENT,
  ...YEAR2_CONTENT,
  ...YEAR3_CONTENT,
  ...YEAR4_CONTENT,
];

export const CURRICULUM_CONTENT_MAP: Record<string, CurriculumSubjectContent> =
  Object.fromEntries(ALL_CURRICULUM_CONTENT.map((item) => [item.subjectId, item]));
