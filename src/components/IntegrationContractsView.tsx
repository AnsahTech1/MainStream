import { useState } from 'react';
import { CheckSquare, Terminal } from 'lucide-react';
import type { AuthzDecision, Permission } from '../../shared/contracts.ts';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import { evaluateContextAccess } from '../services/rbacEngine.ts';
import { StatusLabel } from './StatusLabel.tsx';

const FIRESTORE_CONTRACTS = [
  {
    track: 'All Tracks (2–5)',
    surface: 'rbacEngine.evaluateContextAccess() + firestore.rules',
    purpose: 'Evaluates role permissions, active shift_rosters window, ward/float-pool match, and scoped break_glass_grants.',
  },
  {
    track: 'Track 2 (Outpatient & Triage)',
    surface: 'Collection: on_call_chains',
    purpose: 'Resolves active priority 1 primary and priority 2 backup specialist on-call coverage by specialty and ward.',
  },
  {
    track: 'Track 3 (Inpatient & Beds)',
    surface: 'Collection: departments_wards + validatePatientForWard()',
    purpose: 'Enforces ANY, MALE_ONLY, FEMALE_ONLY, MATERNITY, and PEDIATRIC (0–17) demographic rules on admission.',
  },
  {
    track: 'Track 3 & 4 (Charts, Lab, Pharm)',
    surface: 'Collections: break_glass_grants, alert_deliveries, audit_logs',
    purpose: 'Issues audited 2-hour scoped emergency overrides with Matron alerts and append-only audit logging.',
  },
  {
    track: 'Track 4 (Billing & Revenue)',
    surface: 'Collection: departments_wards (daily_bed_rate_cents)',
    purpose: 'Provides authoritative ward daily_bed_rate_cents and department metadata for inpatient billing.',
  },
  {
    track: 'Track 5 (Patient Portal)',
    surface: 'Collection: patient_portal_profiles/{uid}',
    purpose: 'Firebase Auth email-verified portal surface with Firestore rules locking dob, sex, mrn, and verified.',
  },
];

export function IntegrationContractsView() {
  const { activeStaff, wards, patients, shifts, onCallChains, breakGlassGrants } = useFirebaseAuth();

  const [perm, setPerm] = useState<Permission>('chart:view');
  const [wardId, setWardId] = useState('');
  const [mrn, setMrn] = useState('');
  const [decision, setDecision] = useState<AuthzDecision | null>(null);

  const effectiveWardId = wardId || wards[0]?.ward_id || '';
  const effectiveMrn = mrn || patients[0]?.mrn || '';

  function handleRunCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;

    const nowIso = new Date().toISOString();
    const activeGrant = breakGlassGrants.find(
      (g) =>
        g.staff_id === activeStaff.staff_id &&
        (!effectiveMrn || g.target_mrn === effectiveMrn) &&
        (!effectiveWardId || g.target_ward_id === effectiveWardId) &&
        !g.revoked_at &&
        g.expires_at > nowIso
    );

    const res = evaluateContextAccess({
      staff: activeStaff,
      permission: perm,
      shifts,
      onCallChains,
      activeBreakGlassGrantId: activeGrant?.grant_id || null,
      targetWardId: effectiveWardId || null,
    });
    setDecision(res);
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--cc-text-main)' }}>
          Downstream Integration Contracts (Tracks 2–5)
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
          Firestore collections, security rules, and shared Track 1 TypeScript services used across Clinic Care modules.
        </p>
      </div>

      {/* Live AuthZ Contract Probe */}
      <section
        aria-labelledby="authz-probe-heading"
        className="rounded-md border p-5 space-y-4"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
            <h2 id="authz-probe-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
              Live Authorization Decision Probe (Caller: {activeStaff?.employee_code || '—'} · {activeStaff?.role || '—'})
            </h2>
          </div>
          <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
            evaluateContextAccess()
          </span>
        </div>

        <form onSubmit={handleRunCheck} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="probe-perm" className="block text-xs font-medium mb-1">
              Permission
            </label>
            <select
              id="probe-perm"
              value={perm}
              onChange={(e) => setPerm(e.target.value as Permission)}
              className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            >
              <option value="chart:view">chart:view</option>
              <option value="chart:edit">chart:edit</option>
              <option value="med:administer">med:administer</option>
              <option value="chart:print">chart:print</option>
              <option value="lab:result_write">lab:result_write</option>
              <option value="med:dispense">med:dispense</option>
              <option value="billing:manage">billing:manage</option>
              <option value="roster:manage">roster:manage</option>
            </select>
          </div>
          <div>
            <label htmlFor="probe-ward" className="block text-xs font-medium mb-1">
              Target Ward ID
            </label>
            <select
              id="probe-ward"
              value={effectiveWardId}
              onChange={(e) => setWardId(e.target.value)}
              className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            >
              <option value="">Any / Unscoped</option>
              {wards.map((w) => (
                <option key={w.ward_id} value={w.ward_id}>
                  {w.ward_id}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="probe-mrn" className="block text-xs font-medium mb-1">
              Target MRN
            </label>
            <select
              id="probe-mrn"
              value={effectiveMrn}
              onChange={(e) => setMrn(e.target.value)}
              className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            >
              <option value="">None</option>
              {patients.map((p) => (
                <option key={p.mrn} value={p.mrn}>
                  {p.mrn}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={!activeStaff}
            className="rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
            style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
          >
            Evaluate Decision
          </button>
        </form>

        {decision && (
          <div
            className="rounded border p-3 space-y-1.5"
            style={{
              backgroundColor: decision.allowed ? 'var(--cc-pale-blue)' : 'var(--cc-slate-surface)',
              borderColor: decision.allowed ? 'var(--cc-success)' : 'var(--cc-error)',
            }}
          >
            <div className="flex items-center justify-between">
              <StatusLabel
                tone={decision.allowed ? (decision.emergency_override ? 'warning' : 'success') : 'error'}
                label={`${decision.allowed ? 'ALLOWED' : 'DENIED'} · ${decision.code}`}
              />
              <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                {decision.evaluated_at}
              </span>
            </div>
            <p className="text-xs" style={{ color: 'var(--cc-text-main)' }}>
              {decision.reason}
            </p>
          </div>
        )}
      </section>

      {/* Contract Table */}
      <section
        aria-labelledby="contract-table-heading"
        className="rounded-md border overflow-hidden"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="px-5 py-3.5 border-b flex items-center gap-2" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <Terminal className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
          <h2 id="contract-table-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            Track 1 Cloud Firestore &amp; Security Rules Surface
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                <th className="py-2.5 px-4 font-medium">Consumer Track</th>
                <th className="py-2.5 px-4 font-medium">Firestore / Service Contract</th>
                <th className="py-2.5 px-4 font-medium">Contract Responsibility</th>
              </tr>
            </thead>
            <tbody>
              {FIRESTORE_CONTRACTS.map((ep) => (
                <tr key={ep.track} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                  <td className="py-2.5 px-4 font-medium" style={{ color: 'var(--cc-text-main)' }}>
                    {ep.track}
                  </td>
                  <td className="py-2.5 px-4 font-mono-data" style={{ color: 'var(--cc-blue)' }}>
                    {ep.surface}
                  </td>
                  <td className="py-2.5 px-4" style={{ color: 'var(--cc-text-muted)' }}>
                    {ep.purpose}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
