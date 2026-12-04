# Clinic Care HMS — Track 1 Architecture & Integration Contracts (Tracks 2–5)

This document defines the Firebase Authentication, Cloud Firestore collections, security rules, context-aware RBAC services, demographic ward policies, and operational guarantees provided by **Track 1 (Foundation, Identity, Context-Aware RBAC, Workforce Roster, Break-Glass & Audit)** for **Tracks 2–5**.

> All seed fixtures created via the login screen **Seed Demo Data** action use synthetic development identifiers only. Never place real patient records or production credentials in documentation or fixtures.

---

## 1. Surface Isolation & Firebase Security Boundaries

| Surface | Firebase Auth Gate | Primary Collections | Audience |
| --- | --- | --- | --- |
| **Internal Clinical Operations** | Verified Firebase Auth + `users/{uid}` (`audience == 'STAFF'`) or Admin bootstrap | `staff`, `departments_wards`, `shift_rosters`, `shift_templates`, `on_call_chains`, `roster_policies`, `patients`, `break_glass_grants`, `alert_deliveries`, `audit_logs` | Hospital staff (9 roles) |
| **Public Patient Portal** | Verified Firebase Auth (`email_verified == true`) | `patient_portal_profiles/{uid}` | External verified patients |

- **Strict default-deny**: `firestore.rules` starts with `match /{document=**} { allow read, write: if false; }` and enforces schema allowlists (`hasAll` / `hasOnly`), bounded field sizes, `request.time` server timestamps, and email verification (`request.auth.token.email_verified == true`) on every rule.
- **No `localStorage` tokens**: Session state is managed strictly by the Firebase Auth Web SDK v10+.
- **Audit immutability**: `audit_logs` enforces `allow update, delete: if false;` in `firestore.rules` so neither staff nor administrators can tamper with historical audit records.
- **Protected patient identity fields**: `patient_portal_profiles/{uid}` locks `uid`, `mrn`, `dob`, `sex`, and `verified` against mutation on updates; patients may update only `phone`, `allergies`, and `updatedAt`.

---

## 2. Demographic Ward Categories

Evaluated in `src/services/rbacEngine.ts` (`validatePatientForWard`) using `patients.dob` and `patients.sex` against `departments_wards`:

| Rule | Age Range | Sex Restriction | Seeded Example |
| --- | --- | --- | --- |
| `ANY` | `0–120` | None | `WARD-GEN-A` |
| `MALE_ONLY` | `18–120` | `M` only | `WARD-MEN-B` |
| `FEMALE_ONLY` | `18–120` | `F` only | `WARD-WOM-C` |
| `MATERNITY` | `14–55` | `F` only | `WARD-MAT-1` |
| `PEDIATRIC` | `0–17` | None | `WARD-PED-1` |

---

## 3. Core Track 1 Collections & Services for Tracks 2–5

### 3.1 Context-Aware Authorization (`src/services/rbacEngine.ts` -> `evaluateContextAccess`)
Evaluates every clinical action using 3 live factors:
1. **Role capability** (`ROLE_PERMISSIONS[staff.role]` across 9 roles: `RECEPTION`, `TRIAGE_NURSE`, `WARD_NURSE`, `GENERAL_DOCTOR`, `SPECIALIST`, `LAB_TECH`, `PHARMACIST`, `BILLING`, `MANAGEMENT`).
2. **Active shift window** (`shift_rosters` where `assignment_status` is `ACTIVE` or `SCHEDULED` and `shift_start <= now <= shift_end`).
3. **Ward / Float-Pool / Specialist On-Call / Break-Glass Scope**:
   - Returns `ALLOWED_POLICY` for home-ward active shift or active specialist `on_call_chains` coverage.
   - Returns `ALLOWED_FLOAT_SHIFT` for float-pool nurses (`is_float_nurse == true` and `is_float_assignment == true`).
   - Returns `ALLOWED_BREAK_GLASS` when an active, unrevoked, unexpired `break_glass_grants` record covers `target_mrn` and `target_ward_id`.
   - Returns machine-readable denials (`DENIED_ROLE`, `DENIED_SHIFT_EXPIRED`, `DENIED_NO_ACTIVE_SHIFT`, `DENIED_WARD_MISMATCH`, `DENIED_INACTIVE_ACCOUNT`) and emits an immutable `audit_logs` record.

### 3.2 Workforce Roster & Policy Constraints (`validateShiftAgainstRoster`)
- Blocks overlapping shifts for the same staff member.
- Enforces configurable `min_rest_hours` (default `11h`) between shifts.
- Enforces `max_consecutive_nights` (default `3`).
- Blocks cross-ward `WARD_NURSE` assignments unless the nurse has `is_float_nurse == true` and `is_float_assignment == true`.

### 3.3 Active On-Call Specialist Lookup (Track 2 — Outpatient & Triage)
- Collection: `on_call_chains` (`specialty`, `ward_id`, `staff_id`, `priority`, `effective_start`, `effective_end`, `active`).
- Priority `1` identifies the primary specialist; priority `2+` identifies backup escalation.

### 3.4 Ward Billing Rates & Demographic Validation (Track 3 & Track 4)
- Collection: `departments_wards` exposes `demographic_rule`, `min_age`, `max_age`, and `daily_bed_rate_cents` (integer cents) for Track 3 inpatient bed placement and Track 4 revenue billing.

### 3.5 Break-Glass Emergency Override & Supervisor Alerts (Tracks 3 & 4)
- Atomic batch write to `break_glass_grants/{grantId}` + `alert_deliveries/{alertId}`, capped at `120` minutes, requiring a written reason (`>= 12` chars), followed by an `audit_logs` entry.
- Supports simulated paging gateway failure (`DELIVERED` vs `FAILED` with explicit `alert_warning` while preserving life-safety access), supervisor acknowledgement, and early revocation.

---

## 4. Clinic Care Palette Compliance Checklist

All UI tokens are defined once in `src/index.css` (`:root` CSS custom properties) and exported via `src/theme/tokens.ts`:

- [x] **Primary Navy (`#111827`)** — `--cc-navy`: Top header bar, table headers, active secondary tabs.
- [x] **Primary Blue (`#0284C7`)** — `--cc-blue`: Primary action buttons, active nav link text, selected surface button.
- [x] **Bright Blue (`#0EA5E9`)** — `--cc-bright-blue`: Keyboard `:focus-visible` outlines and active gateway borders.
- [x] **Pale Blue (`#EFF6FF`)** — `--cc-pale-blue`: Active nav background, selected rows, informational status banners.
- [x] **Soft Slate Surface (`#F8FAFC`)** — `--cc-slate-surface`: Root viewport background and secondary inset panels.
- [x] **Border Slate (`#CBD5E1`)** — `--cc-border-slate`: Dividers, input borders, card frames, table grid lines.
- [x] **Main Text (`#1E293B`)** — `--cc-text-main`: Headings, table cells, form labels.
- [x] **Muted Text (`#64748B`)** — `--cc-text-muted`: Helper copy, timestamps, secondary metadata.
- [x] **White (`#FFFFFF`)** — `--cc-white`: Card surfaces, inputs, text on navy/blue surfaces.
- [x] **Status Semantics (`#15803D`, `#B45309`, `#B91C1C`)** — `--cc-success`, `--cc-warning`, `--cc-error`: Used strictly for status meaning via `StatusLabel` with explicit icons and text labels.
- [x] **Exceptions**: Modal backdrop uses `rgba(17, 24, 39, 0.55)` (derived directly from `#111827` Primary Navy at 55% opacity) for accessible modal scrim contrast. No unapproved brand, gradient, or decorative colors exist anywhere in the codebase.
