import React, { useMemo, useState } from 'react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  BookMarked,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  ACADEMIC_YEARS,
  DEPARTMENT_DISPLAY_LABELS,
  DEPARTMENT_SHORT_LABELS,
  getCurriculumSubjects,
  SEMESTER_LABELS,
  SEMESTERS,
} from '../data/curriculum';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { normalizeShareableUrl } from '../lib/mediaUrls';
import { publishPlatformNotification } from '../lib/notifications';
import {
  AcademicYearId,
  SemesterId,
  TextbookRecord,
  VideoDepartmentFilter,
} from '../types';

interface TextbookManagerTabProps {
  firebaseUid: string;
  textbooks: TextbookRecord[];
}

export const TextbookManagerTab: React.FC<TextbookManagerTabProps> = ({
  firebaseUid,
  textbooks,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [academicYear, setAcademicYear] = useState<AcademicYearId>('first');
  const [semester, setSemester] = useState<SemesterId>('term1');
  const [department, setDepartment] = useState<VideoDepartmentFilter>('all');
  const [selectedSubjectOption, setSelectedSubjectOption] = useState('');
  const [customSubjectName, setCustomSubjectName] = useState('');
  const [author, setAuthor] = useState('');
  const [editionYear, setEditionYear] = useState('2026');
  const [fileUrl, setFileUrl] = useState('');
  const [description, setDescription] = useState('');
  const [itemOrder, setItemOrder] = useState(1);

  const [saving, setSaving] = useState(false);
  const [formMsg, setFormMsg] = useState('');
  const [formErr, setFormErr] = useState('');

  // List filters
  const [filterYear, setFilterYear] = useState<'all' | AcademicYearId>('all');
  const [filterSemester, setFilterSemester] = useState<'all' | SemesterId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const suggestedSubjects = useMemo(
    () =>
      getCurriculumSubjects({
        academicYear,
        semester,
        department,
      }),
    [academicYear, semester, department]
  );

  const effectiveSubjectName =
    selectedSubjectOption === '__custom__' || suggestedSubjects.length === 0
      ? customSubjectName.trim()
      : selectedSubjectOption || suggestedSubjects[0]?.name || customSubjectName.trim();

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCustomSubjectName('');
    setSelectedSubjectOption('');
    setAuthor('');
    setEditionYear('2026');
    setFileUrl('');
    setDescription('');
    setItemOrder(textbooks.length + 1);
  };

  const handleStartEdit = (book: TextbookRecord) => {
    setFormMsg('');
    setFormErr('');
    setEditingId(book.id);
    setTitle(book.title);
    setAcademicYear(book.academicYear);
    setSemester(book.semester);
    setDepartment(book.department);
    const matched = getCurriculumSubjects({
      academicYear: book.academicYear,
      semester: book.semester,
      department: book.department,
    }).find((s) => s.name === book.subjectName);
    if (matched) {
      setSelectedSubjectOption(matched.name);
      setCustomSubjectName('');
    } else {
      setSelectedSubjectOption('__custom__');
      setCustomSubjectName(book.subjectName);
    }
    setAuthor(book.author);
    setEditionYear(book.editionYear);
    setFileUrl(book.fileUrl);
    setDescription(book.description);
    setItemOrder(book.itemOrder);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormMsg('');
    setFormErr('');

    const cleanTitle = title.trim().slice(0, FIELD_LIMITS.BOOK_TITLE_MAX);
    const cleanSubject = effectiveSubjectName.slice(0, FIELD_LIMITS.BOOK_SUBJECT_MAX);
    const cleanAuthor = author.trim().slice(0, FIELD_LIMITS.BOOK_AUTHOR_MAX);
    const cleanEdition = editionYear.trim().slice(0, FIELD_LIMITS.BOOK_EDITION_MAX);
    const cleanDesc = description.trim().slice(0, FIELD_LIMITS.BOOK_DESC_MAX);
    const normalizedUrl = normalizeShareableUrl(fileUrl.trim()).slice(0, FIELD_LIMITS.BOOK_URL_MAX);
    const safeOrder = Math.max(1, Math.min(200, Math.round(Number(itemOrder) || 1)));

    if (cleanTitle.length < FIELD_LIMITS.BOOK_TITLE_MIN) {
      setFormErr('يرجى كتابة عنوان الكتاب (حرفان على الأقل).');
      return;
    }
    if (cleanSubject.length < FIELD_LIMITS.BOOK_SUBJECT_MIN) {
      setFormErr('يرجى اختيار أو كتابة اسم المادة الدراسية.');
      return;
    }
    if (!FIELD_LIMITS.URL_PATTERN.test(normalizedUrl)) {
      setFormErr('يرجى إدخال رابط كتاب صحيح يبدأ بـ https:// (مثل Google Drive أو رابط PDF مباشر).');
      return;
    }

    setSaving(true);
    try {
      if (editingId) {
        const path = `textbooks/${editingId}`;
        try {
          await updateDoc(doc(db, 'textbooks', editingId), {
            title: cleanTitle,
            subjectName: cleanSubject,
            description: cleanDesc,
            academicYear,
            semester,
            department,
            author: cleanAuthor,
            editionYear: cleanEdition,
            fileUrl: normalizedUrl,
            coverUrl: '',
            itemOrder: safeOrder,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          logFirestoreError(err, OperationType.UPDATE, path);
          throw err;
        }
        setFormMsg(`تم تحديث بيانات الكتاب «${cleanTitle}» بنجاح.`);
        resetForm();
      } else {
        const bookId = `book_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
        const path = `textbooks/${bookId}`;
        try {
          await setDoc(doc(db, 'textbooks', bookId), {
            id: bookId,
            title: cleanTitle,
            subjectName: cleanSubject,
            description: cleanDesc,
            academicYear,
            semester,
            department,
            author: cleanAuthor,
            editionYear: cleanEdition,
            fileUrl: normalizedUrl,
            coverUrl: '',
            itemOrder: safeOrder,
            createdByUid: firebaseUid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          logFirestoreError(err, OperationType.CREATE, path);
          throw err;
        }

        await publishPlatformNotification({
          type: 'material',
          title: `كتاب دراسي جديد: ${cleanTitle}`,
          body: `${ACADEMIC_YEAR_LABELS[academicYear]} — ${SEMESTER_LABELS[semester]} · مادة ${cleanSubject}. متاح الآن في صفحة الكتب الدراسية.`,
          subjectId: 'all',
          academicYear,
          semester,
          department,
          targetPage: 'textbooks',
          createdByUid: firebaseUid,
        });

        setFormMsg(`تمت إضافة الكتاب «${cleanTitle}» ونشر إشعار تلقائي للطلاب.`);
        resetForm();
      }
    } catch (err) {
      setFormErr(getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ الكتاب في قاعدة البيانات.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (bookId: string) => {
    setFormErr('');
    setFormMsg('');
    setDeletingId(bookId);
    const path = `textbooks/${bookId}`;
    try {
      await deleteDoc(doc(db, 'textbooks', bookId));
      setConfirmDeleteId(null);
      setFormMsg('تم حذف الكتاب بنجاح.');
      if (editingId === bookId) resetForm();
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setFormErr(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الكتاب.'));
    } finally {
      setDeletingId(null);
    }
  };

  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return textbooks
      .filter((b) => {
        if (filterYear !== 'all' && b.academicYear !== filterYear) return false;
        if (filterSemester !== 'all' && b.semester !== filterSemester) return false;
        if (q) {
          return (
            b.title.toLowerCase().includes(q) ||
            b.subjectName.toLowerCase().includes(q) ||
            b.author.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => {
        if (a.academicYear !== b.academicYear) {
          return ACADEMIC_YEARS.indexOf(a.academicYear) - ACADEMIC_YEARS.indexOf(b.academicYear);
        }
        if (a.semester !== b.semester) return a.semester === 'term1' ? -1 : 1;
        return a.itemOrder - b.itemOrder;
      });
  }, [textbooks, filterYear, filterSemester, searchQuery]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-w-0">
      {/* Add / Edit Textbook Form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 shadow-sm space-y-4 h-fit"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F2A5F] text-white">
              <BookMarked className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                {editingId ? 'تعديل بيانات الكتاب' : 'إضافة كتاب دراسي جديد'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                يظهر فوراً في صفحة الكتب الدراسية للفرقة والتيرم المختار
              </p>
            </div>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="إلغاء التعديل"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              السنة الدراسية (الفرقة)
            </label>
            <select
              value={academicYear}
              onChange={(e) => {
                setAcademicYear(e.target.value as AcademicYearId);
                setSelectedSubjectOption('');
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
            >
              {ACADEMIC_YEARS.map((yr) => (
                <option key={yr} value={yr}>
                  {ACADEMIC_YEAR_LABELS[yr]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              الفصل الدراسي (الترم)
            </label>
            <select
              value={semester}
              onChange={(e) => {
                setSemester(e.target.value as SemesterId);
                setSelectedSubjectOption('');
              }}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
            >
              {SEMESTERS.map((sem) => (
                <option key={sem} value={sem}>
                  {SEMESTER_LABELS[sem]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            الشعبة / التخصص المستهدف
          </label>
          <select
            value={department}
            onChange={(e) => {
              setDepartment(e.target.value as VideoDepartmentFilter);
              setSelectedSubjectOption('');
            }}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
          >
            <option value="all">{DEPARTMENT_DISPLAY_LABELS.all}</option>
            <option value="mis">{DEPARTMENT_DISPLAY_LABELS.mis} (BIS)</option>
            <option value="admin">{DEPARTMENT_DISPLAY_LABELS.admin}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            المادة الدراسية
          </label>
          {suggestedSubjects.length > 0 && (
            <select
              value={selectedSubjectOption || suggestedSubjects[0]?.name || '__custom__'}
              onChange={(e) => setSelectedSubjectOption(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
            >
              {suggestedSubjects.map((sub) => (
                <option key={sub.id} value={sub.name}>
                  {sub.name} ({sub.code})
                </option>
              ))}
              <option value="__custom__">مادة أخرى (كتابة يدوية)...</option>
            </select>
          )}
          {(selectedSubjectOption === '__custom__' || suggestedSubjects.length === 0) && (
            <input
              type="text"
              value={customSubjectName}
              onChange={(e) => setCustomSubjectName(e.target.value)}
              maxLength={FIELD_LIMITS.BOOK_SUBJECT_MAX}
              placeholder="اكتب اسم المادة الدراسية..."
              className="mt-2 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
            />
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            عنوان الكتاب
          </label>
          <input
            type="text"
            required
            maxLength={FIELD_LIMITS.BOOK_TITLE_MAX}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="مثال: الكتاب المقرر — مبادئ المحاسبة المالية (1)"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              اسم الدكتور / المؤلف
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.BOOK_AUTHOR_MAX}
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="مثال: د. أحمد السيد"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              سنة الطبعة
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.BOOK_EDITION_MAX}
              value={editionYear}
              onChange={(e) => setEditionYear(e.target.value)}
              placeholder="2026"
              dir="ltr"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm text-center font-mono-num text-slate-900 dark:text-white"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
            رابط الكتاب PDF (Google Drive أو رابط مباشر HTTPS)
          </label>
          <input
            type="url"
            required
            dir="ltr"
            maxLength={FIELD_LIMITS.BOOK_URL_MAX}
            value={fileUrl}
            onChange={(e) => setFileUrl(e.target.value)}
            placeholder="https://drive.google.com/file/d/..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs font-mono-num text-slate-900 dark:text-white"
          />
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            يُفتح الكتاب مباشرة بملء الصفحة داخل المنصة مع زر تحميل. تأكد من فتح صلاحية العرض لأي شخص لديه الرابط في Google Drive.
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              وصف مختصر (اختياري)
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.BOOK_DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="محتوى الكتاب أو الفصول المشمولة..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              الترتيب
            </label>
            <input
              type="number"
              min={1}
              max={200}
              value={itemOrder}
              onChange={(e) => setItemOrder(Number(e.target.value))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm text-center font-mono-num text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {formErr && (
          <p className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
            {formErr}
          </p>
        )}
        {formMsg && (
          <p className="flex items-center gap-1.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{formMsg}</span>
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
        >
          <Plus className="h-4 w-4" />
          {saving
            ? 'جاري الحفظ...'
            : editingId
            ? 'حفظ تعديلات الكتاب'
            : 'نشر الكتاب وإشعار الطلاب'}
        </button>
      </form>

      {/* Existing Books List */}
      <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              الكتب الدراسية المنشورة ({filteredBooks.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              إدارة كتب جميع الفرق والترمين مع إمكانية التعديل أو الحذف
            </p>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute right-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث في الكتب..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>
          <select
            value={filterYear}
            onChange={(e) => setFilterYear(e.target.value as 'all' | AcademicYearId)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
          >
            <option value="all">كل الفرق</option>
            {ACADEMIC_YEARS.map((yr) => (
              <option key={yr} value={yr}>
                {ACADEMIC_YEAR_LABELS[yr]}
              </option>
            ))}
          </select>
          <select
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value as 'all' | SemesterId)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100"
          >
            <option value="all">الترمين</option>
            {SEMESTERS.map((sem) => (
              <option key={sem} value={sem}>
                {SEMESTER_LABELS[sem]}
              </option>
            ))}
          </select>
        </div>

        {filteredBooks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            لا توجد كتب مضافة في هذا التصنيف حتى الآن. استخدم النموذج على اليمين لإضافة أول كتاب.
          </div>
        ) : (
          <div className="space-y-3 max-h-[650px] overflow-y-auto pl-1">
            {filteredBooks.map((book) => (
              <div
                key={book.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <span className="text-[#0F2A5F] dark:text-blue-400">
                      {ACADEMIC_YEAR_LABELS[book.academicYear]}
                    </span>
                    <span>·</span>
                    <span>{SEMESTER_LABELS[book.semester]}</span>
                    <span>·</span>
                    <span>{DEPARTMENT_SHORT_LABELS[book.department]}</span>
                  </div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    {book.title}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {book.subjectName}
                    {book.author ? ` · ${book.author}` : ''}
                    {book.editionYear ? ` · طبعة ${book.editionYear}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={book.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-[#0F2A5F]"
                    title="فتح الرابط"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                  <button
                    type="button"
                    onClick={() => handleStartEdit(book)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                    title="تعديل"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  {confirmDeleteId === book.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={deletingId === book.id}
                        onClick={() => void handleDelete(book.id)}
                        className="rounded-lg bg-red-600 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {deletingId === book.id ? '...' : 'حذف'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-2 py-2 text-[11px] font-bold text-slate-600 dark:text-slate-300"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(book.id)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                      title="حذف الكتاب"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
