import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  BarChart3,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Edit3,
  Eye,
  EyeOff,
  FileUp,
  Loader2,
  Plus,
  Save,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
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
import { formatArabicDateTime, timestampToMs } from '../lib/formatters';
import { publishPlatformNotification } from '../lib/notifications';
import {
  AcademicYearId,
  CurriculumExamRecord,
  CurriculumExamResultRecord,
  QuizQuestion,
  SemesterId,
  VideoDepartmentFilter,
} from '../types';
import { useConfirm } from './ConfirmDialog';

interface CurriculumExamManagerProps {
  firebaseUid: string;
  academicYear: AcademicYearId;
  defaultSemester?: SemesterId;
  exams: CurriculumExamRecord[];
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];
const CUSTOM_SUBJECT_VALUE = '__custom__';

function sanitizeQuestions(raw: QuizQuestion[]): QuizQuestion[] {
  return raw
    .map((q, idx) => {
      const cleanQ = (q.question || '').trim().slice(0, 600);
      const cleanOpts = (q.options || [])
        .map((o) => String(o || '').trim().slice(0, 260))
        .filter((o) => o.length > 0);
      if (!cleanQ || cleanOpts.length < 2) return null;
      const safeId =
        q.id && FIELD_LIMITS.ID_PATTERN.test(q.id)
          ? q.id.slice(0, 64)
          : `q_${Date.now()}_${idx}`;
      return {
        id: safeId,
        question: cleanQ,
        options: cleanOpts.slice(0, 4),
        correctIndex: Math.max(0, Math.min(cleanOpts.length - 1, Math.round(Number(q.correctIndex) || 0))),
        explanation: (q.explanation || '').trim().slice(0, 600),
      };
    })
    .filter((item): item is QuizQuestion => item !== null)
    .slice(0, FIELD_LIMITS.EXAM_QUESTIONS_MAX);
}

