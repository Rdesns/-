import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Bot,
  Check,
  Copy,
  ListChecks,
  Moon,
  Send,
  Sparkles,
  Square,
  Sun,
  Trash2,
} from 'lucide-react';
import {
  ACADEMIC_YEAR_LABELS,
  CurriculumSubject,
  DEPARTMENT_DISPLAY_LABELS,
  INSTITUTE_NAME,
  SEMESTER_LABELS,
} from '../data/curriculum';
import { getCurriculumSubjectContent } from '../data/curriculumContent';
import { COURSE_MAP } from '../data/subjects';
import { AcademicYearId, SemesterId, StudentProfile } from '../types';
import { GeometricCornerMotif, InteractiveSubjectBadge } from './InteractiveShapes';
import { useConfirm } from './ConfirmDialog';

interface TutorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: number;
  isError?: boolean;
}

interface AITutorPageProps {
  student: StudentProfile;
  academicYear: AcademicYearId;
  semester: SemesterId;
  subjects: CurriculumSubject[];
  onBack?: () => void;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
}

const STORAGE_PREFIX = 'awsim_ai_tutor_v1_';
const MAX_STORED_MESSAGES = 40;

function getStorageKey(
  uid: string,
  year: AcademicYearId,
  semester: SemesterId,
  scopeId: string
): string {
  return `${STORAGE_PREFIX}${uid}_${year}_${semester}_${scopeId}`;
}

function loadMessages(key: string): TutorMessage[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is TutorMessage =>
          Boolean(m) &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.text === 'string'
      )
      .slice(-MAX_STORED_MESSAGES);
  } catch {
    return [];
  }
}

