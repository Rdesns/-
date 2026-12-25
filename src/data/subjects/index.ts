import { SubjectCourse, SubjectId } from '../../types';
import { accountingCourse } from './accounting';
import { economicsCourse } from './economics';
import { english1Course } from './english1';
import { lawCourse } from './law';
import { managementCourse } from './management';

export const COURSES: SubjectCourse[] = [
  lawCourse,
  economicsCourse,
  accountingCourse,
  managementCourse,
  english1Course,
];

export const COURSE_MAP: Record<SubjectId, SubjectCourse> = {
  law: lawCourse,
  economics: economicsCourse,
  accounting: accountingCourse,
  management: managementCourse,
  english1: english1Course,
};

export const DEPARTMENT_LABELS = {
  mis: 'شعبة نظم معلومات الأعمال',
  admin: 'شعبة علوم إداريه',
  all: 'الشعبتين معاً (نظم أعمال + علوم إداريه)',
} as const;

export const DIFFICULTY_LABELS = {
  easy: 'المستوى السهل',
  medium: 'المستوى المتوسط',
  hard: 'المستوى الصعب',
  final: 'امتحان الفاينل الشامل',
  tf_small: 'كويز صح وغلط صغير (10 أسئلة)',
  tf_large: 'كويز صح وغلط كبير (20 سؤالاً)',
} as const;
