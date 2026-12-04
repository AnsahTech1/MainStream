import type {
  AuthzDecision,
  DemographicRule,
  DepartmentWard,
  OnCallChainEntry,
  PatientSex,
  Permission,
  RosterPolicyMap,
  ShiftRosterEntry,
  ShiftTemplate,
  StaffMember,
  StaffRole,
} from '../../shared/contracts.ts';

export const ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  RECEPTION: ['patient:register', 'patient:verify_identity', 'patient:read_demographics', 'roster:view'],
  TRIAGE_NURSE: [
    'patient:read_demographics',
    'triage:record',
    'chart:view',
    'roster:view',
    'oncall:view',
    'break_glass:request',
  ],
  WARD_NURSE: [
    'patient:read_demographics',
    'chart:view',
    'chart:edit',
    'chart:print',
    'med:administer',
    'roster:view',
    'oncall:view',
    'break_glass:request',
  ],
  GENERAL_DOCTOR: [
    'patient:read_demographics',
    'triage:record',
    'chart:view',
    'chart:edit',
    'chart:print',
    'lab:order',
    'roster:view',
    'oncall:view',
    'break_glass:request',
  ],
  SPECIALIST: [
    'patient:read_demographics',
    'chart:view',
    'chart:edit',
    'chart:print',
    'lab:order',
    'roster:view',
    'oncall:view',
    'break_glass:request',
  ],
  LAB_TECH: ['patient:read_demographics', 'lab:result_write', 'roster:view'],
  PHARMACIST: ['patient:read_demographics', 'med:dispense', 'roster:view'],
  BILLING: ['patient:read_demographics', 'billing:view', 'billing:manage', 'roster:view'],
  MANAGEMENT: [
    'patient:read_demographics',
    'roster:view',
    'roster:manage',
    'oncall:view',
    'oncall:manage',
    'audit:view',
    'break_glass:supervise',
    'ward:manage',
  ],
};

const WARD_SCOPED_PERMISSIONS = new Set<Permission>([
  'chart:view',
  'chart:edit',
  'chart:print',
  'med:administer',
  'triage:record',
]);

