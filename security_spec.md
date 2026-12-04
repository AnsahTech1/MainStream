# Clinic Care HMS — Firestore Security Specification (Phase 0)

## 1. Core Data Invariants
1. **Default-Deny Catch-All**: Every path not explicitly matched is denied (`allow read, write: if false`).
2. **Verified Auth Required**: All reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **No Self-Assigned Privileges**: A user creating or updating `/users/{uid}` cannot assign `role: 'MANAGEMENT'`, `staff_id`, or write `/admins/{uid}` unless they are already an admin or the verified bootstrapped admin (`ansaharinus20@gmail.com`).
4. **Staff PII Isolation**: `staff` documents contain employee emails and are readable only by admins, the linked staff member (`auth_uid == request.auth.uid`), or verified staff queries scoped cleanly.
5. **Patient Portal Protected Fields**: A patient owner on `/patient_portal_profiles/{uid}` can update ONLY `phone`, `allergies`, and `updatedAt` — `mrn`, `dob`, `sex`, `verified`, and `uid` are immutable from patient self-service.
6. **Append-Only Audit Ledger**: `/audit_logs/{auditId}` allows `create` only (requiring `actor_uid == request.auth.uid` and `timestamp == request.time`), and strictly forbids `update` and `delete` for ALL callers including admins.
7. **Break-Glass Accountability**: Break-glass grants require `staff_uid == request.auth.uid`, `reason.size() >= 12`, and can only be revoked via `affectedKeys().hasOnly(['revoked_at', 'revoked_by_staff_id', 'revocation_reason'])` by an admin/supervisor.
8. **Temporal Integrity & Anti-Poisoning**: All document IDs match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), all string fields enforce bounded `.size()`, and `createdAt` / `updatedAt` / `timestamp` must equal `request.time`.

## 2. "Dirty Dozen" Attack Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated read on `/patients/MRN-2026-001042`.
2. Unverified-email user (`email_verified: false`) attempting `create` on `/audit_logs/aud_1`.
3. Non-admin user creating `/admins/{theirUid}` to escalate to Management.
4. Non-admin user writing `/users/{theirUid}` with `role: "MANAGEMENT"` or updating `role`.
5. Patient user updating `/patient_portal_profiles/{uid}` with `{ "dob": "1999-01-01" }`.
6. Patient user updating `/patient_portal_profiles/{uid}` with `{ "verified": true, "mrn": "MRN-FAKE" }`.
7. Any user (even admin) calling `update` or `delete` on `/audit_logs/{auditId}`.
8. Staff member creating `/audit_logs/{auditId}` with forged `actor_uid` != `request.auth.uid`.
9. Staff member creating `/break_glass_grants/{grantId}` with `reason: "short"` (< 12 chars) or forged `staff_uid`.
10. Shadow field injection: creating `/staff/{staffId}` with an extra ghost field `{ "isSuperAdmin": true }`.
11. Resource poisoning: creating `/departments_wards/{wardId}` with a 2KB string in `name` or invalid `wardId` characters.
12. Non-admin user modifying `/roster_policies/min_rest_hours` or `/shift_rosters/{rosterId}`.
