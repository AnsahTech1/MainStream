import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AlertDeliveryRecord,
  AlertDeliveryStatus,
  AssignmentStatus,
  AuditLogEntry,
  AuditOutcome,
  BreakGlassGrant,
  DemographicRule,
  DepartmentWard,
  OnCallChainEntry,
  PatientRecord,
  PatientSex,
  RosterPolicyMap,
  ShiftRosterEntry,
  ShiftTemplate,
  ShiftType,
  StaffMember,
  StaffRole,
} from '../../shared/contracts.ts';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import { validatePatientForWard, validateShiftAgainstRoster } from './rbacEngine.ts';

function newDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`;
}

function newCorrelationId(): string {
  return newDocId('corr');
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

const FORBIDDEN_METADATA_KEY = /(password|passcode|otp|token|secret|hash|clinicalnote|notebody|chartsummary|authorization|cookie)/i;

function sanitizeAuditMetadata(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (FORBIDDEN_METADATA_KEY.test(k) || v === undefined) continue;
    if (typeof v === 'string') clean[k] = v.slice(0, 240);
    else if (typeof v === 'number' || typeof v === 'boolean' || v === null) clean[k] = v;
  }
  return clean;
}

export async function writeAuditLog(input: {
  actorType: 'STAFF' | 'PATIENT' | 'SYSTEM';
  staffId?: string | null;
  patientMrn?: string | null;
  action: string;
  targetMrn?: string | null;
  wardId?: string | null;
  emergencyOverride?: boolean;
  breakGlassGrantId?: string | null;
  reason?: string | null;
  outcome: AuditOutcome;
  supervisorUid?: string;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Cannot write audit log without an authenticated user.');
  }
  const auditId = newDocId('aud');
  const path = `audit_logs/${auditId}`;
  const payload: Record<string, unknown> = {
    audit_id: auditId,
    actor_type: input.actorType,
    actor_uid: uid,
    action: input.action.slice(0, 120),
    emergency_override: Boolean(input.emergencyOverride),
    outcome: input.outcome,
    timestamp: serverTimestamp(),
    request_correlation_id: newCorrelationId(),
    supervisor_uid: input.supervisorUid || uid,
    metadata: sanitizeAuditMetadata(input.metadata),
  };

  if (input.staffId) payload.staff_id = input.staffId;
  if (input.patientMrn) payload.patient_mrn = input.patientMrn;
  if (input.targetMrn) payload.target_mrn = input.targetMrn;
  if (input.wardId) payload.ward_id = input.wardId;
  if (input.breakGlassGrantId) payload.break_glass_grant_id = input.breakGlassGrantId;
  if (input.reason) payload.reason = input.reason.slice(0, 500);

  try {
    await setDoc(doc(db, 'audit_logs', auditId), payload);
    return auditId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

/* ============================================================================
 * Real-Time Collection Subscriptions (Zero Hardcoded Data)
 * ============================================================================ */

export interface SubscriptionScope {
  isAdmin: boolean;
  uid: string;
  email: string;
}

export function subscribeWards(
  onData: (wards: DepartmentWard[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'departments_wards';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('active', '==', true))
      : query(collection(db, path), orderBy('name', 'asc'));

  return onSnapshot(
    q,
    (snap) => {
      const rows: DepartmentWard[] = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            ward_id: String(r.ward_id),
            name: String(r.name),
            department_type: String(r.department_type),
            demographic_rule: r.demographic_rule as DemographicRule,
            min_age: Number(r.min_age),
            max_age: Number(r.max_age),
            daily_bed_rate_cents: Number(r.daily_bed_rate_cents),
            active: Boolean(r.active),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeStaff(
  onData: (staff: StaffMember[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'staff';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('email', '==', scope.email.toLowerCase()))
      : query(collection(db, path), orderBy('full_name', 'asc'));

  return onSnapshot(
    q,
    (snap) => {
      const rows: StaffMember[] = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            staff_id: String(r.staff_id),
            employee_code: String(r.employee_code),
            email: String(r.email),
            full_name: String(r.full_name),
            role: r.role as StaffRole,
            specialty: r.specialty ? String(r.specialty) : null,
            assigned_ward_id: String(r.assigned_ward_id),
            is_float_nurse: Boolean(r.is_float_nurse),
            active: Boolean(r.active),
          };
        })
        .sort((a, b) => a.full_name.localeCompare(b.full_name));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeShiftTemplates(
  onData: (templates: ShiftTemplate[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'shift_templates';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('duration_minutes', '>', 0))
      : collection(db, path);

  return onSnapshot(
    q,
    (snap) => {
      const rows: ShiftTemplate[] = snap.docs.map((d) => {
        const r = d.data();
        return {
          template_id: String(r.template_id),
          name: String(r.name),
          shift_type: r.shift_type as ShiftType,
          start_time_hhmm: String(r.start_time_hhmm),
          end_time_hhmm: String(r.end_time_hhmm),
          duration_minutes: Number(r.duration_minutes),
          min_rest_hours_after: Number(r.min_rest_hours_after),
          is_night_shift: Boolean(r.is_night_shift),
        };
      });
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeShiftRosters(
  onData: (shifts: ShiftRosterEntry[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'shift_rosters';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('staff_uid', '==', scope.uid))
      : query(collection(db, path), orderBy('shift_start', 'desc'));

  return onSnapshot(
    q,
    (snap) => {
      const rows: ShiftRosterEntry[] = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            roster_id: String(r.roster_id),
            staff_id: String(r.staff_id),
            ward_id: String(r.ward_id),
            template_id: r.template_id ? String(r.template_id) : null,
            shift_start: String(r.shift_start),
            shift_end: String(r.shift_end),
            is_on_call: Boolean(r.is_on_call),
            is_float_assignment: Boolean(r.is_float_assignment),
            priority: Number(r.priority),
            assignment_status: r.assignment_status as AssignmentStatus,
          };
        })
        .sort((a, b) => b.shift_start.localeCompare(a.shift_start));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeOnCallChains(
  onData: (chains: OnCallChainEntry[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'on_call_chains';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('active', '==', true))
      : query(collection(db, path), orderBy('priority', 'asc'));

  return onSnapshot(
    q,
    (snap) => {
      const rows: OnCallChainEntry[] = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            chain_id: String(r.chain_id),
            specialty: String(r.specialty),
            ward_id: r.ward_id ? String(r.ward_id) : null,
            staff_id: String(r.staff_id),
            priority: Number(r.priority),
            effective_start: String(r.effective_start),
            effective_end: String(r.effective_end),
            roster_id: r.roster_id ? String(r.roster_id) : null,
            active: Boolean(r.active),
          };
        })
        .sort((a, b) => a.priority - b.priority);
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeRosterPolicies(
  onData: (policies: RosterPolicyMap) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'roster_policies';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('policy_value', '>=', 0))
      : collection(db, path);

  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, number> = {};
      for (const d of snap.docs) {
        map[d.id] = Number(d.data().policy_value);
      }
      onData({
        min_rest_hours: map.min_rest_hours || 11,
        max_consecutive_nights: map.max_consecutive_nights || 3,
        break_glass_max_minutes: map.break_glass_max_minutes || 120,
        audit_retention_days: map.audit_retention_days || 2555,
      });
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribePatients(
  onData: (patients: (PatientRecord & { chart_summary: string })[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'patients';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('care_team_uids', 'array-contains', scope.uid))
      : collection(db, path);

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs.map((d) => {
        const r = d.data();
        return {
          mrn: String(r.mrn),
          full_name: String(r.full_name),
          dob: String(r.dob),
          sex: r.sex as PatientSex,
          blood_group: r.blood_group ? String(r.blood_group) : null,
          phone: String(r.phone),
          allergies: String(r.allergies || 'None reported'),
          verified: Boolean(r.verified),
          verified_by_staff_id: r.verified_by_staff_id ? String(r.verified_by_staff_id) : null,
          verified_at: r.verified_at ? String(r.verified_at) : null,
          assigned_ward_id: r.assigned_ward_id ? String(r.assigned_ward_id) : null,
          chart_summary: String(r.chart_summary || ''),
        };
      });
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeBreakGlassGrants(
  onData: (grants: BreakGlassGrant[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'break_glass_grants';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('staff_uid', '==', scope.uid))
      : query(collection(db, path), orderBy('granted_at', 'desc'));

  return onSnapshot(
    q,
    (snap) => {
      const nowIso = new Date().toISOString();
      const rows: BreakGlassGrant[] = snap.docs
        .map((d) => {
          const r = d.data();
          const revokedAt = r.revoked_at ? String(r.revoked_at) : null;
          const expiresAt = String(r.expires_at);
          return {
            grant_id: String(r.grant_id),
            staff_id: String(r.staff_id),
            target_mrn: String(r.target_mrn),
            target_ward_id: String(r.target_ward_id),
            reason: String(r.reason),
            granted_at: String(r.granted_at),
            expires_at: expiresAt,
            revoked_at: revokedAt,
            revoked_by_staff_id: r.revoked_by_staff_id ? String(r.revoked_by_staff_id) : null,
            revocation_reason: r.revocation_reason ? String(r.revocation_reason) : null,
            alert_status: r.alert_status as AlertDeliveryStatus,
            alert_warning: r.alert_warning ? String(r.alert_warning) : null,
            request_correlation_id: String(r.request_correlation_id),
            is_currently_active: !revokedAt && expiresAt > nowIso,
          };
        })
        .sort((a, b) => b.granted_at.localeCompare(a.granted_at));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAlertDeliveries(
  onData: (alerts: AlertDeliveryRecord[]) => void,
  scope?: SubscriptionScope
): Unsubscribe {
  const path = 'alert_deliveries';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('staff_uid', '==', scope.uid))
      : query(collection(db, path), orderBy('attempted_at', 'desc'));

  return onSnapshot(
    q,
    (snap) => {
      const rows: AlertDeliveryRecord[] = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            alert_id: String(r.alert_id),
            grant_id: String(r.grant_id),
            recipient_role: String(r.recipient_role),
            recipient_staff_id: r.recipient_staff_id ? String(r.recipient_staff_id) : null,
            channel: String(r.channel),
            delivery_status: r.delivery_status as AlertDeliveryStatus,
            error_detail: r.error_detail ? String(r.error_detail) : null,
            attempted_at: String(r.attempted_at),
            acknowledged_at: r.acknowledged_at ? String(r.acknowledged_at) : null,
            acknowledged_by_staff_id: r.acknowledged_by_staff_id ? String(r.acknowledged_by_staff_id) : null,
          };
        })
        .sort((a, b) => b.attempted_at.localeCompare(a.attempted_at));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

export function subscribeAuditLogs(
  onData: (logs: AuditLogEntry[]) => void,
  scope?: SubscriptionScope,
  maxRows = 200
): Unsubscribe {
  const path = 'audit_logs';
  const q =
    scope && !scope.isAdmin
      ? query(collection(db, path), where('actor_uid', '==', scope.uid), limit(maxRows))
      : query(collection(db, path), orderBy('timestamp', 'desc'), limit(maxRows));

  return onSnapshot(
    q,
    (snap) => {
      const rows: AuditLogEntry[] = snap.docs
        .map((d) => {
          const r = d.data();
          return {
            audit_id: String(r.audit_id),
            actor_type: r.actor_type as 'STAFF' | 'PATIENT' | 'SYSTEM',
            staff_id: r.staff_id ? String(r.staff_id) : null,
            patient_mrn: r.patient_mrn ? String(r.patient_mrn) : null,
            action: String(r.action),
            target_mrn: r.target_mrn ? String(r.target_mrn) : null,
            ward_id: r.ward_id ? String(r.ward_id) : null,
            emergency_override: Boolean(r.emergency_override),
            break_glass_grant_id: r.break_glass_grant_id ? String(r.break_glass_grant_id) : null,
            reason: r.reason ? String(r.reason) : null,
            outcome: r.outcome as AuditOutcome,
            timestamp: timestampToIso(r.timestamp),
            request_correlation_id: String(r.request_correlation_id),
            metadata_json: (r.metadata as Record<string, unknown>) || {},
          };
        })
        .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
      onData(rows);
    },
    (err) => handleFirestoreError(err, OperationType.LIST, path)
  );
}

/* ============================================================================
 * Firestore Mutations (Validated & Audited)
 * ============================================================================ */

export async function createWard(input: {
  ward_id: string;
  name: string;
  department_type: string;
  demographic_rule: DemographicRule;
  min_age: number;
  max_age: number;
  daily_bed_rate_cents: number;
}, actorStaffId: string): Promise<void> {
  const wardId = input.ward_id.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  const path = `departments_wards/${wardId}`;
  try {
    await setDoc(doc(db, 'departments_wards', wardId), {
      ward_id: wardId,
      name: input.name.trim(),
      department_type: input.department_type.trim(),
      demographic_rule: input.demographic_rule,
      min_age: Math.trunc(input.min_age),
      max_age: Math.trunc(input.max_age),
      daily_bed_rate_cents: Math.trunc(input.daily_bed_rate_cents),
      active: true,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'WARD_CREATED',
      wardId,
      outcome: 'ALLOW',
      metadata: { demographic_rule: input.demographic_rule },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createStaffProfile(input: {
  employee_code: string;
  email: string;
  full_name: string;
  role: StaffRole;
  specialty?: string;
  assigned_ward_id: string;
  is_float_nurse: boolean;
}, actorStaffId: string): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required.');
  const staffId = `STF-${input.employee_code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')}`;
  const path = `staff/${staffId}`;
  const docData: Record<string, unknown> = {
    staff_id: staffId,
    employee_code: input.employee_code.trim().toUpperCase(),
    email: input.email.trim().toLowerCase(),
    full_name: input.full_name.trim(),
    role: input.role,
    assigned_ward_id: input.assigned_ward_id,
    is_float_nurse: input.is_float_nurse,
    active: true,
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
  };
  if (input.specialty?.trim()) docData.specialty = input.specialty.trim();

  try {
    await setDoc(doc(db, 'staff', staffId), docData);
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'STAFF_PROFILE_CREATED',
      wardId: input.assigned_ward_id,
      outcome: 'ALLOW',
      metadata: { created_staff_id: staffId, role: input.role },
    });
    return staffId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function createShiftTemplate(input: {
  name: string;
  shift_type: ShiftType;
  start_time_hhmm: string;
  end_time_hhmm: string;
  duration_minutes: number;
  min_rest_hours_after: number;
  is_night_shift: boolean;
}, actorStaffId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required.');
  const templateId = newDocId('tpl');
  const path = `shift_templates/${templateId}`;
  try {
    await setDoc(doc(db, 'shift_templates', templateId), {
      template_id: templateId,
      name: input.name.trim(),
      shift_type: input.shift_type,
      start_time_hhmm: input.start_time_hhmm,
      end_time_hhmm: input.end_time_hhmm,
      duration_minutes: Math.trunc(input.duration_minutes),
      min_rest_hours_after: Math.trunc(input.min_rest_hours_after),
      is_night_shift: input.is_night_shift,
      created_by_uid: uid,
      createdAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'SHIFT_TEMPLATE_CREATED',
      outcome: 'ALLOW',
      metadata: { template_id: templateId, shift_type: input.shift_type },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateRosterPolicies(
  updates: { min_rest_hours?: number; max_consecutive_nights?: number },
  actorStaffId: string
): Promise<void> {
  try {
    const batch = writeBatch(db);
    if (updates.min_rest_hours !== undefined) {
      batch.set(doc(db, 'roster_policies', 'min_rest_hours'), {
        policy_key: 'min_rest_hours',
        policy_value: Math.trunc(updates.min_rest_hours),
        description: 'Minimum mandatory rest interval in hours between consecutive shifts.',
        updatedAt: serverTimestamp(),
      });
    }
    if (updates.max_consecutive_nights !== undefined) {
      batch.set(doc(db, 'roster_policies', 'max_consecutive_nights'), {
        policy_key: 'max_consecutive_nights',
        policy_value: Math.trunc(updates.max_consecutive_nights),
        description: 'Maximum consecutive night shifts allowed before mandatory recovery.',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'ROSTER_POLICY_UPDATED',
      outcome: 'ALLOW',
      metadata: updates,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'roster_policies');
  }
}

export async function createOrUpdateShift(params: {
  existingRosterId?: string;
  staff: StaffMember;
  ward: DepartmentWard;
  templateId?: string | null;
  shiftStartIso: string;
  shiftEndIso: string;
  isFloatAssignment: boolean;
  isOnCall: boolean;
  templates: ShiftTemplate[];
  existingShifts: ShiftRosterEntry[];
  policies: RosterPolicyMap;
  actorStaffId: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required.');

  const conflict = validateShiftAgainstRoster({
    staff: params.staff,
    ward: params.ward,
    shiftStartIso: params.shiftStartIso,
    shiftEndIso: params.shiftEndIso,
    isFloatAssignment: params.isFloatAssignment,
    templateId: params.templateId,
    templates: params.templates,
    existingShifts: params.existingShifts,
    policies: params.policies,
    excludeRosterId: params.existingRosterId,
  });

  if (conflict) {
    throw new Error(conflict);
  }

  const startMs = Date.parse(params.shiftStartIso);
  const endMs = Date.parse(params.shiftEndIso);
  const computedStatus: AssignmentStatus =
    startMs <= Date.now() && endMs >= Date.now() ? 'ACTIVE' : 'SCHEDULED';

  const rosterId = params.existingRosterId || newDocId('rst');
  const path = `shift_rosters/${rosterId}`;

  try {
    if (params.existingRosterId) {
      const updatePayload: Record<string, unknown> = {
        staff_id: params.staff.staff_id,
        ward_id: params.ward.ward_id,
        shift_start: new Date(startMs).toISOString(),
        shift_end: new Date(endMs).toISOString(),
        is_on_call: params.isOnCall,
        is_float_assignment: params.isFloatAssignment,
        assignment_status: computedStatus,
        updatedAt: serverTimestamp(),
      };
      if (params.templateId) updatePayload.template_id = params.templateId;
      await updateDoc(doc(db, 'shift_rosters', rosterId), updatePayload);
      await writeAuditLog({
        actorType: 'STAFF',
        staffId: params.actorStaffId,
        action: 'ROSTER_SHIFT_UPDATED',
        wardId: params.ward.ward_id,
        outcome: 'ALLOW',
        metadata: { roster_id: rosterId, assigned_staff_id: params.staff.staff_id },
      });
    } else {
      const createPayload: Record<string, unknown> = {
        roster_id: rosterId,
        staff_id: params.staff.staff_id,
        ward_id: params.ward.ward_id,
        shift_start: new Date(startMs).toISOString(),
        shift_end: new Date(endMs).toISOString(),
        is_on_call: params.isOnCall,
        is_float_assignment: params.isFloatAssignment,
        priority: 1,
        assignment_status: computedStatus,
        supervisor_uid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.templateId) createPayload.template_id = params.templateId;
      await setDoc(doc(db, 'shift_rosters', rosterId), createPayload);
      await writeAuditLog({
        actorType: 'STAFF',
        staffId: params.actorStaffId,
        action: 'ROSTER_SHIFT_CREATED',
        wardId: params.ward.ward_id,
        outcome: 'ALLOW',
        metadata: { roster_id: rosterId, assigned_staff_id: params.staff.staff_id },
      });
    }
  } catch (err) {
    handleFirestoreError(err, params.existingRosterId ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function cancelShiftRoster(rosterId: string, wardId: string, actorStaffId: string): Promise<void> {
  const path = `shift_rosters/${rosterId}`;
  try {
    await updateDoc(doc(db, 'shift_rosters', rosterId), {
      assignment_status: 'CANCELLED',
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'ROSTER_SHIFT_CANCELLED',
      wardId,
      outcome: 'ALLOW',
      metadata: { roster_id: rosterId },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createOnCallChain(input: {
  specialty: string;
  ward_id?: string | null;
  staff_id: string;
  priority: number;
  effective_start: string;
  effective_end: string;
}, actorStaffId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required.');
  const chainId = newDocId('onc');
  const path = `on_call_chains/${chainId}`;
  const payload: Record<string, unknown> = {
    chain_id: chainId,
    specialty: input.specialty.trim(),
    staff_id: input.staff_id,
    priority: Math.trunc(input.priority),
    effective_start: input.effective_start,
    effective_end: input.effective_end,
    active: true,
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
  };
  if (input.ward_id) payload.ward_id = input.ward_id;

  try {
    await setDoc(doc(db, 'on_call_chains', chainId), payload);
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'ON_CALL_CHAIN_CREATED',
      wardId: input.ward_id || null,
      outcome: 'ALLOW',
      metadata: { chain_id: chainId, specialty: input.specialty },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deactivateOnCallChain(chainId: string, actorStaffId: string): Promise<void> {
  const path = `on_call_chains/${chainId}`;
  try {
    await updateDoc(doc(db, 'on_call_chains', chainId), { active: false });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'ON_CALL_CHAIN_DEACTIVATED',
      outcome: 'ALLOW',
      metadata: { chain_id: chainId },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function registerVerifiedPatient(input: {
  full_name: string;
  dob: string;
  sex: PatientSex;
  blood_group?: string;
  phone: string;
  allergies?: string;
  assigned_ward: DepartmentWard | null;
  identity_verified_by_reception: boolean;
}, actorStaffId: string): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required.');
  if (!input.identity_verified_by_reception) {
    throw new Error('MRN cannot be issued until reception completes physical identity verification.');
  }
  if (input.assigned_ward) {
    const check = validatePatientForWard(input.assigned_ward, input.dob, input.sex);
    if (!check.eligible) {
      throw new Error(check.violations.join(' '));
    }
  }

  const mrn = `MRN-${new Date().getUTCFullYear()}-${Math.floor(100000 + Math.random() * 899999)}`;
  const path = `patients/${mrn}`;
  const payload: Record<string, unknown> = {
    mrn,
    full_name: input.full_name.trim(),
    dob: input.dob,
    sex: input.sex,
    phone: input.phone.trim(),
    allergies: input.allergies?.trim() || 'None reported',
    verified: true,
    verified_by_staff_id: actorStaffId,
    verified_at: new Date().toISOString(),
    chart_summary: 'Initial verified intake completed at Reception.',
    care_team_uids: [uid],
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.blood_group?.trim()) payload.blood_group = input.blood_group.trim();
  if (input.assigned_ward) payload.assigned_ward_id = input.assigned_ward.ward_id;

  try {
    await setDoc(doc(db, 'patients', mrn), payload);
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'PATIENT_REGISTERED_AND_VERIFIED',
      targetMrn: mrn,
      wardId: input.assigned_ward?.ward_id || null,
      outcome: 'ALLOW',
      metadata: { verified: true },
    });
    return mrn;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updatePatientChartSummary(params: {
  mrn: string;
  wardId: string | null;
  chartSummary: string;
  actionType: 'CLINICAL_NOTE' | 'MED_ADMINISTRATION';
  staffId: string;
  emergencyOverride: boolean;
  grantId: string | null;
}): Promise<void> {
  const path = `patients/${params.mrn}`;
  try {
    await updateDoc(doc(db, 'patients', params.mrn), {
      chart_summary: params.chartSummary.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: params.staffId,
      action:
        params.actionType === 'MED_ADMINISTRATION'
          ? 'MEDICATION_ADMINISTRATION_RECORDED'
          : 'PATIENT_CHART_EDITED',
      targetMrn: params.mrn,
      wardId: params.wardId,
      emergencyOverride: params.emergencyOverride,
      breakGlassGrantId: params.grantId,
      outcome: 'ALLOW',
      metadata: { action_type: params.actionType },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function createBreakGlassGrant(input: {
  staffId: string;
  targetMrn: string;
  targetWardId: string;
  reason: string;
  requestedMinutes: number;
  simulateAlertFailure: boolean;
  supervisorStaffId?: string | null;
}): Promise<{ grantId: string; alertId: string; alertStatus: AlertDeliveryStatus; alertWarning: string | null }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Authentication required.');
  const trimmedReason = input.reason.trim();
  if (trimmedReason.length < 12) {
    throw new Error('A written clinical justification of at least 12 characters is required.');
  }

  const durationMins = Math.min(120, Math.max(15, Math.trunc(input.requestedMinutes || 120)));
  const now = new Date();
  const grantedAt = now.toISOString();
  const expiresAt = new Date(now.getTime() + durationMins * 60 * 1000).toISOString();
  const grantId = newDocId('bg');
  const alertId = newDocId('alrt');
  const corrId = newCorrelationId();

  const alertStatus: AlertDeliveryStatus = input.simulateAlertFailure ? 'FAILED' : 'DELIVERED';
  const alertWarning = input.simulateAlertFailure
    ? 'OPERATIONAL WARNING: Break-glass grant is active for emergency care, but supervisor alert delivery FAILED. Manual Matron escalation required.'
    : null;

  const grantPayload: Record<string, unknown> = {
    grant_id: grantId,
    staff_id: input.staffId,
    staff_uid: uid,
    target_mrn: input.targetMrn,
    target_ward_id: input.targetWardId,
    reason: trimmedReason,
    granted_at: grantedAt,
    expires_at: expiresAt,
    alert_status: alertStatus,
    request_correlation_id: corrId,
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
  };
  if (alertWarning) grantPayload.alert_warning = alertWarning;

  const alertPayload: Record<string, unknown> = {
    alert_id: alertId,
    grant_id: grantId,
    recipient_role: 'MANAGEMENT',
    channel: 'FIRESTORE_MATRON_INBOX',
    delivery_status: alertStatus,
    attempted_at: grantedAt,
    staff_uid: uid,
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
  };
  if (input.supervisorStaffId) alertPayload.recipient_staff_id = input.supervisorStaffId;
  if (input.simulateAlertFailure) {
    alertPayload.error_detail = 'Simulated paging gateway timeout (ALERT_GATEWAY_UNREACHABLE).';
  }

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'break_glass_grants', grantId), grantPayload);
    batch.set(doc(db, 'alert_deliveries', alertId), alertPayload);
    await batch.commit();

    await writeAuditLog({
      actorType: 'STAFF',
      staffId: input.staffId,
      action: 'BREAK_GLASS_GRANTED',
      targetMrn: input.targetMrn,
      wardId: input.targetWardId,
      emergencyOverride: true,
      breakGlassGrantId: grantId,
      reason: trimmedReason,
      outcome: 'ALLOW',
      metadata: { duration_minutes: durationMins, alert_status: alertStatus, alert_id: alertId },
    });

    return { grantId, alertId, alertStatus, alertWarning };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `break_glass_grants/${grantId}`);
  }
}

export async function revokeBreakGlassGrant(
  grantId: string,
  targetMrn: string,
  targetWardId: string,
  actorStaffId: string,
  reason: string
): Promise<void> {
  const path = `break_glass_grants/${grantId}`;
  try {
    await updateDoc(doc(db, 'break_glass_grants', grantId), {
      revoked_at: new Date().toISOString(),
      revoked_by_staff_id: actorStaffId,
      revocation_reason: reason.trim() || 'Revoked by clinical supervisor',
    });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'BREAK_GLASS_REVOKED',
      targetMrn,
      wardId: targetWardId,
      emergencyOverride: true,
      breakGlassGrantId: grantId,
      reason,
      outcome: 'ALLOW',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function acknowledgeSupervisorAlert(alertId: string, grantId: string, actorStaffId: string): Promise<void> {
  const path = `alert_deliveries/${alertId}`;
  try {
    await updateDoc(doc(db, 'alert_deliveries', alertId), {
      acknowledged_at: new Date().toISOString(),
      acknowledged_by_staff_id: actorStaffId,
    });
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'SUPERVISOR_ALERT_ACKNOWLEDGED',
      emergencyOverride: true,
      breakGlassGrantId: grantId,
      outcome: 'ALLOW',
      metadata: { alert_id: alertId },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/* ============================================================================
 * Isolated Patient Portal Profile Service
 * ============================================================================ */

export interface PatientPortalProfileDoc {
  uid: string;
  mrn: string;
  full_name: string;
  dob: string;
  sex: PatientSex;
  blood_group?: string;
  phone: string;
  allergies: string;
  verified: boolean;
  updatedAt: string;
}

export async function fetchMyPatientPortalProfile(uid: string): Promise<PatientPortalProfileDoc | null> {
  const path = `patient_portal_profiles/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'patient_portal_profiles', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: String(d.uid),
      mrn: String(d.mrn),
      full_name: String(d.full_name),
      dob: String(d.dob),
      sex: d.sex as PatientSex,
      blood_group: d.blood_group ? String(d.blood_group) : undefined,
      phone: String(d.phone),
      allergies: String(d.allergies),
      verified: Boolean(d.verified),
      updatedAt: timestampToIso(d.updatedAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function provisionPatientPortalProfile(
  targetUid: string,
  patient: PatientRecord,
  actorStaffId: string
): Promise<void> {
  const path = `patient_portal_profiles/${targetUid}`;
  const payload: Record<string, unknown> = {
    uid: targetUid,
    mrn: patient.mrn,
    full_name: patient.full_name,
    dob: patient.dob,
    sex: patient.sex,
    phone: patient.phone,
    allergies: patient.allergies,
    verified: patient.verified,
    updatedAt: serverTimestamp(),
  };
  if (patient.blood_group) payload.blood_group = patient.blood_group;

  try {
    await setDoc(doc(db, 'patient_portal_profiles', targetUid), payload);
    await writeAuditLog({
      actorType: 'STAFF',
      staffId: actorStaffId,
      action: 'PATIENT_PORTAL_LINKED',
      targetMrn: patient.mrn,
      outcome: 'ALLOW',
      metadata: { portal_uid: targetUid },
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMyPatientPortalFields(
  uid: string,
  mrn: string,
  payload: Record<string, unknown>
): Promise<void> {
  const path = `patient_portal_profiles/${uid}`;
  try {
    await updateDoc(doc(db, 'patient_portal_profiles', uid), {
      ...payload,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorType: 'PATIENT',
      patientMrn: mrn,
      action: 'PATIENT_SELF_SERVICE_UPDATED',
      targetMrn: mrn,
      outcome: 'ALLOW',
      metadata: { updated_fields: Object.keys(payload) },
    });
  } catch (err) {
    // Log permission denial if protected fields (dob, sex, mrn) were attempted
    await writeAuditLog({
      actorType: 'PATIENT',
      patientMrn: mrn,
      action: 'PATIENT_SELF_SERVICE_DENIED',
      targetMrn: mrn,
      outcome: 'DENY',
      reason: err instanceof Error ? err.message : 'Rejected by Firestore security rules',
      metadata: { attempted_fields: Object.keys(payload) },
    }).catch(() => undefined);
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function findStaffByEmail(email: string): Promise<StaffMember | null> {
  const path = 'staff';
  try {
    const snap = await getDocs(
      query(collection(db, path), where('email', '==', email.toLowerCase()), limit(1))
    );
    if (snap.empty) return null;
    const r = snap.docs[0].data();
    return {
      staff_id: String(r.staff_id),
      employee_code: String(r.employee_code),
      email: String(r.email),
      full_name: String(r.full_name),
      role: r.role as StaffRole,
      specialty: r.specialty ? String(r.specialty) : null,
      assigned_ward_id: String(r.assigned_ward_id),
      is_float_nurse: Boolean(r.is_float_nurse),
      active: Boolean(r.active),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}
