export type StaffRole =
  | 'RECEPTION'
  | 'TRIAGE_NURSE'
  | 'WARD_NURSE'
  | 'GENERAL_DOCTOR'
  | 'SPECIALIST'
  | 'LAB_TECH'
  | 'PHARMACIST'
  | 'BILLING'
  | 'MANAGEMENT';

export type DemographicRule =
  | 'ANY'
  | 'MALE_ONLY'
  | 'FEMALE_ONLY'
  | 'MATERNITY'
  | 'PEDIATRIC';

export type PatientSex = 'F' | 'M' | 'OTHER';

export type ShiftType = 'DAY' | 'EVENING' | 'NIGHT' | 'ON_CALL';

export type AssignmentStatus = 'SCHEDULED' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';

export type AlertDeliveryStatus = 'DELIVERED' | 'FAILED' | 'PENDING';

export type AuditOutcome = 'ALLOW' | 'DENY' | 'INFO' | 'ERROR';

export type Permission =
  | 'patient:register'
  | 'patient:verify_identity'
  | 'patient:read_demographics'
  | 'triage:record'
  | 'chart:view'
  | 'chart:edit'
  | 'chart:print'
  | 'med:administer'
  | 'med:dispense'
  | 'lab:order'
  | 'lab:result_write'
  | 'billing:view'
  | 'billing:manage'
  | 'roster:view'
  | 'roster:manage'
  | 'oncall:view'
  | 'oncall:manage'
  | 'audit:view'
  | 'break_glass:request'
  | 'break_glass:supervise'
  | 'ward:manage';

export interface DepartmentWard {
  ward_id: string;
  name: string;
  department_type: string;
  demographic_rule: DemographicRule;
  min_age: number;
  max_age: number;
  daily_bed_rate_cents: number;
  active: boolean;
}

export interface StaffMember {
  staff_id: string;
  employee_code: string;
  email: string;
  full_name: string;
  role: StaffRole;
  specialty: string | null;
  assigned_ward_id: string;
  assigned_ward_name?: string;
  is_float_nurse: boolean;
  active: boolean;
}

export interface PatientRecord {
  mrn: string;
  full_name: string;
  dob: string;
  sex: PatientSex;
  blood_group: string | null;
  phone: string;
  allergies: string;
  verified: boolean;
  verified_by_staff_id: string | null;
  verified_at: string | null;
  assigned_ward_id: string | null;
  assigned_ward_name?: string | null;
}

export interface ShiftTemplate {
  template_id: string;
  name: string;
  shift_type: ShiftType;
  start_time_hhmm: string;
  end_time_hhmm: string;
  duration_minutes: number;
  min_rest_hours_after: number;
  is_night_shift: boolean;
}

export interface ShiftRosterEntry {
  roster_id: string;
  staff_id: string;
  staff_name?: string;
  staff_role?: StaffRole;
  employee_code?: string;
  is_float_nurse?: boolean;
  ward_id: string;
  ward_name?: string;
  template_id: string | null;
  shift_start: string;
  shift_end: string;
  is_on_call: boolean;
  is_float_assignment: boolean;
  priority: number;
  assignment_status: AssignmentStatus;
}

export interface OnCallChainEntry {
  chain_id: string;
  specialty: string;
  ward_id: string | null;
  ward_name?: string | null;
  staff_id: string;
  staff_name?: string;
  employee_code?: string;
  priority: number;
  effective_start: string;
  effective_end: string;
  roster_id: string | null;
  active: boolean;
}

export interface BreakGlassGrant {
  grant_id: string;
  staff_id: string;
  staff_name?: string;
  staff_role?: StaffRole;
  target_mrn: string;
  target_patient_name?: string;
  target_ward_id: string;
  target_ward_name?: string;
  reason: string;
  granted_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_by_staff_id: string | null;
  revocation_reason: string | null;
  alert_status: AlertDeliveryStatus;
  alert_warning: string | null;
  request_correlation_id: string;
  is_currently_active?: boolean;
}

export interface AlertDeliveryRecord {
  alert_id: string;
  grant_id: string;
  recipient_role: string;
  recipient_staff_id: string | null;
  recipient_name?: string | null;
  channel: string;
  delivery_status: AlertDeliveryStatus;
  error_detail: string | null;
  attempted_at: string;
  acknowledged_at: string | null;
  acknowledged_by_staff_id: string | null;
  target_mrn?: string;
  target_ward_id?: string;
  requester_name?: string;
  reason?: string;
  grant_expires_at?: string;
  grant_revoked_at?: string | null;
}

export interface AuditLogEntry {
  audit_id: string;
  actor_type: 'STAFF' | 'PATIENT' | 'SYSTEM';
  staff_id: string | null;
  staff_name?: string | null;
  staff_role?: string | null;
  patient_mrn: string | null;
  action: string;
  target_mrn: string | null;
  ward_id: string | null;
  emergency_override: boolean;
  break_glass_grant_id: string | null;
  reason: string | null;
  outcome: AuditOutcome;
  timestamp: string;
  request_correlation_id: string;
  metadata_json: Record<string, unknown>;
}

export interface AuthzDecision {
  allowed: boolean;
  code:
    | 'ALLOWED_POLICY'
    | 'ALLOWED_FLOAT_SHIFT'
    | 'ALLOWED_BREAK_GLASS'
    | 'DENIED_ROLE'
    | 'DENIED_NO_ACTIVE_SHIFT'
    | 'DENIED_SHIFT_EXPIRED'
    | 'DENIED_WARD_MISMATCH'
    | 'DENIED_INACTIVE_ACCOUNT';
  reason: string;
  emergency_override: boolean;
  grant_id: string | null;
  evaluated_at: string;
  active_shift: ShiftRosterEntry | null;
}

export interface RosterPolicyMap {
  min_rest_hours: number;
  max_consecutive_nights: number;
  break_glass_max_minutes: number;
  audit_retention_days: number;
}
