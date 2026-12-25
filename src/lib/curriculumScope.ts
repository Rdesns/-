import {
  CurriculumSubject,
  getCurriculumSubjects,
} from '../data/curriculum';
import { COURSE_MAP } from '../data/subjects';
import {
  AcademicYearId,
  DepartmentId,
  PlatformNotificationRecord,
  SemesterId,
  SubjectId,
  VideoDepartmentFilter,
} from '../types';

export interface ScopedAcademicRecord {
  subjectId: SubjectId;
  department: VideoDepartmentFilter;
  academicYear?: AcademicYearId;
  semester?: SemesterId;
  curriculumSubjectId?: string;
  subjectName?: string;
}

/**
 * Legacy records created before multi-year video/material support belong to
 * الفرقة الأولى — الترم الأول.
 */
export function getRecordAcademicYear(record: { academicYear?: AcademicYearId }): AcademicYearId {
  return record.academicYear || 'first';
}

export function getRecordSemester(record: { semester?: SemesterId }): SemesterId {
  return record.semester || 'term1';
}

export function getRecordSubjectDisplayName(record: {
  subjectName?: string;
  subjectId: SubjectId;
}): string {
  const custom = record.subjectName?.trim();
  if (custom) return custom;
  return COURSE_MAP[record.subjectId]?.name || record.subjectId;
}

export function matchesStudentScope(
  record: ScopedAcademicRecord,
  academicYear: AcademicYearId,
  semester: SemesterId,
  department: DepartmentId
): boolean {
  if (getRecordAcademicYear(record) !== academicYear) return false;
  if (getRecordSemester(record) !== semester) return false;
  return record.department === 'all' || record.department === department;
}

export function matchesCurriculumSubject(
  record: ScopedAcademicRecord,
  subject: CurriculumSubject
): boolean {
  const recYear = getRecordAcademicYear(record);
  const recSem = getRecordSemester(record);
  if (recYear !== subject.academicYear || recSem !== subject.semester) {
    return false;
  }

  if (record.curriculumSubjectId && record.curriculumSubjectId === subject.id) {
    return true;
  }

  if (record.subjectName) {
    const recName = record.subjectName.trim().toLowerCase();
    const subjName = subject.name.trim().toLowerCase();
    if (recName && (recName === subjName || recName.includes(subjName) || subjName.includes(recName))) {
      return true;
    }
  }

  // Backward compatibility for legacy Y1T1 docs without curriculumSubjectId
  if (
    !record.curriculumSubjectId &&
    subject.interactiveSubjectId &&
    record.subjectId === subject.interactiveSubjectId &&
    recYear === 'first' &&
    recSem === 'term1'
  ) {
    return true;
  }

  return false;
}

export function matchesNotificationScope(
  notif: PlatformNotificationRecord,
  academicYear: AcademicYearId,
  semester: SemesterId,
  department: DepartmentId
): boolean {
  if (notif.department !== 'all' && notif.department !== department) {
    return false;
  }
  if (notif.academicYear && notif.academicYear !== academicYear) {
    return false;
  }
  if (notif.semester && notif.semester !== semester) {
    return false;
  }
  return true;
}

/**
 * Returns unique curriculum subjects for a given year, semester, and department filter.
 * When department is 'all', combines shared + BIS + Admin subjects without duplicates.
 */
export function getSubjectsForYearTermDept(
  academicYear: AcademicYearId,
  semester: SemesterId,
  department: VideoDepartmentFilter
): CurriculumSubject[] {
  if (department !== 'all') {
    return getCurriculumSubjects({ academicYear, semester, department });
  }
  const shared = getCurriculumSubjects({ academicYear, semester, department: 'all' });
  const mis = getCurriculumSubjects({ academicYear, semester, department: 'mis' });
  const admin = getCurriculumSubjects({ academicYear, semester, department: 'admin' });
  const byId = new Map<string, CurriculumSubject>();
  [...shared, ...mis, ...admin].forEach((s) => byId.set(s.id, s));
  return Array.from(byId.values());
}
