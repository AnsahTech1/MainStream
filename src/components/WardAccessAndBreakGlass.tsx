import { useState } from 'react';
import { AlertTriangle, Eye, FileEdit, Printer, ShieldAlert, Siren } from 'lucide-react';
import type { AuthzDecision, PatientRecord } from '../../shared/contracts.ts';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import {
  createBreakGlassGrant,
  revokeBreakGlassGrant,
  updatePatientChartSummary,
  writeAuditLog,
} from '../services/firestoreService.ts';
import { evaluateContextAccess } from '../services/rbacEngine.ts';
import { StatusLabel } from './StatusLabel.tsx';

export function WardAccessAndBreakGlass() {
  const {
    activeStaff,
    permissions,
    staffList,
    patients,
    shifts,
    activeShifts,
    onCallChains,
    breakGlassGrants,
  } = useFirebaseAuth();

  const [selectedMrn, setSelectedMrn] = useState('');
  const [simulatedStaffId, setSimulatedStaffId] = useState('');
  const [chartDraft, setChartDraft] = useState('');
  const [actionType, setActionType] = useState<'CLINICAL_NOTE' | 'MED_ADMINISTRATION'>('CLINICAL_NOTE');
  const [chartResult, setChartResult] = useState<{
    status: 'ALLOWED' | 'DENIED';
    code: string;
    message: string;
    decision?: AuthzDecision;
    patient?: PatientRecord & { chart_summary: string };
  } | null>(null);

  const [bgReason, setBgReason] = useState('');
  const [bgDuration, setBgDuration] = useState(60);
  const [simulateAlertFail, setSimulateAlertFail] = useState(false);
  const [bgSubmitting, setBgSubmitting] = useState(false);
  const [bgBanner, setBgBanner] = useState<{
    tone: 'success' | 'warning' | 'error';
    title: string;
    detail: string;
  } | null>(null);

  const effectiveMrn = selectedMrn || patients[0]?.mrn || '';
  const selectedPatient = patients.find((p) => p.mrn === effectiveMrn) || null;
  const evaluatedStaff =
    (permissions.includes('roster:manage') && simulatedStaffId
      ? staffList.find((s) => s.staff_id === simulatedStaffId)
      : activeStaff) || activeStaff;

  const canBreakGlass = evaluatedStaff
    ? ['TRIAGE_NURSE', 'WARD_NURSE', 'GENERAL_DOCTOR', 'SPECIALIST', 'MANAGEMENT'].includes(evaluatedStaff.role)
    : false;
  const canSupervise = permissions.includes('break_glass:supervise');

  function findActiveGrantFor(staffId: string, mrn: string, wardId: string | null): string | null {
    if (!wardId) return null;
    const nowIso = new Date().toISOString();
    const match = breakGlassGrants.find(
      (g) =>
        g.staff_id === staffId &&
        g.target_mrn === mrn &&
        g.target_ward_id === wardId &&
        !g.revoked_at &&
        g.expires_at > nowIso
    );
    return match?.grant_id || null;
  }

  async function runProtectedAction(
    perm: 'chart:view' | 'chart:edit' | 'med:administer' | 'chart:print',
    auditActionName: string
  ) {
    if (!evaluatedStaff || !selectedPatient) return;
    const activeGrantId = findActiveGrantFor(
      evaluatedStaff.staff_id,
      selectedPatient.mrn,
      selectedPatient.assigned_ward_id
    );

    const decision = evaluateContextAccess({
      staff: evaluatedStaff,
      permission: perm,
      shifts,
      onCallChains,
      activeBreakGlassGrantId: activeGrantId,
      targetWardId: selectedPatient.assigned_ward_id,
    });

    if (!decision.allowed) {
      await writeAuditLog({
        actorType: 'STAFF',
        staffId: evaluatedStaff.staff_id,
        action: `PERMISSION_DENIED:${perm}`,
        targetMrn: selectedPatient.mrn,
        wardId: selectedPatient.assigned_ward_id,
        outcome: 'DENY',
        reason: decision.reason,
        metadata: { decision_code: decision.code },
      });
      setChartResult({
        status: 'DENIED',
        code: decision.code,
        message: decision.reason,
        decision,
      });
      return;
    }

    if (perm === 'chart:edit' || perm === 'med:administer') {
      await updatePatientChartSummary({
        mrn: selectedPatient.mrn,
        wardId: selectedPatient.assigned_ward_id,
        chartSummary: chartDraft || selectedPatient.chart_summary,
        actionType,
        staffId: evaluatedStaff.staff_id,
        emergencyOverride: decision.emergency_override,
        grantId: decision.grant_id,
      });
    } else {
      await writeAuditLog({
        actorType: 'STAFF',
        staffId: evaluatedStaff.staff_id,
        action: auditActionName,
        targetMrn: selectedPatient.mrn,
        wardId: selectedPatient.assigned_ward_id,
        emergencyOverride: decision.emergency_override,
        breakGlassGrantId: decision.grant_id,
        outcome: 'ALLOW',
        metadata: { decision_code: decision.code },
      });
    }

    if (perm === 'chart:view') {
      setChartDraft(selectedPatient.chart_summary);
    }

    setChartResult({
      status: 'ALLOWED',
      code: decision.code,
      message:
        perm === 'chart:print'
          ? `Print job queued and written to Firestore audit_logs (${decision.code}).`
          : decision.reason,
      decision,
      patient: selectedPatient,
    });
  }

  async function handleRequestBreakGlass(e: React.FormEvent) {
    e.preventDefault();
    if (!evaluatedStaff || !selectedPatient?.assigned_ward_id) return;
    setBgSubmitting(true);
    setBgBanner(null);
    try {
      const res = await createBreakGlassGrant({
        staffId: evaluatedStaff.staff_id,
        targetMrn: selectedPatient.mrn,
        targetWardId: selectedPatient.assigned_ward_id,
        reason: bgReason,
        requestedMinutes: bgDuration,
        simulateAlertFailure: simulateAlertFail,
        supervisorStaffId: activeStaff?.staff_id || null,
      });
      setBgReason('');
      if (res.alertStatus === 'FAILED') {
        setBgBanner({
          tone: 'warning',
          title: 'Break-Glass Granted · Supervisor Alert Delivery Failed',
          detail: res.alertWarning || 'Supervisor alert delivery failed.',
        });
      } else {
        setBgBanner({
          tone: 'success',
          title: `Break-Glass Granted (${res.grantId})`,
          detail: `Supervisor Matron alert delivered (${res.alertId}) and persisted to Firestore.`,
        });
      }
    } catch (err) {
      setBgBanner({
        tone: 'error',
        title: 'Break-Glass Denied',
        detail: err instanceof Error ? err.message : 'Unable to issue break-glass grant.',
      });
    } finally {
      setBgSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--cc-text-main)' }}>
          Ward-Locked Access &amp; Break-Glass Override
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
          Live 3-factor evaluation against Firestore staff profiles, shift_rosters, on_call_chains, and break_glass_grants.
        </p>
      </div>

      {/* Supervisor Role Context Switcher (Management only) + Shift Banner */}
      {permissions.includes('roster:manage') && staffList.length > 0 && (
        <div className="rounded-md border p-4 flex flex-wrap items-center justify-between gap-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
          <div className="text-xs">
            <div className="font-semibold">Evaluate Context As Staff Member</div>
            <div style={{ color: 'var(--cc-text-muted)' }}>Test ward-locked nursing, float-pool nurses, or expired shifts against live Firestore rosters.</div>
          </div>
          <select
            aria-label="Evaluate As Staff Member"
            value={simulatedStaffId || activeStaff?.staff_id || ''}
            onChange={(e) => {
              setSimulatedStaffId(e.target.value);
              setChartResult(null);
            }}
            className="rounded border px-3 py-1.5 text-xs"
            style={{ borderColor: 'var(--cc-border-slate)' }}
          >
            {staffList.map((s) => (
              <option key={s.staff_id} value={s.staff_id}>
                {s.employee_code} — {s.full_name} ({s.role}, Ward: {s.assigned_ward_id}{s.is_float_nurse ? ', Float' : ''})
              </option>
            ))}
          </select>
        </div>
      )}

      {activeShifts.length === 0 ? (
        <div role="alert" className="rounded-md border p-4 flex flex-wrap items-center justify-between gap-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}>
          <div className="flex items-start gap-3">
            <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--cc-error)' }} aria-hidden="true" />
            <div>
              <div className="text-sm font-semibold" style={{ color: 'var(--cc-error)' }}>
                No Active Shift Window for Signed-In Account
              </div>
              <p className="text-xs mt-0.5">
                Assign an active shift in Workforce Roster or select a rostered staff profile above.
              </p>
            </div>
          </div>
          <StatusLabel tone="error" label="Shift Inactive" />
        </div>
      ) : (
        <div className="rounded-md border p-4 flex flex-wrap items-center justify-between gap-4" style={{ backgroundColor: 'var(--cc-pale-blue)', borderColor: 'var(--cc-border-slate)' }}>
          <div className="text-xs space-y-1">
            <div className="font-semibold">
              Signed-In Shift: {activeShifts.map((s) => `${s.ward_id}${s.is_float_assignment ? ' (Float Pool)' : ''}`).join(', ')}
            </div>
            <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
              Ends {new Date(activeShifts[0].shift_end).toLocaleString()}
            </div>
          </div>
          <StatusLabel tone="success" label="Active Shift Verified" />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <section className="lg:col-span-7 rounded-md border p-5 space-y-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
          <h2 className="text-sm font-semibold">Clinical Chart Access Evaluation</h2>

          {patients.length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--cc-text-muted)' }}>
              No patient records found in Firestore yet. Register a patient under Patients &amp; Wards or click Seed Demo Data on the login screen.
            </p>
          ) : (
            <>
              <div>
                <label htmlFor="target-patient-select" className="block text-xs font-medium mb-1">Target Patient Record</label>
                <select
                  id="target-patient-select"
                  value={effectiveMrn}
                  onChange={(e) => {
                    setSelectedMrn(e.target.value);
                    setChartResult(null);
                  }}
                  className="w-full rounded border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                >
                  {patients.map((p) => (
                    <option key={p.mrn} value={p.mrn}>
                      {p.mrn} — {p.full_name} (Ward: {p.assigned_ward_id || 'Unassigned'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => runProtectedAction('chart:view', 'PATIENT_CHART_VIEWED')}
                  className="inline-flex items-center gap-1.5 rounded px-3.5 py-2 text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>View Chart</span>
                </button>
                <button
                  type="button"
                  onClick={() => runProtectedAction('chart:print', 'PATIENT_CHART_PRINT_JOB')}
                  className="inline-flex items-center gap-1.5 rounded border px-3.5 py-2 text-xs font-medium cursor-pointer"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                >
                  <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Print Summary</span>
                </button>
              </div>

              {chartResult && (
                <div
                  role="status"
                  className="rounded border p-4 space-y-2"
                  style={{
                    backgroundColor: chartResult.status === 'ALLOWED' ? 'var(--cc-pale-blue)' : 'var(--cc-slate-surface)',
                    borderColor: chartResult.status === 'ALLOWED' ? 'var(--cc-blue)' : 'var(--cc-error)',
                  }}
                >
                  <StatusLabel
                    tone={
                      chartResult.status === 'DENIED'
                        ? 'error'
                        : chartResult.decision?.emergency_override
                        ? 'warning'
                        : 'success'
                    }
                    label={`${chartResult.status} · ${chartResult.code}`}
                  />
                  <p className="text-xs">{chartResult.message}</p>
                  {chartResult.patient && (
                    <div className="mt-2 pt-2 border-t text-xs space-y-1.5" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <div className="font-mono-data">
                        {chartResult.patient.mrn} · Allergies: {chartResult.patient.allergies}
                      </div>
                      <div className="rounded border p-2.5" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
                        {chartResult.patient.chart_summary}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runProtectedAction(
                    actionType === 'MED_ADMINISTRATION' ? 'med:administer' : 'chart:edit',
                    actionType
                  );
                }}
                className="pt-4 border-t space-y-3"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="chart-note-input" className="text-xs font-semibold">Record Chart Note or Med Administration</label>
                  <select
                    aria-label="Action Type"
                    value={actionType}
                    onChange={(e) => setActionType(e.target.value as 'CLINICAL_NOTE' | 'MED_ADMINISTRATION')}
                    className="rounded border px-2.5 py-1 text-xs"
                    style={{ borderColor: 'var(--cc-border-slate)' }}
                  >
                    <option value="CLINICAL_NOTE">Clinical Note Update</option>
                    <option value="MED_ADMINISTRATION">Medication Administration</option>
                  </select>
                </div>
                <textarea
                  id="chart-note-input"
                  rows={2}
                  required
                  value={chartDraft}
                  onChange={(e) => setChartDraft(e.target.value)}
                  placeholder="Enter clinical update..."
                  className="w-full rounded border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded border px-3.5 py-2 text-xs font-medium cursor-pointer"
                  style={{ borderColor: 'var(--cc-blue)', color: 'var(--cc-blue)' }}
                >
                  <FileEdit className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Submit Protected Chart Entry</span>
                </button>
              </form>
            </>
          )}
        </section>

        {/* Break-Glass Request */}
        <section className="lg:col-span-5 rounded-md border p-5 space-y-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Siren className="w-4 h-4" style={{ color: 'var(--cc-warning)' }} aria-hidden="true" />
              <h2 className="text-sm font-semibold">Break-Glass Emergency Override</h2>
            </div>
            <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>Max 120m</span>
          </div>

          {bgBanner && (
            <div role="alert" className="rounded border p-3 space-y-1" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: bgBanner.tone === 'error' ? 'var(--cc-error)' : bgBanner.tone === 'warning' ? 'var(--cc-warning)' : 'var(--cc-success)' }}>
              <StatusLabel tone={bgBanner.tone} label={bgBanner.title} />
              <p className="text-xs pt-1">{bgBanner.detail}</p>
            </div>
          )}

          {canBreakGlass && selectedPatient?.assigned_ward_id ? (
            <form onSubmit={handleRequestBreakGlass} className="space-y-3">
              <div className="rounded border p-2.5 text-xs font-mono-data" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: 'var(--cc-border-slate)' }}>
                Scope: {selectedPatient.mrn} · Ward: {selectedPatient.assigned_ward_id}
              </div>
              <div>
                <label htmlFor="bg-reason" className="block text-xs font-medium mb-1">Mandatory Written Clinical Reason</label>
                <textarea
                  id="bg-reason"
                  required
                  minLength={12}
                  rows={3}
                  value={bgReason}
                  onChange={(e) => setBgReason(e.target.value)}
                  placeholder="Describe emergency necessity (min 12 chars)..."
                  className="w-full rounded border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div>
                <label htmlFor="bg-duration" className="block text-xs font-medium mb-1">Duration (Capped at 120 Mins)</label>
                <select id="bg-duration" value={bgDuration} onChange={(e) => setBgDuration(Number(e.target.value))} className="w-full rounded border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                  <option value={30}>30 minutes</option>
                  <option value={60}>60 minutes</option>
                  <option value={120}>120 minutes (Maximum)</option>
                </select>
              </div>
              <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--cc-text-muted)' }}>
                <input type="checkbox" checked={simulateAlertFail} onChange={(e) => setSimulateAlertFail(e.target.checked)} />
                <span>Simulate supervisor alert gateway failure</span>
              </label>
              <button
                type="submit"
                disabled={bgSubmitting}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60"
                style={{ backgroundColor: 'var(--cc-warning)', color: 'var(--cc-white)' }}
              >
                <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{bgSubmitting ? 'Recording Override...' : 'Authorize Scoped Break-Glass'}</span>
              </button>
            </form>
          ) : (
            <p className="text-xs" style={{ color: 'var(--cc-text-muted)' }}>
              Select a ward-assigned patient and clinical role to request a scoped break-glass grant.
            </p>
          )}
        </section>
      </div>

      {/* Grants Ledger */}
      <section className="rounded-md border overflow-hidden" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
        <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <h2 className="text-sm font-semibold">Scoped Break-Glass Grants</h2>
          <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>{breakGlassGrants.length} recorded</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                <th className="py-2.5 px-4 font-medium">Requester</th>
                <th className="py-2.5 px-4 font-medium">Target Scope</th>
                <th className="py-2.5 px-4 font-medium">Clinical Reason</th>
                <th className="py-2.5 px-4 font-medium">Alert Status</th>
                <th className="py-2.5 px-4 font-medium">Grant State</th>
                {canSupervise && <th className="py-2.5 px-4 font-medium text-right">Control</th>}
              </tr>
            </thead>
            <tbody>
              {breakGlassGrants.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                    No break-glass grants recorded in Firestore.
                  </td>
                </tr>
              ) : (
                breakGlassGrants.map((g) => {
                  const stf = staffList.find((s) => s.staff_id === g.staff_id);
                  return (
                    <tr key={g.grant_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{stf?.full_name || g.staff_id}</div>
                        <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>{stf?.role || ''}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-data">
                        <div>{g.target_mrn}</div>
                        <div style={{ color: 'var(--cc-text-muted)' }}>{g.target_ward_id}</div>
                      </td>
                      <td className="py-2.5 px-4 max-w-xs">{g.reason}</td>
                      <td className="py-2.5 px-4">
                        <StatusLabel tone={g.alert_status === 'DELIVERED' ? 'success' : 'error'} label={g.alert_status} />
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusLabel
                          tone={g.revoked_at ? 'neutral' : g.is_currently_active ? 'warning' : 'neutral'}
                          label={
                            g.revoked_at
                              ? 'REVOKED'
                              : g.is_currently_active
                              ? `ACTIVE until ${new Date(g.expires_at).toLocaleTimeString()}`
                              : 'EXPIRED'
                          }
                        />
                      </td>
                      {canSupervise && (
                        <td className="py-2.5 px-4 text-right">
                          {g.is_currently_active && activeStaff && (
                            <button
                              type="button"
                              onClick={() =>
                                revokeBreakGlassGrant(
                                  g.grant_id,
                                  g.target_mrn,
                                  g.target_ward_id,
                                  activeStaff.staff_id,
                                  'Early supervisor revocation'
                                )
                              }
                              className="rounded border px-2.5 py-1 text-xs font-medium cursor-pointer"
                              style={{ borderColor: 'var(--cc-error)', color: 'var(--cc-error)' }}
                            >
                              Revoke Now
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
