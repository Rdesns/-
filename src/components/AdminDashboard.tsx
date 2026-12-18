import React, { useCallback, useEffect, useRef, useState } from 'react';
import { sendEmailVerification, signInWithPopup, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Award,
  BarChart3,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  FileText,
  Film,
  Headphones,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MonitorSmartphone,
  Play,
  Plus,
  Search,
  Share2,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  Video,
  Wifi,
} from 'lucide-react';
import { COURSE_MAP, COURSES, DEPARTMENT_LABELS, DIFFICULTY_LABELS } from '../data/subjects';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  FIELD_LIMITS,
  getFriendlyFirestoreErrorMessage,
  googleProvider,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import { formatArabicDateTime, timestampToMs } from '../lib/formatters';
import { resolveImageDisplayUrl } from '../lib/mediaUrls';
import { publishPlatformNotification } from '../lib/notifications';
import {
  ActiveSessionRecord,
  DepartmentId,
  ExamConfigRecord,
  NotificationType,
  PlatformNotificationRecord,
  QuizDifficulty,
  QuizResultRecord,
  StudentProfile,
  StudyMaterial,
  StudyMaterialType,
  SubjectId,
  SupportMessageRecord,
  VideoDepartmentFilter,
  VideoLecture,
  VideoServerType,
} from '../types';
import { AdminChatModerationTab } from './AdminChatModerationTab';
import { AdminSupportTab } from './AdminSupportTab';
import { ExamManagerTab } from './ExamManagerTab';

interface AdminUserRecord {
  uid: string;
  email: string;
  fullName: string;
  addedBy: string;
  createdAt?: unknown;
  adminDocIds: string[];
  emailDocIds: string[];
}

interface SharedAdminPasscodeRecord {
  salt: string;
  hash: string;
  updatedBy?: string;
}

