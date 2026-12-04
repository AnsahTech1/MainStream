import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';

function isoOffsetHours(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 3600 * 1000).toISOString();
}

/**
 * On-demand Firestore demo initializer triggered ONLY when the user clicks
 * "Seed Demo Data" on the login screen. Populates initial wards, policies,
 * demo staff accounts (MGT-901, DOC-101, NUR-201, plus float/specialist roles),
 * shifts, on-call chains, synthetic patients, and an initial audit log entry.
 * Zero passwords or secrets are ever written to Firestore.
 */
export async function seedDemoDataToFirestore(): Promise<{ seededCount: number }> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    throw new Error('Sign in with a verified Management / Admin account before seeding demo data into Firestore.');
  }

  const uid = currentUser.uid;
  const adminEmail = (currentUser.email || 'matron.mensah@cliniccare.local').toLowerCase();
  const batch = writeBatch(db);

  // 1. Admin & User binding for the authenticated Management seed runner
  batch.set(doc(db, 'admins', uid), {
    uid,
    email: adminEmail,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'users', uid), {
    uid,
    email: adminEmail,
    displayName: currentUser.displayName || 'Director Clara Mensah (MGT-901)',
    audience: 'STAFF',
    staff_id: 'STF-MGT-901',
    role: 'MANAGEMENT',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Demographic Wards (all 5 demographic rules)
  const wards = [
    { ward_id: 'WARD-GEN-A', name: 'General Medical Ward A', department_type: 'GENERAL_MEDICINE', demographic_rule: 'ANY', min_age: 0, max_age: 120, daily_bed_rate_cents: 45000 },
    { ward_id: 'WARD-MEN-B', name: 'Male Surgical Ward B', department_type: 'SURGERY', demographic_rule: 'MALE_ONLY', min_age: 18, max_age: 120, daily_bed_rate_cents: 62000 },
    { ward_id: 'WARD-WOM-C', name: 'Female Medical Ward C', department_type: 'GENERAL_MEDICINE', demographic_rule: 'FEMALE_ONLY', min_age: 18, max_age: 120, daily_bed_rate_cents: 58000 },
    { ward_id: 'WARD-MAT-1', name: 'Maternity & Obstetrical Suite', department_type: 'MATERNITY', demographic_rule: 'MATERNITY', min_age: 14, max_age: 55, daily_bed_rate_cents: 78000 },
    { ward_id: 'WARD-PED-1', name: 'Pediatric Inpatient Unit', department_type: 'PEDIATRICS', demographic_rule: 'PEDIATRIC', min_age: 0, max_age: 17, daily_bed_rate_cents: 68000 },
    { ward_id: 'DEPT-MGMT', name: 'Hospital Operations & Matron Office', department_type: 'ADMINISTRATION', demographic_rule: 'ANY', min_age: 0, max_age: 120, daily_bed_rate_cents: 0 },
  ];

  for (const w of wards) {
    batch.set(doc(db, 'departments_wards', w.ward_id), {
      ...w,
      active: true,
      createdAt: serverTimestamp(),
    });
  }

  // 3. Roster Policies
  batch.set(doc(db, 'roster_policies', 'min_rest_hours'), {
    policy_key: 'min_rest_hours',
    policy_value: 11,
    description: 'Minimum mandatory rest interval in hours between consecutive shifts.',
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'roster_policies', 'max_consecutive_nights'), {
    policy_key: 'max_consecutive_nights',
    policy_value: 3,
    description: 'Maximum consecutive night shifts allowed before mandatory recovery.',
    updatedAt: serverTimestamp(),
  });

  // 4. Demo Staff Profiles (MGT-901, DOC-101, NUR-201 + float & specialists)
  const staffDocs = [
    {
      staff_id: 'STF-MGT-901',
      employee_code: 'MGT-901',
      email: adminEmail,
      full_name: currentUser.displayName || 'Director Clara Mensah',
      role: 'MANAGEMENT',
      specialty: 'Clinical Operations',
      assigned_ward_id: 'DEPT-MGMT',
      is_float_nurse: false,
      auth_uid: uid,
    },
    {
      staff_id: 'STF-DOC-101',
      employee_code: 'DOC-101',
      email: 'doc101@cliniccare.example',
      full_name: 'Dr. Samuel Okafor',
      role: 'GENERAL_DOCTOR',
      specialty: 'Internal Medicine',
      assigned_ward_id: 'WARD-GEN-A',
      is_float_nurse: false,
    },
    {
      staff_id: 'STF-NUR-201',
      employee_code: 'NUR-201',
      email: 'nur201@cliniccare.example',
      full_name: 'Elena Vance',
      role: 'WARD_NURSE',
      specialty: 'General Ward Nursing',
      assigned_ward_id: 'WARD-GEN-A',
      is_float_nurse: false,
    },
    {
      staff_id: 'STF-NUR-202',
      employee_code: 'NUR-202',
      email: 'nur202@cliniccare.example',
      full_name: 'Priya Nair',
      role: 'WARD_NURSE',
      specialty: 'Float Pool Nursing',
      assigned_ward_id: 'WARD-GEN-A',
      is_float_nurse: true,
    },
    {
      staff_id: 'STF-NUR-203',
      employee_code: 'NUR-203',
      email: 'nur203@cliniccare.example',
      full_name: 'Marcus Thorne',
      role: 'WARD_NURSE',
      specialty: 'General Ward Nursing',
      assigned_ward_id: 'WARD-GEN-A',
      is_float_nurse: false,
    },
    {
      staff_id: 'STF-SPC-301',
      employee_code: 'SPC-301',
      email: 'spc301@cliniccare.example',
      full_name: 'Dr. Amara Chen',
      role: 'SPECIALIST',
      specialty: 'Cardiology',
      assigned_ward_id: 'WARD-GEN-A',
      is_float_nurse: false,
    },
    {
      staff_id: 'STF-SPC-302',
      employee_code: 'SPC-302',
      email: 'spc302@cliniccare.example',
      full_name: 'Dr. David Rossi',
      role: 'SPECIALIST',
      specialty: 'Cardiology',
      assigned_ward_id: 'WARD-MEN-B',
      is_float_nurse: false,
    },
  ];

  for (const s of staffDocs) {
    batch.set(doc(db, 'staff', s.staff_id), {
      ...s,
      active: true,
      supervisor_uid: uid,
      createdAt: serverTimestamp(),
    });
  }

  // 5. Shift Templates
  const templates = [
    { template_id: 'TPL-DAY-8H', name: 'Standard Day Shift (07:00 - 15:00)', shift_type: 'DAY', start_time_hhmm: '07:00', end_time_hhmm: '15:00', duration_minutes: 480, min_rest_hours_after: 11, is_night_shift: false },
    { template_id: 'TPL-NIGHT-10H', name: 'Overnight Ward Shift (21:00 - 07:00)', shift_type: 'NIGHT', start_time_hhmm: '21:00', end_time_hhmm: '07:00', duration_minutes: 600, min_rest_hours_after: 12, is_night_shift: true },
    { template_id: 'TPL-ONCALL-12H', name: 'Specialist On-Call Block (12h)', shift_type: 'ON_CALL', start_time_hhmm: '08:00', end_time_hhmm: '20:00', duration_minutes: 720, min_rest_hours_after: 11, is_night_shift: false },
  ];

  for (const t of templates) {
    batch.set(doc(db, 'shift_templates', t.template_id), {
      ...t,
      created_by_uid: uid,
      createdAt: serverTimestamp(),
    });
  }

  // 6. Shift Rosters (Active, Expired, and Float-Pool assignments)
  const rosters = [
    { roster_id: 'RST-MGT-901', staff_id: 'STF-MGT-901', staff_uid: uid, ward_id: 'DEPT-MGMT', template_id: 'TPL-DAY-8H', shift_start: isoOffsetHours(-2), shift_end: isoOffsetHours(6), is_on_call: false, is_float_assignment: false, priority: 1, assignment_status: 'ACTIVE' },
    { roster_id: 'RST-DOC-101', staff_id: 'STF-DOC-101', ward_id: 'WARD-GEN-A', template_id: 'TPL-DAY-8H', shift_start: isoOffsetHours(-2), shift_end: isoOffsetHours(6), is_on_call: false, is_float_assignment: false, priority: 1, assignment_status: 'ACTIVE' },
    { roster_id: 'RST-NUR-201', staff_id: 'STF-NUR-201', ward_id: 'WARD-GEN-A', template_id: 'TPL-DAY-8H', shift_start: isoOffsetHours(-2), shift_end: isoOffsetHours(6), is_on_call: false, is_float_assignment: false, priority: 1, assignment_status: 'ACTIVE' },
    { roster_id: 'RST-NUR-202-FLOAT', staff_id: 'STF-NUR-202', ward_id: 'WARD-PED-1', template_id: 'TPL-DAY-8H', shift_start: isoOffsetHours(-1), shift_end: isoOffsetHours(7), is_on_call: false, is_float_assignment: true, priority: 1, assignment_status: 'ACTIVE' },
    { roster_id: 'RST-NUR-203-EXPIRED', staff_id: 'STF-NUR-203', ward_id: 'WARD-GEN-A', template_id: 'TPL-NIGHT-10H', shift_start: isoOffsetHours(-12), shift_end: isoOffsetHours(-2), is_on_call: false, is_float_assignment: false, priority: 1, assignment_status: 'COMPLETED' },
    { roster_id: 'RST-SPC-301', staff_id: 'STF-SPC-301', ward_id: 'WARD-GEN-A', template_id: 'TPL-ONCALL-12H', shift_start: isoOffsetHours(-2), shift_end: isoOffsetHours(10), is_on_call: true, is_float_assignment: false, priority: 1, assignment_status: 'ACTIVE' },
    { roster_id: 'RST-SPC-302', staff_id: 'STF-SPC-302', ward_id: 'WARD-MEN-B', template_id: 'TPL-ONCALL-12H', shift_start: isoOffsetHours(-2), shift_end: isoOffsetHours(10), is_on_call: true, is_float_assignment: false, priority: 2, assignment_status: 'ACTIVE' },
  ];

  for (const r of rosters) {
    batch.set(doc(db, 'shift_rosters', r.roster_id), {
      ...r,
      supervisor_uid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 7. On-Call Chains
  batch.set(doc(db, 'on_call_chains', 'ONC-CARD-1'), {
    chain_id: 'ONC-CARD-1',
    specialty: 'Cardiology',
    staff_id: 'STF-SPC-301',
    priority: 1,
    effective_start: isoOffsetHours(-2),
    effective_end: isoOffsetHours(10),
    roster_id: 'RST-SPC-301',
    active: true,
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
  });
  batch.set(doc(db, 'on_call_chains', 'ONC-CARD-2'), {
    chain_id: 'ONC-CARD-2',
    specialty: 'Cardiology',
    staff_id: 'STF-SPC-302',
    priority: 2,
    effective_start: isoOffsetHours(-2),
    effective_end: isoOffsetHours(10),
    roster_id: 'RST-SPC-302',
    active: true,
    supervisor_uid: uid,
    createdAt: serverTimestamp(),
  });

  // 8. Synthetic Patients & Portal link for Admin testing
  const patients = [
    {
      mrn: 'MRN-2026-001042',
      full_name: 'Arthur Pendelton',
      dob: '1974-05-14',
      sex: 'M',
      blood_group: 'O+',
      phone: '+1-555-0142',
      allergies: 'Penicillin (rash)',
      verified: true,
      verified_by_staff_id: 'STF-MGT-901',
      verified_at: new Date().toISOString(),
      assigned_ward_id: 'WARD-GEN-A',
      chart_summary: 'Admitted for community-acquired pneumonia observation; vitals stable.',
      portal_uid: uid,
      care_team_uids: [uid],
    },
    {
      mrn: 'MRN-2026-001089',
      full_name: 'Maya Lin-Foster',
      dob: '2018-09-22',
      sex: 'F',
      blood_group: 'A+',
      phone: '+1-555-0189',
      allergies: 'Peanuts',
      verified: true,
      verified_by_staff_id: 'STF-MGT-901',
      verified_at: new Date().toISOString(),
      assigned_ward_id: 'WARD-PED-1',
      chart_summary: 'Pediatric respiratory monitoring; afebrile, oral hydration tolerated.',
      care_team_uids: [uid],
    },
    {
      mrn: 'MRN-2026-001104',
      full_name: 'Camille Laurent',
      dob: '1997-02-08',
      sex: 'F',
      blood_group: 'B+',
      phone: '+1-555-0104',
      allergies: 'None reported',
      verified: true,
      verified_by_staff_id: 'STF-MGT-901',
      verified_at: new Date().toISOString(),
      assigned_ward_id: 'WARD-MAT-1',
      chart_summary: 'Postpartum recovery day 1; maternal vitals within expected range.',
      care_team_uids: [uid],
    },
  ];

  for (const p of patients) {
    batch.set(doc(db, 'patients', p.mrn), {
      ...p,
      supervisor_uid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Link sample patient portal profile to current user for portal verification
  batch.set(doc(db, 'patient_portal_profiles', uid), {
    uid,
    mrn: 'MRN-2026-001042',
    full_name: 'Arthur Pendelton',
    dob: '1974-05-14',
    sex: 'M',
    blood_group: 'O+',
    phone: '+1-555-0142',
    allergies: 'Penicillin (rash)',
    verified: true,
    updatedAt: serverTimestamp(),
  });

  // 9. Initial Audit Entry
  const audId = `aud_seed_${Date.now()}`;
  batch.set(doc(db, 'audit_logs', audId), {
    audit_id: audId,
    actor_type: 'STAFF',
    actor_uid: uid,
    staff_id: 'STF-MGT-901',
    action: 'FIRESTORE_DEMO_DATA_SEEDED',
    emergency_override: false,
    outcome: 'INFO',
    timestamp: serverTimestamp(),
    request_correlation_id: `corr_seed_${Date.now()}`,
    supervisor_uid: uid,
    metadata: {
      wards_count: wards.length,
      staff_count: staffDocs.length,
      patients_count: patients.length,
    },
  });

  try {
    await batch.commit();
    return { seededCount: wards.length + staffDocs.length + rosters.length + patients.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'firestore_demo_seed_batch');
  }
}
