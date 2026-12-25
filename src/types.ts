export type DepartmentId = 'mis' | 'admin';
export type VideoDepartmentFilter = 'all' | 'mis' | 'admin';
export type AcademicYearId = 'first' | 'second' | 'third' | 'fourth';
export type SemesterId = 'term1' | 'term2';
export type SubjectId = 'law' | 'economics' | 'accounting' | 'management' | 'english1';
export type QuizDifficulty = 'easy' | 'medium' | 'hard' | 'final' | 'tf_small' | 'tf_large';
export type VideoServerType = 'youtube' | 'gdrive' | 'vimeo' | 'mp4' | 'embed';

export interface StudentProfile {
  uid: string;
  fullName: string;
  email: string;
  phone: string;
  studentCode: string;
  department: DepartmentId;
  academicYear: AcademicYearId;
  semester?: SemesterId;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface QuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface QuizLevelBank {
  difficulty: QuizDifficulty;
  title: string;
  subtitle: string;
  timeLimitMinutes: number;
  questions: QuizQuestion[];
}

export interface LessonSection {
  id: string;
  title: string;
  duration: string;
  keyPoints: string[];
  detailedExplanation: string;
  practicalExample: string;
}

export interface SummaryUnit {
  id: string;
  unitNumber: string;
  title: string;
  coreDefinitions: { term: string; definition: string }[];
  rulesAndComparisons: string[];
  examTips: string[];
}

export interface SubjectCourse {
  id: SubjectId;
  code: string;
  name: string;
  englishName: string;
  departmentScope: 'مشترك للشعبتين' | 'نظم وعلوم إداريه';
  accentColor: string;
  description: string;
  syllabusTopics: string[];
  lessons: LessonSection[];
  summaries: SummaryUnit[];
  quizzes: Record<QuizDifficulty, QuizLevelBank>;
}

export interface QuizResultRecord {
  id: string;
  studentUid: string;
  studentName: string;
  department: DepartmentId;
  subjectId: SubjectId;
  quizTitle: string;
  difficulty: QuizDifficulty;
  score: number;
  totalQuestions: number;
  correctAnswers: number;
  percentage: number;
  durationSeconds: number;
  createdAt?: unknown;
}

export interface VideoLecture {
  id: string;
  title: string;
  description: string;
  subjectId: SubjectId;
  academicYear?: AcademicYearId;
  semester?: SemesterId;
  curriculumSubjectId?: string;
  subjectName?: string;
  department: VideoDepartmentFilter;
  serverType: VideoServerType;
  videoUrl: string;
  duration: string;
  instructor: string;
  lectureOrder: number;
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type StudyMaterialType = 'image' | 'pdf';

export interface StudyMaterial {
  id: string;
  title: string;
  description: string;
  subjectId: SubjectId;
  academicYear?: AcademicYearId;
  semester?: SemesterId;
  curriculumSubjectId?: string;
  subjectName?: string;
  department: VideoDepartmentFilter;
  materialType: StudyMaterialType;
  fileUrl: string;
  itemOrder: number;
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ExamConfigRecord {
  id: string;
  subjectId: SubjectId;
  difficulty: QuizDifficulty;
  title: string;
  subtitle: string;
  timeLimitMinutes: number;
  questionCount: number;
  questions: QuizQuestion[];
  updatedByUid?: string;
  updatedAt?: unknown;
}

export type SupportCategory = 'general' | 'curriculum' | 'exams' | 'technical';
export type SupportStatus = 'open' | 'replied' | 'closed';

export interface SupportMessageRecord {
  id: string;
  studentUid: string;
  studentName: string;
  studentEmail: string;
  studentPhone: string;
  studentCode: string;
  department: DepartmentId;
  category: SupportCategory;
  subject: string;
  message: string;
  status: SupportStatus;
  adminReply: string;
  repliedByName: string;
  repliedByUid: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ActiveSessionRecord {
  id: string;
  studentUid: string;
  studentName: string;
  department: DepartmentId;
  deviceLabel: string;
  currentPage: string;
  activeBucket: 'online';
  lastSeenMs: number;
  updatedAt?: unknown;
}

export type ChatChannel =
  | 'general'
  | 'mis'
  | 'admin'
  | 'law'
  | 'economics'
  | 'accounting'
  | 'management'
  | 'english1';

export interface ChatMessageRecord {
  id: string;
  channel: ChatChannel;
  senderUid: string;
  senderName: string;
  senderDepartment: DepartmentId;
  text: string;
  replyToId: string;
  replyToName: string;
  replyToPreview: string;
  createdAt?: unknown;
}

export interface ChatSettingsRecord {
  locked: boolean;
  lockedMessage: string;
  updatedByUid?: string;
  updatedAt?: unknown;
}

export interface ChatReadStateRecord {
  id: string;
  channel: ChatChannel;
  viewerUid: string;
  lastReadMs: number;
  updatedAt?: unknown;
}

export type ChatReactionEmoji = '👍' | '❤️' | '😂' | '😮' | '😢' | '🙏' | '👏';

export interface ChatReactionRecord {
  id: string;
  channel: ChatChannel;
  messageId: string;
  reactorUid: string;
  reactorName: string;
  emoji: ChatReactionEmoji;
  updatedAt?: unknown;
}

export type NotificationType = 'video' | 'material' | 'exam' | 'announcement';
export type NotificationTargetPage = 'home' | 'course' | 'videos' | 'textbooks';

export interface PlatformNotificationRecord {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  subjectId: 'all' | SubjectId;
  academicYear?: AcademicYearId;
  semester?: SemesterId;
  department: VideoDepartmentFilter;
  targetPage: NotificationTargetPage;
  createdByUid?: string;
  createdAt?: unknown;
}

export interface TextbookRecord {
  id: string;
  title: string;
  subjectName: string;
  description: string;
  academicYear: AcademicYearId;
  semester: SemesterId;
  department: VideoDepartmentFilter;
  author: string;
  editionYear: string;
  fileUrl: string;
  coverUrl: string;
  itemOrder: number;
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MistakeQuestionRecord {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  difficulty: QuizDifficulty;
  lastWrongIndex: number; // -1 means unanswered
  wrongCount: number;
  updatedAtMs: number;
}

export interface MistakeBankRecord {
  id: string;
  studentUid: string;
  subjectId: SubjectId;
  mistakes: MistakeQuestionRecord[];
  updatedAt?: unknown;
}

export interface CurriculumExamRecord {
  id: string;
  academicYear: AcademicYearId;
  semester: SemesterId;
  department: VideoDepartmentFilter;
  curriculumSubjectId: string;
  subjectName: string;
  title: string;
  instructions: string;
  timeLimitMinutes: number;
  active: boolean;
  questionCount: number;
  questions: QuizQuestion[];
  createdByUid?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CurriculumExamResultRecord {
  id: string;
  examId: string;
  studentUid: string;
  studentName: string;
  academicYear: AcademicYearId;
  semester: SemesterId;
  department: DepartmentId;
  subjectName: string;
  examTitle: string;
  score: number;
  correctAnswers: number;
  totalQuestions: number;
  percentage: number;
  durationSeconds: number;
  createdAt?: unknown;
}


