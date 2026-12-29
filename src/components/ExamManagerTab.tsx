import React, { useEffect, useMemo, useState } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  FileUp,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  ACADEMIC_YEARS,
  SEMESTER_LABELS,
  SEMESTERS,
} from '../data/curriculum';
import { getCurriculumSubjectContent } from '../data/curriculumContent';
import { getSubjectsForYearTermDept } from '../lib/curriculumScope';
import { COURSE_MAP, COURSES, DIFFICULTY_LABELS } from '../data/subjects';
import { getExamConfigId, QUIZ_DIFFICULTIES, sanitizeExamQuestions } from '../lib/examConfig';
import {
  buildDefaultUpdatedQuizBank,
  getFullSubjectPool,
  getSubjectTotalPoolCount,
  getTotalPlatformBankCount,
  replaceAllSubjectsQuestionsInFirestore,
  replaceSingleLevelQuestionsInFirestore,
  replaceSubjectQuestionsInFirestore,
} from '../lib/questionBankRotator';
import {
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { useConfirm } from './ConfirmDialog';
import { publishPlatformNotification } from '../lib/notifications';
import {
  AcademicYearId,
  CurriculumExamRecord,
  ExamConfigRecord,
  QuizDifficulty,
  QuizQuestion,
  SemesterId,
  SubjectId,
} from '../types';
import { CurriculumExamManager } from './CurriculumExamManager';

interface ExamManagerTabProps {
  firebaseUid: string;
  examConfigs: Record<string, ExamConfigRecord>;
  curriculumExams?: CurriculumExamRecord[];
}

const OPTION_LETTERS = ['أ', 'ب', 'ج', 'د'];
const COUNT_PRESETS = [10, 20, 30, 50, 80, 100];

export const ExamManagerTab: React.FC<ExamManagerTabProps> = ({
  firebaseUid,
  examConfigs,
  curriculumExams = [],
}) => {
  const confirm = useConfirm();
  const [selectedYear, setSelectedYear] = useState<AcademicYearId>('first');
  const [selectedTermOverview, setSelectedTermOverview] = useState<SemesterId>('term1');
  const [year1Mode, setYear1Mode] = useState<'interactive' | 'custom'>('interactive');
  const [selectedSubject, setSelectedSubject] = useState<SubjectId>('law');
  const [selectedDifficulty, setSelectedDifficulty] = useState<QuizDifficulty>('easy');

  const examId = getExamConfigId(selectedSubject, selectedDifficulty);
  const baseCourse = COURSE_MAP[selectedSubject];
  const baseQuiz = baseCourse.quizzes[selectedDifficulty];
  const activeOverride = examConfigs[examId];

  const [title, setTitle] = useState(baseQuiz.title);
  const [subtitle, setSubtitle] = useState(baseQuiz.subtitle);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(baseQuiz.timeLimitMinutes);
  const [questionCount, setQuestionCount] = useState(baseQuiz.questions.length);
  const [questions, setQuestions] = useState<QuizQuestion[]>(baseQuiz.questions);

  const [questionSearch, setQuestionSearch] = useState('');
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showBulkImport, setShowBulkImport] = useState(false);
  const [bulkText, setBulkText] = useState('');

  const isTrueFalseLevel =
    selectedDifficulty === 'tf_small' || selectedDifficulty === 'tf_large';

  // New question draft state
  const [newQText, setNewQText] = useState('');
  const [newOpts, setNewOpts] = useState<string[]>(['', '', '', '']);
  const [newCorrectIdx, setNewCorrectIdx] = useState(0);
  const [newExplanation, setNewExplanation] = useState('');

  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [refreshMode, setRefreshMode] = useState<'none' | 'level' | 'subject' | 'all'>('none');
  const [confirmRefreshMode, setConfirmRefreshMode] = useState<'none' | 'level' | 'subject' | 'all'>('none');
  const [refreshProgress, setRefreshProgress] = useState<{ done: number; total: number; name: string } | null>(null);
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  const totalPlatformBank = useMemo(() => getTotalPlatformBankCount(), []);
  const subjectPoolTotal = useMemo(() => getSubjectTotalPoolCount(selectedSubject), [selectedSubject]);
  const subjectMcqPoolCount = useMemo(() => getFullSubjectPool(selectedSubject, 'mcq').length, [selectedSubject]);
  const subjectTfPoolCount = useMemo(() => getFullSubjectPool(selectedSubject, 'tf').length, [selectedSubject]);

  useEffect(() => {
    const sourceOverride = examConfigs[examId];
    const sourceQuiz = buildDefaultUpdatedQuizBank(
      selectedSubject,
      COURSE_MAP[selectedSubject].quizzes[selectedDifficulty]
    );

    if (sourceOverride) {
      setTitle(sourceOverride.title);
      setSubtitle(sourceOverride.subtitle);
      setTimeLimitMinutes(sourceOverride.timeLimitMinutes);
      setQuestionCount(sourceOverride.questionCount);
      setQuestions(
        sourceOverride.questions.length > 0 ? sourceOverride.questions : sourceQuiz.questions
      );
    } else {
      setTitle(sourceQuiz.title);
      setSubtitle(sourceQuiz.subtitle);
      setTimeLimitMinutes(sourceQuiz.timeLimitMinutes);
      setQuestionCount(sourceQuiz.questions.length);
      setQuestions(sourceQuiz.questions);
    }

    setNewOpts(
      selectedDifficulty === 'tf_small' || selectedDifficulty === 'tf_large'
        ? ['صح', 'خطأ']
        : ['', '', '', '']
    );
    setNewCorrectIdx(0);
    setEditingQuestionId(null);
    setConfirmReset(false);
    setConfirmRefreshMode('none');
    setSaveMessage('');
    setSaveError('');
  }, [examId, selectedSubject, selectedDifficulty, examConfigs]);

  const filteredQuestions = useMemo(() => {
    const q = questionSearch.trim().toLowerCase();
    return questions
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => {
        if (!q) return true;
        return (
          item.question.toLowerCase().includes(q) ||
          item.options.some((opt) => opt.toLowerCase().includes(q)) ||
          item.explanation.toLowerCase().includes(q)
        );
      });
  }, [questions, questionSearch]);

  const handleUpdateQuestion = (qId: string, patch: Partial<QuizQuestion>) => {
    setQuestions((prev) =>
      prev.map((q) => (q.id === qId ? { ...q, ...patch } : q))
    );
    setSaveMessage('');
  };

  const handleUpdateOption = (qId: string, optIndex: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== qId) return q;
        const nextOpts = [...q.options];
        nextOpts[optIndex] = value;
        return { ...q, options: nextOpts };
      })
    );
    setSaveMessage('');
  };

  const handleDeleteQuestion = async (qId: string) => {
    setSaveError('');
    if (questions.length <= 1) {
      setSaveError('يجب أن يحتوي كل مستوى على سؤال واحد على الأقل.');
      return;
    }
    const ok = await confirm({
      title: 'حذف السؤال',
      message: 'هل أنت متأكد أنك تريد حذف هذا السؤال من بنك الأسئلة؟',
      confirmText: 'نعم، احذف',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    setQuestions((prev) => prev.filter((q) => q.id !== qId));
    if (editingQuestionId === qId) {
      setEditingQuestionId(null);
    }
    setSaveMessage('');
  };

  const handleAddSingleQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    setSaveMessage('');

    if (questions.length >= FIELD_LIMITS.EXAM_QUESTIONS_MAX) {
      setSaveError('تم الوصول للحد الأقصى (100 سؤال في المستوى الواحد).');
      return;
    }

    const cleanQuestion = newQText.trim();
    if (cleanQuestion.length < 3) {
      setSaveError('يرجى كتابة نص السؤال بشكل واضح.');
      return;
    }
    if (newOpts.some((opt) => !opt.trim())) {
      setSaveError(
        isTrueFalseLevel
          ? 'يرجى كتابة نص خياري صح وخطأ.'
          : 'يرجى كتابة جميع الاختيارات الأربعة للسؤال.'
      );
      return;
    }

    const added: QuizQuestion = {
      id: `q_custom_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      question: cleanQuestion.slice(0, 600),
      options: newOpts.map((o) => o.trim().slice(0, 260)),
      correctIndex: Math.max(0, Math.min(newOpts.length - 1, newCorrectIdx)),
      explanation: newExplanation.trim().slice(0, 600),
    };

    const nextList = [...questions, added];
    setQuestions(nextList);
    if (questionCount < nextList.length && questionCount === questions.length) {
      setQuestionCount(Math.min(FIELD_LIMITS.EXAM_QUESTIONS_MAX, nextList.length));
    }
    setNewQText('');
    setNewOpts(isTrueFalseLevel ? ['صح', 'خطأ'] : ['', '', '', '']);
    setNewCorrectIdx(0);
    setNewExplanation('');
    setShowAddForm(false);
    setSaveMessage('تمت إضافة السؤال إلى القائمة. اضغط «حفظ ونشر التحديثات» لاعتماده للطلاب.');
  };

  const handleImportFromSubjectPool = () => {
    setSaveError('');
    setSaveMessage('');

    const existingTexts = new Set(questions.map((q) => q.question.trim().toLowerCase()));
    const fullPool = getFullSubjectPool(selectedSubject, isTrueFalseLevel ? 'tf' : 'mcq');
    const pool: QuizQuestion[] = [];

    for (const candidate of fullPool) {
      const key = candidate.question.trim().toLowerCase();
      if (!existingTexts.has(key)) {
        existingTexts.add(key);
        pool.push({
          ...candidate,
          id: FIELD_LIMITS.ID_PATTERN.test(candidate.id)
            ? candidate.id
            : `q_pool_${Date.now()}_${pool.length}`,
        });
      }
    }

    const remainingSpace = FIELD_LIMITS.EXAM_QUESTIONS_MAX - questions.length;
    const needed = Math.max(1, questionCount - questions.length);
    const toAdd = pool.slice(0, Math.min(remainingSpace, needed));

    if (toAdd.length === 0) {
      setSaveError('جميع أسئلة بنك هذه المادة مضافة بالفعل، يمكنك إضافة أسئلة جديدة يدوياً أو بالاستيراد النصي.');
      return;
    }

    setQuestions((prev) => [...prev, ...toAdd]);
    setSaveMessage(
      `تم جلب ${toAdd.length} سؤالاً جديداً من بنك المادة (${fullPool.length} سؤالاً)! اضغط «حفظ ونشر التحديثات» لحفظها.`
    );
  };

  const handleBulkImport = () => {
    setSaveError('');
    setSaveMessage('');

    const minLines = isTrueFalseLevel ? 3 : 5;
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
      setSaveError(
        isTrueFalseLevel
          ? 'صيغة الاستيراد غير مكتملة. اكتب العبارة في سطر ثم صح وخطأ في سطرين (وضع * قبل الإجابة الصحيحة) واترك سطراً فارغاً بين كل سؤال.'
          : 'صيغة الاستيراد غير مكتملة. اكتب السؤال في سطر ثم 4 اختيارات (وضع * قبل الإجابة الصحيحة) واترك سطراً فارغاً بين كل سؤال.'
      );
      return;
    }

    const parsed: QuizQuestion[] = [];
    const remainingSlots = FIELD_LIMITS.EXAM_QUESTIONS_MAX - questions.length;
    const optionSliceEnd = isTrueFalseLevel ? 3 : 5;
    const explanationIdx = isTrueFalseLevel ? 3 : 5;

    for (let i = 0; i < blocks.length && parsed.length < remainingSlots; i++) {
      const lines = blocks[i];
      const qLine = lines[0].replace(/^\d+[.)-]\s*/, '').trim();
      const rawChoices = lines.slice(1, optionSliceEnd);
      let correctIndex = 0;
      const cleanChoices = rawChoices.map((choice, cIdx) => {
        if (choice.startsWith('*')) {
          correctIndex = cIdx;
          return choice.slice(1).trim();
        }
        return choice.replace(/^[أبجدABCDabcd][.)-]\s*/, '').trim();
      });

      const explanationLine = lines[explanationIdx]
        ? lines[explanationIdx].replace(/^التفسير:\s*/, '').trim()
        : '';

      if (qLine && cleanChoices.every((c) => c.length > 0)) {
        parsed.push({
          id: `q_bulk_${Date.now()}_${i}`,
          question: qLine.slice(0, 600),
          options: cleanChoices.map((c) => c.slice(0, 260)),
          correctIndex,
          explanation: explanationLine.slice(0, 600),
        });
      }
    }

    if (parsed.length === 0) {
      setSaveError('تعذر استخراج أي أسئلة صالحة من النص المدخل.');
      return;
    }

    setQuestions((prev) => [...prev, ...parsed]);
    setBulkText('');
    setShowBulkImport(false);
    setSaveMessage(
      `تم استيراد ${parsed.length} سؤالاً بنجاح! اضغط «حفظ ونشر التحديثات» لاعتماد التعديلات.`
    );
  };

  const handleSaveExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError('');
    setSaveMessage('');

    const cleanTitle = title.trim().slice(0, FIELD_LIMITS.EXAM_TITLE_MAX);
    const cleanSubtitle = subtitle.trim().slice(0, FIELD_LIMITS.EXAM_SUBTITLE_MAX);
    const cleanTime = Math.max(
      FIELD_LIMITS.EXAM_TIME_MIN,
      Math.min(FIELD_LIMITS.EXAM_TIME_MAX, Math.round(Number(timeLimitMinutes) || 20))
    );
    const cleanQuestions = sanitizeExamQuestions(questions, selectedDifficulty);

    if (cleanTitle.length < FIELD_LIMITS.EXAM_TITLE_MIN) {
      setSaveError('يرجى كتابة عنوان واضح للاختبار.');
      return;
    }
    if (cleanQuestions.length < FIELD_LIMITS.EXAM_QUESTIONS_MIN) {
      setSaveError('يجب أن يحتوي الاختبار على سؤال واحد على الأقل.');
      return;
    }

    const cleanCount = Math.max(
      FIELD_LIMITS.EXAM_QUESTIONS_MIN,
      Math.min(
        FIELD_LIMITS.EXAM_QUESTIONS_MAX,
        Math.round(Number(questionCount) || cleanQuestions.length)
      )
    );

    setSaving(true);
    const path = `examConfigs/${examId}`;
    try {
      await setDoc(doc(db, 'examConfigs', examId), {
        id: examId,
        subjectId: selectedSubject,
        difficulty: selectedDifficulty,
        title: cleanTitle,
        subtitle: cleanSubtitle,
        timeLimitMinutes: cleanTime,
        questionCount: cleanCount,
        questions: cleanQuestions,
        updatedByUid: firebaseUid,
        updatedAt: serverTimestamp(),
      });
      setQuestions(cleanQuestions);
      setQuestionCount(cleanCount);
      setTimeLimitMinutes(cleanTime);
      const effectiveVisible = Math.min(cleanCount, cleanQuestions.length);
      await publishPlatformNotification({
        type: 'exam',
        title: `تحديث اختبار: ${cleanTitle}`,
        body: `تم تحديث ${DIFFICULTY_LABELS[selectedDifficulty]} في مادة ${COURSE_MAP[selectedSubject].name} (${effectiveVisible} سؤالاً · ${cleanTime} دقيقة).`,
        subjectId: selectedSubject,
        department: 'all',
        targetPage: 'course',
        createdByUid: firebaseUid,
      });
      setSaveMessage(
        `تم حفظ وتحديث الاختبار فوراً لجميع الطلاب (${effectiveVisible} سؤالاً فعلياً من أصل ${cleanQuestions.length} في البنك).`
      );
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, path);
      setSaveError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ تعديلات الاختبار. تأكد من صلاحية حسابك.')
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    setSaveError('');
    setSaveMessage('');
    setResetting(true);
    const path = `examConfigs/${examId}`;
    try {
      await deleteDoc(doc(db, 'examConfigs', examId));
      setConfirmReset(false);
      setSaveMessage('تمت إعادة الاختبار إلى الإعدادات والأسئلة الافتراضية للمنصة.');
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setSaveError(getFriendlyFirestoreErrorMessage(err, 'تعذر استعادة الإعدادات الافتراضية.'));
    } finally {
      setResetting(false);
    }
  };

  const handleRefreshLevel = async () => {
    setSaveError('');
    setSaveMessage('');
    setRefreshMode('level');
    try {
      const res = await replaceSingleLevelQuestionsInFirestore(
        selectedSubject,
        selectedDifficulty,
        firebaseUid,
        examConfigs,
        questions
      );
      setQuestions(res.savedQuestions);
      setQuestionCount(res.count);
      setConfirmRefreshMode('none');
      setSaveMessage(
        `تم تحديث أسئلة «${DIFFICULTY_LABELS[selectedDifficulty]}» في ${baseCourse.name} فوراً (${res.newlyAddedCount} سؤالاً جديداً من أصل ${res.count}) وإرسال إشعار للطلاب.`
      );
    } catch (err) {
      setSaveError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر تحديث أسئلة هذا المستوى حالياً.')
      );
    } finally {
      setRefreshMode('none');
    }
  };

  const handleRefreshSubject = async () => {
    setSaveError('');
    setSaveMessage('');
    setRefreshMode('subject');
    try {
      const res = await replaceSubjectQuestionsInFirestore(
        selectedSubject,
        firebaseUid,
        examConfigs,
        { sendNotification: true }
      );
      setConfirmRefreshMode('none');
      setSaveMessage(
        `تم استبدال أسئلة مادة «${baseCourse.name}» بالكامل عبر جميع المستويات (${res.levelsUpdated} مستويات · ${res.totalQuestionsWritten} سؤالاً، منها ${res.distinctNewQuestions} سؤالاً جديداً مختلفاً) وإشعار الطلاب!`
      );
    } catch (err) {
      setSaveError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر تحديث أسئلة هذه المادة حالياً.')
      );
    } finally {
      setRefreshMode('none');
    }
  };

  const handleRefreshAllSubjects = async () => {
    setSaveError('');
    setSaveMessage('');
    setRefreshMode('all');
    setRefreshProgress({ done: 0, total: COURSES.length, name: COURSES[0].name });
    try {
      const res = await replaceAllSubjectsQuestionsInFirestore(
        firebaseUid,
        examConfigs,
        (done, total, name) => setRefreshProgress({ done, total, name })
      );
      setConfirmRefreshMode('none');
      setSaveMessage(
        `تم تحديث أسئلة جميع المواد (${res.totalSubjects} مواد · ${res.totalQuestionsWritten} سؤالاً فعالاً من بنك الـ ${totalPlatformBank} سؤال) وإرسال إشعار واحد للطلاب!`
      );
    } catch (err) {
      setSaveError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر تحديث أسئلة جميع المواد حالياً.')
      );
    } finally {
      setRefreshMode('none');
      setRefreshProgress(null);
    }
  };

  const isRefreshing = refreshMode !== 'none';

  const effectiveActiveCount = Math.min(
    Math.max(1, Math.min(100, Number(questionCount) || 1)),
    questions.length
  );

  const yearTermSubjects = useMemo(
    () => getSubjectsForYearTermDept(selectedYear, selectedTermOverview, 'all'),
    [selectedYear, selectedTermOverview]
  );

  const builtInQuestionsInTerm = useMemo(() => {
    if (selectedYear === 'first' && selectedTermOverview === 'term1') {
      return totalPlatformBank;
    }
    return yearTermSubjects.reduce(
      (sum, s) => sum + (getCurriculumSubjectContent(s.id)?.questionBank?.length || 0),
      0
    );
  }, [selectedYear, selectedTermOverview, yearTermSubjects, totalPlatformBank]);

  return (
    <div className="space-y-6 min-w-0">
      {/* 4 Academic Years × 2 Semesters Question Bank Hub */}
      <div className="rounded-3xl border border-[#007BFF]/15 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-black text-[#0F1E36] dark:text-white">
              بنك الأسئلة والامتحانات لكل فرقة دراسية (مقسمة على الترمين)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              اختر الفرقة الدراسية والترم للتحكم في بنك الأسئلة، عدد المواد، والامتحانات المخصصة لطلابها فقط.
            </p>
          </div>
          <span className="rounded-full bg-[#EBF5FF] dark:bg-blue-950/60 px-3.5 py-1.5 text-xs font-extrabold font-mono-num text-[#007BFF] dark:text-blue-300">
            {curriculumExams.length} امتحان مخصص
          </span>
        </div>

        {/* Year Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {ACADEMIC_YEARS.map((yr) => {
            const yrCount = curriculumExams.filter((e) => e.academicYear === yr).length;
            const t1Count = curriculumExams.filter((e) => e.academicYear === yr && e.semester === 'term1').length;
            const t2Count = curriculumExams.filter((e) => e.academicYear === yr && e.semester === 'term2').length;
            const isSelected = selectedYear === yr;
            return (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  setSelectedYear(yr);
                  if (yr === 'first' && selectedTermOverview === 'term2') {
                    setYear1Mode('custom');
                  }
                }}
                className={`rounded-2xl border px-3 py-3 text-center transition-all ${
                  isSelected
                    ? 'border-[#007BFF] bg-[#007BFF] text-white shadow-md'
                    : 'border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:border-[#007BFF]/40'
                }`}
              >
                <p className="text-xs sm:text-sm font-black">{ACADEMIC_YEAR_LABELS[yr]}</p>
                <p
                  className={`text-[10px] mt-1 font-mono-num font-bold ${
                    isSelected ? 'text-blue-100' : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  ت1: {t1Count} · ت2: {t2Count} ({yrCount} امتحان)
                </p>
              </button>
            );
          })}
        </div>

        {/* Term Switcher & Quick Built-in Bank Stats */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="inline-flex items-center gap-1 rounded-2xl bg-[#EBF5FF] dark:bg-slate-800 p-1">
            {SEMESTERS.map((sem) => (
              <button
                key={sem}
                type="button"
                onClick={() => {
                  setSelectedTermOverview(sem);
                  if (selectedYear === 'first') {
                    setYear1Mode(sem === 'term1' ? 'interactive' : 'custom');
                  }
                }}
                className={`rounded-xl px-4 py-2 text-xs font-extrabold transition-all ${
                  selectedTermOverview === sem
                    ? 'bg-[#0D3B8E] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {SEMESTER_LABELS[sem]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 px-3 py-1.5 text-emerald-700 dark:text-emerald-300 font-mono-num">
              {yearTermSubjects.length} مادة دراسية
            </span>
            <span className="rounded-full bg-[#C8ECFF] dark:bg-sky-950/70 px-3 py-1.5 text-[#0D3B8E] dark:text-sky-200 font-mono-num">
              {builtInQuestionsInTerm.toLocaleString('en-US')} سؤال جاهز بالبنك
            </span>
          </div>
        </div>

        {/* Built-in Subjects Question Bank Strip (for quick visibility) */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {yearTermSubjects.map((s) => {
            const count =
              selectedYear === 'first' && selectedTermOverview === 'term1' && s.interactiveSubjectId
                ? getSubjectTotalPoolCount(s.interactiveSubjectId)
                : getCurriculumSubjectContent(s.id)?.questionBank?.length || 0;
            return (
              <div
                key={s.id}
                className="shrink-0 rounded-2xl border border-slate-200/80 dark:border-slate-700 bg-[#F8FBFF] dark:bg-slate-800/60 px-3 py-2 text-xs flex items-center gap-2"
              >
                <span className="font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                  {s.name}
                </span>
                <span className="rounded-full bg-[#007BFF]/10 px-2 py-0.5 text-[10px] font-mono-num font-extrabold text-[#007BFF] dark:text-blue-300">
                  {count} س
                </span>
              </div>
            );
          })}
        </div>

        {selectedYear === 'first' && selectedTermOverview === 'term1' && (
          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setYear1Mode('interactive')}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                year1Mode === 'interactive'
                  ? 'bg-[#32B34A] text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              إدارة بنك الـ 1000 سؤال (5 مواد · ترم أول)
            </button>
            <button
              type="button"
              onClick={() => setYear1Mode('custom')}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition-colors ${
                year1Mode === 'custom'
                  ? 'bg-[#32B34A] text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              امتحانات مخصصة إضافية (الفرقة الأولى)
            </button>
          </div>
        )}
      </div>

      {selectedYear !== 'first' || year1Mode === 'custom' ? (
        <CurriculumExamManager
          firebaseUid={firebaseUid}
          academicYear={selectedYear}
          defaultSemester={selectedTermOverview}
          exams={curriculumExams}
        />
      ) : (
        <>
      {/* Global Question Bank Refresh Card (1,000 Unique Questions) */}
      <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900/70 bg-gradient-to-l from-indigo-50 via-white to-blue-50 dark:from-indigo-950/35 dark:via-[#0F172A] dark:to-blue-950/25 p-4 sm:p-6 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              تحديث الأسئلة واستبدال القديمة بالجديدة
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              يضم بنك المنصة الآن{' '}
              <strong className="font-mono-num text-[#0F2A5F] dark:text-blue-400">
                {totalPlatformBank.toLocaleString('en-US')}
              </strong>{' '}
              سؤال فريد (200 سؤال لكل مادة). اضغط على أحد الأزرار بالأسفل لإزالة الأسئلة القديمة ووضع أسئلة جديدة ومختلفة بترتيب خيارات متوازن فوراً لجميع الطلاب:
            </p>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-indigo-200/80 dark:border-indigo-800/70 bg-white/90 dark:bg-slate-900/70 px-4 py-2.5 shrink-0">
            <div className="text-center">
              <p className="font-mono-num text-lg font-extrabold text-indigo-700 dark:text-indigo-300">
                {totalPlatformBank.toLocaleString('en-US')}
              </p>
              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">إجمالي البنك</p>
            </div>
            <div className="h-8 w-px bg-slate-200 dark:bg-slate-700" />
            <div className="text-center">
              <p className="font-mono-num text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                {subjectPoolTotal}
              </p>
              <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                بنك {baseCourse.name}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {/* Action 1: Refresh Current Level */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between gap-3">
            <div>
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                تحديث المستوى الحالي فقط
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {baseCourse.name} · {DIFFICULTY_LABELS[selectedDifficulty]}
              </p>
            </div>
            {confirmRefreshMode === 'level' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => void handleRefreshLevel()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {refreshMode === 'level' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    'تأكيد الاستبدال'
                  )}
                </button>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => setConfirmRefreshMode('none')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => setConfirmRefreshMode('level')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 px-3 py-2 text-xs font-bold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                تبديل أسئلة هذا المستوى
              </button>
            )}
          </div>

          {/* Action 2: Refresh Whole Selected Subject */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 flex flex-col justify-between gap-3">
            <div>
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                تحديث مادة كاملة (6 مستويات)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {baseCourse.name} ({subjectMcqPoolCount} اختيار من متعدد · {subjectTfPoolCount} صح وغلط)
              </p>
            </div>
            {confirmRefreshMode === 'subject' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => void handleRefreshSubject()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-50"
                >
                  {refreshMode === 'subject' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    'تأكيد تحديث المادة'
                  )}
                </button>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => setConfirmRefreshMode('none')}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => setConfirmRefreshMode('subject')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#173B82] transition-colors disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                تحديث أسئلة {baseCourse.name}
              </button>
            )}
          </div>

          {/* Action 3: Refresh All 5 Subjects */}
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 flex flex-col justify-between gap-3">
            <div>
              <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                تحديث المنصة بالكامل (الـ 5 مواد)
              </p>
              <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80 mt-0.5">
                {refreshProgress
                  ? `جاري تحديث ${refreshProgress.name} (${refreshProgress.done}/${refreshProgress.total})...`
                  : 'استبدال الأسئلة القديمة بأسئلة جديدة في جميع المواد دفعة واحدة'}
              </p>
            </div>
            {confirmRefreshMode === 'all' ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => void handleRefreshAllSubjects()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {refreshMode === 'all' ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>جاري التحديث...</span>
                    </>
                  ) : (
                    'نعم، حدّث الـ 5 مواد'
                  )}
                </button>
                <button
                  type="button"
                  disabled={isRefreshing}
                  onClick={() => setConfirmRefreshMode('none')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
                >
                  إلغاء
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isRefreshing}
                onClick={() => setConfirmRefreshMode('all')}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-bold text-white hover:bg-amber-700 transition-colors disabled:opacity-50"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                تحديث أسئلة جميع المواد
              </button>
            )}
          </div>
        </div>

        {(saveMessage || saveError) && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
              saveError
                ? 'border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {saveError || saveMessage}
          </div>
        )}
      </div>

      {/* Selector & Header Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400" />
              إدارة وتحديث الامتحانات والأسئلة (حتى 100 سؤال لكل مستوى)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              اختر المادة والمستوى لتغيير الأسئلة أو تعديلها أو تحديد عدد الأسئلة من 1 إلى 100 سؤال، ويتم التحديث فوراً لدى جميع الطلاب.
            </p>
          </div>

          <span
            className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
              activeOverride
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {activeOverride ? 'مخصص ومُحدّث سحابياً' : 'الإعداد الافتراضي'}
          </span>
        </div>

        {/* Subject + Level Pickers */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              1. اختر المادة الدراسية
            </label>
            <select
              value={selectedSubject}
              onChange={(e) => setSelectedSubject(e.target.value as SubjectId)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm font-bold text-slate-900 dark:text-white"
            >
              {COURSES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              2. اختر المستوى / الامتحان
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
              {QUIZ_DIFFICULTIES.map((diff) => {
                const isCustomized = Boolean(examConfigs[getExamConfigId(selectedSubject, diff)]);
                const label =
                  diff === 'easy'
                    ? 'سهل'
                    : diff === 'medium'
                    ? 'متوسط'
                    : diff === 'hard'
                    ? 'صعب'
                    : diff === 'final'
                    ? 'الفاينل'
                    : diff === 'tf_small'
                    ? 'صح وغلط (10)'
                    : 'صح وغلط (20)';
                return (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => setSelectedDifficulty(diff)}
                    className={`rounded-lg px-2 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      selectedDifficulty === diff
                        ? 'bg-[#0F2A5F] text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-700'
                    }`}
                  >
                    {label} {isCustomized ? '•' : ''}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Exam Metadata & Question Count (1 - 100) Form */}
        <form onSubmit={handleSaveExam} className="space-y-5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-5">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                عنوان الاختبار / المستوى
              </label>
              <input
                type="text"
                required
                maxLength={FIELD_LIMITS.EXAM_TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                الوصف المختصر للمستوى
              </label>
              <input
                type="text"
                maxLength={FIELD_LIMITS.EXAM_SUBTITLE_MAX}
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="md:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                المدة الزمنية (بالدقائق)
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
          </div>

          {/* Question Count Control (Up to 100) */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <label className="block text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                  تحديد عدد الأسئلة في {DIFFICULTY_LABELS[selectedDifficulty]} (من 1 إلى 100 سؤال)
                </label>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  سيظهر للطالب الآن{' '}
                  <strong className="font-mono-num text-[#0F2A5F] dark:text-blue-400">
                    {effectiveActiveCount}
                  </strong>{' '}
                  سؤالاً من أصل{' '}
                  <strong className="font-mono-num text-slate-800 dark:text-slate-200">
                    {questions.length}
                  </strong>{' '}
                  سؤال في بنك هذا المستوى.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={questionCount}
                  onChange={(e) =>
                    setQuestionCount(
                      Math.max(1, Math.min(100, Math.round(Number(e.target.value) || 1)))
                    )
                  }
                  className="w-24 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-center font-mono-num text-sm font-extrabold text-slate-900 dark:text-white"
                />
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">سؤال</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="range"
                min={1}
                max={100}
                value={Math.max(1, Math.min(100, Number(questionCount) || 1))}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="flex-1 min-w-[160px] accent-[#0F2A5F]"
              />
              <div className="flex flex-wrap items-center gap-1.5">
                {COUNT_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setQuestionCount(preset)}
                    className={`rounded-lg px-2.5 py-1 font-mono-num text-xs font-bold border transition-colors ${
                      questionCount === preset
                        ? 'border-[#0F2A5F] bg-[#0F2A5F] text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {questionCount > questions.length && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50 dark:bg-amber-950/35 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <span>
                  العدد المطلوب ({questionCount}) أكبر من الأسئلة المتوفرة حالياً في هذا المستوى ({questions.length}). أضف أسئلة أو استورد من باقي مستويات المادة:
                </span>
                <button
                  type="button"
                  onClick={handleImportFromSubjectPool}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 whitespace-nowrap"
                >
                  <Layers className="h-3.5 w-3.5" />
                  إكمال تلقائي من أسئلة المادة
                </button>
              </div>
            )}
          </div>

          {saveError && (
            <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
              {saveError}
            </p>
          )}

          {saveMessage && (
            <p className="flex items-center gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{saveMessage}</span>
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-xl bg-[#0F2A5F] px-6 py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
            >
              <Save className="h-4 w-4" />
              {saving ? 'جاري الحفظ والتحديث...' : 'حفظ ونشر تحديثات الامتحان'}
            </button>

            {activeOverride && (
              <div className="flex items-center gap-2">
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    إعادة للافتراضي
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={resetting}
                      onClick={() => void handleResetToDefault()}
                      className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                    >
                      {resetting ? 'جاري الاستعادة...' : 'تأكيد استعادة الافتراضي'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300"
                    >
                      إلغاء
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Question Bank Editor Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
              بنك أسئلة المستوى ({questions.length} / 100 سؤال)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              يمكنك تعديل أي سؤال أو اختيار، حذف سؤال، أو إضافة أسئلة جديدة حتى 100 سؤال ثم الضغط على «حفظ ونشر تحديثات الامتحان» أعلاه.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowBulkImport((prev) => !prev);
                setShowAddForm(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <FileUp className="h-4 w-4" />
              استيراد دفعة أسئلة
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm((prev) => !prev);
                setShowBulkImport(false);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Plus className="h-4 w-4" />
              إضافة سؤال جديد
            </button>
          </div>
        </div>

        {/* Add New Question Form */}
        {showAddForm && (
          <form
            onSubmit={handleAddSingleQuestion}
            className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/20 p-4 sm:p-5 space-y-4"
          >
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
              إضافة سؤال جديد إلى {DIFFICULTY_LABELS[selectedDifficulty]}
            </h4>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                نص السؤال
              </label>
              <textarea
                rows={2}
                required
                value={newQText}
                onChange={(e) => setNewQText(e.target.value)}
                placeholder="اكتب نص السؤال هنا..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {newOpts.map((opt, idx) => (
                <div key={idx} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      الاختيار ({OPTION_LETTERS[idx]})
                    </label>
                    <label className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                      <input
                        type="radio"
                        name="newQuestionCorrect"
                        checked={newCorrectIdx === idx}
                        onChange={() => setNewCorrectIdx(idx)}
                      />
                      الإجابة الصحيحة
                    </label>
                  </div>
                  <input
                    type="text"
                    required
                    value={opt}
                    onChange={(e) => {
                      const next = [...newOpts];
                      next[idx] = e.target.value;
                      setNewOpts(next);
                    }}
                    placeholder={`اكتب الاختيار ${OPTION_LETTERS[idx]}...`}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                تفسير الإجابة (اختياري)
              </label>
              <input
                type="text"
                value={newExplanation}
                onChange={(e) => setNewExplanation(e.target.value)}
                placeholder="لماذا هذه الإجابة صحيحة؟"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                إدراج السؤال في القائمة
              </button>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                إلغاء
              </button>
            </div>
          </form>
        )}

        {/* Bulk Import Panel */}
        {showBulkImport && (
          <div className="rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/50 dark:bg-blue-950/20 p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
              استيراد عدة أسئلة دفعة واحدة (حتى 100 سؤال)
            </h4>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              اكتب كل سؤال في سطر، يليه 4 سطور للاختيارات (ضع علامة <strong dir="ltr">*</strong> في بداية الاختيار الصحيح)، ويمكنك إضافة سطر سادس للتفسير، واترك سطراً فارغاً بين كل سؤال وآخر.
            </p>
            <textarea
              rows={6}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={`ما هو المفهوم الأساسي للقاعدة القانونية؟\n*قاعدة سلوك اجتماعي عامة ومجردة ملزمة\nمجرد نصيحة أخلاقية اختيارية\nقرار إداري فردي مؤقت\nعرف غير ملزم للأفراد\nالتفسير: القاعدة القانونية تتصف بالعمومية والتجريد والإلزام.`}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-xs leading-relaxed text-slate-900 dark:text-white"
            />
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleImportFromSubjectPool}
                className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
              >
                أو جلب أسئلة من باقي مستويات المادة
              </button>
              <button
                type="button"
                onClick={handleBulkImport}
                className="rounded-xl bg-[#0F2A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#173B82]"
              >
                تحويل وإضافة للقائمة
              </button>
            </div>
          </div>
        )}

        {/* Search Questions */}
        <div className="relative max-w-md">
          <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
          <input
            type="text"
            value={questionSearch}
            onChange={(e) => setQuestionSearch(e.target.value)}
            placeholder="ابحث داخل أسئلة هذا المستوى..."
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-2.5 text-xs sm:text-sm text-slate-900 dark:text-white"
          />
        </div>

        {/* Questions List */}
        <div className="space-y-3">
          {filteredQuestions.map(({ item: q, idx }) => {
            const isEditing = editingQuestionId === q.id;
            const isActiveInExam = idx < effectiveActiveCount;

            return (
              <div
                key={q.id}
                className={`rounded-2xl border p-4 transition-colors ${
                  isActiveInExam
                    ? 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60'
                    : 'border-dashed border-slate-200 dark:border-slate-800 bg-slate-100/50 dark:bg-slate-900/20 opacity-80'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-mono-num font-extrabold text-[#0F2A5F] dark:text-blue-400">
                        سؤال #{idx + 1}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span
                        className={
                          isActiveInExam
                            ? 'font-bold text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {isActiveInExam ? 'ضمن الأسئلة الفعالة للطلاب' : 'احتياطي (خارج العدد المحدد)'}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-slate-900 dark:text-white leading-relaxed">
                      {q.question}
                    </p>

                    {!isEditing && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-xs">
                        {q.options.map((opt, optIdx) => (
                          <div
                            key={optIdx}
                            className={`rounded-lg px-2.5 py-1.5 ${
                              q.correctIndex === optIdx
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 font-bold'
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <span className="font-bold ml-1">{OPTION_LETTERS[optIdx]})</span>
                            {opt}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setEditingQuestionId(isEditing ? null : q.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {isEditing ? 'إغلاق التعديل' : 'تعديل'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteQuestion(q.id)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                      title="حذف السؤال"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-700 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        تعديل نص السؤال
                      </label>
                      <textarea
                        rows={2}
                        value={q.question}
                        onChange={(e) =>
                          handleUpdateQuestion(q.id, { question: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs sm:text-sm text-slate-900 dark:text-white"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {q.options.map((opt, optIdx) => (
                        <div key={optIdx} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                              الاختيار ({OPTION_LETTERS[optIdx]})
                            </label>
                            <label className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 cursor-pointer">
                              <input
                                type="radio"
                                name={`correct_${q.id}`}
                                checked={q.correctIndex === optIdx}
                                onChange={() =>
                                  handleUpdateQuestion(q.id, { correctIndex: optIdx })
                                }
                              />
                              صحيح
                            </label>
                          </div>
                          <input
                            type="text"
                            value={opt}
                            onChange={(e) => handleUpdateOption(q.id, optIdx, e.target.value)}
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                          />
                        </div>
                      ))}
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        تفسير الإجابة
                      </label>
                      <input
                        type="text"
                        value={q.explanation}
                        onChange={(e) =>
                          handleUpdateQuestion(q.id, { explanation: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
        </>
      )}
    </div>
  );
};