export function evaluateContextAccess(params: {
  staff: StaffMember;
  permission: Permission;
  shifts: ShiftRosterEntry[];
  onCallChains: OnCallChainEntry[];
  activeBreakGlassGrantId?: string | null;
  targetWardId?: string | null;
  now?: Date;
}): AuthzDecision {
  const nowDate = params.now ?? new Date();
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();

  if (!params.staff.active) {
    return {
      allowed: false,
      code: 'DENIED_INACTIVE_ACCOUNT',
      reason: 'Staff account is inactive.',
      emergency_override: false,
      grant_id: null,
      evaluated_at: nowIso,
      active_shift: null,
    };
  }

  const allowedPerms = ROLE_PERMISSIONS[params.staff.role] || [];
  if (!allowedPerms.includes(params.permission)) {
    return {
      allowed: false,
      code: 'DENIED_ROLE',
      reason: `Role ${params.staff.role} does not hold permission '${params.permission}'.`,
      emergency_override: false,
      grant_id: null,
      evaluated_at: nowIso,
      active_shift: null,
    };
  }

  const staffShifts = params.shifts.filter((s) => s.staff_id === params.staff.staff_id);
  const activeShifts = staffShifts.filter(
    (s) =>
      (s.assignment_status === 'ACTIVE' || s.assignment_status === 'SCHEDULED') &&
      Date.parse(s.shift_start) <= nowMs &&
      Date.parse(s.shift_end) >= nowMs
  );

  if (activeShifts.length === 0) {
    const hasExpired = staffShifts.some(
      (s) => s.assignment_status !== 'CANCELLED' && Date.parse(s.shift_end) < nowMs
    );
    return {
      allowed: false,
      code: hasExpired ? 'DENIED_SHIFT_EXPIRED' : 'DENIED_NO_ACTIVE_SHIFT',
      reason: hasExpired
        ? 'Your scheduled shift has ended. Access is blocked even with an active login session.'
        : 'No active shift is scheduled in SHIFT_ROSTERS at current time.',
      emergency_override: false,
      grant_id: null,
      evaluated_at: nowIso,
      active_shift: null,
    };
  }

  if (WARD_SCOPED_PERMISSIONS.has(params.permission) && params.targetWardId) {
    const targetWardId = params.targetWardId;
    const matchingShift = activeShifts.find((s) => s.ward_id === targetWardId);

    if (matchingShift) {
      if (targetWardId !== params.staff.assigned_ward_id) {
        if (params.staff.role === 'WARD_NURSE') {
          if (params.staff.is_float_nurse && matchingShift.is_float_assignment) {
            return {
              allowed: true,
              code: 'ALLOWED_FLOAT_SHIFT',
              reason: `Authorized via active float-pool shift assignment on ${targetWardId}.`,
              emergency_override: false,
              grant_id: null,
              evaluated_at: nowIso,
              active_shift: matchingShift,
            };
          }
        } else {
          return {
            allowed: true,
            code: 'ALLOWED_POLICY',
            reason: `Authorized via active shift assignment on ${targetWardId}.`,
            emergency_override: false,
            grant_id: null,
            evaluated_at: nowIso,
            active_shift: matchingShift,
          };
        }
      } else {
        return {
          allowed: true,
          code: 'ALLOWED_POLICY',
          reason: `Authorized for home ward ${targetWardId} during active shift ${matchingShift.roster_id}.`,
          emergency_override: false,
          grant_id: null,
          evaluated_at: nowIso,
          active_shift: matchingShift,
        };
      }
    }

    if (params.staff.role === 'SPECIALIST') {
      const hasOnCall = params.onCallChains.some(
        (c) =>
          c.active &&
          c.staff_id === params.staff.staff_id &&
          Date.parse(c.effective_start) <= nowMs &&
          Date.parse(c.effective_end) >= nowMs &&
          (!c.ward_id || c.ward_id === targetWardId)
      );
      if (hasOnCall) {
        return {
          allowed: true,
          code: 'ALLOWED_POLICY',
          reason: `Authorized via active specialist on-call coverage for ${targetWardId}.`,
          emergency_override: false,
          grant_id: null,
          evaluated_at: nowIso,
          active_shift: activeShifts[0],
        };
      }
    }

    if (params.activeBreakGlassGrantId) {
      return {
        allowed: true,
        code: 'ALLOWED_BREAK_GLASS',
        reason: `Authorized via active scoped break-glass emergency grant (${params.activeBreakGlassGrantId}).`,
        emergency_override: true,
        grant_id: params.activeBreakGlassGrantId,
        evaluated_at: nowIso,
        active_shift: activeShifts[0],
      };
    }

    return {
      allowed: false,
      code: 'DENIED_WARD_MISMATCH',
      reason: `Cross-ward access denied: active assignment does not cover ward ${targetWardId}${
        params.staff.role === 'WARD_NURSE'
          ? ' (requires float-pool shift assignment or scoped break-glass grant)'
          : ''
      }.`,
      emergency_override: false,
      grant_id: null,
      evaluated_at: nowIso,
      active_shift: activeShifts[0],
    };
  }

  return {
    allowed: true,
    code: 'ALLOWED_POLICY',
    reason: `Authorized for ${params.permission} under active shift ${activeShifts[0].roster_id}.`,
    emergency_override: false,
    grant_id: null,
    evaluated_at: nowIso,
    active_shift: activeShifts[0],
  };
}

export function computeAgeYears(dobIso: string, referenceDate: Date = new Date()): number {
  const dob = new Date(`${dobIso}T00:00:00Z`);
  if (Number.isNaN(dob.getTime())) {
    throw new Error('Invalid date of birth format (expected YYYY-MM-DD).');
  }
  let age = referenceDate.getUTCFullYear() - dob.getUTCFullYear();
  const monthDiff = referenceDate.getUTCMonth() - dob.getUTCMonth();
  if (monthDiff < 0 || (monthDiff === 0 && referenceDate.getUTCDate() < dob.getUTCDate())) {
    age -= 1;
  }
  return age;
}

export function validatePatientForWard(
  ward: DepartmentWard,
  dob: string,
  sex: PatientSex,
  referenceDate: Date = new Date()
): {
  eligible: boolean;
  ward_id: string;
  ward_name: string;
  demographic_rule: DemographicRule;
  computed_age_years: number;
  patient_sex: PatientSex;
  violations: string[];
} {
  const age = computeAgeYears(dob, referenceDate);
  const violations: string[] = [];

  if (age < 0) {
    violations.push('Date of birth cannot be in the future.');
  }
  if (age < ward.min_age || age > ward.max_age) {
    violations.push(
      `Patient age (${age} yrs) falls outside ${ward.name} allowed range (${ward.min_age}-${ward.max_age} yrs).`
    );
  }
  switch (ward.demographic_rule) {
    case 'ANY':
      break;
    case 'MALE_ONLY':
      if (sex !== 'M') violations.push(`${ward.name} enforces MALE_ONLY demographic policy.`);
      break;
    case 'FEMALE_ONLY':
      if (sex !== 'F') violations.push(`${ward.name} enforces FEMALE_ONLY demographic policy.`);
      break;
    case 'MATERNITY':
      if (sex !== 'F') violations.push(`${ward.name} enforces MATERNITY policy (biological female only).`);
      break;
    case 'PEDIATRIC':
      if (age < 0 || age > 17) {
        violations.push(`${ward.name} enforces PEDIATRIC coverage strictly for ages 0-17 (age: ${age}).`);
      }
      break;
  }

  return {
    eligible: violations.length === 0,
    ward_id: ward.ward_id,
    ward_name: ward.name,
    demographic_rule: ward.demographic_rule,
    computed_age_years: age,
    patient_sex: sex,
    violations,
  };
}

