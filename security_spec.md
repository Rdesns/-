# Security Specification — Awsim Academic Platform

## 1. Data Invariants
1. **Student Identity & PII Isolation**: A student profile at `/students/{uid}` may only be created by the verified owner (`request.auth.uid == uid`), may never contain self-assigned RBAC privileges, and may only be read by the owner or a verified admin.
2. **Quiz Result Integrity**: A quiz result at `/quizResults/{resultId}` cannot exist unless the student already has a registered profile at `/students/{request.auth.uid}`. Students may only create their own results (`studentUid == request.auth.uid`) and may never modify or delete submitted scores.
3. **Admin-Only Video Lecture Publishing**: Only a verified admin may create, update, or delete `/videos/{videoId}` entries, and every `videoUrl` must use `https://`.
4. **Immutable Audit Fields & Server Timestamps**: `createdAt` and `updatedAt` must strictly equal `request.time` on creation, and `createdAt` / `uid` / `studentUid` / `createdByUid` remain immutable on updates.

## 2. The "Dirty Dozen" Attack Payloads
1. **Identity Spoofing on Student Create**: `{ uid: "victim_uid", fullName: "Attacker", ... }` at `/students/attacker_uid` -> **PERMISSION_DENIED**
2. **Shadow Field Injection on Student Create**: `{ uid: "u1", ..., isAdmin: true }` -> **PERMISSION_DENIED** (rejected by `keys().hasOnly(...)`)
3. **Cross-User PII Read**: Authenticated student `u1` calls `get(/students/u2)` -> **PERMISSION_DENIED**
4. **Unscoped Student List Query**: Authenticated student `u1` calls `list(/students)` -> **PERMISSION_DENIED**
5. **Orphaned Quiz Result**: Unregistered user creates `/quizResults/r1` without `/students/{uid}` -> **PERMISSION_DENIED**
6. **Grade Tampering Update**: Student `u1` attempts `update(/quizResults/r1, { percentage: 100 })` -> **PERMISSION_DENIED**
7. **Foraged Quiz Score for Another Student**: Student `u1` submits `/quizResults/r2` with `studentUid: "u2"` -> **PERMISSION_DENIED**
8. **Score Logic Overflow**: Student `u1` submits `correctAnswers: 25, totalQuestions: 20` -> **PERMISSION_DENIED**
9. **Non-Admin Video Injection**: Student `u1` creates `/videos/v1` -> **PERMISSION_DENIED**
10. **XSS Scheme in Video URL**: Admin attempts to create `/videos/v2` with `videoUrl: "javascript:alert(1)"` -> **PERMISSION_DENIED**
11. **Oversized ID Poisoning**: Attacker creates `/students/` with 1,500-char ID or invalid characters -> **PERMISSION_DENIED**
12. **Client-Spoofed Timestamp**: Client submits `createdAt: Timestamp(2020-01-01)` instead of `serverTimestamp()` -> **PERMISSION_DENIED**
