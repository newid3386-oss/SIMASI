# Security Specification — Smart Absensi SD Negeri Tangerang 6

## 1. Data Invariants
1. Every document write requires an authenticated user with `request.auth.token.email_verified == true`.
2. Users cannot self-assign `SUPERADMIN`, `ADMIN`, `KEPALA_SEKOLAH`, or `WAKIL_KEPALA_SEKOLAH` roles (except the bootstrapped admin `newid3386@gmail.com` when `email_verified == true`).
3. Users cannot modify their own `role` or `status` fields in `/users/{userId}`.
4. PII (`email`, `nipNik`, `telepon`) is isolated in `/users/{userId}/private/info` and restricted to owner or Admin/Superadmin.
5. `/pegawai/{pegawaiId}` contains employee PII and is readable only by management roles or the linked employee (`resource.data.userId == request.auth.uid`).
6. Attendance logs (`/absensi/{absenId}`) can only be created with `userId == request.auth.uid` and `createdAt == request.time`, and cannot be edited or deleted by non-admin employees.
7. Leave requests (`/pengajuan/{pengajuanId}`) must be created with `status == 'MENUNGGU'` and `diprosesOleh == ''`. Only management approvers may transition status from `MENUNGGU` to `DISETUJUI` or `DITOLAK`. Once terminal, non-admin users cannot modify the request.
8. Audit logs (`/audit_logs/{logId}`) are append-only (`allow update, delete: if false`) and readable only by management roles.
9. All `allow list` rules explicitly enforce `resource.data` predicates so clients cannot scrape unauthorized records.
10. All string fields enforce `.size()` bounds and all document IDs match `^[a-zA-Z0-9_\-]+$`.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Promote Role on Create**: Creating `/users/u1` with `{ role: "SUPERADMIN" }` as a regular user -> DENIED.
2. **Self-Promote Role on Update**: Updating `/users/u1` with `{ role: "ADMIN" }` -> DENIED.
3. **Shadow Ghost Field**: Creating `/absensi/a1` with extra field `{ isVerified: true }` -> DENIED.
4. **Cross-User Attendance Spoof**: Creating `/absensi/a1` with `userId: "other-user"` -> DENIED.
5. **Fake Client Timestamp**: Creating `/absensi/a1` with client-provided `createdAt: "2020-01-01T00:00:00Z"` -> DENIED.
6. **Leave Status Shortcut**: Creating `/pengajuan/p1` with `status: "DISETUJUI"` -> DENIED.
7. **Unverified Admin Email Spoof**: Accessing `/config/school` with `email: "newid3386@gmail.com"` and `email_verified: false` -> DENIED.
8. **Cross-User PII Read**: Reading `/users/victim/private/info` as a non-admin regular employee -> DENIED.
9. **Unauthorized List Scrape**: Listing `/absensi` without filtering by `userId == request.auth.uid` as a regular employee -> DENIED.
10. **Terminal State Tampering**: Updating `/pengajuan/p1` after status is `DISETUJUI` as a non-admin -> DENIED.
11. **Audit Log Deletion**: Deleting `/audit_logs/l1` even as admin -> DENIED.
12. **ID Poisoning**: Creating `/libur/` with a 300-character document ID containing invalid characters -> DENIED.