export const CurriculumExamManager: React.FC<CurriculumExamManagerProps> = ({
  firebaseUid,
  academicYear,
  defaultSemester,
  exams,
}) => {
  const confirm = useConfirm();
  // List filters
  const [filterSemester, setFilterSemester] = useState<'all' | SemesterId>(defaultSemester || 'all');
  const [filterDept, setFilterDept] = useState<'all' | VideoDepartmentFilter>('all');
  const [searchText, setSearchText] = useState('');

  // Form mode
  const [editingExam, setEditingExam] = useState<CurriculumExamRecord | null>(null);
  const [showForm, setShowForm] = useState(false);

  // Form fields
  const [semester, setSemester] = useState<SemesterId>('term1');
  const [department, setDepartment] = useState<VideoDepartmentFilter>('all');
  const [curriculumSubjectId, setCurriculumSubjectId] = useState('');
  const [customSubjectName, setCustomSubjectName] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(20);
  const [active, setActive] = useState(true);
  const [questions, setQuestions] = useState<QuizQuestion[]>([]);

  // Question creation draft
  const [qType, setQType] = useState<'mcq' | 'tf'>('mcq');
  const [newQText, setNewQText] = useState('');
  const [newOpts, setNewOpts] = useState<string[]>(['', '', '', '']);
  const [newCorrectIdx, setNewCorrectIdx] = useState(0);
  const [newExplanation, setNewExplanation] = useState('');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);

  // Bulk import
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkMode, setBulkMode] = useState<'mcq' | 'tf'>('mcq');
  const [bulkText, setBulkText] = useState('');

  // Feedback & actions
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [statusError, setStatusError] = useState('');
  const [confirmDeleteExamId, setConfirmDeleteExamId] = useState<string | null>(null);
  const [deletingExamId, setDeletingExamId] = useState<string | null>(null);
  const [togglingExamId, setTogglingExamId] = useState<string | null>(null);

  // Results viewer modal state
  const [resultsExam, setResultsExam] = useState<CurriculumExamRecord | null>(null);
  const [examResultsList, setExamResultsList] = useState<CurriculumExamResultRecord[]>([]);
  const [loadingResults, setLoadingResults] = useState(false);
  const [resultsError, setResultsError] = useState('');
  const [deletingResultId, setDeletingResultId] = useState<string | null>(null);

  const availableSubjects = useMemo(() => {
    const raw = getCurriculumSubjects({
      academicYear,
      semester,
      department: department === 'all' ? 'all' : department,
    });
    if (department === 'all') {
      const misList = getCurriculumSubjects({ academicYear, semester, department: 'mis' });
      const adminList = getCurriculumSubjects({ academicYear, semester, department: 'admin' });
      const byId = new Map<string, (typeof raw)[number]>();
      [...raw, ...misList, ...adminList].forEach((s) => byId.set(s.id, s));
      return Array.from(byId.values());
    }
    return raw;
  }, [academicYear, semester, department]);

  // Reset form when year switches
  useEffect(() => {
    setShowForm(false);
    setEditingExam(null);
    setConfirmDeleteExamId(null);
    setResultsExam(null);
    setStatusMessage('');
    setStatusError('');
    setFormError('');
  }, [academicYear]);

  // Sync semester filter when parent pill changes
  useEffect(() => {
    if (defaultSemester) {
      setFilterSemester(defaultSemester);
      if (!editingExam) {
        setSemester(defaultSemester);
      }
    }
  }, [defaultSemester, editingExam]);

  // Keep selected subject valid when creating a new exam and switching semester/dept
  useEffect(() => {
    if (!showForm || editingExam) return;
    if (curriculumSubjectId === CUSTOM_SUBJECT_VALUE) return;
    if (!availableSubjects.some((s) => s.id === curriculumSubjectId)) {
      setCurriculumSubjectId(availableSubjects[0]?.id || CUSTOM_SUBJECT_VALUE);
    }
  }, [availableSubjects, curriculumSubjectId, editingExam, showForm]);

  const yearExams = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return exams
      .filter((e) => e.academicYear === academicYear)
      .filter((e) => filterSemester === 'all' || e.semester === filterSemester)
      .filter((e) => filterDept === 'all' || e.department === filterDept)
      .filter((e) => {
        if (!q) return true;
        return (
          e.title.toLowerCase().includes(q) ||
          e.subjectName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => timestampToMs(b.updatedAt ?? b.createdAt) - timestampToMs(a.updatedAt ?? a.createdAt));
  }, [exams, academicYear, filterSemester, filterDept, searchText]);

  const resetQuestionDraft = (mode: 'mcq' | 'tf' = qType) => {
    setNewQText('');
    setNewOpts(mode === 'tf' ? ['صح', 'خطأ'] : ['', '', '', '']);
    setNewCorrectIdx(0);
    setNewExplanation('');
  };

  const openCreateForm = (defaultSemester: SemesterId = 'term1') => {
    const initialSubjects = getCurriculumSubjects({
      academicYear,
      semester: defaultSemester,
      department: 'mis',
    });
    setEditingExam(null);
    setSemester(defaultSemester);
    setDepartment('all');
    setCurriculumSubjectId(initialSubjects[0]?.id || CUSTOM_SUBJECT_VALUE);
    setCustomSubjectName('');
    setTitle('');
    setInstructions('');
    setTimeLimitMinutes(20);
    setActive(true);
    setQuestions([]);
    setQType('mcq');
    resetQuestionDraft('mcq');
    setEditingQuestionId(null);
    setShowBulkImport(false);
    setBulkText('');
    setFormError('');
    setStatusMessage('');
    setStatusError('');
    setShowForm(true);
  };

  const openEditForm = (exam: CurriculumExamRecord) => {
    setEditingExam(exam);
    setSemester(exam.semester);
    setDepartment(exam.department);
    const matchingSubjects =
      exam.department === 'all'
        ? [
            ...getCurriculumSubjects({
              academicYear: exam.academicYear,
              semester: exam.semester,
              department: 'mis',
            }),
            ...getCurriculumSubjects({
              academicYear: exam.academicYear,
              semester: exam.semester,
              department: 'admin',
            }),
          ]
        : getCurriculumSubjects({
            academicYear: exam.academicYear,
            semester: exam.semester,
            department: exam.department,
          });
    const hasMatch = matchingSubjects.some((s) => s.id === exam.curriculumSubjectId);
    if (hasMatch) {
      setCurriculumSubjectId(exam.curriculumSubjectId);
      setCustomSubjectName('');
    } else {
      setCurriculumSubjectId(CUSTOM_SUBJECT_VALUE);
      setCustomSubjectName(exam.subjectName);
    }
    setTitle(exam.title);
    setInstructions(exam.instructions || '');
    setTimeLimitMinutes(exam.timeLimitMinutes || 20);
    setActive(Boolean(exam.active));
    setQuestions(Array.isArray(exam.questions) ? exam.questions : []);
    setQType('mcq');
    resetQuestionDraft('mcq');
    setEditingQuestionId(null);
    setShowBulkImport(false);
    setBulkText('');
    setFormError('');
    setStatusMessage('');
    setStatusError('');
    setShowForm(true);
  };

  const handleSwitchQType = (mode: 'mcq' | 'tf') => {
    setQType(mode);
    setNewOpts(mode === 'tf' ? ['صح', 'خطأ'] : ['', '', '', '']);
    setNewCorrectIdx(0);
  };

  const handleAddSingleQuestion = () => {
    setFormError('');
    if (questions.length >= FIELD_LIMITS.EXAM_QUESTIONS_MAX) {
      setFormError('تم الوصول للحد الأقصى (100 سؤال في الامتحان الواحد).');
      return;
    }
    const cleanQ = newQText.trim();
    if (cleanQ.length < 3) {
      setFormError('يرجى كتابة نص السؤال بشكل واضح.');
      return;
    }
    if (newOpts.some((opt) => !opt.trim())) {
      setFormError(
        qType === 'tf'
          ? 'يرجى التأكد من كتابة خياري صح وخطأ.'
          : 'يرجى كتابة الاختيارات الأربعة للسؤال.'
      );
      return;
    }
    const added: QuizQuestion = {
      id: `cq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      question: cleanQ.slice(0, 600),
      options: newOpts.map((o) => o.trim().slice(0, 260)),
      correctIndex: Math.max(0, Math.min(newOpts.length - 1, newCorrectIdx)),
      explanation: newExplanation.trim().slice(0, 600),
    };
    setQuestions((prev) => [...prev, added]);
    resetQuestionDraft(qType);
  };

  const handleUpdateQuestion = (qId: string, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) => prev.map((q) => (q.id === qId ? { ...q, ...patch } : q)));
  };

  const handleUpdateOption = (qId: string, optIdx: number, val: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const next = [...q.options];
        next[optIdx] = val;
        return { ...q, options: next };
      })
    );
  };

  const handleDeleteQuestion = async (qId: string) => {
    const ok = await confirm({
      title: 'حذف السؤال',
      message: 'هل أنت متأكد أنك تريد حذف هذا السؤال من الامتحان؟',
      confirmText: 'نعم، احذف',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    setQuestions((prev) => prev.filter((q) => q.id !== qId));
    if (editingQuestionId === qId) setEditingQuestionId(null);
  };

  const handleBulkImport = () => {
    setFormError('');
    const minLines = bulkMode === 'tf' ? 3 : 5;
    const blocks = bulkText
      .split(/\n\s*\n+/)
      .map((b) =>
        b
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean)
      )
      .filter((lines) => lines.length >= minLines);

    if (blocks.length === 0) {
      setFormError(
        bulkMode === 'tf'
          ? 'صيغة الاستيراد غير مكتملة: اكتب العبارة في سطر ثم صح وخطأ في سطرين وضع * قبل الإجابة الصحيحة، واترك سطراً فارغاً بين كل سؤال.'
          : 'صيغة الاستيراد غير مكتملة: اكتب السؤال في سطر ثم 4 اختيارات وضع * قبل الإجابة الصحيحة، واترك سطراً فارغاً بين كل سؤال.'
      );
      return;
    }

    const parsed: QuizQuestion[] = [];
    const remainingSlots = FIELD_LIMITS.EXAM_QUESTIONS_MAX - questions.length;
    const optEnd = bulkMode === 'tf' ? 3 : 5;
    const explIdx = bulkMode === 'tf' ? 3 : 5;

    for (let i = 0; i < blocks.length && parsed.length < remainingSlots; i++) {
      const lines = blocks[i];
      const qLine = lines[0].replace(/^\d+[.)-]\s*/, '').trim();
      const rawChoices = lines.slice(1, optEnd);
      let correctIndex = 0;
      const cleanChoices = rawChoices.map((choice, cIdx) => {
        if (choice.startsWith('*')) {
          correctIndex = cIdx;
          return choice.slice(1).trim();
        }
        return choice.replace(/^[أبجدABCDabcd][.)-]\s*/, '').trim();
      });
      const explLine = lines[explIdx]
        ? lines[explIdx].replace(/^التفسير:\s*/, '').trim()
        : '';

      if (qLine && cleanChoices.every((c) => c.length > 0)) {
        parsed.push({
          id: `cq_bulk_${Date.now()}_${i}`,
          question: qLine.slice(0, 600),
          options: cleanChoices.map((c) => c.slice(0, 260)),
          correctIndex,
          explanation: explLine.slice(0, 600),
        });
      }
    }

    if (parsed.length === 0) {
      setFormError('تعذر استخراج أسئلة صالحة من النص المدخل.');
      return;
    }
    setQuestions((prev) => [...prev, ...parsed]);
    setBulkText('');
    setShowBulkImport(false);
    setStatusMessage(`تم استيراد ${parsed.length} سؤالاً إلى قائمة الامتحان. اضغط «حفظ ونشر الامتحان».`);
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    setStatusError('');
    setStatusMessage('');

    const cleanTitle = title.trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);
    const cleanInstructions = instructions.trim().slice(0, FIELD_LIMITS.EXAM_INSTRUCTIONS_MAX);
    const cleanTime = Math.max(
      FIELD_LIMITS.EXAM_TIME_MIN,
      Math.min(FIELD_LIMITS.EXAM_TIME_MAX, Math.round(Number(timeLimitMinutes) || 20))
    );

    const selectedSubjectObj =
      curriculumSubjectId !== CUSTOM_SUBJECT_VALUE
        ? availableSubjects.find((s) => s.id === curriculumSubjectId)
        : undefined;

    const finalSubjectId = (
      selectedSubjectObj ? selectedSubjectObj.id : 'custom'
    ).slice(0, FIELD_LIMITS.CURRICULUM_SUBJECT_ID_MAX);

    const finalSubjectName = (
      selectedSubjectObj ? selectedSubjectObj.name : customSubjectName.trim()
    ).slice(0, FIELD_LIMITS.BOOK_SUBJECT_MAX);

    if (finalSubjectName.length < 2) {
      setFormError('يرجى اختيار المادة الدراسية أو كتابة اسمها.');
      return;
    }
    if (cleanTitle.length < FIELD_LIMITS.EXAM_TITLE_MIN) {
      setFormError('يرجى كتابة عنوان واضح للامتحان.');
      return;
    }

    const cleanQuestions = sanitizeQuestions(questions);
    if (cleanQuestions.length < 1) {
      setFormError('يجب إضافة سؤال واحد على الأقل قبل حفظ الامتحان.');
      return;
    }

    setSaving(true);
    try {
      if (editingExam) {
        const path = `curriculumExams/${editingExam.id}`;
        await updateDoc(doc(db, 'curriculumExams', editingExam.id), {
          academicYear,
          semester,
          department,
          curriculumSubjectId: finalSubjectId,
          subjectName: finalSubjectName,
          title: cleanTitle,
          instructions: cleanInstructions,
          timeLimitMinutes: cleanTime,
          active,
          questionCount: cleanQuestions.length,
          questions: cleanQuestions,
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          logFirestoreError(err, OperationType.UPDATE, path);
          throw err;
        });
        setStatusMessage(`تم تحديث امتحان «${cleanTitle}» (${cleanQuestions.length} سؤالاً) بنجاح.`);
      } else {
        const examId = `cex_${academicYear}_${semester}_${Date.now()}`;
        const path = `curriculumExams/${examId}`;
        await setDoc(doc(db, 'curriculumExams', examId), {
          id: examId,
          academicYear,
          semester,
          department,
          curriculumSubjectId: finalSubjectId,
          subjectName: finalSubjectName,
          title: cleanTitle,
          instructions: cleanInstructions,
          timeLimitMinutes: cleanTime,
          active,
          questionCount: cleanQuestions.length,
          questions: cleanQuestions,
          createdByUid: firebaseUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => {
          logFirestoreError(err, OperationType.CREATE, path);
          throw err;
        });

        if (active) {
          await publishPlatformNotification({
            type: 'exam',
            title: `امتحان جديد: ${cleanTitle}`,
            body: `تمت إضافة امتحان في مادة ${finalSubjectName} (${ACADEMIC_YEAR_LABELS[academicYear]} · ${SEMESTER_LABELS[semester]} · ${cleanQuestions.length} سؤالاً · ${cleanTime} دقيقة).`,
            subjectId: 'all',
            academicYear,
            semester,
            department,
            targetPage: 'home',
            createdByUid: firebaseUid,
          });
        }
        setStatusMessage(`تم نشر امتحان «${cleanTitle}» لطلاب ${ACADEMIC_YEAR_LABELS[academicYear]} بنجاح.`);
      }

      setShowForm(false);
      setEditingExam(null);
    } catch (err) {
      setFormError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ الامتحان. تأكد من صلاحية حسابك.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (exam: CurriculumExamRecord) => {
    setStatusError('');
    setStatusMessage('');
    setTogglingExamId(exam.id);
    const nextActive = !exam.active;
    try {
      await updateDoc(doc(db, 'curriculumExams', exam.id), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      setStatusMessage(
        nextActive
          ? `تم تفعيل امتحان «${exam.title}» وإظهاره للطلاب.`
          : `تم إخفاء امتحان «${exam.title}» مؤقتاً عن الطلاب.`
      );
    } catch (err) {
      logFirestoreError(err, OperationType.UPDATE, `curriculumExams/${exam.id}`);
      setStatusError(getFriendlyFirestoreErrorMessage(err, 'تعذر تغيير حالة الامتحان.'));
    } finally {
      setTogglingExamId(null);
    }
  };

  const handleDeleteExam = async (examId: string) => {
    setStatusError('');
    setStatusMessage('');
    setDeletingExamId(examId);
    try {
      await deleteDoc(doc(db, 'curriculumExams', examId));
      setConfirmDeleteExamId(null);
      if (editingExam?.id === examId) {
        setShowForm(false);
        setEditingExam(null);
      }
      setStatusMessage('تم حذف الامتحان بنجاح.');
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, `curriculumExams/${examId}`);
      setStatusError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الامتحان.'));
    } finally {
      setDeletingExamId(null);
    }
  };

  const openResultsModal = async (exam: CurriculumExamRecord) => {
    setResultsExam(exam);
    setExamResultsList([]);
    setResultsError('');
    setLoadingResults(true);
    try {
      const q = query(
        collection(db, 'curriculumExamResults'),
        where('examId', '==', exam.id),
        limit(100)
      );
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => d.data() as CurriculumExamResultRecord);
      list.sort((a, b) => timestampToMs(b.createdAt) - timestampToMs(a.createdAt));
      setExamResultsList(list);
    } catch (err) {
      logFirestoreError(err, OperationType.LIST, 'curriculumExamResults');
      setResultsError(getFriendlyFirestoreErrorMessage(err, 'تعذر تحميل نتائج الطلاب لهذا الامتحان.'));
    } finally {
      setLoadingResults(false);
    }
  };

  const handleDeleteResult = async (resultId: string) => {
    const ok = await confirm({
      title: 'حذف درجة الطالب',
      message: 'هل أنت متأكد أنك تريد حذف نتيجة هذا الطالب نهائياً من السجل؟',
      confirmText: 'نعم، احذف النتيجة',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    setDeletingResultId(resultId);
    try {
      await deleteDoc(doc(db, 'curriculumExamResults', resultId));
      setExamResultsList((prev) => prev.filter((r) => r.id !== resultId));
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, `curriculumExamResults/${resultId}`);
      setResultsError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف النتيجة.'));
    } finally {
      setDeletingResultId(null);
    }
  };

  const avgResultPercent =
    examResultsList.length > 0
      ? Math.round(examResultsList.reduce((acc, r) => acc + r.percentage, 0) / examResultsList.length)
      : 0;

  return (
    <div className="space-y-5 min-w-0">
      {/* Header & Controls Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400 shrink-0" />
              امتحانات {ACADEMIC_YEAR_LABELS[academicYear]} ({yearExams.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              أنشئ امتحانات مخصصة لكل مادة ولكل ترم وشعبة — تظهر تلقائياً فقط لطلاب {ACADEMIC_YEAR_LABELS[academicYear]} داخل بطاقة المادة.
            </p>
          </div>

          <button
            type="button"
            onClick={() => openCreateForm(filterSemester === 'all' ? 'term1' : filterSemester)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            إضافة امتحان جديد
          </button>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="relative">
            <Search className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="ابحث باسم المادة أو عنوان الامتحان..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-9 pl-3 py-2 text-xs text-slate-900 dark:text-white"
            />
          </div>

          <select
            value={filterSemester}
            onChange={(e) => setFilterSemester(e.target.value as 'all' | SemesterId)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
          >
            <option value="all">كل الترمين (الأول + الثاني)</option>
            {SEMESTERS.map((s) => (
              <option key={s} value={s}>
                {SEMESTER_LABELS[s]}
              </option>
            ))}
          </select>

          <select
            value={filterDept}
            onChange={(e) => setFilterDept(e.target.value as 'all' | VideoDepartmentFilter)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white"
          >
            <option value="all">كل الشعب</option>
            <option value="mis">نظم معلومات الأعمال (BIS)</option>
            <option value="admin">علوم إداريه</option>
          </select>
        </div>

        {(statusMessage || statusError) && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold flex items-center justify-between gap-2 ${
              statusError
                ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {!statusError && <CheckCircle2 className="h-4 w-4 shrink-0" />}
              {statusError || statusMessage}
            </span>
            <button
              type="button"
              onClick={() => {
                setStatusMessage('');
                setStatusError('');
              }}
              className="text-current opacity-70 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Exam Form */}
      {showForm && (
        <form
          onSubmit={handleSaveExam}
          className="rounded-2xl border-2 border-[#0F2A5F]/25 dark:border-blue-800/60 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm space-y-5"
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              {editingExam
                ? `تعديل امتحان: ${editingExam.title}`
                : `إنشاء امتحان جديد لـ ${ACADEMIC_YEAR_LABELS[academicYear]}`}
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setEditingExam(null);
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
              إلغاء
            </button>
          </div>

          {/* Exam Metadata */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                الترم الدراسي
              </label>
              <select
                value={semester}
                onChange={(e) => setSemester(e.target.value as SemesterId)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white"
              >
                <option value="term1">الترم الأول</option>
                <option value="term2">الترم الثاني</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                الشعبة المستهدفة
              </label>
              <select
                value={department}
                onChange={(e) => setDepartment(e.target.value as VideoDepartmentFilter)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white"
              >
                <option value="all">الشعبتين معاً (نظم + علوم إداريه)</option>
                <option value="mis">نظم معلومات الأعمال (BIS)</option>
                <option value="admin">علوم إداريه</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                المادة الدراسية
              </label>
              <select
                value={curriculumSubjectId}
                onChange={(e) => setCurriculumSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm font-semibold text-slate-900 dark:text-white"
              >
                {availableSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.code})
                  </option>
                ))}
                <option value={CUSTOM_SUBJECT_VALUE}>+ اسم مادة أخرى يدوياً</option>
              </select>
            </div>
          </div>

          {curriculumSubjectId === CUSTOM_SUBJECT_VALUE && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                اسم المادة الدراسية
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.BOOK_SUBJECT_MAX}
                value={customSubjectName}
                onChange={(e) => setCustomSubjectName(e.target.value)}
                placeholder="مثال: محاسبة التكاليف"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-6">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                عنوان الامتحان
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.EXAM_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: اختبار منتصف الترم — الفصل الأول والثاني"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                المدة (بالدقائق)
              </label>
              <input
                type="number"
                min={FIELD_LIMITS.EXAM_TIME_MIN}
                max={FIELD_LIMITS.EXAM_TIME_MAX}
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-mono-num text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-3 flex items-end">
              <label className="w-full inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="h-4 w-4 accent-[#0F2A5F]"
                />
                <span>{active ? 'مفعل وظاهر للطلاب' : 'مخفي (مسودة)'}</span>
              </label>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              تعليمات الامتحان (اختياري)
            </label>
            <input
              type="text"
              maxLength={FIELD_LIMITS.EXAM_INSTRUCTIONS_MAX}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="مثال: اقرأ السؤال جيداً، يُسمح بمحاولة متكررة للمراجعة والتدريب."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
            />
          </div>

          {/* Question Builder Section */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  أسئلة الامتحان ({questions.length} / {FIELD_LIMITS.EXAM_QUESTIONS_MAX})
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  أضف أسئلة اختيار من متعدد أو صح وغلط، أو استخدم الاستيراد السريع لإضافة دفعة أسئلة مرة واحدة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkImport((prev) => !prev)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
              >
                <FileUp className="h-3.5 w-3.5" />
                {showBulkImport ? 'إخفاء الاستيراد النصي' : 'استيراد دفعة أسئلة'}
              </button>
            </div>

            {showBulkImport && (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/70 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    نوع الأسئلة المستوردة:
                  </span>
                  <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setBulkMode('mcq')}
                      className={`rounded-md px-3 py-1 ${
                        bulkMode === 'mcq' ? 'bg-[#0F2A5F] text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      اختيار من متعدد
                    </button>
                    <button
                      type="button"
                      onClick={() => setBulkMode('tf')}
                      className={`rounded-md px-3 py-1 ${
                        bulkMode === 'tf' ? 'bg-[#0F2A5F] text-white' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      صح وغلط
                    </button>
                  </div>
                </div>
                <textarea
                  rows={6}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={
                    bulkMode === 'tf'
                      ? 'العبارة الأولى هنا\n*صح\nخطأ\nالتفسير: سبب الإجابة\n\nالعبارة الثانية هنا\nصح\n*خطأ'
                      : 'نص السؤال هنا\nالاختيار الأول\n*الاختيار الصحيح\nالاختيار الثالث\nالاختيار الرابع\nالتفسير: سبب الإجابة'
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleBulkImport}
                  className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700"
                >
                  استخراج وإضافة الأسئلة
                </button>
              </div>
            )}

            {/* Add single question box */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  إضافة سؤال جديد
                </span>
                <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => handleSwitchQType('mcq')}
                    className={`rounded-md px-3 py-1 ${
                      qType === 'mcq' ? 'bg-[#0F2A5F] text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    اختيار من متعدد (4)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchQType('tf')}
                    className={`rounded-md px-3 py-1 ${
                      qType === 'tf' ? 'bg-[#0F2A5F] text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    صح وغلط (2)
                  </button>
                </div>
              </div>

              <textarea
                rows={2}
                value={newQText}
                onChange={(e) => setNewQText(e.target.value)}
                placeholder="اكتب نص السؤال هنا..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white"
              />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {newOpts.map((opt, idx) => (
                  <div key={idx} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        الاختيار ({OPTION_LETTERS[idx]})
                      </label>
                      <label className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                        <input
                          type="radio"
                          name="newCurQCorrect"
                          checked={newCorrectIdx === idx}
                          onChange={() => setNewCorrectIdx(idx)}
                        />
                        الإجابة الصحيحة
                      </label>
                    </div>
                    <input
                      type="text"
                      value={opt}
                      onChange={(e) => {
                        const next = [...newOpts];
                        next[idx] = e.target.value;
                        setNewOpts(next);
                      }}
                      placeholder={qType === 'tf' ? (idx === 0 ? 'صح' : 'خطأ') : `الاختيار ${OPTION_LETTERS[idx]}`}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                ))}
              </div>

              <input
                type="text"
                value={newExplanation}
                onChange={(e) => setNewExplanation(e.target.value)}
                placeholder="شرح وتفسير الإجابة الصحيحة (يظهر للطالب بعد التسليم — اختياري)"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />

              <button
                type="button"
                onClick={handleAddSingleQuestion}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" />
                إضافة السؤال إلى الامتحان
              </button>
            </div>

            {/* Existing added questions list */}
            {questions.length > 0 && (
              <div className="space-y-2.5 max-h-[420px] overflow-y-auto pl-1">
                {questions.map((q, idx) => {
                  const isEditingQ = editingQuestionId === q.id;
                  return (
                    <div
                      key={q.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                            <span className="font-mono-num text-[#0F2A5F] dark:text-blue-400 ml-1.5">
                              {idx + 1}.
                            </span>
                            {q.question}
                          </p>
                          {!isEditingQ && (
                            <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                              {q.options.map((opt, optIdx) => (
                                <div
                                  key={optIdx}
                                  className={`rounded-lg px-2 py-1 ${
                                    q.correctIndex === optIdx
                                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-bold'
                                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  }`}
                                >
                                  {OPTION_LETTERS[optIdx]}) {opt}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingQuestionId(isEditingQ ? null : q.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                            title="تعديل"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50"
                            title="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {isEditingQ && (
                        <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                          <textarea
                            rows={2}
                            value={q.question}
                            onChange={(e) => handleUpdateQuestion(q.id, { question: e.target.value })}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {q.options.map((opt, optIdx) => (
                              <div key={optIdx} className="flex items-center gap-1.5">
                                <input
                                  type="radio"
                                  name={`edit_cor_${q.id}`}
                                  checked={q.correctIndex === optIdx}
                                  onChange={() => handleUpdateQuestion(q.id, { correctIndex: optIdx })}
                                />
                                <input
                                  type="text"
                                  value={opt}
                                  onChange={(e) => handleUpdateOption(q.id, optIdx, e.target.value)}
                                  className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                                />
                              </div>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={q.explanation}
                            onChange={(e) => handleUpdateQuestion(q.id, { explanation: e.target.value })}
                            placeholder="شرح الإجابة..."
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {formError && (
            <p className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs font-semibold text-red-700 dark:text-red-300">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-6 py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {saving ? 'جاري الحفظ...' : editingExam ? 'حفظ تعديلات الامتحان' : 'حفظ ونشر الامتحان'}
            </button>
          </div>
        </form>
      )}

      {/* Existing Exams List */}
      {yearExams.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-8 text-center space-y-3">
          <ClipboardCheck className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
            لا توجد امتحانات مضافة لـ {ACADEMIC_YEAR_LABELS[academicYear]} حتى الآن
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            اضغط على «إضافة امتحان جديد» لاختيار المادة والترم وكتابة الأسئلة ليظهر الامتحان فوراً للطلاب.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {yearExams.map((exam) => (
            <div
              key={exam.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5 shadow-sm flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold">
                  <div className="flex flex-wrap items-center gap-1.5 text-slate-500 dark:text-slate-400">
                    <span className="text-[#0F2A5F] dark:text-blue-400">
                      {SEMESTER_LABELS[exam.semester]}
                    </span>
                    <span>·</span>
                    <span>{DEPARTMENT_SHORT_LABELS[exam.department]}</span>
                  </div>
                  <span
                    className={`rounded-lg px-2 py-0.5 text-[10px] font-extrabold ${
                      exam.active
                        ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {exam.active ? 'مفعل للطلاب' : 'مخفي'}
                  </span>
                </div>

                <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                  {exam.subjectName}
                </p>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  {exam.title}
                </h3>
                {exam.instructions && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                    {exam.instructions}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                  <span>{exam.questionCount || exam.questions?.length || 0} سؤالاً</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    {exam.timeLimitMinutes} دقيقة
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => openEditForm(exam)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  تعديل
                </button>

                <button
                  type="button"
                  onClick={() => void openResultsModal(exam)}
                  className="inline-flex items-center gap-1 rounded-xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/70 dark:bg-indigo-950/40 px-3 py-1.5 text-xs font-bold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  النتائج
                </button>

                <button
                  type="button"
                  disabled={togglingExamId === exam.id}
                  onClick={() => void handleToggleActive(exam)}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                >
                  {exam.active ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {exam.active ? 'إخفاء' : 'تفعيل'}
                </button>

                {confirmDeleteExamId === exam.id ? (
                  <div className="flex items-center gap-1.5 mr-auto">
                    <button
                      type="button"
                      disabled={deletingExamId === exam.id}
                      onClick={() => void handleDeleteExam(exam.id)}
                      className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      {deletingExamId === exam.id ? 'جاري...' : 'تأكيد'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteExamId(null)}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteExamId(exam.id)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 mr-auto"
                    title="حذف الامتحان"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Results Drawer / Modal */}
      {resultsExam && (
        <div
          className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm p-0 sm:p-4"
          dir="rtl"
          onClick={(e) => {
            if (e.target === e.currentTarget) setResultsExam(null);
          }}
        >
          <div className="w-full max-w-3xl max-h-[85dvh] flex flex-col rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 p-5">
              <div>
                <p className="text-xs font-bold text-amber-700 dark:text-amber-400">
                  {resultsExam.subjectName} · {SEMESTER_LABELS[resultsExam.semester]}
                </p>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  نتائج الطلاب: {resultsExam.title}
                </h3>
                {!loadingResults && examResultsList.length > 0 && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-num">
                    عدد المحاولات: {examResultsList.length} · متوسط النتيجة: {avgResultPercent}%
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setResultsExam(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {loadingResults ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  جاري تحميل النتائج...
                </div>
              ) : resultsError ? (
                <p className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-4 text-xs font-semibold text-red-700 dark:text-red-300">
                  {resultsError}
                </p>
              ) : examResultsList.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  لم يؤدِ أي طالب هذا الامتحان حتى الآن.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-2 font-semibold">الطالب</th>
                        <th className="py-2.5 px-2 font-semibold">الشعبة</th>
                        <th className="py-2.5 px-2 font-semibold">الدرجة</th>
                        <th className="py-2.5 px-2 font-semibold">النسبة</th>
                        <th className="py-2.5 px-2 font-semibold">الزمن</th>
                        <th className="py-2.5 px-2 font-semibold">التاريخ</th>
                        <th className="py-2.5 px-2 font-semibold">حذف</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {examResultsList.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 px-2 font-bold text-slate-900 dark:text-white">
                            {r.studentName}
                          </td>
                          <td className="py-2.5 px-2 text-slate-600 dark:text-slate-300">
                            {DEPARTMENT_SHORT_LABELS[r.department]}
                          </td>
                          <td className="py-2.5 px-2 font-mono-num font-bold">
                            {r.correctAnswers}/{r.totalQuestions}
                          </td>
                          <td className="py-2.5 px-2 font-mono-num font-bold">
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
                          <td className="py-2.5 px-2 font-mono-num text-slate-500 whitespace-nowrap">
                            {Math.floor(r.durationSeconds / 60)} د {r.durationSeconds % 60} ث
                          </td>
                          <td className="py-2.5 px-2 font-mono-num text-slate-500 whitespace-nowrap">
                            {formatArabicDateTime(r.createdAt)}
                          </td>
                          <td className="py-2.5 px-2">
                            <button
                              type="button"
                              disabled={deletingResultId === r.id}
                              onClick={() => void handleDeleteResult(r.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-40"
                              title="حذف المحاولة"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
