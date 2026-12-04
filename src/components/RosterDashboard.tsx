import { useState } from 'react';
import { CalendarClock, Edit3, Plus, ShieldAlert, UserPlus, XCircle } from 'lucide-react';
import type {
  ShiftRosterEntry,
  ShiftType,
  StaffRole,
} from '../../shared/contracts.ts';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import {
  cancelShiftRoster,
  createOrUpdateShift,
  createShiftTemplate,
  createStaffProfile,
  updateRosterPolicies,
} from '../services/firestoreService.ts';
import { StatusLabel } from './StatusLabel.tsx';

function toLocalDateTimeInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const ALL_ROLES: StaffRole[] = [
  'RECEPTION',
  'TRIAGE_NURSE',
  'WARD_NURSE',
  'GENERAL_DOCTOR',
  'SPECIALIST',
  'LAB_TECH',
  'PHARMACIST',
  'BILLING',
  'MANAGEMENT',
];

export function RosterDashboard() {
  const {
    activeStaff,
    permissions,
    wards,
    staffList,
    templates,
    shifts,
    policies,
    dataLoading,
  } = useFirebaseAuth();

  const canManage = permissions.includes('roster:manage');
  const [subTab, setSubTab] = useState<'shifts' | 'staff' | 'templates' | 'policies'>('shifts');
  const [wardFilter, setWardFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Shift Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftRosterEntry | null>(null);
  const [formStaffId, setFormStaffId] = useState('');
  const [formWardId, setFormWardId] = useState('');
  const [formTemplateId, setFormTemplateId] = useState('');
  const [formStart, setFormStart] = useState('');
  const [formEnd, setFormEnd] = useState('');
  const [formFloat, setFormFloat] = useState(false);
  const [formOnCall, setFormOnCall] = useState(false);
  const [formSaving, setFormSaving] = useState(false);
  const [formConflict, setFormConflict] = useState<string | null>(null);

  const [confirmCancelShift, setConfirmCancelShift] = useState<ShiftRosterEntry | null>(null);

  // Add Staff form
  const [stfCode, setStfCode] = useState('');
  const [stfEmail, setStfEmail] = useState('');
  const [stfName, setStfName] = useState('');
  const [stfRole, setStfRole] = useState<StaffRole>('WARD_NURSE');
  const [stfSpecialty, setStfSpecialty] = useState('');
  const [stfWard, setStfWard] = useState('');
  const [stfFloat, setStfFloat] = useState(false);
  const [stfFeedback, setStfFeedback] = useState<string | null>(null);

  // Template create state
  const [tplName, setTplName] = useState('');
  const [tplType, setTplType] = useState<ShiftType>('DAY');
  const [tplStart, setTplStart] = useState('07:00');
  const [tplEnd, setTplEnd] = useState('15:00');
  const [tplDuration, setTplDuration] = useState(480);
  const [tplRest, setTplRest] = useState(11);
  const [tplNight, setTplNight] = useState(false);
  const [tplFeedback, setTplFeedback] = useState<string | null>(null);

  // Policy edit state
  const [policyMinRest, setPolicyMinRest] = useState(policies.min_rest_hours);
  const [policyMaxNights, setPolicyMaxNights] = useState(policies.max_consecutive_nights);
  const [policyFeedback, setPolicyFeedback] = useState<string | null>(null);

  const filteredShifts = shifts.filter((s) => {
    if (wardFilter && s.ward_id !== wardFilter) return false;
    if (statusFilter && s.assignment_status !== statusFilter) return false;
    return true;
  });

  function openCreateShift() {
    const defaultStaff = staffList[0];
    const now = new Date();
    const start = new Date(now.getTime() + 14 * 3600 * 1000);
    const end = new Date(start.getTime() + 8 * 3600 * 1000);
    setEditingShift(null);
    setFormStaffId(defaultStaff?.staff_id || '');
    setFormWardId(defaultStaff?.assigned_ward_id || wards[0]?.ward_id || '');
    setFormTemplateId(templates[0]?.template_id || '');
    setFormStart(toLocalDateTimeInput(start.toISOString()));
    setFormEnd(toLocalDateTimeInput(end.toISOString()));
    setFormFloat(false);
    setFormOnCall(false);
    setFormConflict(null);
    setFormOpen(true);
  }

  function openEditShift(shift: ShiftRosterEntry) {
    setEditingShift(shift);
    setFormStaffId(shift.staff_id);
    setFormWardId(shift.ward_id);
    setFormTemplateId(shift.template_id || '');
    setFormStart(toLocalDateTimeInput(shift.shift_start));
    setFormEnd(toLocalDateTimeInput(shift.shift_end));
    setFormFloat(shift.is_float_assignment);
    setFormOnCall(shift.is_on_call);
    setFormConflict(null);
    setFormOpen(true);
  }

  async function handleSaveShift(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    const targetStaff = staffList.find((s) => s.staff_id === formStaffId);
    const targetWard = wards.find((w) => w.ward_id === formWardId);
    if (!targetStaff || !targetWard) {
      setFormConflict('Select both a valid staff member and an active ward.');
      return;
    }

    setFormConflict(null);
    setFormSaving(true);
    try {
      await createOrUpdateShift({
        existingRosterId: editingShift?.roster_id,
        staff: targetStaff,
        ward: targetWard,
        templateId: formTemplateId || null,
        shiftStartIso: new Date(formStart).toISOString(),
        shiftEndIso: new Date(formEnd).toISOString(),
        isFloatAssignment: formFloat,
        isOnCall: formOnCall,
        templates,
        existingShifts: shifts,
        policies,
        actorStaffId: activeStaff.staff_id,
      });
      setFormOpen(false);
    } catch (err) {
      setFormConflict(err instanceof Error ? err.message : 'Failed to validate and save shift.');
    } finally {
      setFormSaving(false);
    }
  }

  async function handleConfirmCancelShift() {
    if (!confirmCancelShift || !activeStaff) return;
    try {
      await cancelShiftRoster(confirmCancelShift.roster_id, confirmCancelShift.ward_id, activeStaff.staff_id);
      setConfirmCancelShift(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel shift.');
      setConfirmCancelShift(null);
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    setStfFeedback(null);
    const wardId = stfWard || wards[0]?.ward_id;
    if (!wardId) {
      setStfFeedback('Create at least one ward in Patients & Wards before adding staff.');
      return;
    }
    try {
      const id = await createStaffProfile(
        {
          employee_code: stfCode,
          email: stfEmail,
          full_name: stfName,
          role: stfRole,
          specialty: stfSpecialty,
          assigned_ward_id: wardId,
          is_float_nurse: stfFloat,
        },
        activeStaff.staff_id
      );
      setStfCode('');
      setStfEmail('');
      setStfName('');
      setStfSpecialty('');
      setStfFeedback(`Staff profile ${id} saved to Firestore.`);
    } catch (err) {
      setStfFeedback(err instanceof Error ? err.message : 'Failed to create staff profile.');
    }
  }

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    setTplFeedback(null);
    try {
      await createShiftTemplate(
        {
          name: tplName,
          shift_type: tplType,
          start_time_hhmm: tplStart,
          end_time_hhmm: tplEnd,
          duration_minutes: tplDuration,
          min_rest_hours_after: tplRest,
          is_night_shift: tplNight,
        },
        activeStaff.staff_id
      );
      setTplName('');
      setTplFeedback('Shift template saved to Firestore.');
    } catch (err) {
      setTplFeedback(err instanceof Error ? err.message : 'Failed to save shift template.');
    }
  }

  async function handleSavePolicies(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    setPolicyFeedback(null);
    try {
      await updateRosterPolicies(
        { min_rest_hours: policyMinRest, max_consecutive_nights: policyMaxNights },
        activeStaff.staff_id
      );
      setPolicyFeedback('Workforce rest and night-limit policies updated in Firestore.');
    } catch (err) {
      setPolicyFeedback(err instanceof Error ? err.message : 'Failed to update policies.');
    }
  }

  const activeCount = shifts.filter((s) => s.assignment_status === 'ACTIVE').length;
  const floatCount = shifts.filter((s) => s.is_float_assignment && s.assignment_status !== 'CANCELLED').length;
  const onCallCount = shifts.filter((s) => s.is_on_call && s.assignment_status !== 'CANCELLED').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            Workforce Roster &amp; Shift Operations
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
            Real-time Cloud Firestore roster schedule, float-pool coverage, staff directory, and fatigue constraint enforcement.
          </p>
        </div>

        {canManage && (
          <button
            type="button"
            disabled={staffList.length === 0 || wards.length === 0}
            onClick={openCreateShift}
            className="inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
            <span>Assign Shift</span>
          </button>
        )}
      </div>

      {/* Summary Strip */}
      <div
        className="grid grid-cols-2 lg:grid-cols-4 border rounded-md divide-y lg:divide-y-0 lg:divide-x"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="p-4" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
            Active Shifts Now
          </div>
          <div className="text-2xl font-semibold mt-1 tabular-nums" style={{ color: 'var(--cc-text-main)' }}>
            {activeCount}
          </div>
        </div>
        <div className="p-4" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
            Float-Pool Assignments
          </div>
          <div className="text-2xl font-semibold mt-1 tabular-nums" style={{ color: 'var(--cc-blue)' }}>
            {floatCount}
          </div>
        </div>
        <div className="p-4" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
            On-Call Rostered
          </div>
          <div className="text-2xl font-semibold mt-1 tabular-nums" style={{ color: 'var(--cc-text-main)' }}>
            {onCallCount}
          </div>
        </div>
        <div className="p-4" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <div className="text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
            Min Rest / Max Nights
          </div>
          <div className="text-2xl font-semibold mt-1 tabular-nums" style={{ color: 'var(--cc-text-main)' }}>
            {policies.min_rest_hours}h / {policies.max_consecutive_nights}n
          </div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b pb-3" style={{ borderColor: 'var(--cc-border-slate)' }}>
        {(
          [
            { id: 'shifts', label: 'Shift Roster' },
            { id: 'staff', label: 'Staff Directory' },
            { id: 'templates', label: 'Shift Templates' },
            { id: 'policies', label: 'Rest & Night Policies' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className="rounded px-3.5 py-1.5 text-xs font-medium border cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: subTab === tab.id ? 'var(--cc-navy)' : 'var(--cc-white)',
              borderColor: subTab === tab.id ? 'var(--cc-navy)' : 'var(--cc-border-slate)',
              color: subTab === tab.id ? 'var(--cc-white)' : 'var(--cc-text-main)',
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="rounded border p-3 flex items-center gap-3" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}>
          <StatusLabel tone="error" label="Error" />
          <span className="text-sm" style={{ color: 'var(--cc-error)' }}>
            {error}
          </span>
        </div>
      )}

      {subTab === 'shifts' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <select
              aria-label="Filter by Ward"
              value={wardFilter}
              onChange={(e) => setWardFilter(e.target.value)}
              className="rounded border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
            >
              <option value="">All Wards &amp; Departments</option>
              {wards.map((w) => (
                <option key={w.ward_id} value={w.ward_id}>
                  {w.ward_id} — {w.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by Status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border px-3 py-1.5 text-xs"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
            >
              <option value="">All Assignment Statuses</option>
              <option value="ACTIVE">ACTIVE</option>
              <option value="SCHEDULED">SCHEDULED</option>
              <option value="COMPLETED">COMPLETED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>

          <div className="rounded-md border overflow-hidden" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                    <th className="py-2.5 px-4 font-medium">Staff Member</th>
                    <th className="py-2.5 px-4 font-medium">Ward</th>
                    <th className="py-2.5 px-4 font-medium">Shift Window</th>
                    <th className="py-2.5 px-4 font-medium">Designation</th>
                    <th className="py-2.5 px-4 font-medium">Status</th>
                    {canManage && <th className="py-2.5 px-4 font-medium text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {dataLoading ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                        Subscribing to Firestore shift_rosters...
                      </td>
                    </tr>
                  ) : filteredShifts.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                        No shift assignments found in Firestore. Create wards and staff or assign your first shift.
                      </td>
                    </tr>
                  ) : (
                    filteredShifts.map((shift) => {
                      const staffInfo = staffList.find((s) => s.staff_id === shift.staff_id);
                      const wardInfo = wards.find((w) => w.ward_id === shift.ward_id);
                      const statusTone =
                        shift.assignment_status === 'ACTIVE'
                          ? 'success'
                          : shift.assignment_status === 'SCHEDULED'
                          ? 'info'
                          : shift.assignment_status === 'CANCELLED'
                          ? 'error'
                          : 'neutral';

                      return (
                        <tr key={shift.roster_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                          <td className="py-3 px-4">
                            <div className="font-medium" style={{ color: 'var(--cc-text-main)' }}>
                              {staffInfo?.full_name || shift.staff_id}
                            </div>
                            <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                              {staffInfo ? `${staffInfo.employee_code} · ${staffInfo.role}` : shift.staff_id}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-mono-data font-medium">{shift.ward_id}</div>
                            <div style={{ color: 'var(--cc-text-muted)' }}>{wardInfo?.name || ''}</div>
                          </td>
                          <td className="py-3 px-4 font-mono-data">
                            <div>{new Date(shift.shift_start).toLocaleString()}</div>
                            <div style={{ color: 'var(--cc-text-muted)' }}>
                              to {new Date(shift.shift_end).toLocaleString()}
                            </div>
                          </td>
                          <td className="py-3 px-4">
                            {shift.is_float_assignment
                              ? 'Float-Pool Shift'
                              : shift.is_on_call
                              ? 'On-Call Specialist'
                              : 'Standard Ward Shift'}
                          </td>
                          <td className="py-3 px-4">
                            <StatusLabel tone={statusTone} label={shift.assignment_status} />
                          </td>
                          {canManage && (
                            <td className="py-3 px-4 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditShift(shift)}
                                  className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium cursor-pointer"
                                  style={{ borderColor: 'var(--cc-border-slate)' }}
                                >
                                  <Edit3 className="w-3 h-3" aria-hidden="true" />
                                  <span>Edit</span>
                                </button>
                                {shift.assignment_status !== 'CANCELLED' && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmCancelShift(shift)}
                                    className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium cursor-pointer"
                                    style={{ borderColor: 'var(--cc-error)', color: 'var(--cc-error)' }}
                                  >
                                    <XCircle className="w-3 h-3" aria-hidden="true" />
                                    <span>Cancel</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {subTab === 'staff' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-md border overflow-hidden" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                  <th className="py-2.5 px-4 font-medium">Code</th>
                  <th className="py-2.5 px-4 font-medium">Name &amp; Email</th>
                  <th className="py-2.5 px-4 font-medium">Role</th>
                  <th className="py-2.5 px-4 font-medium">Home Ward</th>
                </tr>
              </thead>
              <tbody>
                {staffList.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                      No staff profiles in Firestore yet.
                    </td>
                  </tr>
                ) : (
                  staffList.map((s) => (
                    <tr key={s.staff_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <td className="py-2.5 px-4 font-mono-data font-medium">{s.employee_code}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{s.full_name}</div>
                        <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                          {s.email}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-data">
                        {s.role}
                        {s.is_float_nurse ? ' · Float' : ''}
                      </td>
                      <td className="py-2.5 px-4 font-mono-data">{s.assigned_ward_id}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {canManage && (
            <form
              onSubmit={handleCreateStaff}
              className="lg:col-span-5 rounded-md border p-5 space-y-3"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
                <h2 className="text-sm font-semibold">Add Staff Profile to Firestore</h2>
              </div>
              {stfFeedback && <p className="text-xs font-medium" style={{ color: 'var(--cc-blue)' }}>{stfFeedback}</p>}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="stf-code" className="block text-xs font-medium mb-1">Employee Code</label>
                  <input
                    id="stf-code"
                    required
                    value={stfCode}
                    onChange={(e) => setStfCode(e.target.value)}
                    placeholder="e.g. DOC-102"
                    className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  />
                </div>
                <div>
                  <label htmlFor="stf-role" className="block text-xs font-medium mb-1">Role</label>
                  <select
                    id="stf-role"
                    value={stfRole}
                    onChange={(e) => setStfRole(e.target.value as StaffRole)}
                    className="w-full rounded border px-2.5 py-1.5 text-xs"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  >
                    {ALL_ROLES.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="stf-name" className="block text-xs font-medium mb-1">Full Name</label>
                <input
                  id="stf-name"
                  required
                  value={stfName}
                  onChange={(e) => setStfName(e.target.value)}
                  className="w-full rounded border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div>
                <label htmlFor="stf-email" className="block text-xs font-medium mb-1">Work Email (Firebase Auth Login)</label>
                <input
                  id="stf-email"
                  type="email"
                  required
                  value={stfEmail}
                  onChange={(e) => setStfEmail(e.target.value)}
                  className="w-full rounded border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="stf-ward" className="block text-xs font-medium mb-1">Home Ward</label>
                  <select
                    id="stf-ward"
                    value={stfWard || wards[0]?.ward_id || ''}
                    onChange={(e) => setStfWard(e.target.value)}
                    className="w-full rounded border px-2.5 py-1.5 text-xs"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  >
                    {wards.map((w) => (
                      <option key={w.ward_id} value={w.ward_id}>{w.ward_id}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="stf-spec" className="block text-xs font-medium mb-1">Specialty (Optional)</label>
                  <input
                    id="stf-spec"
                    value={stfSpecialty}
                    onChange={(e) => setStfSpecialty(e.target.value)}
                    className="w-full rounded border px-2.5 py-1.5 text-xs"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={stfFloat} onChange={(e) => setStfFloat(e.target.checked)} />
                <span>Float-Pool Nurse Eligible</span>
              </label>
              <button
                type="submit"
                className="rounded px-4 py-2 text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
              >
                Save Staff Profile
              </button>
            </form>
          )}
        </div>
      )}

      {subTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 rounded-md border overflow-hidden" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                  <th className="py-2.5 px-4 font-medium">Template Name</th>
                  <th className="py-2.5 px-4 font-medium">Type</th>
                  <th className="py-2.5 px-4 font-medium">Window</th>
                  <th className="py-2.5 px-4 font-medium">Rest After</th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.template_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                    <td className="py-2.5 px-4 font-medium">{t.name}</td>
                    <td className="py-2.5 px-4 font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                      {t.shift_type} {t.is_night_shift ? '· Night' : ''}
                    </td>
                    <td className="py-2.5 px-4 font-mono-data">
                      {t.start_time_hhmm} – {t.end_time_hhmm} ({t.duration_minutes}m)
                    </td>
                    <td className="py-2.5 px-4 font-mono-data">{t.min_rest_hours_after}h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {canManage && (
            <form
              onSubmit={handleCreateTemplate}
              className="lg:col-span-5 rounded-md border p-5 space-y-4"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            >
              <h2 className="text-sm font-semibold">Create Shift Template</h2>
              {tplFeedback && <p className="text-xs font-medium" style={{ color: 'var(--cc-blue)' }}>{tplFeedback}</p>}
              <div>
                <label htmlFor="tpl-name" className="block text-xs font-medium mb-1">Template Name</label>
                <input
                  id="tpl-name"
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="w-full rounded border px-3 py-1.5 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="tpl-type" className="block text-xs font-medium mb-1">Shift Type</label>
                  <select
                    id="tpl-type"
                    value={tplType}
                    onChange={(e) => {
                      const v = e.target.value as ShiftType;
                      setTplType(v);
                      setTplNight(v === 'NIGHT');
                    }}
                    className="w-full rounded border px-3 py-1.5 text-xs"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  >
                    <option value="DAY">DAY</option>
                    <option value="EVENING">EVENING</option>
                    <option value="NIGHT">NIGHT</option>
                    <option value="ON_CALL">ON_CALL</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="tpl-duration" className="block text-xs font-medium mb-1">Duration (Mins)</label>
                  <input
                    id="tpl-duration"
                    type="number"
                    min={60}
                    max={1440}
                    value={tplDuration}
                    onChange={(e) => setTplDuration(Number(e.target.value))}
                    className="w-full rounded border px-3 py-1.5 text-xs font-mono-data"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <input aria-label="Start HH:MM" value={tplStart} onChange={(e) => setTplStart(e.target.value)} className="rounded border px-2.5 py-1.5 text-xs font-mono-data" style={{ borderColor: 'var(--cc-border-slate)' }} />
                <input aria-label="End HH:MM" value={tplEnd} onChange={(e) => setTplEnd(e.target.value)} className="rounded border px-2.5 py-1.5 text-xs font-mono-data" style={{ borderColor: 'var(--cc-border-slate)' }} />
                <input aria-label="Min Rest Hours" type="number" min={4} max={48} value={tplRest} onChange={(e) => setTplRest(Number(e.target.value))} className="rounded border px-2.5 py-1.5 text-xs font-mono-data" style={{ borderColor: 'var(--cc-border-slate)' }} />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={tplNight} onChange={(e) => setTplNight(e.target.checked)} />
                <span>Count toward consecutive night-shift limit</span>
              </label>
              <button type="submit" className="rounded px-4 py-2 text-xs font-medium cursor-pointer" style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}>
                Save Shift Template
              </button>
            </form>
          )}
        </div>
      )}

      {subTab === 'policies' && (
        <form
          onSubmit={handleSavePolicies}
          className="max-w-xl rounded-md border p-5 space-y-4"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
            <h2 className="text-sm font-semibold">Fatigue &amp; Rest Constraints</h2>
          </div>
          {policyFeedback && <p className="text-xs font-medium" style={{ color: 'var(--cc-success)' }}>{policyFeedback}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="policy-rest" className="block text-xs font-medium mb-1">Minimum Rest (Hours)</label>
              <input
                id="policy-rest"
                type="number"
                min={4}
                max={48}
                disabled={!canManage}
                value={policyMinRest}
                onChange={(e) => setPolicyMinRest(Number(e.target.value))}
                className="w-full rounded border px-3 py-1.5 text-sm font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
            <div>
              <label htmlFor="policy-nights" className="block text-xs font-medium mb-1">Max Consecutive Nights</label>
              <input
                id="policy-nights"
                type="number"
                min={1}
                max={7}
                disabled={!canManage}
                value={policyMaxNights}
                onChange={(e) => setPolicyMaxNights(Number(e.target.value))}
                className="w-full rounded border px-3 py-1.5 text-sm font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
          </div>
          {canManage && (
            <button type="submit" className="rounded px-4 py-2 text-xs font-medium cursor-pointer" style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}>
              Update Workforce Policies
            </button>
          )}
        </form>
      )}

      {/* Create / Edit Shift Modal */}
      {formOpen && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(17, 24, 39, 0.55)' }}>
          <div className="w-full max-w-lg rounded-md border p-6 space-y-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
            <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--cc-border-slate)' }}>
              <h2 className="text-base font-semibold">
                {editingShift ? `Edit Shift ${editingShift.roster_id}` : 'Assign New Workforce Shift'}
              </h2>
              <button type="button" onClick={() => setFormOpen(false)} className="text-xs font-medium cursor-pointer" style={{ color: 'var(--cc-text-muted)' }}>
                Close
              </button>
            </div>

            {formConflict && (
              <div role="alert" className="rounded border p-3 space-y-1" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: 'var(--cc-error)' }}>
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" style={{ color: 'var(--cc-error)' }} aria-hidden="true" />
                  <span className="text-xs font-semibold" style={{ color: 'var(--cc-error)' }}>Roster Validation Conflict</span>
                </div>
                <p className="text-xs">{formConflict}</p>
              </div>
            )}

            <form onSubmit={handleSaveShift} className="space-y-4">
              <div>
                <label htmlFor="shift-staff" className="block text-xs font-medium mb-1">Staff Member</label>
                <select id="shift-staff" value={formStaffId} onChange={(e) => setFormStaffId(e.target.value)} className="w-full rounded border px-3 py-2 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                  {staffList.map((s) => (
                    <option key={s.staff_id} value={s.staff_id}>
                      {s.employee_code} — {s.full_name} ({s.role}, Home: {s.assigned_ward_id}{s.is_float_nurse ? ', Float Eligible' : ''})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="shift-ward" className="block text-xs font-medium mb-1">Assigned Ward</label>
                  <select id="shift-ward" value={formWardId} onChange={(e) => setFormWardId(e.target.value)} className="w-full rounded border px-3 py-2 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                    {wards.map((w) => (
                      <option key={w.ward_id} value={w.ward_id}>{w.ward_id} — {w.name}</option>
                    ))}
                  </select>
                </div>
                {!editingShift && (
                  <div>
                    <label htmlFor="shift-tpl" className="block text-xs font-medium mb-1">Template (Optional)</label>
                    <select id="shift-tpl" value={formTemplateId} onChange={(e) => setFormTemplateId(e.target.value)} className="w-full rounded border px-3 py-2 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <option value="">Custom Window</option>
                      {templates.map((t) => (
                        <option key={t.template_id} value={t.template_id}>{t.name}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="shift-start" className="block text-xs font-medium mb-1">Shift Start</label>
                  <input id="shift-start" type="datetime-local" required value={formStart} onChange={(e) => setFormStart(e.target.value)} className="w-full rounded border px-3 py-1.5 text-xs font-mono-data" style={{ borderColor: 'var(--cc-border-slate)' }} />
                </div>
                <div>
                  <label htmlFor="shift-end" className="block text-xs font-medium mb-1">Shift End</label>
                  <input id="shift-end" type="datetime-local" required value={formEnd} onChange={(e) => setFormEnd(e.target.value)} className="w-full rounded border px-3 py-1.5 text-xs font-mono-data" style={{ borderColor: 'var(--cc-border-slate)' }} />
                </div>
              </div>

              <div className="flex flex-wrap gap-5">
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={formFloat} onChange={(e) => setFormFloat(e.target.checked)} />
                  <span>Explicit Float-Pool Assignment</span>
                </label>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={formOnCall} onChange={(e) => setFormOnCall(e.target.checked)} />
                  <span>On-Call Shift Flag</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                <button type="button" onClick={() => setFormOpen(false)} className="rounded border px-4 py-2 text-xs font-medium cursor-pointer" style={{ borderColor: 'var(--cc-border-slate)' }}>
                  Cancel
                </button>
                <button type="submit" disabled={formSaving} className="rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60" style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}>
                  {formSaving ? 'Saving...' : 'Validate & Save Shift'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirm Cancel Shift Dialog */}
      {confirmCancelShift && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(17, 24, 39, 0.55)' }}>
          <div className="w-full max-w-md rounded-md border p-6 space-y-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
            <h2 className="text-base font-semibold">Confirm Shift Cancellation</h2>
            <p className="text-sm" style={{ color: 'var(--cc-text-muted)' }}>
              Cancelling shift <span className="font-mono-data">{confirmCancelShift.roster_id}</span> on {confirmCancelShift.ward_id} immediately terminates active shift authorization and records an immutable audit log.
            </p>
            <div className="flex items-center justify-end gap-3">
              <button type="button" onClick={() => setConfirmCancelShift(null)} className="rounded border px-4 py-2 text-xs font-medium cursor-pointer" style={{ borderColor: 'var(--cc-border-slate)' }}>
                Keep Shift
              </button>
              <button type="button" onClick={handleConfirmCancelShift} className="rounded px-4 py-2 text-xs font-medium cursor-pointer" style={{ backgroundColor: 'var(--cc-error)', color: 'var(--cc-white)' }}>
                Confirm Cancellation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
