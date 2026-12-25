import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, logFirestoreError, OperationType } from './firebase';
import {
  AcademicYearId,
  NotificationTargetPage,
  NotificationType,
  SemesterId,
  SubjectId,
  VideoDepartmentFilter,
} from '../types';

export interface PublishNotificationInput {
  type: NotificationType;
  title: string;
  body: string;
  subjectId: 'all' | SubjectId;
  academicYear?: AcademicYearId;
  semester?: SemesterId;
  department: VideoDepartmentFilter;
  targetPage: NotificationTargetPage;
  createdByUid: string;
  throwOnError?: boolean;
}

export async function publishPlatformNotification(
  input: PublishNotificationInput
): Promise<boolean> {
  const safeUid = input.createdByUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  if (!safeUid) return false;

  const rawTitle = input.title.trim().slice(0, 150);
  const safeTitle = rawTitle.length >= 2 ? rawTitle : 'إشعار جديد في المنصة';
  const safeBody = input.body.trim().slice(0, 500);

  const notifId = `notif_${input.type}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 128);

  const path = `notifications/${notifId}`;
  try {
    const payload: Record<string, unknown> = {
      id: notifId,
      type: input.type,
      title: safeTitle,
      body: safeBody,
      subjectId: input.subjectId,
      department: input.department,
      targetPage: input.targetPage,
      createdByUid: safeUid,
      createdAt: serverTimestamp(),
    };
    if (input.academicYear) {
      payload.academicYear = input.academicYear;
    }
    if (input.semester) {
      payload.semester = input.semester;
    }
    await setDoc(doc(db, 'notifications', notifId), payload);
    return true;
  } catch (err) {
    logFirestoreError(err, OperationType.CREATE, path);
    if (input.throwOnError) {
      throw err;
    }
    return false;
  }
}
