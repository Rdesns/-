import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Award, CheckCircle2, Clock, Edit3, Save, Trophy } from 'lucide-react';
import { COURSE_MAP, COURSES, DEPARTMENT_LABELS, DIFFICULTY_LABELS } from '../data/subjects';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { formatArabicDateTime } from '../lib/formatters';
import {
  ACADEMIC_YEAR_LABELS,
  ACADEMIC_YEARS,
  DEPARTMENT_DISPLAY_LABELS,
  SEMESTER_LABELS,
  SEMESTERS,
} from '../data/curriculum';
import {
  AcademicYearId,
  CurriculumExamResultRecord,
  DepartmentId,
  QuizResultRecord,
  SemesterId,
  StudentProfile,
  SubjectId,
} from '../types';
import { CertificateData, CertificateModal } from './CertificateCard';

interface StudentGradesPageProps {
  student: StudentProfile;
  results: QuizResultRecord[];
  curriculumResults?: CurriculumExamResultRecord[];
  onProfileUpdated: (updated: StudentProfile) => void;
  onOpenCourse: (subjectId: SubjectId) => void;
}

export const StudentGradesPage: React.FC<StudentGradesPageProps> = ({
  student,
  results,
  curriculumResults = [],
  onProfileUpdated,
  onOpenCourse,
}) => {
  const [editing, setEditing] = useState(false);
  const [fullName, setFullName] = useState(student.fullName);
  const [phone, setPhone] = useState(student.phone);
  const [studentCode, setStudentCode] = useState(student.studentCode);
  const [department, setDepartment] = useState<DepartmentId>(student.department);
  const [academicYear, setAcademicYear] = useState<AcademicYearId>(student.academicYear || 'first');
  const [semester, setSemester] = useState<SemesterId>(student.semester || 'term1');
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');
  const [selectedCertificate, setSelectedCertificate] = useState<CertificateData | null>(null);

  useEffect(() => {
    setFullName(student.fullName);
    setPhone(student.phone);
    setStudentCode(student.studentCode);
    setDepartment(student.department);
    setAcademicYear(student.academicYear || 'first');
    setSemester(student.semester || 'term1');
  }, [student]);

  const combinedTotal = results.length + curriculumResults.length;
  const avgPercent =
    combinedTotal > 0
      ? Math.round(
          (results.reduce((acc, r) => acc + r.percentage, 0) +
            curriculumResults.reduce((acc, r) => acc + r.percentage, 0)) /
            combinedTotal
        )
      : 0;

  const finalExamsTaken = results.filter((r) => r.difficulty === 'final').length;
  const perfectResults = results.filter(
    (r) => r.percentage === 100 || (r.totalQuestions > 0 && r.correctAnswers === r.totalQuestions)
  );

  const openCertificateForRecord = (r: QuizResultRecord) => {
    setSelectedCertificate({
      id: r.id,
      studentName: student.fullName.trim() || r.studentName || 'طالب',
      department: student.department,
      academicYear: student.academicYear || 'first',
      courseName: COURSE_MAP[r.subjectId]?.name || r.subjectId,
      quizTitle: r.quizTitle || DIFFICULTY_LABELS[r.difficulty],
      difficulty: r.difficulty,
      correctAnswers: r.correctAnswers,
      totalQuestions: r.totalQuestions,
      createdAt: r.createdAt,
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    setSaveMessage('');
    const cleanName = fullName.trim().slice(0, FIELD_LIMITS.FULL_NAME_MAX);
    const cleanPhone = phone.trim().slice(0, FIELD_LIMITS.PHONE_MAX);
    const cleanCode = studentCode.trim().slice(0, FIELD_LIMITS.STUDENT_CODE_MAX);
    if (cleanName.length < FIELD_LIMITS.FULL_NAME_MIN) {
      setSaveError('يرجى كتابة الاسم بالكامل (حرفان على الأقل).');
      return;
    }
    if (cleanPhone.length < 8) {
      setSaveError('يرجى إدخال رقم هاتف صحيح (8 أرقام على الأقل).');
      return;
    }

    setSaving(true);
    const path = `students/${student.uid}`;
    try {
      await updateDoc(doc(db, 'students', student.uid), {
        fullName: cleanName,
        phone: cleanPhone,
        studentCode: cleanCode,
        department,
        academicYear,
        semester,
        updatedAt: serverTimestamp(),
      });
      onProfileUpdated({
        ...student,
        fullName: cleanName,
        phone: cleanPhone,
        studentCode: cleanCode,
        department,
        academicYear,
        semester,
      });
      setEditing(false);
      setSaveMessage(
        `تم تحديث بياناتك! تظهر لك الآن مواد وكتب وامتحانات ${ACADEMIC_YEAR_LABELS[academicYear]} — ${SEMESTER_LABELS[semester]} فقط.`
      );
    } catch (err) {
      logFirestoreError(err, OperationType.UPDATE, path);
      setSaveError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر تحديث البيانات حالياً. حاول مرة أخرى.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0">
      {/* Profile & Summary Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 min-w-0">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm min-w-0">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4 min-w-0">
            <div className="min-w-0">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                الملف الأكاديمي · {ACADEMIC_YEAR_LABELS[student.academicYear || 'first']} · {SEMESTER_LABELS[student.semester || 'term1']}
              </p>
              <h1 className="mt-1 truncate text-lg sm:text-xl md:text-2xl font-extrabold text-slate-900 dark:text-white">
                {student.fullName}
              </h1>
              <p className="mt-1 truncate text-xs text-slate-600 dark:text-slate-300">
                {DEPARTMENT_LABELS[student.department]} · {student.email}
              </p>
            </div>

            <button
              onClick={() => setEditing((prev) => !prev)}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Edit3 className="h-3.5 w-3.5" />
              {editing ? 'إلغاء' : 'تعديل البيانات'}
            </button>
          </div>

          {editing ? (
            <form onSubmit={handleSaveProfile} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    الاسم بالكامل
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    رقم الهاتف
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-right font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    الكود الجامعي
                  </label>
                  <input
                    type="text"
                    value={studentCode}
                    onChange={(e) => setStudentCode(e.target.value)}
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-right font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    السنة الدراسية (الفرقة)
                  </label>
                  <select
                    value={academicYear}
                    onChange={(e) => setAcademicYear(e.target.value as AcademicYearId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    {ACADEMIC_YEARS.map((yr) => (
                      <option key={yr} value={yr}>
                        {ACADEMIC_YEAR_LABELS[yr]}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    الشعبة / التخصص
                  </label>
                  <select
                    value={department}
                    onChange={(e) => setDepartment(e.target.value as DepartmentId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="mis">{DEPARTMENT_DISPLAY_LABELS.mis}</option>
                    <option value="admin">{DEPARTMENT_DISPLAY_LABELS.admin}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    الفصل الدراسي (الترم)
                  </label>
                  <select
                    value={semester}
                    onChange={(e) => setSemester(e.target.value as SemesterId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-bold text-slate-900 dark:text-white"
                  >
                    {SEMESTERS.map((sem) => (
                      <option key={sem} value={sem}>
                        {SEMESTER_LABELS[sem]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                عند حفظ اختيارك للترم، يتم تحديث المنصة بالكامل لتعرض مواد وكتب وامتحانات {SEMESTER_LABELS[semester]} فقط.
              </p>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82]"
              >
                <Save className="h-4 w-4" />
                {saving ? 'جاري الحفظ...' : 'حفظ التعديلات'}
              </button>
            </form>
          ) : (
            <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
              <div>
                <p className="text-slate-500 dark:text-slate-400">رقم الهاتف</p>
                <p className="mt-1 font-mono-num font-bold text-slate-900 dark:text-white" dir="ltr">
                  {student.phone || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">الكود الجامعي</p>
                <p className="mt-1 font-mono-num font-bold text-slate-900 dark:text-white">
                  {student.studentCode || 'غير مسجل'}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">الفرقة والترم</p>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  {ACADEMIC_YEAR_LABELS[student.academicYear || 'first']} · {SEMESTER_LABELS[student.semester || 'term1']}
                </p>
              </div>
              <div>
                <p className="text-slate-500 dark:text-slate-400">الشعبة / التخصص</p>
                <p className="mt-1 font-bold text-slate-900 dark:text-white">
                  {student.department === 'mis' ? 'نظم معلومات الأعمال' : 'علوم إداريه'}
                </p>
              </div>
            </div>
          )}

          {saveMessage && (
            <p className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              {saveMessage}
            </p>
          )}
          {saveError && (
            <p className="mt-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
              {saveError}
            </p>
          )}
        </div>

        {/* Performance KPIs */}
        <div className="lg:col-span-5 grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
            <Trophy className="h-5 w-5 text-amber-600" />
            <div>
              <p className="font-mono-num text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white">
                {avgPercent}%
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">المتوسط العام</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
            <Award className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400" />
            <div>
              <p className="font-mono-num text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white">
                {combinedTotal}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">اختبارات مكتملة</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <div>
              <p className="font-mono-num text-2xl md:text-3xl font-extrabold text-slate-900 dark:text-white">
                {finalExamsTaken}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">امتحان فاينل</p>
            </div>
          </div>
        </div>
      </div>

      {/* Earned Appreciation Certificates Showcase */}
      <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Award className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              شهادات التقدير الحاصل عليها ({perfectResults.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              تحصل تلقائياً على شهادة تقدير باسمك عند تقفيل أي امتحان بنسبة 100%
            </p>
          </div>
        </div>

        {perfectResults.length === 0 ? (
          <p className="py-4 text-xs text-slate-600 dark:text-slate-300">
            لم تحصل على شهادة تقدير بعد — قفّل أي كويز أو امتحان بنسبة 100% وستظهر شهادتك هنا فوراً للعرض والتحميل.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {perfectResults.map((r) => (
              <div
                key={`cert_${r.id}`}
                className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    شهادة تفوق · 100% ({r.correctAnswers}/{r.totalQuestions})
                  </p>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {COURSE_MAP[r.subjectId]?.name || r.subjectId}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {r.quizTitle || DIFFICULTY_LABELS[r.difficulty]}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => openCertificateForRecord(r)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0F2A5F] px-3.5 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
                >
                  <Award className="h-4 w-4 text-amber-300" />
                  عرض وتحميل الشهادة
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Results History Table */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mb-4">
          سجل درجاتك في الكويزات والامتحانات
        </h2>

        {results.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              لم تقم بحل أي كويز أو امتحان فاينل بعد. اختر مادة وابدأ التحدي!
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {COURSES.map((c) => (
                <button
                  key={c.id}
                  onClick={() => onOpenCourse(c.id)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-3 font-semibold">المادة</th>
                  <th className="py-3 px-3 font-semibold">المستوى</th>
                  <th className="py-3 px-3 font-semibold">الدرجة</th>
                  <th className="py-3 px-3 font-semibold">النسبة</th>
                  <th className="py-3 px-3 font-semibold">وقت التسليم</th>
                  <th className="py-3 px-3 font-semibold">الزمن المستغرق</th>
                  <th className="py-3 px-3 font-semibold">الشهادة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {results.map((r) => {
                  const isPerfect =
                    r.percentage === 100 ||
                    (r.totalQuestions > 0 && r.correctAnswers === r.totalQuestions);
                  return (
                    <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white">
                        {COURSE_MAP[r.subjectId]?.name || r.subjectId}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-300">
                        {DIFFICULTY_LABELS[r.difficulty]}
                      </td>
                      <td className="py-3.5 px-3 font-mono-num font-bold text-slate-900 dark:text-white">
                        {r.correctAnswers} / {r.totalQuestions}
                      </td>
                      <td className="py-3.5 px-3 font-mono-num font-bold">
                        <span
                          className={
                            r.percentage >= 75
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : r.percentage >= 50
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {r.percentage}%
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-mono-num text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {formatArabicDateTime(r.createdAt)}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-mono-num text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {Math.floor(r.durationSeconds / 60)} د {r.durationSeconds % 60} ث
                      </td>
                      <td className="py-3.5 px-3">
                        {isPerfect ? (
                          <button
                            type="button"
                            onClick={() => openCertificateForRecord(r)}
                            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 px-2.5 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50 whitespace-nowrap"
                          >
                            <Award className="h-3.5 w-3.5" />
                            عرض الشهادة
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Multi-Year Curriculum Exam Results */}
      {curriculumResults.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm">
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white mb-4">
            سجل درجات امتحانات المنهج ({curriculumResults.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-3 font-semibold">المادة</th>
                  <th className="py-3 px-3 font-semibold">الامتحان</th>
                  <th className="py-3 px-3 font-semibold">الترم</th>
                  <th className="py-3 px-3 font-semibold">الدرجة</th>
                  <th className="py-3 px-3 font-semibold">النسبة</th>
                  <th className="py-3 px-3 font-semibold">وقت التسليم</th>
                  <th className="py-3 px-3 font-semibold">الزمن</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {curriculumResults.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white">
                      {r.subjectName}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-700 dark:text-slate-200">
                      {r.examTitle}
                    </td>
                    <td className="py-3.5 px-3 text-xs text-slate-500 dark:text-slate-400">
                      {SEMESTER_LABELS[r.semester]}
                    </td>
                    <td className="py-3.5 px-3 font-mono-num font-bold text-slate-900 dark:text-white">
                      {r.correctAnswers} / {r.totalQuestions}
                    </td>
                    <td className="py-3.5 px-3 font-mono-num font-bold">
                      <span
                        className={
                          r.percentage >= 75
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : r.percentage >= 50
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-red-600 dark:text-red-400'
                        }
                      >
                        {r.percentage}%
                      </span>
                    </td>
                    <td className="py-3.5 px-3 font-mono-num text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatArabicDateTime(r.createdAt)}
                    </td>
                    <td className="py-3.5 px-3 font-mono-num text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {Math.floor(r.durationSeconds / 60)} د {r.durationSeconds % 60} ث
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selectedCertificate && (
        <CertificateModal
          certificate={selectedCertificate}
          onClose={() => setSelectedCertificate(null)}
        />
      )}
    </div>
  );
};