function saveMessages(key: string, messages: TutorMessage[]): void {
  try {
    const clean = messages.filter((m) => !m.isError).slice(-MAX_STORED_MESSAGES);
    localStorage.setItem(key, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

function buildSyllabusContext(
  selectedSubject: CurriculumSubject | null,
  allSubjects: CurriculumSubject[]
): { subjectName: string; subjectDescription: string; syllabusText: string } {
  if (!selectedSubject) {
    const summaryLines = allSubjects.map(
      (s) => `- ${s.name} (${s.code}): ${s.description}`
    );
    return {
      subjectName: '',
      subjectDescription: '',
      syllabusText: summaryLines.join('\n').slice(0, 3800),
    };
  }

  const lines: string[] = [];
  if (Array.isArray(selectedSubject.syllabusTopics) && selectedSubject.syllabusTopics.length > 0) {
    lines.push('الموضوعات الرئيسية:');
    selectedSubject.syllabusTopics.slice(0, 12).forEach((t) => lines.push(`- ${t}`));
  }

  if (selectedSubject.interactiveSubjectId) {
    const course = COURSE_MAP[selectedSubject.interactiveSubjectId];
    if (course?.lessons?.length) {
      lines.push('الدروس والملخصات:');
      course.lessons.slice(0, 8).forEach((lesson) => {
        lines.push(`* ${lesson.title}: ${lesson.keyPoints.slice(0, 4).join('؛ ')}`);
      });
    }
  } else {
    const content = getCurriculumSubjectContent(selectedSubject.id);
    if (content?.lessons?.length) {
      lines.push('الدروس والملخصات:');
      content.lessons.slice(0, 8).forEach((lesson) => {
        lines.push(`* ${lesson.title}: ${lesson.keyPoints.slice(0, 4).join('؛ ')}`);
      });
    }
  }

  return {
    subjectName: selectedSubject.name,
    subjectDescription: selectedSubject.description,
    syllabusText: lines.join('\n').slice(0, 3800),
  };
}

/**
 * Lightweight, safe inline React renderer for bold (**text**) and inline code (`code`).
 * Never uses dangerouslySetInnerHTML.
 */
function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={keyCounter++} className="font-extrabold text-[#0F1E36] dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={keyCounter++}
          className="rounded-md bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-[12px] text-[#0D3B8E] dark:text-sky-300"
          dir="ltr"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts;
}

const SafeMarkdownContent: React.FC<{ content: string }> = ({ content }) => {
  const lines = content.split('\n');
  const elements: React.ReactNode[] = [];
  let listItems: { type: 'ul' | 'ol'; text: string }[] = [];
  let blockKey = 0;

  const flushList = () => {
    if (listItems.length === 0) return;
    const listType = listItems[0].type;
    const items = listItems;
    listItems = [];
    if (listType === 'ol') {
      elements.push(
        <ol
          key={`list-${blockKey++}`}
          className="list-decimal list-inside space-y-1.5 pr-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200"
        >
          {items.map((it, i) => (
            <li key={i}>{renderInlineFormatting(it.text)}</li>
          ))}
        </ol>
      );
    } else {
      elements.push(
        <ul
          key={`list-${blockKey++}`}
          className="list-disc list-inside space-y-1.5 pr-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200"
        >
          {items.map((it, i) => (
            <li key={i}>{renderInlineFormatting(it.text)}</li>
          ))}
        </ul>
      );
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushList();
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      elements.push(
        <h4
          key={`h-${blockKey++}`}
          className={`font-display font-black text-[#0D3B8E] dark:text-sky-300 pt-1 ${
            level === 1 ? 'text-base sm:text-lg' : 'text-sm sm:text-base'
          }`}
        >
          {renderInlineFormatting(headingText)}
        </h4>
      );
      continue;
    }

    const bulletMatch = /^[-*•]\s+(.*)$/.exec(line);
    if (bulletMatch) {
      if (listItems.length > 0 && listItems[0].type !== 'ul') flushList();
      listItems.push({ type: 'ul', text: bulletMatch[1] });
      continue;
    }

    const numMatch = /^\d+[.)]\s+(.*)$/.exec(line);
    if (numMatch) {
      if (listItems.length > 0 && listItems[0].type !== 'ol') flushList();
      listItems.push({ type: 'ol', text: numMatch[1] });
      continue;
    }

    flushList();
    elements.push(
      <p
        key={`p-${blockKey++}`}
        className="text-sm leading-relaxed text-slate-800 dark:text-slate-200"
      >
        {renderInlineFormatting(line)}
      </p>
    );
  }

  flushList();

  return <div className="space-y-2.5">{elements}</div>;
};

export const AITutorPage: React.FC<AITutorPageProps> = ({
  student,
  academicYear,
  semester,
  subjects,
  onBack,
  darkMode = false,
  onToggleDarkMode,
}) => {
  const confirm = useConfirm();
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('all');
  const storageKey = useMemo(
    () => getStorageKey(student.uid, academicYear, semester, selectedSubjectId),
    [student.uid, academicYear, semester, selectedSubjectId]
  );

  const [messages, setMessages] = useState<TutorMessage[]>(() => loadMessages(storageKey));
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const selectedSubject = useMemo(
    () =>
      selectedSubjectId === 'all'
        ? null
        : subjects.find((s) => s.id === selectedSubjectId) || null,
    [selectedSubjectId, subjects]
  );

  useEffect(() => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setMessages(loadMessages(storageKey));
  }, [storageKey]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const quickPrompts = useMemo(() => {
    if (selectedSubject) {
      return [
        `اشرح لي منهج مادة ${selectedSubject.name} ببساطة`,
        `لخّص أهم نقاط الامتحان في ${selectedSubject.name}`,
        `اعملي 5 أسئلة تدريبية مع الإجابة والشرح في ${selectedSubject.name}`,
        `إيه أصعب مفاهيم مادة ${selectedSubject.name} وكيف أذاكرها؟`,
      ];
    }
    return [
      'اعملي خطة مذاكرة سريعة لمواد الترم',
      'إزاي أبدأ مذاكرة وأثبّت المعلومات قبل الامتحان؟',
      'لخّص لي أهم مادة أبدأ بيها النهاردة',
      'اعملي مراجعة سريعة على أهم مصطلحات الترم',
    ];
  }, [selectedSubject]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleClear = async () => {
    const ok = await confirm({
      title: 'حذف المحادثة الحالية',
      message: 'هل أنت متأكد أنك تريد مسح هذه المحادثة وبدء محادثة جديدة؟ لا يمكن التراجع بعد الحذف.',
      confirmText: 'نعم، امسح المحادثة',
      cancelText: 'إلغاء',
      tone: 'danger',
      icon: 'trash',
    });
    if (!ok) return;
    if (isStreaming) handleStop();
    setMessages([]);
    saveMessages(storageKey, []);
  };

  const sendPrompt = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: TutorMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      createdAt: Date.now(),
    };
    const assistantId = `a_${Date.now() + 1}`;
    const placeholderMsg: TutorMessage = {
      id: assistantId,
      role: 'assistant',
      text: '',
      createdAt: Date.now(),
    };

    const historyForRequest = [...messages.filter((m) => !m.isError), userMsg]
      .slice(-12)
      .map((m) => ({ role: m.role, text: m.text }));

    const nextMessages = [...messages, userMsg, placeholderMsg];
    setMessages(nextMessages);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    const syllabusCtx = buildSyllabusContext(selectedSubject, subjects);
    const studentFirstName = (student.fullName || '').trim().split(/\s+/)[0] || '';

    let accumulatedText = '';

    const updateAssistant = (text: string, isError = false) => {
      setMessages((prev) => {
        const updated = prev.map((m) =>
          m.id === assistantId ? { ...m, text, isError } : m
        );
        if (!isError) {
          saveMessages(storageKey, updated);
        }
        return updated;
      });
    };

    try {
      const response = await fetch('/api/ai/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: historyForRequest,
          context: {
            yearLabel: ACADEMIC_YEAR_LABELS[academicYear],
            semesterLabel: SEMESTER_LABELS[semester],
            departmentLabel: DEPARTMENT_DISPLAY_LABELS[student.department],
            studentFirstName,
            ...syllabusCtx,
          },
        }),
      });

      const contentType = response.headers.get('content-type') || '';
      if (!response.ok || !contentType.includes('text/event-stream')) {
        let errorMsg = 'تعذر الاتصال بالمساعد الذكي حالياً. حاول مرة أخرى.';
        try {
          const data = (await response.json()) as { error?: string };
          if (data?.error) errorMsg = data.error;
        } catch {
          // ignore JSON parse failure
        }
        updateAssistant(errorMsg, true);
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        updateAssistant('تعذر قراءة رد المساعد الذكي. حاول مرة أخرى.', true);
        return;
      }

      const decoder = new TextDecoder();
      let buffer = '';
      let streamError = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const event = JSON.parse(jsonStr) as {
              type?: string;
              text?: string;
              error?: string;
            };
            if (event.type === 'delta' && typeof event.text === 'string') {
              accumulatedText += event.text;
              updateAssistant(accumulatedText, false);
            } else if (event.type === 'error' && event.error) {
              streamError = event.error;
            }
          } catch {
            // ignore malformed partial line
          }
        }
      }

      if (streamError && !accumulatedText) {
        updateAssistant(streamError, true);
      } else if (!accumulatedText) {
        updateAssistant('لم يصل رد من المساعد الذكي. حاول إعادة صياغة سؤالك.', true);
      } else {
        saveMessages(storageKey, [
          ...messages,
          userMsg,
          { id: assistantId, role: 'assistant', text: accumulatedText, createdAt: Date.now() },
        ]);
      }
    } catch (err) {
      if (controller.signal.aborted) {
        if (!accumulatedText) {
          setMessages((prev) => prev.filter((m) => m.id !== assistantId));
        }
        return;
      }
      console.error('AI tutor fetch error:', err);
      updateAssistant('تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت وحاول مجدداً.', true);
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col h-[100dvh] w-screen bg-[#EBF5FF] dark:bg-[#0B1220] text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Dedicated Full-Screen Top Bar */}
      <header className="shrink-0 h-16 bg-[#007BFF] dark:bg-[#0264CE] text-white shadow-md px-3 sm:px-6 flex items-center justify-between gap-3 z-20">
        <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-3 sm:px-4 text-xs sm:text-sm font-extrabold text-white transition-colors"
              aria-label="العودة للمنصة"
            >
              <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5" />
              <span className="hidden sm:inline">رجوع للمنصة</span>
            </button>
          )}
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/30">
            <Bot className="h-5 w-5 sm:h-6 sm:w-6 text-white" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-lg font-black text-white leading-tight truncate">
              المساعد الذكي للمذاكرة والتلخيص
            </h1>
            <p className="text-[10px] sm:text-xs text-white/85 truncate">
              {INSTITUTE_NAME} · {ACADEMIC_YEAR_LABELS[academicYear]} ({SEMESTER_LABELS[semester]})
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/15 hover:bg-red-500/80 px-3 sm:px-4 text-xs font-bold text-white transition-colors"
              title="محادثة جديدة"
            >
              <Trash2 className="h-4 w-4" />
              <span className="hidden sm:inline">محادثة جديدة</span>
            </button>
          )}
          {onToggleDarkMode && (
            <button
              type="button"
              onClick={onToggleDarkMode}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-yellow-300 transition-colors"
              aria-label="تبديل الوضع الليلي"
              title="تبديل المظهر"
            >
              {darkMode ? <Moon className="h-5 w-5 text-white" /> : <Sun className="h-5 w-5" />}
            </button>
          )}
        </div>
      </header>

      {/* Full-Viewport Workspace Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Desktop Sidebar: Subjects & Quick Actions */}
        <aside className="hidden lg:flex lg:w-72 xl:w-80 shrink-0 flex-col border-l border-sky-200/70 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-y-auto p-4 gap-4">
          <div className="relative overflow-hidden rounded-2xl bg-[#F4F9FF] dark:bg-slate-800/70 border border-sky-100 dark:border-slate-700 p-3.5">
            <GeometricCornerMotif color="#007BFF" className="absolute -top-6 -left-6 h-20 w-20 opacity-45" />
            <p className="relative z-10 text-xs font-extrabold text-[#007BFF] dark:text-sky-300">
              {ACADEMIC_YEAR_LABELS[academicYear]}
            </p>
            <p className="relative z-10 text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-0.5">
              {SEMESTER_LABELS[semester]} · {subjects.length} مواد دراسية
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="px-1 text-[11px] font-extrabold text-slate-400 dark:text-slate-500">
              اختر المادة للتركيز عليها
            </p>
            <button
              type="button"
              onClick={() => setSelectedSubjectId('all')}
              className={`w-full flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-right text-xs font-bold transition-all ${
                selectedSubjectId === 'all'
                  ? 'bg-[#007BFF] text-white shadow-sm shadow-[#007BFF]/25'
                  : 'bg-[#F4F9FF] dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800'
              }`}
            >
              <BookOpen className="h-4 w-4 shrink-0" />
              <span className="truncate">كل مواد الترم ({subjects.length})</span>
            </button>

            {subjects.map((subject) => {
              const active = selectedSubjectId === subject.id;
              return (
                <button
                  key={subject.id}
                  type="button"
                  onClick={() => setSelectedSubjectId(subject.id)}
                  className={`w-full flex items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-right text-xs font-bold transition-all ${
                    active
                      ? 'bg-[#0F1E36] text-white dark:bg-sky-500 dark:text-slate-950 shadow-sm'
                      : 'bg-slate-50/80 dark:bg-slate-800/40 text-slate-700 dark:text-slate-200 hover:bg-[#EBF5FF] dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: active ? '#FDE047' : subject.accentColor }}
                    aria-hidden="true"
                  />
                  <span className="truncate flex-1">{subject.name}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <p className="px-1 text-[11px] font-extrabold text-slate-400 dark:text-slate-500">
              أوامر سريعة
            </p>
            {quickPrompts.slice(0, 3).map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isStreaming}
                onClick={() => void sendPrompt(prompt)}
                className="w-full text-right rounded-xl border border-sky-100 dark:border-slate-800 bg-[#F4F9FF] dark:bg-slate-800/60 px-3 py-2 text-[11px] font-bold text-[#0F1E36] dark:text-slate-200 hover:border-[#007BFF] hover:bg-[#EBF5FF] disabled:opacity-50 transition-colors flex items-center gap-2"
              >
                <ListChecks className="h-3.5 w-3.5 shrink-0 text-[#007BFF] dark:text-sky-400" />
                <span className="line-clamp-2">{prompt}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* Mobile Subject Selector Strip */}
        <div className="lg:hidden shrink-0 border-b border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setSelectedSubjectId('all')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors min-h-[38px] ${
              selectedSubjectId === 'all'
                ? 'bg-[#007BFF] text-white shadow-xs'
                : 'bg-[#F4F9FF] dark:bg-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span>كل مواد الترم ({subjects.length})</span>
          </button>

          {subjects.map((subject) => {
            const active = selectedSubjectId === subject.id;
            return (
              <button
                key={subject.id}
                type="button"
                onClick={() => setSelectedSubjectId(subject.id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold whitespace-nowrap shrink-0 transition-colors min-h-[38px] ${
                  active
                    ? 'bg-[#0F1E36] text-white dark:bg-sky-500 dark:text-slate-950 shadow-xs'
                    : 'bg-[#F4F9FF] dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: active ? '#FDE047' : subject.accentColor }}
                  aria-hidden="true"
                />
                <span>{subject.name}</span>
              </button>
            );
          })}
        </div>

        {/* Main Spacious Conversation Area */}
        <section className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#F4F9FF]/75 dark:bg-[#0B1220]">
          <div className="flex-1 overflow-y-auto px-3.5 py-5 sm:px-8 sm:py-7">
            <div className="mx-auto w-full max-w-4xl min-h-full flex flex-col">
              {messages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center max-w-2xl mx-auto space-y-6 py-8">
                  {selectedSubject ? (
                    <InteractiveSubjectBadge
                      name={selectedSubject.name}
                      englishName={selectedSubject.englishName}
                      code={selectedSubject.code}
                      accentColor={selectedSubject.accentColor}
                      size="lg"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-white dark:bg-slate-800/80 border border-sky-100 dark:border-slate-700 text-[#007BFF] dark:text-sky-300 shadow-md shadow-[#007BFF]/10">
                      <Sparkles className="h-10 w-10" />
                    </div>
                  )}

                  <div className="space-y-2">
                    <h2 className="text-xl sm:text-3xl font-black text-[#0F1E36] dark:text-white leading-snug">
                      {selectedSubject
                        ? `اسأل في مادة ${selectedSubject.name}`
                        : `أهلاً يا ${(student.fullName || 'طالب').split(' ')[0]}! إيه اللي تحب تذاكره النهاردة؟`}
                    </h2>
                    <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl mx-auto">
                      اكتب أي سؤال أو درس صعب، وهشرحهولك بأسلوب بسيط مع أمثلة عملية، أو اطلب تلخيص سريع وأسئلة تدريبية قبل الامتحان.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full pt-2">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendPrompt(prompt)}
                        className="group text-right rounded-2xl border border-sky-200/80 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-4 text-sm font-bold text-[#0F1E36] dark:text-slate-100 shadow-xs hover:border-[#007BFF] hover:shadow-md hover:shadow-[#007BFF]/10 transition-all flex items-center gap-3"
                      >
                        <ListChecks className="h-5 w-5 shrink-0 text-[#007BFF] dark:text-sky-400" />
                        <span className="line-clamp-2 leading-snug">{prompt}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-5 pb-2">
                  {messages.map((msg) => {
                    const isUser = msg.role === 'user';
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${isUser ? 'justify-start' : 'justify-end'} anim-chat-msg`}
                      >
                        <div
                          className={`max-w-[92%] sm:max-w-[85%] rounded-3xl px-4 py-3.5 sm:px-6 sm:py-4.5 space-y-2.5 ${
                            isUser
                              ? 'bg-[#007BFF] text-white rounded-tr-md shadow-md shadow-[#007BFF]/20'
                              : msg.isError
                              ? 'bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 text-red-800 dark:text-red-200 rounded-tl-md'
                              : 'bg-white dark:bg-[#0F172A] border border-sky-100 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 shadow-sm rounded-tl-md'
                          }`}
                        >
                          {isUser ? (
                            <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap">
                              {msg.text}
                            </p>
                          ) : msg.isError ? (
                            <div className="flex items-start gap-2 text-sm leading-relaxed">
                              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                              <span>{msg.text}</span>
                            </div>
                          ) : msg.text ? (
                            <>
                              <SafeMarkdownContent content={msg.text} />
                              {!isStreaming && (
                                <div className="flex justify-end pt-1.5 border-t border-slate-100 dark:border-slate-800">
                                  <button
                                    type="button"
                                    onClick={() => void handleCopy(msg.id, msg.text)}
                                    className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-[#007BFF] dark:hover:text-sky-300 transition-colors"
                                  >
                                    {copiedId === msg.id ? (
                                      <>
                                        <Check className="h-3.5 w-3.5 text-[#32B34A]" />
                                        <span className="text-[#32B34A]">تم النسخ</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="h-3.5 w-3.5" />
                                        <span>نسخ الشرح</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              )}
                            </>
                          ) : (
                            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-[#007BFF] dark:text-sky-300 py-1">
                              <span className="inline-flex gap-1">
                                <span className="h-2 w-2 rounded-full bg-current animate-bounce" />
                                <span className="h-2 w-2 rounded-full bg-current animate-bounce [animation-delay:120ms]" />
                                <span className="h-2 w-2 rounded-full bg-current animate-bounce [animation-delay:240ms]" />
                              </span>
                              <span>جاري تحضير الشرح...</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>
          </div>

          {/* Spacious Pinned Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendPrompt(input);
            }}
            className="shrink-0 border-t border-sky-100 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3 sm:px-8 py-3 sm:py-4 pb-safe"
          >
            <div className="mx-auto w-full max-w-4xl">
              <div className="flex items-end gap-2.5 sm:gap-3">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void sendPrompt(input);
                    }
                  }}
                  rows={1}
                  maxLength={2000}
                  placeholder={
                    selectedSubject
                      ? `اكتب سؤالك في ${selectedSubject.name} أو اطلب تلخيص درس...`
                      : 'اكتب سؤالك في أي مادة أو اطلب تلخيصاً للدرس...'
                  }
                  className="flex-1 resize-none min-h-[50px] max-h-36 rounded-2xl border border-slate-200 dark:border-slate-700 bg-[#F4F9FF] dark:bg-slate-800 px-4 py-3 text-sm sm:text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#007BFF] focus:outline-none leading-relaxed"
                />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-2xl bg-red-600 text-white hover:bg-red-700 transition-colors"
                    aria-label="إيقاف التوليد"
                    title="إيقاف"
                  >
                    <Square className="h-4 w-4 fill-current" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim()}
                    className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-2xl bg-[#32B34A] text-white shadow-md shadow-[#32B34A]/25 hover:bg-[#289A3D] disabled:opacity-45 transition-colors"
                    aria-label="إرسال السؤال"
                    title="إرسال"
                  >
                    <Send className="h-5 w-5 -rotate-90" />
                  </button>
                )}
              </div>
              <p className="mt-2 text-[11px] text-slate-400 dark:text-slate-500 text-center">
                يتم حفظ محادثاتك على جهازك لسهولة المراجعة · تأكد دائماً من مراجعة الكتاب الدراسي الرسمي قبل الامتحان.
              </p>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
};