export function validateShiftAgainstRoster(params: {
  staff: StaffMember;
  ward: DepartmentWard;
  shiftStartIso: string;
  shiftEndIso: string;
  isFloatAssignment: boolean;
  templateId?: string | null;
  templates: ShiftTemplate[];
  existingShifts: ShiftRosterEntry[];
  policies: RosterPolicyMap;
  excludeRosterId?: string;
}): string | null {
  const startMs = Date.parse(params.shiftStartIso);
  const endMs = Date.parse(params.shiftEndIso);
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) {
    return 'INVALID_DATETIME: Shift start and end must be valid date-time values.';
  }
  if (endMs <= startMs) {
    return 'INVALID_INTERVAL: Shift end time must be strictly after shift start time.';
  }
  const durationHours = (endMs - startMs) / (3600 * 1000);
  if (durationHours > 24) {
    return `SHIFT_TOO_LONG: Duration (${durationHours.toFixed(1)}h) exceeds the 24-hour maximum.`;
  }
  if (params.isFloatAssignment && !params.staff.is_float_nurse) {
    return `FLOAT_ELIGIBILITY_REQUIRED: ${params.staff.full_name} is not designated as a float-pool nurse.`;
  }
  if (
    params.staff.role === 'WARD_NURSE' &&
    params.ward.ward_id !== params.staff.assigned_ward_id &&
    !params.isFloatAssignment
  ) {
    return `CROSS_WARD_NURSE_REQUIRES_FLOAT: Ward nurse ${params.staff.full_name} belongs to ${params.staff.assigned_ward_id}. Enable float-pool assignment for ${params.ward.ward_id}.`;
  }

  const staffShifts = params.existingShifts.filter(
    (s) =>
      s.staff_id === params.staff.staff_id &&
      s.assignment_status !== 'CANCELLED' &&
      s.roster_id !== params.excludeRosterId
  );

  const minRestMs = params.policies.min_rest_hours * 3600 * 1000;
  for (const s of staffShifts) {
    const exStart = Date.parse(s.shift_start);
    const exEnd = Date.parse(s.shift_end);

    if (startMs < exEnd && endMs > exStart) {
      return `SHIFT_OVERLAP: Overlaps with existing shift ${s.roster_id} on ${s.ward_id}.`;
    }
    if (startMs >= exEnd && startMs - exEnd < minRestMs) {
      const gap = ((startMs - exEnd) / (3600 * 1000)).toFixed(1);
      return `REST_CONSTRAINT_VIOLATION: Minimum ${params.policies.min_rest_hours}h rest required after ${s.roster_id} (gap: ${gap}h).`;
    }
    if (exStart >= endMs && exStart - endMs < minRestMs) {
      const gap = ((exStart - endMs) / (3600 * 1000)).toFixed(1);
      return `REST_CONSTRAINT_VIOLATION: Minimum ${params.policies.min_rest_hours}h rest required before ${s.roster_id} (gap: ${gap}h).`;
    }
  }

  const tpl = params.templates.find((t) => t.template_id === params.templateId);
  const isNight =
    tpl?.is_night_shift || new Date(startMs).getUTCHours() >= 20 || new Date(endMs).getUTCHours() <= 7;

  if (isNight) {
    const nightDays = new Set<string>([new Date(startMs).toISOString().slice(0, 10)]);
    for (const s of staffShifts) {
      const sTpl = params.templates.find((t) => t.template_id === s.template_id);
      const sNight =
        sTpl?.is_night_shift ||
        new Date(s.shift_start).getUTCHours() >= 20 ||
        new Date(s.shift_end).getUTCHours() <= 7;
      if (sNight) nightDays.add(s.shift_start.slice(0, 10));
    }
    const sorted = Array.from(nightDays).sort();
    let maxStreak = 1;
    let streak = 1;
    for (let i = 1; i < sorted.length; i += 1) {
      const prev = Date.parse(`${sorted[i - 1]}T00:00:00Z`);
      const curr = Date.parse(`${sorted[i]}T00:00:00Z`);
      if (Math.round((curr - prev) / (86400 * 1000)) === 1) {
        streak += 1;
        if (streak > maxStreak) maxStreak = streak;
      } else {
        streak = 1;
      }
    }
    if (maxStreak > params.policies.max_consecutive_nights) {
      return `CONSECUTIVE_NIGHT_LIMIT: Exceeds limit of ${params.policies.max_consecutive_nights} consecutive night shifts (would reach ${maxStreak}).`;
    }
  }

  return null;
}
