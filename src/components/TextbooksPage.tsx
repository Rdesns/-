import React, { useMemo, useState } from 'react';
import {
  BookMarked,
  BookOpen,
  Download,
  Maximize2,
  Plus,
  Search,
  User,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  DEPARTMENT_DISPLAY_LABELS,
  DEPARTMENT_SHORT_LABELS,
  INSTITUTE_NAME,
  SEMESTER_LABELS,
} from '../data/curriculum';
import { resolveFileDownloadUrl } from '../lib/mediaUrls';
import {
  AcademicYearId,
  SemesterId,
  StudentProfile,
  StudyMaterial,
  TextbookRecord,
} from '../types';
import { PdfFullPageViewer } from './MediaViewerModal';

interface TextbooksPageProps {
  textbooks: TextbookRecord[];
  loading: boolean;
  student: StudentProfile;
  isAdminUser?: boolean;
  onOpenAdminTextbooks?: () => void;
}

export const TextbooksPage: React.FC<TextbooksPageProps> = ({
  textbooks,
  loading,
  student,
  isAdminUser = false,
  onOpenAdminTextbooks,
}) => {
  const studentYear: AcademicYearId = student.academicYear || 'first';
  const studentSemester: SemesterId = student.semester || 'term1';
  const [searchQuery, setSearchQuery] = useState('');
  const [previewBook, setPreviewBook] = useState<TextbookRecord | null>(null);

  // Strict zero-leak isolation: show ONLY books matching the active profile year, semester & dept
  const filteredBooks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return textbooks
      .filter((book) => {
        if (book.academicYear !== studentYear) return false;
        if (book.semester !== studentSemester) return false;
        if (book.department !== 'all' && book.department !== student.department) return false;
        if (q) {
          return (
            book.title.toLowerCase().includes(q) ||
            book.subjectName.toLowerCase().includes(q) ||
            book.author.toLowerCase().includes(q) ||
            book.description.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => a.itemOrder - b.itemOrder);
  }, [textbooks, searchQuery, studentYear, studentSemester, student.department]);

  const previewMaterial: StudyMaterial | null = previewBook
    ? {
        id: previewBook.id,
        title: `${previewBook.title} — ${previewBook.subjectName}`,
        description: previewBook.description,
        subjectId: 'law',
        department: previewBook.department,
        materialType: 'pdf',
        fileUrl: previewBook.fileUrl,
        itemOrder: previewBook.itemOrder,
      }
    : null;

  const renderBookCard = (book: TextbookRecord) => (
    <article
      key={book.id}
      className="group rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 shadow-sm hover:border-[#007BFF] dark:hover:border-blue-500 transition-colors flex flex-col justify-between gap-4"
    >
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#EBF5FF] text-[#007BFF] dark:bg-blue-950/60 dark:text-blue-300">
            <BookMarked className="h-6 w-6" />
          </div>
          <div className="text-left text-[11px] font-bold text-slate-500 dark:text-slate-400 space-y-0.5">
            <p className="text-[#0D3B8E] dark:text-blue-400">
              {ACADEMIC_YEAR_LABELS[book.academicYear]}
            </p>
            <p>{SEMESTER_LABELS[book.semester]}</p>
          </div>
        </div>

        <div>
          <p className="text-xs font-bold text-[#007BFF] dark:text-sky-400">
            {book.subjectName}
          </p>
          <h3 className="mt-1 text-base font-extrabold text-[#0F1E36] dark:text-white leading-snug">
            {book.title}
          </h3>
          {book.description && (
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300 line-clamp-2">
              {book.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400 pt-1">
          <span className="inline-flex items-center gap-1">
            <User className="h-3.5 w-3.5 shrink-0" />
            {book.author || 'هيئة التدريس'}
          </span>
          {book.editionYear && <span className="font-mono-num">طبعة {book.editionYear}</span>}
          <span>·</span>
          <span>{DEPARTMENT_SHORT_LABELS[book.department]}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setPreviewBook(book)}
          className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#007BFF] px-3.5 py-2.5 text-xs font-extrabold text-white hover:bg-[#0066DB] transition-colors min-h-[42px]"
        >
          <Maximize2 className="h-3.5 w-3.5" />
          فتح الكتاب بملء الصفحة
        </button>
        <a
          href={resolveFileDownloadUrl(book.fileUrl)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-2xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          title="تحميل الكتاب PDF"
          aria-label={`تحميل ${book.title}`}
        >
          <Download className="h-4 w-4" />
        </a>
      </div>
    </article>
  );

  return (
    <div className="space-y-6 min-w-0">
      {/* Page Hero */}
      <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-7 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <p className="text-xs font-bold text-[#007BFF] dark:text-blue-400">
            المكتبة الرقمية · {INSTITUTE_NAME}
          </p>
          <h1 className="text-2xl sm:text-3xl font-black text-[#0F1E36] dark:text-white text-balance">
            الكتب الدراسية — {ACADEMIC_YEAR_LABELS[studentYear]} · {SEMESTER_LABELS[studentSemester]}
          </h1>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            تظهر لك هنا الكتب الدراسية بصيغة PDF الخاصة بـ{' '}
            <strong>
              {ACADEMIC_YEAR_LABELS[studentYear]} — {SEMESTER_LABELS[studentSemester]}
            </strong>{' '}
            ({DEPARTMENT_DISPLAY_LABELS[student.department]}) فقط. ويمكنك تغيير الفرقة أو الترم من صفحة «درجاتي وحسابي».
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="rounded-2xl border border-[#007BFF]/15 dark:border-slate-700 bg-[#EBF5FF] dark:bg-slate-800/70 px-5 py-3 text-center">
            <p className="font-mono-num text-xl font-black text-[#0D3B8E] dark:text-blue-400">
              {filteredBooks.length}
            </p>
            <p className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
              كتاب في {SEMESTER_LABELS[studentSemester]}
            </p>
          </div>
          {isAdminUser && onOpenAdminTextbooks && (
            <button
              type="button"
              onClick={onOpenAdminTextbooks}
              className="inline-flex items-center gap-2 rounded-2xl bg-amber-500 px-4 py-3 text-xs sm:text-sm font-extrabold text-slate-950 hover:bg-amber-400 transition-colors min-h-[46px]"
            >
              <Plus className="h-4 w-4" />
              إضافة كتاب من لوحة الأدمن
            </button>
          )}
        </div>
      </section>

      {/* Search Toolbar (Strictly scoped — NO cross-year selector) */}
      <section className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-sm">
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ابحث باسم الكتاب أو المادة أو الدكتور..."
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white focus:border-[#007BFF] focus:outline-none"
          />
        </div>
      </section>

      {/* Books Display */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-52 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
      ) : filteredBooks.length === 0 ? (
        <section className="rounded-3xl border border-dashed border-[#007BFF]/30 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EBF5FF] dark:bg-slate-800 text-[#007BFF]">
            <BookOpen className="h-7 w-7" />
          </div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
            لا توجد كتب دراسية مضافة لـ {ACADEMIC_YEAR_LABELS[studentYear]} — {SEMESTER_LABELS[studentSemester]} حالياً
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            تقوم إدارة المعهد بإضافة كتب ترمك الدراسي أولاً بأول بصيغة PDF، وستظهر لك هنا تلقائياً فور نشر أي كتاب جديد.
          </p>
          {isAdminUser && onOpenAdminTextbooks && (
            <button
              type="button"
              onClick={onOpenAdminTextbooks}
              className="mt-2 inline-flex items-center gap-2 rounded-2xl bg-[#007BFF] px-5 py-2.5 text-xs font-extrabold text-white hover:bg-[#0066DB]"
            >
              <Plus className="h-4 w-4" />
              إضافة أول كتاب الآن
            </button>
          )}
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filteredBooks.map(renderBookCard)}
        </div>
      )}

      {previewMaterial && (
        <PdfFullPageViewer
          material={previewMaterial}
          onClose={() => setPreviewBook(null)}
        />
      )}
    </div>
  );
};
