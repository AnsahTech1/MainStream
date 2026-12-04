import { useState } from 'react';
import { Building2, Link2, Plus, UserCheck, UserPlus } from 'lucide-react';
import type { DemographicRule, PatientRecord, PatientSex } from '../../shared/contracts.ts';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import {
  createWard,
  provisionPatientPortalProfile,
  registerVerifiedPatient,
} from '../services/firestoreService.ts';
import { validatePatientForWard } from '../services/rbacEngine.ts';
import { StatusLabel } from './StatusLabel.tsx';

const DEMOGRAPHIC_RULES: DemographicRule[] = [
  'ANY',
  'MALE_ONLY',
  'FEMALE_ONLY',
  'MATERNITY',
  'PEDIATRIC',
];

export function PatientsAndWardsView() {
  const { firebaseUser, activeStaff, permissions, patients, wards, dataLoading } = useFirebaseAuth();
  const canManageWards = permissions.includes('ward:manage');
  const canRegister = permissions.includes('patient:register') || permissions.includes('ward:manage');

  const [error, setError] = useState<string | null>(null);

  // Create Ward state
  const [showWardForm, setShowWardForm] = useState(false);
  const [wardIdInput, setWardIdInput] = useState('');
  const [wardName, setWardName] = useState('');
  const [wardDeptType, setWardDeptType] = useState('INPATIENT');
  const [wardRule, setWardRule] = useState<DemographicRule>('ANY');
  const [wardMinAge, setWardMinAge] = useState(0);
  const [wardMaxAge, setWardMaxAge] = useState(120);
  const [wardBedRate, setWardBedRate] = useState(35000);
  const [wardSubmitting, setWardSubmitting] = useState(false);
  const [wardBanner, setWardBanner] = useState<string | null>(null);

  // Reception registration form (no hardcoded fixture values)
  const [fullName, setFullName] = useState('');
  const [dob, setDob] = useState('');
  const [sex, setSex] = useState<PatientSex>('F');
  const [bloodGroup, setBloodGroup] = useState('');
  const [phone, setPhone] = useState('');
  const [allergies, setAllergies] = useState('');
  const [assignedWardId, setAssignedWardId] = useState('');
  const [verifiedCheck, setVerifiedCheck] = useState(true);
  const [regSubmitting, setRegSubmitting] = useState(false);
  const [regResult, setRegResult] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  // Demographic validator tester
  const [valWardId, setValWardId] = useState('');
  const [valDob, setValDob] = useState('');
  const [valSex, setValSex] = useState<PatientSex>('F');
  const [valResult, setValResult] = useState<{
    eligible: boolean;
    computed_age_years: number;
    demographic_rule: string;
    violations: string[];
  } | null>(null);

  // Link Patient Portal UID drawer
  const [linkingPatient, setLinkingPatient] = useState<PatientRecord | null>(null);
  const [portalUidInput, setPortalUidInput] = useState('');
  const [linkStatus, setLinkStatus] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const effectiveValWardId = valWardId || wards[0]?.ward_id || '';

  function handleRuleChange(nextRule: DemographicRule) {
    setWardRule(nextRule);
    if (nextRule === 'PEDIATRIC') {
      setWardMinAge(0);
      setWardMaxAge(17);
    } else if (nextRule === 'MATERNITY') {
      setWardMinAge(14);
      setWardMaxAge(55);
    } else if (nextRule === 'MALE_ONLY' || nextRule === 'FEMALE_ONLY') {
      setWardMinAge(18);
      setWardMaxAge(120);
    } else {
      setWardMinAge(0);
      setWardMaxAge(120);
    }
  }

  async function handleCreateWard(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    setError(null);
    setWardBanner(null);
    setWardSubmitting(true);
    try {
      await createWard(
        {
          ward_id: wardIdInput,
          name: wardName,
          department_type: wardDeptType,
          demographic_rule: wardRule,
          min_age: wardMinAge,
          max_age: wardMaxAge,
          daily_bed_rate_cents: wardBedRate,
        },
        activeStaff.staff_id
      );
      setWardBanner(`Ward ${wardIdInput.trim()} created in Firestore.`);
      setWardIdInput('');
      setWardName('');
      setShowWardForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create ward.');
    } finally {
      setWardSubmitting(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    setRegResult(null);
    setRegSubmitting(true);
    try {
      const targetWard = assignedWardId ? wards.find((w) => w.ward_id === assignedWardId) || null : null;
      const mrn = await registerVerifiedPatient(
        {
          full_name: fullName,
          dob,
          sex,
          blood_group: bloodGroup || undefined,
          phone,
          allergies: allergies || undefined,
          assigned_ward: targetWard,
          identity_verified_by_reception: verifiedCheck,
        },
        activeStaff.staff_id
      );
      setFullName('');
      setDob('');
      setBloodGroup('');
      setPhone('');
      setAllergies('');
      setRegResult({
        tone: 'success',
        text: `Verified patient registered in Firestore with generated MRN ${mrn}.`,
      });
    } catch (err) {
      setRegResult({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Registration failed.',
      });
    } finally {
      setRegSubmitting(false);
    }
  }

  function handleValidateRule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const ward = wards.find((w) => w.ward_id === effectiveValWardId);
    if (!ward) {
      setError('Select a valid ward from Firestore first.');
      return;
    }
    try {
      const res = validatePatientForWard(ward, valDob, valSex);
      setValResult({
        eligible: res.eligible,
        computed_age_years: res.computed_age_years,
        demographic_rule: res.demographic_rule,
        violations: res.violations,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Validation failed.');
    }
  }

  async function handleLinkPortalUid(e: React.FormEvent) {
    e.preventDefault();
    if (!linkingPatient || !activeStaff) return;
    setLinkStatus(null);
    try {
      await provisionPatientPortalProfile(portalUidInput.trim(), linkingPatient, activeStaff.staff_id);
      setLinkStatus({
        tone: 'success',
        text: `Linked ${linkingPatient.mrn} to Firebase UID ${portalUidInput.trim()}.`,
      });
      setPortalUidInput('');
      setLinkingPatient(null);
    } catch (err) {
      setLinkStatus({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Unable to link patient portal UID.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            Patient Identity Registry &amp; Ward Demographic Rules
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
            Reception verification issues MRNs in Firestore and enforces demographic ward rules (ANY, MALE_ONLY, FEMALE_ONLY, MATERNITY, PEDIATRIC 0–17).
          </p>
        </div>
        {canManageWards && (
          <button
            type="button"
            onClick={() => setShowWardForm((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer"
            style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Create Department / Ward</span>
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded border p-3" style={{ borderColor: 'var(--cc-error)', backgroundColor: 'var(--cc-white)' }}>
          <StatusLabel tone="error" label={error} />
        </div>
      )}

      {wardBanner && (
        <div role="status" className="rounded border p-3" style={{ borderColor: 'var(--cc-success)', backgroundColor: 'var(--cc-pale-blue)' }}>
          <StatusLabel tone="success" label={wardBanner} />
        </div>
      )}

      {linkStatus && (
        <div
          role="status"
          className="rounded border p-3"
          style={{
            borderColor: linkStatus.tone === 'success' ? 'var(--cc-success)' : 'var(--cc-error)',
            backgroundColor: 'var(--cc-white)',
          }}
        >
          <StatusLabel tone={linkStatus.tone} label={linkStatus.text} />
        </div>
      )}

      {showWardForm && canManageWards && (
        <form
          onSubmit={handleCreateWard}
          className="rounded-md border p-5 space-y-4"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <h2 className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            New Department / Ward Configuration
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="new-ward-id" className="block text-xs font-medium mb-1">
                Ward ID
              </label>
              <input
                id="new-ward-id"
                required
                value={wardIdInput}
                onChange={(e) => setWardIdInput(e.target.value)}
                placeholder="e.g. WARD-GEN-A"
                className="w-full rounded border px-3 py-1.5 text-xs font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
            <div>
              <label htmlFor="new-ward-name" className="block text-xs font-medium mb-1">
                Ward Name
              </label>
              <input
                id="new-ward-name"
                required
                value={wardName}
                onChange={(e) => setWardName(e.target.value)}
                placeholder="e.g. General Medicine Ward A"
                className="w-full rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
            <div>
              <label htmlFor="new-ward-dept" className="block text-xs font-medium mb-1">
                Department Type
              </label>
              <input
                id="new-ward-dept"
                required
                value={wardDeptType}
                onChange={(e) => setWardDeptType(e.target.value)}
                className="w-full rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
            <div>
              <label htmlFor="new-ward-rule" className="block text-xs font-medium mb-1">
                Demographic Rule
              </label>
              <select
                id="new-ward-rule"
                value={wardRule}
                onChange={(e) => handleRuleChange(e.target.value as DemographicRule)}
                className="w-full rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              >
                {DEMOGRAPHIC_RULES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="new-ward-min-age" className="block text-xs font-medium mb-1">
                  Min Age
                </label>
                <input
                  id="new-ward-min-age"
                  type="number"
                  min={0}
                  max={150}
                  required
                  value={wardMinAge}
                  onChange={(e) => setWardMinAge(Number(e.target.value))}
                  className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div>
                <label htmlFor="new-ward-max-age" className="block text-xs font-medium mb-1">
                  Max Age
                </label>
                <input
                  id="new-ward-max-age"
                  type="number"
                  min={0}
                  max={150}
                  required
                  value={wardMaxAge}
                  onChange={(e) => setWardMaxAge(Number(e.target.value))}
                  className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
            </div>
            <div>
              <label htmlFor="new-ward-rate" className="block text-xs font-medium mb-1">
                Daily Bed Rate (cents)
              </label>
              <input
                id="new-ward-rate"
                type="number"
                min={0}
                required
                value={wardBedRate}
                onChange={(e) => setWardBedRate(Number(e.target.value))}
                className="w-full rounded border px-3 py-1.5 text-xs font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowWardForm(false)}
              className="rounded border px-4 py-1.5 text-xs font-medium cursor-pointer"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={wardSubmitting}
              className="rounded px-4 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              {wardSubmitting ? 'Saving...' : 'Save Ward to Firestore'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Reception Intake & MRN Verification */}
        <section
          aria-labelledby="reception-intake-heading"
          className="lg:col-span-6 rounded-md border p-5 space-y-4"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
              <h2 id="reception-intake-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                Reception Identity Verification &amp; MRN Issuance
              </h2>
            </div>
            {!canRegister && <StatusLabel tone="neutral" label="RECEPTION or MANAGEMENT Required" />}
          </div>

          {regResult && (
            <div
              role="status"
              className="rounded border p-3"
              style={{
                backgroundColor: 'var(--cc-slate-surface)',
                borderColor: regResult.tone === 'success' ? 'var(--cc-success)' : 'var(--cc-error)',
              }}
            >
              <StatusLabel tone={regResult.tone} label={regResult.tone === 'success' ? 'MRN Issued' : 'Rejected'} />
              <p className="text-xs mt-1" style={{ color: 'var(--cc-text-main)' }}>
                {regResult.text}
              </p>
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-3">
            <div>
              <label htmlFor="pat-name" className="block text-xs font-medium mb-1">
                Full Legal Name
              </label>
              <input
                id="pat-name"
                required
                disabled={!canRegister}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Enter verified full legal name"
                className="w-full rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="pat-dob" className="block text-xs font-medium mb-1">
                  Date of Birth
                </label>
                <input
                  id="pat-dob"
                  type="date"
                  required
                  disabled={!canRegister}
                  value={dob}
                  onChange={(e) => setDob(e.target.value)}
                  className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div>
                <label htmlFor="pat-sex" className="block text-xs font-medium mb-1">
                  Sex
                </label>
                <select
                  id="pat-sex"
                  disabled={!canRegister}
                  value={sex}
                  onChange={(e) => setSex(e.target.value as PatientSex)}
                  className="w-full rounded border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                >
                  <option value="F">Female (F)</option>
                  <option value="M">Male (M)</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div>
                <label htmlFor="pat-blood" className="block text-xs font-medium mb-1">
                  Blood Group
                </label>
                <input
                  id="pat-blood"
                  disabled={!canRegister}
                  value={bloodGroup}
                  onChange={(e) => setBloodGroup(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="pat-phone" className="block text-xs font-medium mb-1">
                  Phone
                </label>
                <input
                  id="pat-phone"
                  required
                  disabled={!canRegister}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +1-555-0100"
                  className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div>
                <label htmlFor="pat-ward" className="block text-xs font-medium mb-1">
                  Target Admission Ward
                </label>
                <select
                  id="pat-ward"
                  disabled={!canRegister}
                  value={assignedWardId}
                  onChange={(e) => setAssignedWardId(e.target.value)}
                  className="w-full rounded border px-2.5 py-1.5 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                >
                  <option value="">Outpatient / Unassigned</option>
                  {wards.map((w) => (
                    <option key={w.ward_id} value={w.ward_id}>
                      {w.ward_id} ({w.demographic_rule})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="pat-allergies" className="block text-xs font-medium mb-1">
                Allergies
              </label>
              <input
                id="pat-allergies"
                disabled={!canRegister}
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
                placeholder="None reported"
                className="w-full rounded border px-3 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>

            <label className="flex items-center gap-2 text-xs" style={{ color: 'var(--cc-text-main)' }}>
              <input
                type="checkbox"
                disabled={!canRegister}
                checked={verifiedCheck}
                onChange={(e) => setVerifiedCheck(e.target.checked)}
              />
              <span>Government ID verified by Reception (required before MRN generation)</span>
            </label>

            <button
              type="submit"
              disabled={!canRegister || regSubmitting}
              className="inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{regSubmitting ? 'Issuing MRN...' : 'Verify Identity & Issue MRN'}</span>
            </button>
          </form>
        </section>

        {/* Demographic Ward Policy Validator */}
        <section
          aria-labelledby="ward-validator-heading"
          className="lg:col-span-6 rounded-md border p-5 space-y-4"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
              <h2 id="ward-validator-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                Ward Demographic Rule Check (Track 3 Contract)
              </h2>
            </div>
          </div>

          <form onSubmit={handleValidateRule} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label htmlFor="val-ward" className="block text-xs font-medium mb-1">
                Ward
              </label>
              <select
                id="val-ward"
                value={effectiveValWardId}
                onChange={(e) => setValWardId(e.target.value)}
                className="w-full rounded border px-2.5 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              >
                {wards.length === 0 ? (
                  <option value="">No wards in Firestore</option>
                ) : (
                  wards.map((w) => (
                    <option key={w.ward_id} value={w.ward_id}>
                      {w.ward_id} ({w.demographic_rule})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="val-dob" className="block text-xs font-medium mb-1">
                Patient DOB
              </label>
              <input
                id="val-dob"
                type="date"
                required
                value={valDob}
                onChange={(e) => setValDob(e.target.value)}
                className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
            <div>
              <label htmlFor="val-sex" className="block text-xs font-medium mb-1">
                Sex
              </label>
              <select
                id="val-sex"
                value={valSex}
                onChange={(e) => setValSex(e.target.value as PatientSex)}
                className="w-full rounded border px-2.5 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              >
                <option value="F">F</option>
                <option value="M">M</option>
                <option value="OTHER">OTHER</option>
              </select>
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={wards.length === 0}
                className="rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}
              >
                Validate Admission Eligibility
              </button>
            </div>
          </form>

          {valResult && (
            <div
              className="rounded border p-3 space-y-1.5"
              style={{
                backgroundColor: valResult.eligible ? 'var(--cc-pale-blue)' : 'var(--cc-slate-surface)',
                borderColor: valResult.eligible ? 'var(--cc-success)' : 'var(--cc-error)',
              }}
            >
              <div className="flex items-center justify-between">
                <StatusLabel
                  tone={valResult.eligible ? 'success' : 'error'}
                  label={valResult.eligible ? 'Ward Placement Eligible' : 'Ward Placement Blocked'}
                />
                <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                  Age: {valResult.computed_age_years} yrs · Rule: {valResult.demographic_rule}
                </span>
              </div>
              {valResult.violations.length > 0 && (
                <ul className="text-xs list-disc pl-5 pt-1" style={{ color: 'var(--cc-error)' }}>
                  {valResult.violations.map((v) => (
                    <li key={v}>{v}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Live Firestore Ward Reference Table */}
          <div className="border rounded overflow-hidden" style={{ borderColor: 'var(--cc-border-slate)' }}>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                  <th className="py-2 px-3 font-medium">Ward</th>
                  <th className="py-2 px-3 font-medium">Rule</th>
                  <th className="py-2 px-3 font-medium">Age</th>
                  <th className="py-2 px-3 font-medium text-right">Bed Rate</th>
                </tr>
              </thead>
              <tbody>
                {wards.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 px-3 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                      No departments or wards in Firestore yet.
                    </td>
                  </tr>
                ) : (
                  wards.map((w) => (
                    <tr key={w.ward_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <td className="py-2 px-3 font-mono-data">{w.ward_id}</td>
                      <td className="py-2 px-3 font-mono-data">{w.demographic_rule}</td>
                      <td className="py-2 px-3 font-mono-data">
                        {w.min_age}–{w.max_age}
                      </td>
                      <td className="py-2 px-3 font-mono-data text-right">
                        {w.daily_bed_rate_cents > 0 ? `$${(w.daily_bed_rate_cents / 100).toFixed(0)}/d` : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Portal UID Linking Modal / Inline Drawer */}
      {linkingPatient && canManageWards && (
        <form
          onSubmit={handleLinkPortalUid}
          className="rounded-md border p-5 space-y-3"
          style={{ backgroundColor: 'var(--cc-pale-blue)', borderColor: 'var(--cc-blue)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
              Link Patient Portal Account ({linkingPatient.mrn} · {linkingPatient.full_name})
            </h2>
            {firebaseUser && (
              <button
                type="button"
                onClick={() => setPortalUidInput(firebaseUser.uid)}
                className="rounded border px-2.5 py-1 text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
              >
                Use Current Signed-In UID
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-3 items-center">
            <input
              required
              value={portalUidInput}
              onChange={(e) => setPortalUidInput(e.target.value)}
              placeholder="Paste patient's Firebase Auth UID"
              className="flex-1 min-w-64 rounded border px-3 py-1.5 text-xs font-mono-data"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            />
            <button
              type="submit"
              className="rounded px-4 py-1.5 text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              Provision Portal Profile
            </button>
            <button
              type="button"
              onClick={() => setLinkingPatient(null)}
              className="rounded border px-3 py-1.5 text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Verified Patients Table */}
      <section
        aria-labelledby="verified-patients-heading"
        className="rounded-md border overflow-hidden"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <h2 id="verified-patients-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            Verified Patient Identity Records
          </h2>
          <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
            {patients.length} patients
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                <th className="py-2.5 px-4 font-medium">MRN</th>
                <th className="py-2.5 px-4 font-medium">Full Name</th>
                <th className="py-2.5 px-4 font-medium">DOB · Sex</th>
                <th className="py-2.5 px-4 font-medium">Assigned Ward</th>
                <th className="py-2.5 px-4 font-medium">Verification</th>
                {canManageWards && <th className="py-2.5 px-4 font-medium text-right">Portal Link</th>}
              </tr>
            </thead>
            <tbody>
              {dataLoading ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                    Loading patient registry from Firestore...
                  </td>
                </tr>
              ) : patients.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                    No patient records in Firestore yet. Register a patient above or click Seed Demo Data on the login screen.
                  </td>
                </tr>
              ) : (
                patients.map((p) => (
                  <tr key={p.mrn} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                    <td className="py-2.5 px-4 font-mono-data font-medium">{p.mrn}</td>
                    <td className="py-2.5 px-4 font-medium">{p.full_name}</td>
                    <td className="py-2.5 px-4 font-mono-data">
                      {p.dob} · {p.sex}
                    </td>
                    <td className="py-2.5 px-4 font-mono-data">{p.assigned_ward_id || 'Outpatient'}</td>
                    <td className="py-2.5 px-4">
                      <StatusLabel tone={p.verified ? 'success' : 'warning'} label={p.verified ? 'Verified' : 'Unverified'} />
                    </td>
                    {canManageWards && (
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setLinkingPatient(p);
                            setPortalUidInput(firebaseUser?.uid || '');
                          }}
                          className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium cursor-pointer"
                          style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-blue)' }}
                        >
                          <Link2 className="w-3 h-3" aria-hidden="true" />
                          <span>Link Portal UID</span>
                        </button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