async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Minimal deterministic fallback if crypto.subtle is unavailable on insecure origins
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function createRandomSalt(): string {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return `${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

interface AdminDashboardProps {
  firebaseUser: User;
  videos: VideoLecture[];
  materials: StudyMaterial[];
  notifications?: PlatformNotificationRecord[];
  examConfigs?: Record<string, ExamConfigRecord>;
  chatLocked?: boolean;
  chatLockedMessage?: string;
  initialTab?:
    | 'students'
    | 'grades'
    | 'videos'
    | 'materials'
    | 'exams'
    | 'support'
    | 'chat'
    | 'admins'
    | 'announcement';
  initialMaterialSubject?: SubjectId;
  onVideosChanged: () => void;
  onMaterialsChanged: () => void;
  onPlayVideo: (video: VideoLecture) => void;
  onOpenShare: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  firebaseUser,
  videos,
  materials,
  notifications = [],
  examConfigs = {},
  chatLocked = false,
  chatLockedMessage = '',
  initialTab = 'students',
  initialMaterialSubject = 'law',
  onVideosChanged,
  onMaterialsChanged,
  onPlayVideo,
  onOpenShare,
}) => {
  // Shared Admin Dashboard Passcode Gate (required for developer + all appointed supervisors)
  const [adminUnlocked, setAdminUnlocked] = useState(false);
  const [sharedPasscodeRecord, setSharedPasscodeRecord] = useState<SharedAdminPasscodeRecord | null>(null);
  const [loadingPasscodeConfig, setLoadingPasscodeConfig] = useState(false);
  const [sharedPasscodeInput, setSharedPasscodeInput] = useState('');
  const [confirmSharedPasscodeInput, setConfirmSharedPasscodeInput] = useState('');
  const [sharedGateError, setSharedGateError] = useState('');
  const [sharedGateBusy, setSharedGateBusy] = useState(false);

  // Server-verified Bearer token for direct file upload endpoints, kept strictly in React memory
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [apiAvailable, setApiAvailable] = useState<boolean | null>(null);
  const [serverConfigured, setServerConfigured] = useState<boolean | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [confirmPasscodeInput, setConfirmPasscodeInput] = useState('');
  const [gateError, setGateError] = useState('');
  const [gateBusy, setGateBusy] = useState(false);

  // Admin panel state
  const [activeTab, setActiveTab] = useState<
    | 'students'
    | 'grades'
    | 'videos'
    | 'materials'
    | 'exams'
    | 'support'
    | 'chat'
    | 'admins'
    | 'announcement'
  >(initialTab);
  const [students, setStudents] = useState<StudentProfile[]>([]);
  const [allResults, setAllResults] = useState<QuizResultRecord[]>([]);
  const [activeSessions, setActiveSessions] = useState<ActiveSessionRecord[]>([]);
  const [showOnlineDevicesPanel, setShowOnlineDevicesPanel] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [supportMessages, setSupportMessages] = useState<SupportMessageRecord[]>([]);
  const [loadingSupportMessages, setLoadingSupportMessages] = useState(false);
  const [supportMessagesError, setSupportMessagesError] = useState('');
  const [supportRetryTick, setSupportRetryTick] = useState(0);
  const [adminsList, setAdminsList] = useState<AdminUserRecord[]>([]);
  const [checkingAdmin, setCheckingAdmin] = useState<boolean>(true);
  const [isFirebaseAdminEmail, setIsFirebaseAdminEmail] = useState<boolean>(false);
  const [needsAdminVerification, setNeedsAdminVerification] = useState<boolean>(false);
  const [verifyingActionBusy, setVerifyingActionBusy] = useState<boolean>(false);
  const [verificationNotice, setVerificationNotice] = useState<string>('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminName, setNewAdminName] = useState('');
  const [adminAddError, setAdminAddError] = useState('');
  const [adminAddSuccess, setAdminAddSuccess] = useState('');
  const [addingAdmin, setAddingAdmin] = useState(false);
  const [removingAdminKey, setRemovingAdminKey] = useState<string | null>(null);

  // Change shared passcode inside TAB 5
  const [newSharedPasscode, setNewSharedPasscode] = useState('');
  const [confirmNewSharedPasscode, setConfirmNewSharedPasscode] = useState('');
  const [passcodeUpdateMsg, setPasscodeUpdateMsg] = useState('');
  const [passcodeUpdateErr, setPasscodeUpdateErr] = useState('');
  const [updatingSharedPasscode, setUpdatingSharedPasscode] = useState(false);

  // Announcement & notifications management state
  const [announcementMsg, setAnnouncementMsg] = useState('');
  const [announcementActive, setAnnouncementActive] = useState(true);
  const [savingAnnouncement, setSavingAnnouncement] = useState(false);
  const [announcementSuccess, setAnnouncementSuccess] = useState('');
  const [announcementError, setAnnouncementError] = useState('');
  const [deletingNotifId, setDeletingNotifId] = useState<string | null>(null);
  const [confirmDeleteNotifId, setConfirmDeleteNotifId] = useState<string | null>(null);
  const [confirmClearAllNotifs, setConfirmClearAllNotifs] = useState(false);
  const [clearingAllNotifs, setClearingAllNotifs] = useState(false);
  const [notifManageError, setNotifManageError] = useState('');
  const [notifManageSuccess, setNotifManageSuccess] = useState('');

  const [loadingData, setLoadingData] = useState(false);
  const [adminDataError, setAdminDataError] = useState('');

  // Filters
  const [studentSearch, setStudentSearch] = useState('');
  const [studentDeptFilter, setStudentDeptFilter] = useState<'all' | DepartmentId>('all');
  const [selectedStudentUid, setSelectedStudentUid] = useState<string | null>(null);

  const [gradeSubjectFilter, setGradeSubjectFilter] = useState<'all' | SubjectId>('all');
  const [gradeDiffFilter, setGradeDiffFilter] = useState<'all' | QuizDifficulty>('all');

  // Add video form state
  const videoFormRef = useRef<HTMLFormElement | null>(null);
  const [publishMode, setPublishMode] = useState<'link' | 'upload'>('link');
  const [vidTitle, setVidTitle] = useState('');
  const [vidDesc, setVidDesc] = useState('');
  const [vidSubject, setVidSubject] = useState<SubjectId>('law');
  const [vidDept, setVidDept] = useState<VideoDepartmentFilter>('all');
  const [vidServer, setVidServer] = useState<VideoServerType>('youtube');
  const [vidUrl, setVidUrl] = useState('');
  const [vidDuration, setVidDuration] = useState('35:00');
  const [vidInstructor, setVidInstructor] = useState('دكتور المادة');
  const [vidOrder, setVidOrder] = useState(1);
  const [vidError, setVidError] = useState('');
  const [vidSuccess, setVidSuccess] = useState('');
  const [savingVid, setSavingVid] = useState(false);
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadedFileName, setUploadedFileName] = useState('');

  // Add study materials (images & PDF) state
  const materialFormRef = useRef<HTMLFormElement | null>(null);
  const [matPublishMode, setMatPublishMode] = useState<'upload' | 'link'>('upload');
  const [matTitle, setMatTitle] = useState('');
  const [matDesc, setMatDesc] = useState('');
  const [matSubject, setMatSubject] = useState<SubjectId>(initialMaterialSubject);
  const [matDept, setMatDept] = useState<VideoDepartmentFilter>('all');
  const [matType, setMatType] = useState<StudyMaterialType>('image');
  const [matUrl, setMatUrl] = useState('');
  const [matOrder, setMatOrder] = useState(1);
  const [matError, setMatError] = useState('');
  const [matSuccess, setMatSuccess] = useState('');
  const [savingMat, setSavingMat] = useState(false);
  const [uploadingMat, setUploadingMat] = useState(false);
  const [matUploadStatus, setMatUploadStatus] = useState('');
  const [matFilterSubject, setMatFilterSubject] = useState<'all' | SubjectId>('all');

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setMatSubject(initialMaterialSubject);
  }, [initialMaterialSubject]);

  const verifyAdminAccess = useCallback(async () => {
    setCheckingAdmin(true);
    const currentUser = auth.currentUser ?? firebaseUser;
    const lowerEmail = (currentUser.email || '').trim().toLowerCase();

    if (currentUser.emailVerified && lowerEmail === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      setIsFirebaseAdminEmail(true);
      setNeedsAdminVerification(false);
      setCheckingAdmin(false);
      return;
    }

    try {
      const uidSnap = await getDoc(doc(db, 'admins', currentUser.uid));
      if (uidSnap.exists()) {
        setIsFirebaseAdminEmail(true);
        setNeedsAdminVerification(false);
        setCheckingAdmin(false);
        return;
      }
    } catch {
      // ignore single-doc lookup error
    }

    if (lowerEmail && !lowerEmail.includes('/')) {
      try {
        const emailSnap = await getDoc(doc(db, 'adminEmails', lowerEmail));
        if (emailSnap.exists() || lowerEmail === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
          if (currentUser.emailVerified) {
            setIsFirebaseAdminEmail(true);
            setNeedsAdminVerification(false);
          } else {
            setIsFirebaseAdminEmail(false);
            setNeedsAdminVerification(true);
          }
          setCheckingAdmin(false);
          return;
        }
      } catch {
        // ignore
      }
    }

    if (lowerEmail === ADMIN_BOOTSTRAP_EMAIL.toLowerCase() && !currentUser.emailVerified) {
      setIsFirebaseAdminEmail(false);
      setNeedsAdminVerification(true);
      setCheckingAdmin(false);
      return;
    }

    setIsFirebaseAdminEmail(false);
    setNeedsAdminVerification(false);
    setCheckingAdmin(false);
  }, [firebaseUser]);

  useEffect(() => {
    setAdminUnlocked(false);
    setSharedPasscodeInput('');
    setConfirmSharedPasscodeInput('');
    setSharedGateError('');
    void verifyAdminAccess();
  }, [verifyAdminAccess]);

  const loadSharedPasscodeConfig = useCallback(async () => {
    setLoadingPasscodeConfig(true);
    setSharedGateError('');
    try {
      const snap = await getDoc(doc(db, 'adminSecurity', 'passcode'));
      if (snap.exists()) {
        const data = snap.data() as Partial<SharedAdminPasscodeRecord>;
        if (typeof data.salt === 'string' && typeof data.hash === 'string') {
          setSharedPasscodeRecord({
            salt: data.salt,
            hash: data.hash,
            updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : undefined,
          });
        } else {
          setSharedPasscodeRecord(null);
        }
      } else {
        setSharedPasscodeRecord(null);
      }
    } catch (err) {
      logFirestoreError(err, OperationType.GET, 'adminSecurity/passcode');
      setSharedGateError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر تحميل إعدادات كلمة سر لوحة الإدارة.')
      );
    } finally {
      setLoadingPasscodeConfig(false);
    }
  }, []);

  useEffect(() => {
    if (!checkingAdmin && isFirebaseAdminEmail) {
      void loadSharedPasscodeConfig();
    } else if (!checkingAdmin && !isFirebaseAdminEmail) {
      setSharedPasscodeRecord(null);
      setAdminUnlocked(false);
    }
  }, [checkingAdmin, isFirebaseAdminEmail, loadSharedPasscodeConfig]);

  useEffect(() => {
    const fetchAnnouncementSettings = async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'announcement'));
        if (snap.exists()) {
          const data = snap.data() as { message?: string; active?: boolean };
          setAnnouncementMsg(data.message || '');
          setAnnouncementActive(Boolean(data.active));
        } else {
          setAnnouncementActive(true);
        }
      } catch {
        // ignore
      }
    };
    void fetchAnnouncementSettings();
  }, []);

  const handleSaveAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnnouncementError('');
    setAnnouncementSuccess('');
    setSavingAnnouncement(true);
    try {
      const cleanMsg = announcementMsg.trim().slice(0, 500);
      await setDoc(doc(db, 'settings', 'announcement'), {
        message: cleanMsg,
        active: announcementActive,
        updatedAt: serverTimestamp(),
      });
      if (announcementActive && cleanMsg.length >= 2) {
        await publishPlatformNotification({
          type: 'announcement',
          title: 'تنبيه جديد من إدارة المنصة',
          body: cleanMsg,
          subjectId: 'all',
          department: 'all',
          targetPage: 'home',
          createdByUid: firebaseUser.uid,
        });
      }
      setAnnouncementSuccess(
        announcementActive && cleanMsg
          ? 'تم حفظ وتفعيل شريط الإشعارات في المنصة بنجاح!'
          : 'تم حفظ إعدادات شريط الإشعارات بنجاح.'
      );
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'settings/announcement');
      setAnnouncementError(getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ شريط الإشعارات.'));
    } finally {
      setSavingAnnouncement(false);
    }
  };

  const handleDeleteAdminNotification = async (notifId: string) => {
    setNotifManageError('');
    setNotifManageSuccess('');
    setDeletingNotifId(notifId);
    const path = `notifications/${notifId}`;
    try {
      await deleteDoc(doc(db, 'notifications', notifId));
      setConfirmDeleteNotifId(null);
      setNotifManageSuccess('تم حذف الإشعار بنجاح من صفحة الإشعارات.');
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setNotifManageError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الإشعار.'));
    } finally {
      setDeletingNotifId(null);
    }
  };

  const handleClearAllNotifications = async () => {
    if (notifications.length === 0) return;
    setNotifManageError('');
    setNotifManageSuccess('');
    setClearingAllNotifs(true);
    try {
      const batch = writeBatch(db);
      notifications.forEach((item) => {
        batch.delete(doc(db, 'notifications', item.id));
      });
      await batch.commit();
      setConfirmClearAllNotifs(false);
      setNotifManageSuccess(`تم مسح جميع الإشعارات (${notifications.length}) بنجاح.`);
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, 'notifications/bulk');
      setNotifManageError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف جميع الإشعارات.'));
    } finally {
      setClearingAllNotifs(false);
    }
  };

  useEffect(() => {
    const checkStatus = async () => {
      try {
        const headers: Record<string, string> = {};
        if (adminToken) {
          headers.Authorization = `Bearer ${adminToken}`;
        }
        const res = await fetch('/api/admin/status', { headers });
        const contentType = res.headers.get('content-type') || '';
        if (!res.ok || !contentType.includes('application/json')) {
          setApiAvailable(false);
          setServerConfigured(false);
          return;
        }
        const data = (await res.json()) as {
          isConfigured?: boolean;
          authenticated?: boolean;
        };
        if (typeof data.isConfigured !== 'boolean') {
          setApiAvailable(false);
          setServerConfigured(false);
          return;
        }
        setApiAvailable(true);
        setServerConfigured(data.isConfigured);
        if (adminToken && !data.authenticated) {
          setAdminToken(null);
        }
      } catch {
        setApiAvailable(false);
        setServerConfigured(false);
      }
    };
    void checkStatus();
  }, [adminToken]);

  useEffect(() => {
    if (apiAvailable === false) {
      setPublishMode('link');
      setMatPublishMode('link');
    }
  }, [apiAvailable]);

  const fetchMergedAdmins = async (knownStudents: StudentProfile[] = students) => {
    const mergedMap = new Map<string, AdminUserRecord>();
    let fetchErr: unknown = null;

    const upsertRecord = (
      key: string,
      patch: {
        uid?: string;
        email?: string;
        fullName?: string;
        addedBy?: string;
        createdAt?: unknown;
        adminDocId?: string;
        emailDocId?: string;
      }
    ) => {
      const existing = mergedMap.get(key);
      if (existing) {
        if (!existing.uid && patch.uid) existing.uid = patch.uid;
        if (!existing.email && patch.email) existing.email = patch.email;
        if ((!existing.fullName || existing.fullName === 'مشرف مساعد') && patch.fullName) {
          existing.fullName = patch.fullName;
        }
        if (!existing.addedBy && patch.addedBy) existing.addedBy = patch.addedBy;
        if (patch.adminDocId && !existing.adminDocIds.includes(patch.adminDocId)) {
          existing.adminDocIds.push(patch.adminDocId);
        }
        if (patch.emailDocId && !existing.emailDocIds.includes(patch.emailDocId)) {
          existing.emailDocIds.push(patch.emailDocId);
        }
        return;
      }
      mergedMap.set(key, {
        uid: patch.uid || '',
        email: patch.email || '',
        fullName: patch.fullName || 'مشرف مساعد',
        addedBy: patch.addedBy || 'developer',
        createdAt: patch.createdAt,
        adminDocIds: patch.adminDocId ? [patch.adminDocId] : [],
        emailDocIds: patch.emailDocId ? [patch.emailDocId] : [],
      });
    };

    try {
      const aSnap = await getDocs(query(collection(db, 'admins'), limit(100)));
      for (const docSnap of aSnap.docs) {
        const adm = docSnap.data() as Partial<AdminUserRecord>;
        const rawEmail = (adm.email || '').trim().toLowerCase();
        const docUid = (adm.uid || docSnap.id || '').trim();

        // Auto-migrate any legacy adm_... record to exact UID + adminEmails
        if (docSnap.id.startsWith('adm_') && rawEmail && !rawEmail.includes('/')) {
          try {
            const emailDocRef = doc(db, 'adminEmails', rawEmail);
            const emailExisting = await getDoc(emailDocRef);
            if (!emailExisting.exists()) {
              await setDoc(emailDocRef, {
                email: rawEmail,
                fullName: adm.fullName || 'مشرف مساعد',
                addedBy: adm.addedBy || firebaseUser.email || 'developer',
                createdAt: serverTimestamp(),
              });
            }
            const matchedStudent = knownStudents.find(
              (s) => (s.email || '').trim().toLowerCase() === rawEmail
            );
            if (matchedStudent && matchedStudent.uid) {
              const uidDocRef = doc(db, 'admins', matchedStudent.uid);
              const uidExisting = await getDoc(uidDocRef);
              if (!uidExisting.exists()) {
                await setDoc(uidDocRef, {
                  uid: matchedStudent.uid,
                  email: rawEmail,
                  fullName: adm.fullName || matchedStudent.fullName,
                  addedBy: adm.addedBy || firebaseUser.email || 'developer',
                  createdAt: serverTimestamp(),
                });
              }
              upsertRecord(`email:${rawEmail}`, {
                uid: matchedStudent.uid,
                email: rawEmail,
                fullName: adm.fullName || matchedStudent.fullName,
                addedBy: adm.addedBy || firebaseUser.email || 'developer',
                adminDocId: matchedStudent.uid,
                emailDocId: rawEmail,
              });
            } else {
              upsertRecord(`email:${rawEmail}`, {
                email: rawEmail,
                fullName: adm.fullName || 'مشرف مساعد',
                addedBy: adm.addedBy || firebaseUser.email || 'developer',
                emailDocId: rawEmail,
              });
            }
            await deleteDoc(doc(db, 'admins', docSnap.id));
            continue;
          } catch {
            // Fall through and register the legacy docId so it can still be removed manually
          }
        }

        const key = rawEmail ? `email:${rawEmail}` : `uid:${docSnap.id}`;
        upsertRecord(key, {
          uid: docUid,
          email: rawEmail,
          fullName: adm.fullName,
          addedBy: adm.addedBy,
          createdAt: adm.createdAt,
          adminDocId: docSnap.id,
        });
      }
    } catch (err) {
      logFirestoreError(err, OperationType.LIST, 'admins');
      fetchErr = fetchErr ?? err;
    }

    try {
      const eSnap = await getDocs(query(collection(db, 'adminEmails'), limit(100)));
      for (const docSnap of eSnap.docs) {
        const inv = docSnap.data() as {
          email?: string;
          fullName?: string;
          addedBy?: string;
          createdAt?: unknown;
        };
        const emailLower = (inv.email || docSnap.id).trim().toLowerCase();
        const matchedStudent = knownStudents.find(
          (s) => (s.email || '').trim().toLowerCase() === emailLower
        );
        upsertRecord(`email:${emailLower}`, {
          uid: matchedStudent?.uid || '',
          email: emailLower,
          fullName: inv.fullName || matchedStudent?.fullName || 'مشرف مساعد',
          addedBy: inv.addedBy || 'developer',
          createdAt: inv.createdAt,
          emailDocId: docSnap.id,
        });
      }
    } catch (err) {
      logFirestoreError(err, OperationType.LIST, 'adminEmails');
      fetchErr = fetchErr ?? err;
    }

    if (fetchErr) {
      setAdminAddError(
        getFriendlyFirestoreErrorMessage(fetchErr, 'تعذر تحميل قائمة المشرفين من قاعدة البيانات.')
      );
    }

    const list = Array.from(mergedMap.values()).filter(
      (a) => a.email.toLowerCase() !== ADMIN_BOOTSTRAP_EMAIL.toLowerCase()
    );
    setAdminsList(list);
  };

  const loadAdminRecords = async () => {
    if (!isFirebaseAdminEmail) return;
    setLoadingData(true);
    setAdminDataError('');
    try {
      const studentsQuery = query(
        collection(db, 'students'),
        where('academicYear', '==', 'first'),
        limit(300)
      );
      const resultsQuery = query(
        collection(db, 'quizResults'),
        where('totalQuestions', '>=', 1),
        limit(500)
      );

      let loadedStudents: StudentProfile[] = [];
      let loadedResults: QuizResultRecord[] = [];
      let firstError: unknown = null;

      try {
        const sSnap = await getDocs(studentsQuery);
        loadedStudents = sSnap.docs.map((d) => d.data() as StudentProfile);
        loadedStudents.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
      } catch (err) {
        logFirestoreError(err, OperationType.LIST, 'students');
        firstError = firstError ?? err;
      }

      try {
        const rSnap = await getDocs(resultsQuery);
        loadedResults = rSnap.docs.map((d) => d.data() as QuizResultRecord);
        loadedResults.sort((a, b) => {
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
      } catch (err) {
        logFirestoreError(err, OperationType.LIST, 'quizResults');
        firstError = firstError ?? err;
      }

      setStudents(loadedStudents);
      setAllResults(loadedResults);
      await fetchMergedAdmins(loadedStudents);
      if (firstError) {
        setAdminDataError(
          getFriendlyFirestoreErrorMessage(
            firstError,
            'تعذر تحميل بعض سجلات الطلاب أو الدرجات من قاعدة البيانات.'
          )
        );
      }
    } finally {
      setLoadingData(false);
    }
  };

  const handleAddAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminAddError('');
    setAdminAddSuccess('');

    const emailClean = newAdminEmail.trim().toLowerCase();
    const nameClean = (newAdminName.trim() || 'مشرف مساعد').slice(0, 100);
    if (!emailClean || !emailClean.includes('@') || emailClean.includes('/')) {
      setAdminAddError('يرجى إدخال بريد إلكتروني صحيح للأدمن الجديد.');
      return;
    }

    if (emailClean === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      setAdminAddError('هذا هو حساب المطور الأساسي وهو أدمن بالفعل.');
      return;
    }

    setAddingAdmin(true);
    try {
      const matchedStudent = students.find(
        (s) => (s.email || '').trim().toLowerCase() === emailClean
      );

      const emailDocRef = doc(db, 'adminEmails', emailClean);
      const emailSnap = await getDoc(emailDocRef);
      await setDoc(emailDocRef, {
        email: emailClean,
        fullName: matchedStudent ? matchedStudent.fullName : nameClean,
        addedBy: firebaseUser.email || 'developer',
        createdAt: emailSnap.exists()
          ? emailSnap.data().createdAt ?? serverTimestamp()
          : serverTimestamp(),
      });

      if (matchedStudent && matchedStudent.uid) {
        const uidDocRef = doc(db, 'admins', matchedStudent.uid);
        const uidSnap = await getDoc(uidDocRef);
        await setDoc(uidDocRef, {
          uid: matchedStudent.uid,
          email: emailClean,
          fullName: matchedStudent.fullName || nameClean,
          addedBy: firebaseUser.email || 'developer',
          createdAt: uidSnap.exists()
            ? uidSnap.data().createdAt ?? serverTimestamp()
            : serverTimestamp(),
        });
      }

      setNewAdminEmail('');
      setNewAdminName('');
      setAdminAddSuccess('تمت إضافة الأدمن الجديد بنجاح! يمكنه الآن فتح لوحة الإدارة فوراً.');
      await fetchMergedAdmins(students);
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, `adminEmails/${emailClean}`);
      setAdminAddError(getFriendlyFirestoreErrorMessage(err, 'تعذر إضافة الأدمن الجديد. تأكد من الصلاحيات.'));
    } finally {
      setAddingAdmin(false);
    }
  };

  const handleRemoveAdmin = async (adm: AdminUserRecord) => {
    setAdminAddError('');
    setAdminAddSuccess('');

    const admEmailLower = (adm.email || '').trim().toLowerCase();
    if (admEmailLower === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      setAdminAddError('لا يمكن إزالة صلاحية المطور الأساسي للمنصة.');
      return;
    }

    if (
      (adm.uid && adm.uid === firebaseUser.uid) ||
      (admEmailLower && admEmailLower === (firebaseUser.email || '').trim().toLowerCase())
    ) {
      setAdminAddError('لا يمكنك إزالة صلاحية حسابك الحالي أثناء فتح لوحة الإدارة.');
      return;
    }

    const rowKey = adm.uid || admEmailLower || adm.adminDocIds[0] || adm.emailDocIds[0] || 'removing';
    setRemovingAdminKey(rowKey);

    try {
      const adminIdsToDelete = new Set<string>(adm.adminDocIds);
      if (adm.uid && FIELD_LIMITS.ID_PATTERN.test(adm.uid)) {
        adminIdsToDelete.add(adm.uid);
      }

      const emailIdsToDelete = new Set<string>(adm.emailDocIds);
      if (admEmailLower && admEmailLower.length >= 3 && !admEmailLower.includes('/')) {
        emailIdsToDelete.add(admEmailLower);
      }

      for (const st of students) {
        const stEmail = (st.email || '').trim().toLowerCase();
        if (
          (adm.uid && st.uid === adm.uid) ||
          (admEmailLower && stEmail === admEmailLower)
        ) {
          if (st.uid && FIELD_LIMITS.ID_PATTERN.test(st.uid)) {
            adminIdsToDelete.add(st.uid);
          }
          if (stEmail && stEmail.length >= 3 && !stEmail.includes('/')) {
            emailIdsToDelete.add(stEmail);
          }
        }
      }

      for (const docId of adminIdsToDelete) {
        if (FIELD_LIMITS.ID_PATTERN.test(docId)) {
          await deleteDoc(doc(db, 'admins', docId));
        }
      }

      for (const emailId of emailIdsToDelete) {
        if (emailId.length >= 3 && emailId.length <= 150 && !emailId.includes('/')) {
          await deleteDoc(doc(db, 'adminEmails', emailId));
        }
      }

      setAdminsList((prev) =>
        prev.filter((a) => {
          const sameUid = Boolean(adm.uid && a.uid && a.uid === adm.uid);
          const sameEmail = Boolean(admEmailLower && a.email.toLowerCase() === admEmailLower);
          return !sameUid && !sameEmail;
        })
      );
      setAdminAddSuccess(`تمت إزالة صلاحية الأدمن عن ${adm.fullName || adm.email} بنجاح.`);
      await fetchMergedAdmins(students);
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, `admins/${adm.uid || admEmailLower}`);
      setAdminAddError(getFriendlyFirestoreErrorMessage(err, 'تعذر إزالة المشرف. تأكد من صلاحية حسابك.'));
    } finally {
      setRemovingAdminKey(null);
    }
  };

  const handleMakeStudentAdmin = async (st: StudentProfile) => {
    setAdminAddError('');
    setAdminAddSuccess('');
    const emailClean = (st.email || '').trim().toLowerCase();
    if (!st.uid) {
      setAdminAddError(`تعذر العثور على معرف الطالب ${st.fullName}.`);
      return;
    }

    if (
      adminsList.some(
        (a) => a.uid === st.uid || (emailClean && a.email.toLowerCase() === emailClean)
      )
    ) {
      setAdminAddError(`هذا الطالب (${st.fullName}) مسجل كأدمن بالفعل.`);
      return;
    }

    try {
      const displayEmail = emailClean || `${st.uid}@awsim.student`;
      const uidDocRef = doc(db, 'admins', st.uid);
      const uidSnap = await getDoc(uidDocRef);
      await setDoc(uidDocRef, {
        uid: st.uid,
        email: displayEmail,
        fullName: st.fullName.slice(0, 100),
        addedBy: firebaseUser.email || 'developer',
        createdAt: uidSnap.exists()
          ? uidSnap.data().createdAt ?? serverTimestamp()
          : serverTimestamp(),
      });

      if (emailClean && !emailClean.includes('/')) {
        const emailDocRef = doc(db, 'adminEmails', emailClean);
        const emailSnap = await getDoc(emailDocRef);
        await setDoc(emailDocRef, {
          email: emailClean,
          fullName: st.fullName.slice(0, 100),
          addedBy: firebaseUser.email || 'developer',
          createdAt: emailSnap.exists()
            ? emailSnap.data().createdAt ?? serverTimestamp()
            : serverTimestamp(),
        });
      }

      setAdminAddSuccess(
        `تمت ترقية الطالب ${st.fullName} إلى مشرف (أدمن) بنجاح! يمكنه الآن الدخول لصفحة الأدمن.`
      );
      await fetchMergedAdmins(students);
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, `admins/${st.uid}`);
      setAdminAddError(getFriendlyFirestoreErrorMessage(err, 'تعذر تعيين الطالب كأدمن.'));
    }
  };

  useEffect(() => {
    if (!checkingAdmin && isFirebaseAdminEmail && adminUnlocked) {
      void loadAdminRecords();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkingAdmin, isFirebaseAdminEmail, adminUnlocked]);

  useEffect(() => {
    if (checkingAdmin || !isFirebaseAdminEmail || !adminUnlocked) {
      setSupportMessages([]);
      setLoadingSupportMessages(false);
      setSupportMessagesError('');
      return;
    }

    setLoadingSupportMessages(true);
    setSupportMessagesError('');
    const supportQuery = query(
      collection(db, 'supportMessages'),
      where('department', 'in', ['mis', 'admin']),
      limit(100)
    );

    const unsubSupport = onSnapshot(
      supportQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as SupportMessageRecord);
        list.sort((a, b) => {
          const aOpen = a.status === 'open' ? 0 : 1;
          const bOpen = b.status === 'open' ? 0 : 1;
          if (aOpen !== bOpen) return aOpen - bOpen;
          const ta = (a.createdAt as { seconds?: number })?.seconds ?? 0;
          const tb = (b.createdAt as { seconds?: number })?.seconds ?? 0;
          return tb - ta;
        });
        setSupportMessages(list);
        setLoadingSupportMessages(false);
        setSupportMessagesError('');
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'supportMessages');
        setSupportMessagesError(
          getFriendlyFirestoreErrorMessage(
            err,
            'تعذر تحميل رسائل الدعم من قاعدة البيانات.'
          )
        );
        setLoadingSupportMessages(false);
      }
    );

    return unsubSupport;
  }, [checkingAdmin, isFirebaseAdminEmail, adminUnlocked, supportRetryTick]);

  useEffect(() => {
    if (checkingAdmin || !isFirebaseAdminEmail || !adminUnlocked) {
      setActiveSessions([]);
      return;
    }

    setNowMs(Date.now());
    const tickTimer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);

    const sessionsQuery = query(
      collection(db, 'activeSessions'),
      where('activeBucket', '==', 'online'),
      limit(200)
    );

    const unsubSessions = onSnapshot(
      sessionsQuery,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ActiveSessionRecord);
        setActiveSessions(list);
      },
      (err) => {
        logFirestoreError(err, OperationType.LIST, 'activeSessions');
      }
    );

    return () => {
      window.clearInterval(tickTimer);
      unsubSessions();
    };
  }, [checkingAdmin, isFirebaseAdminEmail, adminUnlocked]);

  const trySyncServerToken = async (passcode: string) => {
    if (apiAvailable !== true) return;
    try {
      const endpoint = serverConfigured === false ? '/api/admin/setup' : '/api/admin/verify';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as { token?: string };
      if (data.token) {
        setAdminToken(data.token);
        setServerConfigured(true);
      }
    } catch {
      // Optional server upload token sync; never blocks Firestore-verified admin access
    }
  };

  const handleSetupSharedPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSharedGateError('');
    const trimmed = sharedPasscodeInput.trim();
    if (trimmed.length < 6) {
      setSharedGateError('يجب أن تتكون كلمة سر لوحة الإدارة من 6 أحرف على الأقل.');
      return;
    }
    if (trimmed !== confirmSharedPasscodeInput.trim()) {
      setSharedGateError('كلمتا السر غير متطابقتين.');
      return;
    }

    setSharedGateBusy(true);
    try {
      const salt = createRandomSalt();
      const hash = await sha256Hex(`${salt}:${trimmed}`);
      const updatedBy = (firebaseUser.email || firebaseUser.uid || 'admin').slice(0, 150);
      await setDoc(doc(db, 'adminSecurity', 'passcode'), {
        salt,
        hash,
        updatedBy,
        updatedAt: serverTimestamp(),
      });
      setSharedPasscodeRecord({ salt, hash, updatedBy });
      setAdminUnlocked(true);
      setSharedPasscodeInput('');
      setConfirmSharedPasscodeInput('');
      void trySyncServerToken(trimmed);
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'adminSecurity/passcode');
      setSharedGateError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ كلمة سر لوحة الإدارة.')
      );
    } finally {
      setSharedGateBusy(false);
    }
  };

  const handleUnlockSharedPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setSharedGateError('');
    const trimmed = sharedPasscodeInput.trim();
    if (!trimmed) {
      setSharedGateError('يرجى إدخال كلمة سر لوحة الإدارة.');
      return;
    }
    if (!sharedPasscodeRecord) {
      setSharedGateError('لم يتم تعيين كلمة سر لوحة الإدارة بعد.');
      return;
    }

    setSharedGateBusy(true);
    try {
      const attemptHash = await sha256Hex(`${sharedPasscodeRecord.salt}:${trimmed}`);
      if (attemptHash !== sharedPasscodeRecord.hash) {
        setSharedGateError('كلمة سر لوحة الإدارة غير صحيحة.');
        return;
      }
      setAdminUnlocked(true);
      setSharedPasscodeInput('');
      void trySyncServerToken(trimmed);
    } catch {
      setSharedGateError('تعذر التحقق من كلمة السر، حاول مرة أخرى.');
    } finally {
      setSharedGateBusy(false);
    }
  };

  const handleUpdateSharedPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasscodeUpdateErr('');
    setPasscodeUpdateMsg('');
    const trimmed = newSharedPasscode.trim();
    if (trimmed.length < 6) {
      setPasscodeUpdateErr('يجب أن تتكون كلمة السر الجديدة من 6 أحرف على الأقل.');
      return;
    }
    if (trimmed !== confirmNewSharedPasscode.trim()) {
      setPasscodeUpdateErr('كلمتا السر غير متطابقتين.');
      return;
    }

    setUpdatingSharedPasscode(true);
    try {
      const salt = createRandomSalt();
      const hash = await sha256Hex(`${salt}:${trimmed}`);
      const updatedBy = (firebaseUser.email || firebaseUser.uid || 'admin').slice(0, 150);
      await setDoc(doc(db, 'adminSecurity', 'passcode'), {
        salt,
        hash,
        updatedBy,
        updatedAt: serverTimestamp(),
      });
      setSharedPasscodeRecord({ salt, hash, updatedBy });
      setNewSharedPasscode('');
      setConfirmNewSharedPasscode('');
      setPasscodeUpdateMsg(
        'تم تحديث كلمة سر لوحة الإدارة بنجاح! تسري كلمة السر الجديدة فوراً على جميع المشرفين.'
      );
    } catch (err) {
      logFirestoreError(err, OperationType.WRITE, 'adminSecurity/passcode');
      setPasscodeUpdateErr(
        getFriendlyFirestoreErrorMessage(err, 'تعذر تحديث كلمة سر لوحة الإدارة.')
      );
    } finally {
      setUpdatingSharedPasscode(false);
    }
  };

  const handleLockAdminPanel = () => {
    setAdminUnlocked(false);
    setAdminToken(null);
    setSharedPasscodeInput('');
    setConfirmSharedPasscodeInput('');
    setSharedGateError('');
    setPasscodeInput('');
    setConfirmPasscodeInput('');
    setGateError('');
  };

  const handleSetupPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError('');
    const trimmed = passcodeInput.trim();
    if (trimmed.length < 6) {
      setGateError('يجب أن تتكون كلمة سر السيرفر من 6 أحرف على الأقل.');
      return;
    }
    if (trimmed !== confirmPasscodeInput.trim()) {
      setGateError('كلمتا السر غير متطابقتين.');
      return;
    }
    setGateBusy(true);
    try {
      const res = await fetch('/api/admin/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setGateError(data.error || 'تعذر حفظ كلمة سر السيرفر.');
        return;
      }
      setAdminToken(data.token);
      setServerConfigured(true);
      setPasscodeInput('');
      setConfirmPasscodeInput('');
    } catch {
      setGateError('تعذر الاتصال بخادم التحقق.');
    } finally {
      setGateBusy(false);
    }
  };

  const handleVerifyPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError('');
    const trimmed = passcodeInput.trim();
    if (!trimmed) {
      setGateError('يرجى إدخال كلمة سر السيرفر.');
      return;
    }
    setGateBusy(true);
    try {
      const res = await fetch('/api/admin/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      });
      const data = (await res.json()) as { token?: string; error?: string };
      if (!res.ok || !data.token) {
        setGateError(data.error || 'كلمة سر السيرفر غير صحيحة.');
        return;
      }
      setAdminToken(data.token);
      setPasscodeInput('');
    } catch {
      setGateError('تعذر الاتصال بخادم التحقق.');
    } finally {
      setGateBusy(false);
    }
  };

  const handleAddVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    setVidError('');
    setVidSuccess('');

    const cleanTitle = vidTitle.trim().slice(0, FIELD_LIMITS.VIDEO_TITLE_MAX);
    const cleanDesc = vidDesc.trim().slice(0, FIELD_LIMITS.VIDEO_DESC_MAX);
    const cleanUrl = vidUrl.trim().slice(0, FIELD_LIMITS.VIDEO_URL_MAX);
    const cleanDuration = vidDuration.trim().slice(0, FIELD_LIMITS.DURATION_MAX);
    const cleanInstructor = vidInstructor.trim().slice(0, FIELD_LIMITS.INSTRUCTOR_MAX);

    if (cleanTitle.length < FIELD_LIMITS.VIDEO_TITLE_MIN) {
      setVidError('يرجى كتابة عنوان واضح للمحاضرة.');
      return;
    }
    if (!FIELD_LIMITS.URL_PATTERN.test(cleanUrl)) {
      setVidError('يجب أن يبدأ رابط الفيديو بـ https:// لضمان أمان التشغيل داخل المنصة.');
      return;
    }

    setSavingVid(true);
    const vidId = `vid_${vidSubject}_${Date.now()}`;
    const path = `videos/${vidId}`;
    try {
      await setDoc(doc(db, 'videos', vidId), {
        id: vidId,
        title: cleanTitle,
        description: cleanDesc,
        subjectId: vidSubject,
        department: vidDept,
        serverType: vidServer,
        videoUrl: cleanUrl,
        duration: cleanDuration,
        instructor: cleanInstructor,
        lectureOrder: Math.floor(Math.max(1, Math.min(200, Number(vidOrder) || 1))),
        createdByUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await publishPlatformNotification({
        type: 'video',
        title: `درس فيديو جديد: ${cleanTitle}`,
        body: `تمت إضافة محاضرة جديدة في مادة ${COURSE_MAP[vidSubject].name}${cleanDesc ? ` — ${cleanDesc}` : ''}`,
        subjectId: vidSubject,
        department: vidDept,
        targetPage: 'videos',
        createdByUid: firebaseUser.uid,
      });
      setVidTitle('');
      setVidDesc('');
      setVidUrl('');
      setUploadedFileName('');
      setUploadProgress(0);
      setVidOrder((prev) => Math.min(200, prev + 1));
      setVidSuccess('تم نشر الفيديو بنجاح وأصبح متاحاً للطلاب داخل مشغل المنصة!');
      onVideosChanged();
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, path);
      setVidError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر إضافة الفيديو. تأكد من صلاحية حساب الأدمن.')
      );
    } finally {
      setSavingVid(false);
    }
  };

  const detectServerTypeFromUrl = (rawUrl: string): VideoServerType | null => {
    const lower = rawUrl.trim().toLowerCase();
    if (!lower) return null;
    if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
    if (lower.includes('drive.google.com')) return 'gdrive';
    if (lower.includes('vimeo.com')) return 'vimeo';
    if (/\.(mp4|webm|ogg)(\?.*)?$/.test(lower)) return 'mp4';
    return null;
  };

  const handleVidUrlChange = (value: string) => {
    setVidUrl(value);
    const detected = detectServerTypeFromUrl(value);
    if (detected) {
      setVidServer(detected);
    }
  };

  const handleVideoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setVidError('');
    setVidSuccess('');

    if (!adminToken) {
      setVidError('يرجى التحقق من جلسة الإدارة أولاً.');
      return;
    }

    if (window.location.protocol !== 'https:') {
      setVidError(
        'الرفع المباشر للملفات متاح عبر رابط المنصة الآمن (HTTPS). يمكنك حالياً استخدام رابط YouTube أو Google Drive.'
      );
      return;
    }

    const lowerName = file.name.toLowerCase();
    let ext: 'mp4' | 'webm' | null = null;
    if (lowerName.endsWith('.mp4') || file.type === 'video/mp4') {
      ext = 'mp4';
    } else if (lowerName.endsWith('.webm') || file.type === 'video/webm') {
      ext = 'webm';
    }

    if (!ext) {
      setVidError('يرجى اختيار ملف فيديو بصيغة MP4 أو WebM فقط.');
      return;
    }

    const maxBytes = 200 * 1024 * 1024;
    if (file.size > maxBytes) {
      setVidError('حجم الفيديو يتجاوز 200 ميجابايت. يُفضّل رفعه على يوتيوب (غير مدرج) ولصق الرابط.');
      return;
    }

    setUploadingVideo(true);
    setUploadProgress(0);
    setUploadedFileName(file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/admin/upload-video');
    xhr.setRequestHeader('Authorization', `Bearer ${adminToken}`);
    xhr.setRequestHeader('X-Video-Ext', ext);
    xhr.setRequestHeader('Content-Type', ext === 'webm' ? 'video/webm' : 'video/mp4');

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      setUploadingVideo(false);
      try {
        const resData = JSON.parse(xhr.responseText || '{}') as {
          ok?: boolean;
          urlPath?: string;
          error?: string;
        };
        if (xhr.status >= 200 && xhr.status < 300 && resData.ok && resData.urlPath) {
          const fullUrl = `${window.location.origin}${resData.urlPath}`;
          setVidUrl(fullUrl);
          setVidServer('mp4');
          if (!vidTitle.trim()) {
            const cleanBaseName = file.name.replace(/\.(mp4|webm)$/i, '').replace(/[_-]+/g, ' ').trim();
            if (cleanBaseName.length >= 2) {
              setVidTitle(cleanBaseName.slice(0, FIELD_LIMITS.VIDEO_TITLE_MAX));
            }
          }
          setUploadProgress(100);
          setVidSuccess('تم رفع ملف الفيديو على السيرفر! أكمل البيانات ثم اضغط "نشر الفيديو في المنصة".');
        } else {
          setUploadedFileName('');
          setVidError(resData.error || 'تعذر رفع ملف الفيديو.');
        }
      } catch {
        setUploadedFileName('');
        setVidError('حدث خطأ في استجابة الخادم أثناء الرفع.');
      }
    };

    xhr.onerror = () => {
      setUploadingVideo(false);
      setUploadedFileName('');
      setVidError('انقطع الاتصال أثناء رفع الفيديو. تأكد من الإنترنت وحاول مجدداً.');
    };

    xhr.send(file);
  };

  const jumpToPublishVideo = () => {
    setActiveTab('videos');
    setTimeout(() => {
      videoFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const jumpToPublishMaterial = () => {
    setActiveTab('materials');
    setTimeout(() => {
      materialFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleDeleteVideo = async (videoId: string) => {
    setVidError('');
    const path = `videos/${videoId}`;
    try {
      await deleteDoc(doc(db, 'videos', videoId));
      onVideosChanged();
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setVidError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الفيديو.'));
    }
  };

  const handleMatUrlChange = (value: string) => {
    setMatUrl(value);
    const lower = value.trim().toLowerCase();
    if (lower.includes('.pdf') || lower.includes('application/pdf')) {
      setMatType('pdf');
    } else if (/\.(jpg|jpeg|png|webp)(\?.*)?$/.test(lower)) {
      setMatType('image');
    }
  };

  const uploadSingleMaterialFile = async (
    file: File,
    ext: 'jpg' | 'jpeg' | 'png' | 'webp' | 'pdf'
  ): Promise<{ urlPath: string; materialType: StudyMaterialType }> => {
    const mimeMap: Record<typeof ext, string> = {
      pdf: 'application/pdf',
      png: 'image/png',
      webp: 'image/webp',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
    };

    const res = await fetch('/api/admin/upload-material', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'X-Material-Ext': ext,
        'Content-Type': mimeMap[ext],
      },
      body: file,
    });

    const data = (await res.json()) as {
      ok?: boolean;
      urlPath?: string;
      materialType?: StudyMaterialType;
      error?: string;
    };
    if (!res.ok || !data.ok || !data.urlPath || !data.materialType) {
      throw new Error(data.error || 'تعذر رفع الملف على السيرفر.');
    }
    return { urlPath: data.urlPath, materialType: data.materialType };
  };

  const getMaterialExt = (file: File): 'jpg' | 'jpeg' | 'png' | 'webp' | 'pdf' | null => {
    const lower = file.name.toLowerCase();
    if (lower.endsWith('.pdf') || file.type === 'application/pdf') return 'pdf';
    if (lower.endsWith('.png') || file.type === 'image/png') return 'png';
    if (lower.endsWith('.webp') || file.type === 'image/webp') return 'webp';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg') || file.type === 'image/jpeg') {
      return lower.endsWith('.jpeg') ? 'jpeg' : 'jpg';
    }
    return null;
  };

  const handleMaterialFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    const files: File[] = fileList ? Array.from(fileList) : [];
    e.target.value = '';
    if (files.length === 0) return;

    setMatError('');
    setMatSuccess('');

    if (!adminToken) {
      setMatError('يرجى التحقق من جلسة الإدارة أولاً.');
      return;
    }

    if (window.location.protocol !== 'https:') {
      setMatError(
        'رفع الملفات متاح عبر رابط المنصة الآمن (HTTPS). يمكنك حالياً لصق رابط Google Drive أو رابط مباشر في تبويب الروابط.'
      );
      return;
    }

    const maxBytes = 50 * 1024 * 1024;
    for (const f of files) {
      if (!getMaterialExt(f)) {
        setMatError(`الملف "${f.name}" غير مدعوم. يُسمح فقط بالصور (JPG/PNG/WebP) أو PDF.`);
        return;
      }
      if (f.size > maxBytes) {
        setMatError(`الملف "${f.name}" يتجاوز 50 ميجابايت.`);
        return;
      }
    }

    setUploadingMat(true);
    let batchPublishedCount = 0;
    try {
      if (files.length === 1) {
        const file = files[0];
        const ext = getMaterialExt(file)!;
        setMatUploadStatus(`جاري رفع: ${file.name}...`);
        const uploaded = await uploadSingleMaterialFile(file, ext);
        const fullUrl = `${window.location.origin}${uploaded.urlPath}`;
        setMatUrl(fullUrl);
        setMatType(uploaded.materialType);
        if (!matTitle.trim()) {
          const cleanName = file.name
            .replace(/\.(jpg|jpeg|png|webp|pdf)$/i, '')
            .replace(/[_-]+/g, ' ')
            .trim();
          if (cleanName.length >= 2) {
            setMatTitle(cleanName.slice(0, FIELD_LIMITS.MATERIAL_TITLE_MAX));
          }
        }
        setMatUploadStatus('');
        setMatSuccess('تم رفع الملف بنجاح! راجع البيانات واضغط "نشر في المادة".');
      } else {
        // Batch upload and auto-publish all selected images/PDFs into the selected subject
        const baseTitle = matTitle.trim();
        let nextOrder = Math.floor(Math.max(1, Math.min(200, Number(matOrder) || 1)));
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          const ext = getMaterialExt(file)!;
          setMatUploadStatus(`جاري رفع ونشر ملف ${i + 1} من ${files.length}...`);
          const uploaded = await uploadSingleMaterialFile(file, ext);
          const fullUrl = `${window.location.origin}${uploaded.urlPath}`;
          const fallbackName = file.name
            .replace(/\.(jpg|jpeg|png|webp|pdf)$/i, '')
            .replace(/[_-]+/g, ' ')
            .trim();
          const itemTitle = (
            baseTitle
              ? `${baseTitle} — صفحة ${i + 1}`
              : fallbackName.length >= 2
              ? fallbackName
              : `ملخص ${COURSE_MAP[matSubject].name} — ${i + 1}`
          ).slice(0, FIELD_LIMITS.MATERIAL_TITLE_MAX);

          const matId = `mat_${matSubject}_${Date.now()}_${i}`;
          try {
            await setDoc(doc(db, 'studyMaterials', matId), {
              id: matId,
              title: itemTitle,
              description: matDesc.trim().slice(0, FIELD_LIMITS.MATERIAL_DESC_MAX),
              subjectId: matSubject,
              department: matDept,
              materialType: uploaded.materialType,
              fileUrl: fullUrl.slice(0, FIELD_LIMITS.MATERIAL_URL_MAX),
              itemOrder: Math.floor(Math.min(200, nextOrder)),
              createdByUid: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (fsErr) {
            logFirestoreError(fsErr, OperationType.CREATE, `studyMaterials/${matId}`);
            throw new Error(
              getFriendlyFirestoreErrorMessage(fsErr, 'تعذر حفظ الملفات في قاعدة البيانات.')
            );
          }
          batchPublishedCount += 1;
          nextOrder += 1;
        }
        setMatOrder(Math.min(200, nextOrder));
        setMatTitle('');
        setMatDesc('');
        setMatUrl('');
        setMatUploadStatus('');
        await publishPlatformNotification({
          type: 'material',
          title: `ملفات وملخصات جديدة في ${COURSE_MAP[matSubject].name}`,
          body: `تم رفع ونشر ${batchPublishedCount} ملفات جديدة داخل مادة ${COURSE_MAP[matSubject].name}.`,
          subjectId: matSubject,
          department: matDept,
          targetPage: 'course',
          createdByUid: firebaseUser.uid,
        });
        setMatSuccess(
          `تم رفع ونشر ${files.length} ملفات بنجاح داخل مادة ${COURSE_MAP[matSubject].name}!`
        );
      }
    } catch (err) {
      setMatUploadStatus('');
      setMatError(err instanceof Error ? err.message : 'تعذر رفع الملفات.');
    } finally {
      if (batchPublishedCount > 0) {
        onMaterialsChanged();
      }
      setUploadingMat(false);
    }
  };

  const handleAddMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    setMatError('');
    setMatSuccess('');

    const cleanTitle = matTitle.trim().slice(0, FIELD_LIMITS.MATERIAL_TITLE_MAX);
    const cleanDesc = matDesc.trim().slice(0, FIELD_LIMITS.MATERIAL_DESC_MAX);
    const cleanUrl = matUrl.trim().slice(0, FIELD_LIMITS.MATERIAL_URL_MAX);

    if (cleanTitle.length < FIELD_LIMITS.MATERIAL_TITLE_MIN) {
      setMatError('يرجى كتابة عنوان واضح للصورة أو ملف الـ PDF.');
      return;
    }
    if (!FIELD_LIMITS.URL_PATTERN.test(cleanUrl)) {
      setMatError('يجب أن يبدأ رابط الملف بـ https:// لضمان أمان العرض للطلاب.');
      return;
    }

    setSavingMat(true);
    const matId = `mat_${matSubject}_${Date.now()}`;
    const path = `studyMaterials/${matId}`;
    try {
      await setDoc(doc(db, 'studyMaterials', matId), {
        id: matId,
        title: cleanTitle,
        description: cleanDesc,
        subjectId: matSubject,
        department: matDept,
        materialType: matType,
        fileUrl: cleanUrl,
        itemOrder: Math.floor(Math.max(1, Math.min(200, Number(matOrder) || 1))),
        createdByUid: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await publishPlatformNotification({
        type: 'material',
        title: `ملخص أو ملف جديد: ${cleanTitle}`,
        body: `تمت إضافة ${matType === 'pdf' ? 'ملف PDF' : 'صورة ملخص'} في مادة ${COURSE_MAP[matSubject].name}${cleanDesc ? ` — ${cleanDesc}` : ''}`,
        subjectId: matSubject,
        department: matDept,
        targetPage: 'course',
        createdByUid: firebaseUser.uid,
      });
      setMatTitle('');
      setMatDesc('');
      setMatUrl('');
      setMatOrder((prev) => Math.min(200, prev + 1));
      setMatSuccess(`تم نشر الملف داخل مادة ${COURSE_MAP[matSubject].name} بنجاح!`);
      onMaterialsChanged();
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, path);
      setMatError(
        getFriendlyFirestoreErrorMessage(err, 'تعذر حفظ الملف. تأكد من صلاحية حساب الأدمن.')
      );
    } finally {
      setSavingMat(false);
    }
  };

  const handleDeleteMaterial = async (materialId: string) => {
    setMatError('');
    const path = `studyMaterials/${materialId}`;
    try {
      await deleteDoc(doc(db, 'studyMaterials', materialId));
      onMaterialsChanged();
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, path);
      setMatError(getFriendlyFirestoreErrorMessage(err, 'تعذر حذف الملف.'));
    }
  };

  if (checkingAdmin) {
    return (
      <div className="mx-auto max-w-lg py-12 text-center">
        <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
          جاري التحقق من صلاحيات الإدارة...
        </p>
      </div>
    );
  }

  if (!isFirebaseAdminEmail && needsAdminVerification) {
    const handleVerifyWithGoogle = async () => {
      setVerificationNotice('');
      setVerifyingActionBusy(true);
      try {
        await signInWithPopup(auth, googleProvider);
        await verifyAdminAccess();
      } catch (err) {
        setVerificationNotice(
          getFriendlyFirestoreErrorMessage(
            err,
            'تعذر تأكيد الدخول عبر جوجل. تأكد من السماح بالنوافذ المنبثقة أو فعّل بريدك الإلكتروني.'
          )
        );
      } finally {
        setVerifyingActionBusy(false);
      }
    };

    const handleSendVerificationLink = async () => {
      setVerificationNotice('');
      setVerifyingActionBusy(true);
      try {
        await sendEmailVerification(firebaseUser);
        setVerificationNotice(
          `تم إرسال رابط التفعيل إلى بريدك (${firebaseUser.email}). افتح الرسالة في بريدك ثم اضغط "تم التفعيل، تحديث الآن".`
        );
      } catch (err) {
        setVerificationNotice(
          getFriendlyFirestoreErrorMessage(err, 'تعذر إرسال رابط التفعيل حالياً. جرب تسجيل الدخول بجوجل.')
        );
      } finally {
        setVerifyingActionBusy(false);
      }
    };

    const handleReloadVerification = async () => {
      setVerificationNotice('');
      setVerifyingActionBusy(true);
      try {
        await firebaseUser.reload();
        await verifyAdminAccess();
        if (!auth.currentUser?.emailVerified) {
          setVerificationNotice('لم يتم تفعيل البريد بعد. اضغط على رابط التفعيل في بريدك أو سجل بجوجل.');
        }
      } catch {
        setVerificationNotice('تعذر تحديث حالة التحقق، حاول مرة أخرى.');
      } finally {
        setVerifyingActionBusy(false);
      }
    };

    return (
      <div className="mx-auto max-w-lg py-10">
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 p-7 text-center shadow-sm space-y-4">
          <ShieldAlert className="mx-auto h-11 w-11 text-amber-600" />
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
            حسابك مضاف كأدمن — يلزم تأكيد ملكية البريد
          </h2>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            تم العثور على بريدك ({firebaseUser.email}) ضمن قائمة المشرفين، ولكنك مسجل دخولاً بالبريد وكلمة المرور بدون تفعيل. لتأمين لوحة الإدارة، أكّد هويتك عبر جوجل أو فعّل البريد الإلكتروني:
          </p>

          {verificationNotice && (
            <p className="rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 px-4 py-3 text-xs font-medium text-blue-900 dark:text-blue-200">
              {verificationNotice}
            </p>
          )}

          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              disabled={verifyingActionBusy}
              onClick={() => void handleVerifyWithGoogle()}
              className="w-full rounded-xl bg-[#0F2A5F] py-3 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-60"
            >
              تأكيد الدخول الفوري بحساب جوجل (Google)
            </button>
            <button
              type="button"
              disabled={verifyingActionBusy}
              onClick={() => void handleSendVerificationLink()}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
            >
              إرسال رابط تفعيل إلى {firebaseUser.email}
            </button>
            <button
              type="button"
              disabled={verifyingActionBusy}
              onClick={() => void handleReloadVerification()}
              className="w-full rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              تم التفعيل، تحديث الدخول الآن
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isFirebaseAdminEmail) {
    return (
      <div className="mx-auto max-w-lg py-10">
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900 bg-white dark:bg-slate-900 p-7 text-center shadow-sm">
          <ShieldAlert className="mx-auto h-11 w-11 text-amber-600" />
          <h2 className="mt-3 text-lg font-extrabold text-slate-900 dark:text-white">
            صفحة الإدارة خاصة بالمشرفين فقط
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            حسابك المسجل حالياً ({firebaseUser.email || firebaseUser.uid}) هو حساب طالب غير مصرح له بالدخول. الدخول متاح فقط للمطور الأساسي والمشرفين المعينين.
          </p>
        </div>
      </div>
    );
  }

  if (!adminUnlocked) {
    if (loadingPasscodeConfig) {
      return (
        <div className="mx-auto max-w-lg py-12 text-center">
          <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
            جاري تجهيز بوابة حماية لوحة الإدارة...
          </p>
        </div>
      );
    }

    const isInitialSetup = sharedPasscodeRecord === null;

    return (
      <div className="mx-auto max-w-md py-10">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-7 shadow-sm space-y-5">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#0F2A5F]/10 dark:bg-blue-950/60 text-[#0F2A5F] dark:text-blue-400">
              {isInitialSetup ? (
                <KeyRound className="h-7 w-7" />
              ) : (
                <Lock className="h-7 w-7" />
              )}
            </div>
            <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
              حساب مشرف مصرح له: {firebaseUser.email || firebaseUser.uid}
            </p>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
              {isInitialSetup ? 'إعداد كلمة سر لوحة الإدارة' : 'بوابة لوحة الإدارة'}
            </h2>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {isInitialSetup
                ? 'عيّن كلمة سر موحدة للوحة الإدارة. سيُطلب إدخال هذه الكلمة من المطور الأساسي ومن كل مشرف تم تعيينه قبل الدخول.'
                : 'أدخل كلمة سر لوحة الإدارة الموحدة لفتح صلاحيات التحكم بالمنصة.'}
            </p>
          </div>

          <form
            onSubmit={isInitialSetup ? handleSetupSharedPasscode : handleUnlockSharedPasscode}
            className="space-y-4"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                {isInitialSetup ? 'كلمة سر لوحة الإدارة الجديدة (6 أحرف على الأقل)' : 'كلمة سر لوحة الإدارة'}
              </label>
              <input
                type="password"
                required
                autoFocus
                value={sharedPasscodeInput}
                onChange={(e) => setSharedPasscodeInput(e.target.value)}
                placeholder="••••••••"
                dir="ltr"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm text-right text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
              />
            </div>

            {isInitialSetup && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  تأكيد كلمة سر لوحة الإدارة
                </label>
                <input
                  type="password"
                  required
                  value={confirmSharedPasscodeInput}
                  onChange={(e) => setConfirmSharedPasscodeInput(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-4 py-3 text-sm text-right text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
                />
              </div>
            )}

            {sharedGateError && (
              <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                {sharedGateError}
              </p>
            )}

            <button
              type="submit"
              disabled={sharedGateBusy}
              className="w-full rounded-xl bg-[#0F2A5F] py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
            >
              {sharedGateBusy
                ? 'جاري التحقق...'
                : isInitialSetup
                ? 'حفظ كلمة السر وفتح لوحة الإدارة'
                : 'فتح لوحة الإدارة'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const misCount = students.filter((s) => s.department === 'mis').length;
  const adminDeptCount = students.filter((s) => s.department === 'admin').length;
  const avgAllPercent =
    allResults.length > 0
      ? Math.round(allResults.reduce((sum, r) => sum + r.percentage, 0) / allResults.length)
      : 0;

  const filteredStudents = students.filter((s) => {
    if (studentDeptFilter !== 'all' && s.department !== studentDeptFilter) return false;
    if (studentSearch.trim()) {
      const q = studentSearch.trim().toLowerCase();
      return (
        (s.fullName || '').toLowerCase().includes(q) ||
        (s.email || '').toLowerCase().includes(q) ||
        (s.phone || '').toLowerCase().includes(q) ||
        (s.studentCode || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const filteredResults = allResults.filter((r) => {
    if (selectedStudentUid && r.studentUid !== selectedStudentUid) return false;
    if (gradeSubjectFilter !== 'all' && r.subjectId !== gradeSubjectFilter) return false;
    if (gradeDiffFilter !== 'all' && r.difficulty !== gradeDiffFilter) return false;
    return true;
  });

  const openSupportCount = supportMessages.filter((m) => m.status === 'open').length;

  const onlineSessions = activeSessions
    .filter((s) => {
      const ms = timestampToMs(s.updatedAt) || s.lastSeenMs;
      return ms > 0 && nowMs - ms <= 120_000;
    })
    .sort(
      (a, b) =>
        (timestampToMs(b.updatedAt) || b.lastSeenMs) -
        (timestampToMs(a.updatedAt) || a.lastSeenMs)
    );
  const uniqueOnlineStudents = new Set(onlineSessions.map((s) => s.studentUid)).size;

  const formatSessionRecency = (session: ActiveSessionRecord): string => {
    const ms = timestampToMs(session.updatedAt) || session.lastSeenMs;
    const diffSec = Math.max(0, Math.floor((nowMs - ms) / 1000));
    if (diffSec < 15) return 'نشط الآن';
    if (diffSec < 60) return `منذ ${diffSec} ثانية`;
    return 'منذ دقيقة';
  };

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 max-w-full">
      {/* Admin Top Header */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-6 shadow-sm flex flex-wrap items-center justify-between gap-4 min-w-0">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-amber-600 dark:text-amber-400">
            لوحة تحكم الإدارة · {firebaseUser.email || 'مشرف معتمد'}
          </p>
          <h1 className="mt-1 text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white text-balance">
            إدارة منصة أوسيم — الطلاب والدرجات والفيديوهات
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={jumpToPublishMaterial}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-amber-400 transition-colors whitespace-nowrap"
          >
            <ImageIcon className="h-4 w-4" />
            إضافة صور ملخصات و PDF
          </button>
          <button
            onClick={() => setActiveTab('exams')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-teal-700 transition-colors whitespace-nowrap"
          >
            <ClipboardCheck className="h-4 w-4" />
            تحديث الامتحانات والأسئلة
          </button>
          <button
            onClick={() => setActiveTab('support')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-indigo-700 transition-colors whitespace-nowrap"
          >
            <Headphones className="h-4 w-4" />
            رسائل الدعم {openSupportCount > 0 ? `(${openSupportCount})` : ''}
          </button>
          <button
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white transition-colors whitespace-nowrap ${
              chatLocked
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#00a884] hover:bg-[#008f72]'
            }`}
          >
            <MessageSquare className="h-4 w-4" />
            إدارة المحادثة {chatLocked ? '(مقفولة)' : ''}
          </button>
          <button
            onClick={() => setActiveTab('admins')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-purple-700 transition-colors whitespace-nowrap"
          >
            <ShieldAlert className="h-4 w-4" />
            إدارة الأدمنز والمساعدين
          </button>
          <button
            onClick={() => setActiveTab('announcement')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-800 px-4 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-300 hover:bg-amber-200 dark:hover:bg-amber-900/60 transition-colors whitespace-nowrap"
          >
            <Bell className="h-4 w-4" />
            الإشعارات والشريط {notifications.length > 0 ? `(${notifications.length})` : ''}
          </button>
          <button
            onClick={jumpToPublishVideo}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            نشر فيديو شرح جديد
          </button>
          <button
            onClick={onOpenShare}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
          >
            <Share2 className="h-4 w-4" />
            مشاركة للدفعة
          </button>
          <button
            onClick={() => void loadAdminRecords()}
            className="rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            تحديث البيانات
          </button>
          <button
            type="button"
            onClick={handleLockAdminPanel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 px-3.5 py-2.5 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors whitespace-nowrap"
          >
            <LogOut className="h-4 w-4" />
            قفل الإدارة
          </button>
        </div>
      </div>

      {adminDataError && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-red-700 dark:text-red-300">
          <span>{adminDataError}</span>
          <button
            type="button"
            onClick={() => void loadAdminRecords()}
            className="rounded-lg bg-red-700 px-3 py-1.5 text-white hover:bg-red-800"
          >
            إعادة المحاولة
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/50 dark:bg-emerald-950/25 p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
              الأجهزة المتصلة الآن
            </p>
            <Wifi className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          </div>
          <div className="mt-2">
            <p className="font-mono-num text-2xl font-extrabold text-emerald-700 dark:text-emerald-300">
              {onlineSessions.length}
            </p>
            <div className="mt-1 flex items-center justify-between gap-1 text-[11px] text-emerald-800/80 dark:text-emerald-200/80">
              <span>{uniqueOnlineStudents} طالب نشط</span>
              <button
                type="button"
                onClick={() => setShowOnlineDevicesPanel((prev) => !prev)}
                className="font-bold underline hover:text-emerald-950 dark:hover:text-white whitespace-nowrap"
              >
                {showOnlineDevicesPanel ? 'إخفاء' : 'التفاصيل'}
              </button>
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">إجمالي الطلاب</p>
          <p className="mt-2 font-mono-num text-2xl font-extrabold text-slate-900 dark:text-white">
            {students.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">شعبة نظم</p>
          <p className="mt-2 font-mono-num text-2xl font-extrabold text-[#0F2A5F] dark:text-blue-400">
            {misCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">علوم إدارية</p>
          <p className="mt-2 font-mono-num text-2xl font-extrabold text-purple-600 dark:text-purple-400">
            {adminDeptCount}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">الاختبارات المسجلة</p>
          <p className="mt-2 font-mono-num text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
            {allResults.length}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">متوسط الدرجات · فيديوهات</p>
          <p className="mt-2 font-mono-num text-2xl font-extrabold text-amber-600 dark:text-amber-400">
            {avgAllPercent}% · {videos.length}
          </p>
        </div>
      </div>

      {/* Expandable Live Connected Devices Panel */}
      {showOnlineDevicesPanel && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <MonitorSmartphone className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                الأجهزة المتصلة بالمنصة حالياً ({onlineSessions.length})
              </h2>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              تحديث تلقائي مباشر للجلسات النشطة خلال آخر دقيقتين
            </span>
          </div>

          {onlineSessions.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500 dark:text-slate-400">
              لا توجد أجهزة أخرى متصلة الآن.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-semibold">الطالب</th>
                    <th className="py-2.5 px-3 font-semibold">الشعبة</th>
                    <th className="py-2.5 px-3 font-semibold">نوع الجهاز</th>
                    <th className="py-2.5 px-3 font-semibold">الصفحة الحالية</th>
                    <th className="py-2.5 px-3 font-semibold">آخر نشاط</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {onlineSessions.map((sess) => (
                    <tr key={sess.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                        {sess.studentName}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                        {sess.department === 'mis' ? 'نظم معلومات' : 'علوم إدارية'}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-700 dark:text-slate-200">
                        {sess.deviceLabel}
                      </td>
                      <td className="py-2.5 px-3 text-[#0F2A5F] dark:text-blue-400 font-semibold">
                        {sess.currentPage}
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                        {formatSessionRecency(sess)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1 w-full md:w-fit overflow-x-auto no-scrollbar max-w-full">
        <button
          onClick={() => {
            setActiveTab('students');
            setSelectedStudentUid(null);
          }}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'students'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Users className="h-4 w-4" />
          الطلاب المسجلين ({students.length})
        </button>

        <button
          onClick={() => setActiveTab('grades')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'grades'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <BarChart3 className="h-4 w-4" />
          درجات الطلاب ({allResults.length})
        </button>

        <button
          onClick={() => setActiveTab('videos')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'videos'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Film className="h-4 w-4" />
          نشر وإدارة الفيديوهات ({videos.length})
        </button>

        <button
          onClick={() => setActiveTab('materials')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'materials'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <ImageIcon className="h-4 w-4" />
          صور الملخصات و PDF ({materials.length})
        </button>

        <button
          onClick={() => setActiveTab('exams')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'exams'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          الامتحانات والأسئلة
        </button>

        <button
          onClick={() => setActiveTab('support')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'support'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Headphones className="h-4 w-4" />
          رسائل الدعم ({openSupportCount > 0 ? `${openSupportCount} جديد` : supportMessages.length})
        </button>

        <button
          onClick={() => setActiveTab('chat')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'chat'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          إدارة المحادثة {chatLocked ? '(مقفولة)' : ''}
        </button>

        <button
          onClick={() => setActiveTab('admins')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'admins'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <ShieldAlert className="h-4 w-4" />
          إدارة الأدمنز والمساعدين ({adminsList.length + 1})
        </button>

        <button
          onClick={() => setActiveTab('announcement')}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs font-bold whitespace-nowrap shrink-0 ${
            activeTab === 'announcement'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400'
          }`}
        >
          <Bell className="h-4 w-4" />
          الإشعارات والشريط ({notifications.length})
        </button>
      </div>

      {/* TAB 1: REGISTERED STUDENTS */}
      {activeTab === 'students' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 text-slate-400 absolute right-3.5 top-3.5" />
              <input
                type="text"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="بحث بالاسم أو رقم الهاتف أو الكود..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-10 pl-4 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>

            <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
              {(['all', 'mis', 'admin'] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setStudentDeptFilter(d)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold whitespace-nowrap ${
                    studentDeptFilter === d
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {d === 'all' ? 'كل الشعب' : d === 'mis' ? 'شعبة نظم' : 'علوم إدارية'}
                </button>
              ))}
            </div>
          </div>

          {adminAddError && (
            <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
              {adminAddError}
            </p>
          )}
          {adminAddSuccess && (
            <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              {adminAddSuccess}
            </p>
          )}

          {loadingData ? (
            <p className="py-8 text-center text-sm text-slate-500">جاري تحميل بيانات الطلاب...</p>
          ) : filteredStudents.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">لا يوجد طلاب مطابقون للبحث.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-3 font-semibold">اسم الطالب</th>
                    <th className="py-3 px-3 font-semibold">الشعبة</th>
                    <th className="py-3 px-3 font-semibold">الهاتف</th>
                    <th className="py-3 px-3 font-semibold">الكود</th>
                    <th className="py-3 px-3 font-semibold">الاختبارات</th>
                    <th className="py-3 px-3 font-semibold">متوسطه</th>
                    <th className="py-3 px-3 font-semibold">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredStudents.map((st) => {
                    const stResults = allResults.filter((r) => r.studentUid === st.uid);
                    const stAvg =
                      stResults.length > 0
                        ? Math.round(
                            stResults.reduce((a, b) => a + b.percentage, 0) / stResults.length
                          )
                        : null;
                    const cleanPhone = (st.phone || '').replace(/\D/g, '');
                    const waLink = cleanPhone.startsWith('0')
                      ? `https://wa.me/2${cleanPhone}`
                      : `https://wa.me/${cleanPhone}`;
                    const stEmailLower = (st.email || '').trim().toLowerCase();
                    const isPrimaryDeveloper = stEmailLower === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
                    const matchedAdminRecord = adminsList.find(
                      (a) =>
                        (a.uid && a.uid === st.uid) ||
                        (stEmailLower && a.email.toLowerCase() === stEmailLower)
                    );
                    const isSelfStudentRow =
                      st.uid === firebaseUser.uid ||
                      (Boolean(stEmailLower) &&
                        stEmailLower === (firebaseUser.email || '').trim().toLowerCase());
                    const rowRemovingKey =
                      matchedAdminRecord?.uid || matchedAdminRecord?.email || st.uid;

                    return (
                      <tr key={st.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3.5 px-3">
                          <p className="font-bold text-slate-900 dark:text-white">{st.fullName}</p>
                          <p className="text-[11px] text-slate-500">{st.email}</p>
                        </td>
                        <td className="py-3.5 px-3 text-xs text-slate-700 dark:text-slate-300">
                          {st.department === 'mis' ? 'نظم معلومات إدارية' : 'علوم إدارية'}
                        </td>
                        <td className="py-3.5 px-3 font-mono-num text-xs" dir="ltr">
                          <a
                            href={waLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 hover:underline"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                            {st.phone}
                          </a>
                        </td>
                        <td className="py-3.5 px-3 font-mono-num text-xs text-slate-600 dark:text-slate-300">
                          {st.studentCode || '—'}
                        </td>
                        <td className="py-3.5 px-3 font-mono-num font-bold text-slate-900 dark:text-white">
                          {stResults.length}
                        </td>
                        <td className="py-3.5 px-3 font-mono-num font-bold">
                          {stAvg !== null ? `${stAvg}%` : '—'}
                        </td>
                        <td className="py-3.5 px-3 flex items-center gap-3">
                          <button
                            onClick={() => {
                              setSelectedStudentUid(st.uid);
                              setActiveTab('grades');
                            }}
                            className="text-xs font-bold text-[#0F2A5F] dark:text-blue-400 hover:underline whitespace-nowrap"
                          >
                            عرض درجاته
                          </button>
                          {isPrimaryDeveloper ? (
                            <span className="text-[11px] font-bold text-amber-700 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded whitespace-nowrap">
                              المطور الأساسي
                            </span>
                          ) : matchedAdminRecord ? (
                            <div className="inline-flex items-center gap-2 whitespace-nowrap">
                              <span className="text-[11px] font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded">
                                أدمن
                              </span>
                              {!isSelfStudentRow && (
                                <button
                                  type="button"
                                  disabled={removingAdminKey === rowRemovingKey}
                                  onClick={() => void handleRemoveAdmin(matchedAdminRecord)}
                                  className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline disabled:opacity-50"
                                >
                                  {removingAdminKey === rowRemovingKey ? 'جاري الإزالة...' : 'إزالة الأدمن'}
                                </button>
                              )}
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleMakeStudentAdmin(st)}
                              className="text-xs font-bold text-purple-600 dark:text-purple-400 hover:underline whitespace-nowrap"
                            >
                              + تعيين أدمن
                            </button>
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
      )}

      {/* TAB 2: ALL STUDENT GRADES */}
      {activeTab === 'grades' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={gradeSubjectFilter}
                onChange={(e) => setGradeSubjectFilter(e.target.value as 'all' | SubjectId)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-white"
              >
                <option value="all">جميع المواد</option>
                {COURSES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={gradeDiffFilter}
                onChange={(e) => setGradeDiffFilter(e.target.value as 'all' | QuizDifficulty)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs font-bold text-slate-800 dark:text-white"
              >
                <option value="all">كل المستويات</option>
                <option value="easy">سهل</option>
                <option value="medium">متوسط</option>
                <option value="hard">صعب</option>
                <option value="final">امتحان الفاينل</option>
                <option value="tf_small">صح وغلط صغير (10 أسئلة)</option>
                <option value="tf_large">صح وغلط كبير (20 سؤالاً)</option>
              </select>

              {selectedStudentUid && (
                <button
                  onClick={() => setSelectedStudentUid(null)}
                  className="rounded-xl bg-amber-100 dark:bg-amber-950/60 px-3 py-2 text-xs font-bold text-amber-900 dark:text-amber-300"
                >
                  إلغاء فلتر الطالب المحدد ✕
                </button>
              )}
            </div>

            <span className="text-xs font-mono-num text-slate-500">
              عدد النتائج المعروضة: {filteredResults.length}
            </span>
          </div>

          {filteredResults.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              <Award className="mx-auto h-9 w-9 text-slate-400 mb-2" />
              لا توجد درجات مسجلة مطابقة لهذه الفلاتر بعد.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-3 font-semibold">الطالب</th>
                    <th className="py-3 px-3 font-semibold">الشعبة</th>
                    <th className="py-3 px-3 font-semibold">المادة</th>
                    <th className="py-3 px-3 font-semibold">نوع الاختبار</th>
                    <th className="py-3 px-3 font-semibold">الدرجة</th>
                    <th className="py-3 px-3 font-semibold">النسبة</th>
                    <th className="py-3 px-3 font-semibold">وقت التسليم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredResults.map((res) => (
                    <tr key={res.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-3 font-bold text-slate-900 dark:text-white">
                        {res.studentName}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-300">
                        {res.department === 'mis' ? 'نظم' : 'علوم إدارية'}
                      </td>
                      <td className="py-3.5 px-3 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {COURSE_MAP[res.subjectId]?.name || res.subjectId}
                      </td>
                      <td className="py-3.5 px-3 text-xs text-slate-600 dark:text-slate-300">
                        {DIFFICULTY_LABELS[res.difficulty] || res.difficulty}
                      </td>
                      <td className="py-3.5 px-3 font-mono-num font-bold text-slate-900 dark:text-white">
                        {res.correctAnswers} / {res.totalQuestions}
                      </td>
                      <td className="py-3.5 px-3 font-mono-num font-bold">
                        <span
                          className={
                            res.percentage >= 75
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : res.percentage >= 50
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {res.percentage}%
                        </span>
                      </td>
                      <td className="py-3.5 px-3 font-mono-num text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          {formatArabicDateTime(res.createdAt)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: VIDEO LECTURES MANAGEMENT */}
      {activeTab === 'videos' && (
        <div className="space-y-6">
          {/* Quick Guide Banner */}
          <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/25 p-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <h2 className="text-sm font-extrabold text-[#0F2A5F] dark:text-blue-300 flex items-center gap-2">
                  <Video className="h-4 w-4" />
                  طريقة نشر فيديو شرح في المنصة بخطوة واحدة
                </h2>
                <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  يمكنك نشر المحاضرات بطريقتين، وكلاهما يفتح داخل مشغل المنصة المدمج بدون خروج الطالب:
                  <strong className="mx-1 text-slate-900 dark:text-white">(1) رفع ملف فيديو مباشرة</strong>
                  من الموبايل أو الكمبيوتر بصيغة MP4/WebM، أو
                  <strong className="mx-1 text-slate-900 dark:text-white">(2) لصق رابط يوتيوب (حتى لو غير مدرج Unlisted) أو Google Drive</strong>
                  وسيتعرّف النظام على السيرفر تلقائياً.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add Video Form */}
            <form
              ref={videoFormRef}
              onSubmit={handleAddVideo}
              className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4"
            >
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  إضافة / نشر فيديو شرح جديد
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  اختر طريقة النشر ثم حدد المادة والشعبة واضغط "نشر الفيديو في المنصة".
                </p>
              </div>

              {/* Publish Mode Selector */}
              {apiAvailable !== false ? (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPublishMode('link');
                      setVidError('');
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                      publishMode === 'link'
                        ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    نشر من رابط
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPublishMode('upload');
                      setVidError('');
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                      publishMode === 'upload'
                        ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    رفع من جهازك
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  في استضافة Vercel يتم نشر الفيديوهات عبر لصق رابط <strong>YouTube</strong> (حتى لو غير مدرج) أو <strong>Google Drive</strong> وتُفتح مباشرة داخل مشغل المنصة.
                </div>
              )}

              {apiAvailable !== false && publishMode === 'upload' && (
                <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 text-center space-y-2.5">
                  {!adminToken ? (
                    <div className="space-y-3 text-right">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                        {serverConfigured === false ? (
                          <KeyRound className="h-4 w-4 text-amber-600 shrink-0" />
                        ) : (
                          <Lock className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400 shrink-0" />
                        )}
                        <span>
                          {serverConfigured === false
                            ? 'تعيين كلمة سر السيرفر لتفعيل الرفع المباشر'
                            : 'أدخل كلمة سر السيرفر لرفع الفيديو من جهازك'}
                        </span>
                      </div>
                      <input
                        type="password"
                        value={passcodeInput}
                        onChange={(e) => setPasscodeInput(e.target.value)}
                        placeholder="كلمة سر السيرفر"
                        dir="ltr"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-right text-slate-900 dark:text-white"
                      />
                      {serverConfigured === false && (
                        <input
                          type="password"
                          value={confirmPasscodeInput}
                          onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                          placeholder="تأكيد كلمة السر"
                          dir="ltr"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-right text-slate-900 dark:text-white"
                        />
                      )}
                      {gateError && <p className="text-xs text-red-600">{gateError}</p>}
                      <button
                        type="button"
                        disabled={gateBusy}
                        onClick={(e) =>
                          void (serverConfigured === false
                            ? handleSetupPasscode(e)
                            : handleVerifyPasscode(e))
                        }
                        className="w-full rounded-xl bg-[#0F2A5F] py-2 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-60"
                      >
                        {gateBusy ? 'جاري التحقق...' : 'تفعيل الرفع المباشر'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <Upload className="mx-auto h-7 w-7 text-[#0F2A5F] dark:text-blue-400" />
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          ارفع فيديو MP4 أو WebM مباشرة من هاتفك أو جهازك
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          الحد الأقصى 200 ميجابايت · يعمل داخل مشغل المنصة مباشرة
                        </p>
                      </div>

                      <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors">
                        <Upload className="h-4 w-4" />
                        <span>{uploadingVideo ? `جاري الرفع ${uploadProgress}%...` : 'اختيار ملف الفيديو'}</span>
                        <input
                          type="file"
                          accept="video/mp4,video/webm,.mp4,.webm"
                          disabled={uploadingVideo}
                          onChange={handleVideoFileUpload}
                          className="sr-only"
                        />
                      </label>

                      {uploadingVideo && (
                        <div className="space-y-1">
                          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                            <div
                              className="h-full bg-[#0F2A5F] dark:bg-blue-500 transition-all duration-150"
                              style={{ width: `${uploadProgress}%` }}
                            />
                          </div>
                          <p className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300">
                            {uploadedFileName} ({uploadProgress}%)
                          </p>
                        </div>
                      )}

                      {!uploadingVideo && uploadedFileName && uploadProgress === 100 && (
                        <p className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-4 w-4" />
                          تم رفع: {uploadedFileName}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  عنوان المحاضرة
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.VIDEO_TITLE_MAX}
                  value={vidTitle}
                  onChange={(e) => setVidTitle(e.target.value)}
                  placeholder="مثال: المحاضرة الأولى — القاعدة القانونية"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    المادة
                  </label>
                  <select
                    value={vidSubject}
                    onChange={(e) => setVidSubject(e.target.value as SubjectId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    {COURSES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الشعبة المستهدفة
                  </label>
                  <select
                    value={vidDept}
                    onChange={(e) => setVidDept(e.target.value as VideoDepartmentFilter)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="all">الشعبتين (نظم + علوم إدارية)</option>
                    <option value="mis">شعبة نظم معلومات إدارية</option>
                    <option value="admin">شعبة علوم إدارية</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    نوع سيرفر الفيديو
                  </label>
                  <select
                    value={vidServer}
                    onChange={(e) => setVidServer(e.target.value as VideoServerType)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="youtube">YouTube (يفتح داخل المنصة)</option>
                    <option value="gdrive">Google Drive (يفتح داخل المنصة)</option>
                    <option value="vimeo">Vimeo</option>
                    <option value="mp4">فيديو مرفوع / رابط MP4 مباشر</option>
                    <option value="embed">رابط Embed آخر (HTTPS)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    ترتيب المحاضرة
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={vidOrder}
                    onChange={(e) => setVidOrder(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    رابط الفيديو / السيرفر (HTTPS)
                  </label>
                  {vidUrl.trim().startsWith('https://') && (
                    <button
                      type="button"
                      onClick={() =>
                        onPlayVideo({
                          id: 'preview_video',
                          title: vidTitle.trim() || 'معاينة الفيديو قبل النشر',
                          description: vidDesc.trim(),
                          subjectId: vidSubject,
                          department: vidDept,
                          serverType: vidServer,
                          videoUrl: vidUrl.trim(),
                          duration: vidDuration.trim(),
                          instructor: vidInstructor.trim() || 'دكتور المادة',
                          lectureOrder: Number(vidOrder) || 1,
                          createdByUid: firebaseUser.uid,
                        })
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F2A5F] dark:text-blue-400 hover:underline"
                    >
                      <Play className="h-3 w-3 fill-current" />
                      معاينة داخل المشغل
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  required
                  maxLength={FIELD_LIMITS.VIDEO_URL_MAX}
                  value={vidUrl}
                  onChange={(e) => handleVidUrlChange(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... أو رابط Drive"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    اسم المحاضر
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.INSTRUCTOR_MAX}
                    value={vidInstructor}
                    onChange={(e) => setVidInstructor(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    مدة الفيديو
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.DURATION_MAX}
                    value={vidDuration}
                    onChange={(e) => setVidDuration(e.target.value)}
                    placeholder="45:00"
                    dir="ltr"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-mono-num text-right text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  وصف مختصر للمحاضرة
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.VIDEO_DESC_MAX}
                  value={vidDesc}
                  onChange={(e) => setVidDesc(e.target.value)}
                  placeholder="أهم عناصر الشرح في هذا الفيديو..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>

              {vidError && (
                <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {vidError}
                </p>
              )}
              {vidSuccess && (
                <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                  {vidSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={savingVid || uploadingVideo}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
              >
                <Plus className="h-4 w-4" />
                {savingVid ? 'جاري النشر...' : 'نشر الفيديو في المنصة'}
              </button>
            </form>

            {/* Existing Videos List */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                المحاضرات المنشورة حالياً ({videos.length})
              </h3>

              {videos.length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  لم يتم إضافة أي فيديوهات بعد. استخدم النموذج المجاور لإضافة أول فيديو شرح.
                </p>
              ) : (
                <div className="space-y-3">
                  {videos.map((v) => (
                    <div
                      key={v.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4"
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {COURSE_MAP[v.subjectId]?.name} · {DEPARTMENT_LABELS[v.department]} · محاضرة{' '}
                          {v.lectureOrder}
                        </p>
                        <h4 className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
                          {v.title}
                        </h4>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500" dir="ltr">
                          {v.videoUrl}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => onPlayVideo(v)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#173B82]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" />
                          تشغيل داخل المنصة
                        </button>
                        <button
                          onClick={() => void handleDeleteVideo(v.id)}
                          className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          title="حذف الفيديو"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SUMMARY IMAGES & PDF MATERIALS */}
      {activeTab === 'materials' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-5">
            <h2 className="text-sm font-extrabold text-amber-900 dark:text-amber-300 flex items-center gap-2">
              <FileText className="h-4 w-4" />
              نشر صور الملخصات وملفات PDF لكل مادة
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              اختر المادة ثم ارفع صورة واحدة أو عدة صور ملخصات دفعة واحدة أو ملف PDF من جهازك (أو الصق رابط Google Drive)، وستظهر فوراً داخل تبويب <strong>«الملخصات والملفات»</strong> في صفحة المادة.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Add Material Form */}
            <form
              ref={materialFormRef}
              onSubmit={handleAddMaterial}
              className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4"
            >
              <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  إضافة صورة ملخص أو ملف PDF
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  يدعم الرفع المباشر من الهاتف/الكمبيوتر حتى 50 ميجابايت أو الروابط الخارجية.
                </p>
              </div>

              {apiAvailable !== false ? (
                <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMatPublishMode('upload');
                      setMatError('');
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                      matPublishMode === 'upload'
                        ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    رفع من جهازك
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMatPublishMode('link');
                      setMatError('');
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors ${
                      matPublishMode === 'link'
                        ? 'bg-white dark:bg-slate-900 text-[#0F2A5F] dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    نشر من رابط
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/20 p-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  على Vercel ارفع الصور أو ملفات الـ PDF على <strong>Google Drive</strong> (مشاركة: أي شخص لديه الرابط) ثم الصق الرابط هنا، وسيتم عرض الصورة أو فتح الـ PDF داخل المادة تلقائياً.
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    المادة الدراسية
                  </label>
                  <select
                    value={matSubject}
                    onChange={(e) => setMatSubject(e.target.value as SubjectId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    {COURSES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الشعبة المستهدفة
                  </label>
                  <select
                    value={matDept}
                    onChange={(e) => setMatDept(e.target.value as VideoDepartmentFilter)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="all">الشعبتين (نظم + علوم إدارية)</option>
                    <option value="mis">شعبة نظم معلومات إدارية</option>
                    <option value="admin">شعبة علوم إدارية</option>
                  </select>
                </div>
              </div>

              {apiAvailable !== false && matPublishMode === 'upload' && (
                <div className="rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-4 text-center space-y-2.5">
                  {!adminToken ? (
                    <div className="space-y-3 text-right">
                      <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                        {serverConfigured === false ? (
                          <KeyRound className="h-4 w-4 text-amber-600 shrink-0" />
                        ) : (
                          <Lock className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400 shrink-0" />
                        )}
                        <span>
                          {serverConfigured === false
                            ? 'تعيين كلمة سر السيرفر لتفعيل رفع الصور والـ PDF'
                            : 'أدخل كلمة سر السيرفر لرفع الملفات من جهازك'}
                        </span>
                      </div>
                      <input
                        type="password"
                        value={passcodeInput}
                        onChange={(e) => setPasscodeInput(e.target.value)}
                        placeholder="كلمة سر السيرفر"
                        dir="ltr"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-right text-slate-900 dark:text-white"
                      />
                      {serverConfigured === false && (
                        <input
                          type="password"
                          value={confirmPasscodeInput}
                          onChange={(e) => setConfirmPasscodeInput(e.target.value)}
                          placeholder="تأكيد كلمة السر"
                          dir="ltr"
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-right text-slate-900 dark:text-white"
                        />
                      )}
                      {gateError && <p className="text-xs text-red-600">{gateError}</p>}
                      <button
                        type="button"
                        disabled={gateBusy}
                        onClick={(e) =>
                          void (serverConfigured === false
                            ? handleSetupPasscode(e)
                            : handleVerifyPasscode(e))
                        }
                        className="w-full rounded-xl bg-[#0F2A5F] py-2 text-xs font-bold text-white hover:bg-[#173B82] disabled:opacity-60"
                      >
                        {gateBusy ? 'جاري التحقق...' : 'تفعيل الرفع المباشر'}
                      </button>
                    </div>
                  ) : (
                    <>
                      <ImageIcon className="mx-auto h-7 w-7 text-[#0F2A5F] dark:text-blue-400" />
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          اختر صور ملخصات (JPG / PNG) أو ملف PDF
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          يمكنك تحديد أكثر من صورة دفعة واحدة لنشرها تلقائياً في المادة المختارة
                        </p>
                      </div>

                      <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#173B82] transition-colors">
                        <Upload className="h-4 w-4" />
                        <span>{uploadingMat ? 'جاري الرفع...' : 'اختيار صور أو ملف PDF'}</span>
                        <input
                          type="file"
                          multiple
                          accept="image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf"
                          disabled={uploadingMat}
                          onChange={(e) => void handleMaterialFilesSelected(e)}
                          className="sr-only"
                        />
                      </label>

                      {matUploadStatus && (
                        <p className="text-xs font-semibold text-[#0F2A5F] dark:text-blue-300">
                          {matUploadStatus}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  عنوان الملخص / الملف
                </label>
                <input
                  type="text"
                  required
                  maxLength={FIELD_LIMITS.MATERIAL_TITLE_MAX}
                  value={matTitle}
                  onChange={(e) => setMatTitle(e.target.value)}
                  placeholder="مثال: ملخص الفصل الأول — أو ملزمة المراجعة النهائية"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    نوع الملف
                  </label>
                  <select
                    value={matType}
                    onChange={(e) => setMatType(e.target.value as StudyMaterialType)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="image">صورة ملخص (Image)</option>
                    <option value="pdf">ملف PDF / ملزمة</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    الترتيب
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={matOrder}
                    onChange={(e) => setMatOrder(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm font-mono-num text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  رابط الصورة أو الـ PDF (HTTPS)
                </label>
                <input
                  type="url"
                  required
                  maxLength={FIELD_LIMITS.MATERIAL_URL_MAX}
                  value={matUrl}
                  onChange={(e) => handleMatUrlChange(e.target.value)}
                  placeholder="يمتلئ تلقائياً بعد الرفع أو الصق رابط Drive"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  ملاحظات مختصرة (اختياري)
                </label>
                <textarea
                  rows={2}
                  maxLength={FIELD_LIMITS.MATERIAL_DESC_MAX}
                  value={matDesc}
                  onChange={(e) => setMatDesc(e.target.value)}
                  placeholder="مثال: تشمل أهم التعريفات وأسئلة المحاضرة..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>

              {matError && (
                <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {matError}
                </p>
              )}
              {matSuccess && (
                <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                  {matSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={savingMat || uploadingMat}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F2A5F] py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
              >
                <Plus className="h-4 w-4" />
                {savingMat ? 'جاري النشر...' : 'نشر في المادة'}
              </button>
            </form>

            {/* Existing Materials List */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  الصور وملفات PDF المنشورة ({materials.length})
                </h3>
                <select
                  value={matFilterSubject}
                  onChange={(e) => setMatFilterSubject(e.target.value as 'all' | SubjectId)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-800 dark:text-white"
                >
                  <option value="all">كل المواد</option>
                  {COURSES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {materials.filter((m) => matFilterSubject === 'all' || m.subjectId === matFilterSubject).length === 0 ? (
                <p className="py-10 text-center text-xs text-slate-500">
                  لا توجد صور ملخصات أو ملفات PDF مضافة لهذا الاختيار بعد.
                </p>
              ) : (
                <div className="space-y-3">
                  {materials
                    .filter((m) => matFilterSubject === 'all' || m.subjectId === matFilterSubject)
                    .map((mat) => (
                      <div
                        key={mat.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-4"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {mat.materialType === 'image' ? (
                            <img
                              src={resolveImageDisplayUrl(mat.fileUrl)}
                              alt={mat.title}
                              referrerPolicy="no-referrer"
                              className="h-12 w-14 shrink-0 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                            />
                          ) : (
                            <div className="flex h-12 w-14 shrink-0 items-center justify-center rounded-lg bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400 font-mono-num text-xs font-extrabold">
                              PDF
                            </div>
                          )}

                          <div className="min-w-0">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {COURSE_MAP[mat.subjectId]?.name} · {DEPARTMENT_LABELS[mat.department]} ·{' '}
                              {mat.materialType === 'pdf' ? 'ملف PDF' : 'صورة ملخص'}
                            </p>
                            <h4 className="mt-0.5 truncate text-sm font-bold text-slate-900 dark:text-white">
                              {mat.title}
                            </h4>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <a
                            href={mat.fileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F2A5F] px-3 py-2 text-xs font-bold text-white hover:bg-[#173B82]"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            معاينة
                          </a>
                          <button
                            type="button"
                            onClick={() => void handleDeleteMaterial(mat.id)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                            title="حذف الملف"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: ADMINS MANAGEMENT */}
      {activeTab === 'admins' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-6">
          <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
            <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400" />
              إضافة وإدارة المشرفين المساعدين (Admins)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              يمكنك إضافة أي بريد إلكتروني (مثل حساب زميلك أو مساعدك) ليكون أدمن معاك بصلاحيات كاملة على المنصة.
            </p>
          </div>

          <form onSubmit={handleAddAdmin} className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end bg-slate-50 dark:bg-slate-800/50 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                البريد الإلكتروني للأدمن الجديد (جوجل)
              </label>
              <input
                type="email"
                required
                value={newAdminEmail}
                onChange={(e) => setNewAdminEmail(e.target.value)}
                placeholder="partner@example.com"
                dir="ltr"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm text-right text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                اسم المشرف (اختياري)
              </label>
              <input
                type="text"
                value={newAdminName}
                onChange={(e) => setNewAdminName(e.target.value)}
                placeholder="مثال: أحمد المساعد"
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <button
                type="submit"
                disabled={addingAdmin}
                className="w-full rounded-xl bg-[#0F2A5F] py-2.5 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
              >
                {addingAdmin ? 'جاري الإضافة...' : 'إضافة كأدمن جديد'}
              </button>
            </div>
          </form>

          {adminAddError && (
            <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
              {adminAddError}
            </p>
          )}

          {adminAddSuccess && (
            <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
              {adminAddSuccess}
            </p>
          )}

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              قائمة الأدمنز الحاليين
            </h3>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              {/* Primary Admin */}
              <div className="flex items-center justify-between p-4 bg-amber-50/50 dark:bg-amber-950/20">
                <div>
                  <p className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    {ADMIN_BOOTSTRAP_EMAIL}
                    <span className="rounded-full bg-amber-100 dark:bg-amber-900/60 px-2.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                      المطور الأساسي
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">إسلام — مالك المنصة</p>
                </div>
              </div>

              {adminsList.length === 0 ? (
                <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                  لا يوجد مشرفون مساعدون مضافون حالياً — يمكنك إضافة مشرف من النموذج أعلاه أو من تبويب «الطلاب المسجلين».
                </div>
              ) : (
                adminsList.map((adm) => {
                  const rowKey = adm.uid || adm.email || adm.adminDocIds[0] || adm.emailDocIds[0];
                  const isSelfAdmin =
                    (Boolean(adm.uid) && adm.uid === firebaseUser.uid) ||
                    (Boolean(adm.email) &&
                      adm.email.toLowerCase() === (firebaseUser.email || '').trim().toLowerCase());
                  return (
                    <div key={rowKey} className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white">
                          {adm.email || adm.fullName}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {adm.fullName} · أضيف بواسطة: {adm.addedBy}
                        </p>
                      </div>
                      {isSelfAdmin ? (
                        <span className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          حسابك الحالي
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={removingAdminKey === rowKey}
                          onClick={() => void handleRemoveAdmin(adm)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900 px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {removingAdminKey === rowKey ? 'جاري الإزالة...' : 'إزالة الصلاحية'}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Shared Admin Passcode Settings */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-6 space-y-4">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[#0F2A5F] dark:text-blue-400" />
                كلمة سر الدخول لصفحة الإدارة (للجميع)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                تُطلب كلمة السر هذه منك ومن أي مشرف قمت بتعيينه قبل فتح لوحة الإدارة. يمكنك تغييرها هنا في أي وقت.
              </p>
            </div>

            <form
              onSubmit={handleUpdateSharedPasscode}
              className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end bg-slate-50 dark:bg-slate-800/50 p-5 rounded-2xl border border-slate-200 dark:border-slate-700"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  كلمة السر الجديدة (6 أحرف على الأقل)
                </label>
                <input
                  type="password"
                  required
                  value={newSharedPasscode}
                  onChange={(e) => setNewSharedPasscode(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm text-right text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  تأكيد كلمة السر الجديدة
                </label>
                <input
                  type="password"
                  required
                  value={confirmNewSharedPasscode}
                  onChange={(e) => setConfirmNewSharedPasscode(e.target.value)}
                  placeholder="••••••••"
                  dir="ltr"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 py-2.5 text-sm text-right text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <button
                  type="submit"
                  disabled={updatingSharedPasscode}
                  className="w-full rounded-xl bg-[#0F2A5F] py-2.5 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
                >
                  {updatingSharedPasscode ? 'جاري التحديث...' : 'تغيير كلمة سر الإدارة'}
                </button>
              </div>
            </form>

            {passcodeUpdateErr && (
              <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
                {passcodeUpdateErr}
              </p>
            )}

            {passcodeUpdateMsg && (
              <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                {passcodeUpdateMsg}
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 6: ANNOUNCEMENT BANNER & NOTIFICATIONS MANAGER */}
      {activeTab === 'announcement' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-6">
            <div className="border-b border-slate-100 dark:border-slate-800 pb-4">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Megaphone className="h-5 w-5 text-amber-500" />
                إدارة شريط الإشعارات والإعلانات في المنصة
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                اكتب إعلاناً هاماً لجميع الطلاب (مثل مواعيد المحاضرات، التنبيهات، الامتحانات)، وسيظهر شريط ملون في أعلى المنصة فوراً.
              </p>
            </div>

            <form onSubmit={handleSaveAnnouncement} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  نص الإشعار / الإعلان
                </label>
                <textarea
                  rows={3}
                  value={announcementMsg}
                  onChange={(e) => setAnnouncementMsg(e.target.value)}
                  placeholder="مثال: تنبيه هام: تم رفع امتحان الفاينل لمادة القانون الإداري وجاري رصد الدرجات..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-4 text-sm text-slate-900 dark:text-white focus:border-[#0F2A5F] focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  id="announcementActiveToggle"
                  checked={announcementActive}
                  onChange={(e) => setAnnouncementActive(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0F2A5F] focus:ring-[#0F2A5F]"
                />
                <label htmlFor="announcementActiveToggle" className="text-sm font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
                  تفعيل وإظهار الشريط في المنصة لجميع الطلاب
                </label>
              </div>

              {announcementError && (
                <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
                  {announcementError}
                </p>
              )}

              {announcementSuccess && (
                <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                  {announcementSuccess}
                </p>
              )}

              <button
                type="submit"
                disabled={savingAnnouncement}
                className="rounded-xl bg-[#0F2A5F] px-6 py-3 text-sm font-bold text-white hover:bg-[#173B82] disabled:opacity-60 transition-colors"
              >
                {savingAnnouncement ? 'جاري الحفظ...' : 'حفظ ونشر الإشعار'}
              </button>
            </form>
          </div>

          {/* Published Platform Notifications List & Delete Controls */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-sm space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Bell className="h-5 w-5 text-[#0F2A5F] dark:text-blue-400" />
                  سجل الإشعارات المنشورة في صفحة الإشعارات ({notifications.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  يمكنك حذف أي إشعار فردياً أو مسح جميع الإشعارات القديمة من هنا مباشرة.
                </p>
              </div>

              {notifications.length > 0 && (
                <div>
                  {confirmClearAllNotifs ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={clearingAllNotifs}
                        onClick={() => void handleClearAllNotifications()}
                        className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                      >
                        {clearingAllNotifs ? 'جاري المسح...' : 'تأكيد مسح الكل'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearAllNotifs(false)}
                        className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-600 dark:text-slate-300"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmClearAllNotifs(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 px-4 py-2 text-xs font-bold text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/60 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      مسح جميع الإشعارات
                    </button>
                  )}
                </div>
              )}
            </div>

            {notifManageError && (
              <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-3 text-xs font-medium text-red-700 dark:text-red-300">
                {notifManageError}
              </p>
            )}

            {notifManageSuccess && (
              <p className="rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                {notifManageSuccess}
              </p>
            )}

            {notifications.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد إشعارات منشورة حالياً. عند إضافة درس فيديو أو ملف أو اختبار جديد سيظهر هنا تلقائياً.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {notifications.map((notif) => {
                  const typeLabels: Record<NotificationType, string> = {
                    video: 'فيديو شرح',
                    material: 'ملخص / ملف',
                    exam: 'تحديث اختبار',
                    announcement: 'تنبيه إداري',
                  };
                  const courseName =
                    notif.subjectId === 'all'
                      ? 'عام لكل المواد'
                      : COURSE_MAP[notif.subjectId]?.name || 'مادة دراسية';
                  const deptLabel =
                    notif.department === 'all'
                      ? 'الشعبتين'
                      : DEPARTMENT_LABELS[notif.department] || 'عام';

                  return (
                    <div
                      key={notif.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-bold text-[#0F2A5F] dark:text-blue-400">
                            {typeLabels[notif.type] || 'إشعار'}
                          </span>
                          <span>·</span>
                          <span>{courseName}</span>
                          <span>·</span>
                          <span>{deptLabel}</span>
                          <span>·</span>
                          <span className="font-mono-num">{formatArabicDateTime(notif.createdAt)}</span>
                        </div>
                        <p className="text-sm font-extrabold text-slate-900 dark:text-white break-words">
                          {notif.title}
                        </p>
                        {notif.body && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 break-words">
                            {notif.body}
                          </p>
                        )}
                      </div>

                      <div className="shrink-0">
                        {confirmDeleteNotifId === notif.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingNotifId === notif.id}
                              onClick={() => void handleDeleteAdminNotification(notif.id)}
                              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-700 disabled:opacity-60"
                            >
                              {deletingNotifId === notif.id ? 'جاري الحذف...' : 'تأكيد الحذف'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNotifId(null)}
                              className="rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300"
                            >
                              إلغاء
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteNotifId(notif.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 dark:border-red-900 px-3 py-1.5 text-xs font-bold text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            حذف
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: EXAM & QUESTION BANK MANAGER */}
      {activeTab === 'exams' && (
        <ExamManagerTab firebaseUid={firebaseUser.uid} examConfigs={examConfigs} />
      )}

      {/* TAB 8: SUPPORT MESSAGES INBOX */}
      {activeTab === 'support' && (
        <AdminSupportTab
          firebaseUser={firebaseUser}
          messages={supportMessages}
          loadingMessages={loadingSupportMessages}
          messagesError={supportMessagesError}
          onRetryLoad={() => setSupportRetryTick((t) => t + 1)}
        />
      )}

      {/* TAB 9: STUDENT CHAT MODERATION & LOCK */}
      {activeTab === 'chat' && (
        <AdminChatModerationTab
          firebaseUid={firebaseUser.uid}
          chatLocked={chatLocked}
          chatLockedMessage={chatLockedMessage}
        />
      )}
    </div>
  );
};
