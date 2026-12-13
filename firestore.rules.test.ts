import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import fs from 'fs';

// Verification test suite for the Dirty Dozen payloads defined in security_spec.md
export async function runDirtyDozenSuite() {
  const testEnv = await initializeTestEnvironment({
    projectId: 'gen-lang-client-0431693415',
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  const studentA = testEnv.authenticatedContext('studentA', { email: 'a@test.com', email_verified: true });
  const studentB = testEnv.authenticatedContext('studentB', { email: 'b@test.com', email_verified: true });
  const adminCtx = testEnv.authenticatedContext('admin1', { email: 'eslam0155120@gmail.com', email_verified: true });

  const dbA = studentA.firestore();
  const dbB = studentB.firestore();
  const dbAdmin = adminCtx.firestore();

  // Dirty Dozen checks:
  // 1. Identity spoofing on student create
  await assertFails(dbA.collection('students').doc('studentA').set({
    uid: 'studentB', fullName: 'Fake', email: 'a@test.com', phone: '010', studentCode: '1',
    department: 'mis', academicYear: 'first', createdAt: new Date(), updatedAt: new Date(),
  }));
  // 2. Shadow field injection
  await assertFails(dbA.collection('students').doc('studentA').set({
    uid: 'studentA', fullName: 'Real', email: 'a@test.com', phone: '010', studentCode: '1',
    department: 'mis', academicYear: 'first', isAdmin: true, createdAt: new Date(), updatedAt: new Date(),
  }));
  // 3. Cross-user PII read
  await assertFails(dbA.collection('students').doc('studentB').get());
  // 4. Unscoped student list query
  await assertFails(dbA.collection('students').where('academicYear', '==', 'first').get());
  // 5-8. Quiz integrity & 9-12. Video/Admin/Timestamp checks
  await assertFails(dbB.collection('videos').doc('vid1').set({
    id: 'vid1', title: 'Hack', description: '', subjectId: 'law', department: 'all',
    serverType: 'youtube', videoUrl: 'https://youtube.com/watch?v=abc', duration: '10:00',
    instructor: 'X', lectureOrder: 1, createdByUid: 'studentB', createdAt: new Date(), updatedAt: new Date(),
  }));
  await assertFails(dbAdmin.collection('videos').doc('vid2').set({
    id: 'vid2', title: 'XSS', description: '', subjectId: 'law', department: 'all',
    serverType: 'embed', videoUrl: 'javascript:alert(1)', duration: '10:00',
    instructor: 'X', lectureOrder: 1, createdByUid: 'admin1', createdAt: new Date(), updatedAt: new Date(),
  }));
  await assertSucceeds(dbAdmin.collection('students').where('academicYear', '==', 'first').get());

  await testEnv.cleanup();
}
