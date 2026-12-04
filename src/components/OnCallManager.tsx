import { useState } from 'react';
import { PhoneCall, Plus, Search, Trash2 } from 'lucide-react';
import type { OnCallChainEntry } from '../../shared/contracts.ts';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import { createOnCallChain, deactivateOnCallChain } from '../services/firestoreService.ts';
import { StatusLabel } from './StatusLabel.tsx';

export function OnCallManager() {
  const { activeStaff, permissions, onCallChains, wards, staffList, dataLoading } = useFirebaseAuth();
  const canManage = permissions.includes('oncall:manage');
  const specialists = staffList.filter((s) => s.role === 'SPECIALIST' || s.role === 'GENERAL_DOCTOR');

  const [error, setError] = useState<string | null>(null);
  const [lookupSpecialty, setLookupSpecialty] = useState('Cardiology');
  const [lookupWard, setLookupWard] = useState('');
  const [lookupResult, setLookupResult] = useState<{
    found: boolean;
    specialty: string;
    checkedAt: string;
    primary: OnCallChainEntry | null;
    backup: OnCallChainEntry | null;
    message: string;
  } | null>(null);

  const [newSpecialty, setNewSpecialty] = useState('Cardiology');
  const [newWardId, setNewWardId] = useState('');
  const [newStaffId, setNewStaffId] = useState('');
  const [newPriority, setNewPriority] = useState(1);
  const [saving, setSaving] = useState(false);

  function handleLookup(e: React.FormEvent) {
    e.preventDefault();
    const nowIso = new Date().toISOString();
    const specLower = lookupSpecialty.trim().toLowerCase();
    const matches = onCallChains
      .filter(
        (c) =>
          c.active &&
          c.specialty.toLowerCase() === specLower &&
          c.effective_start <= nowIso &&
          c.effective_end >= nowIso &&
          (!lookupWard || !c.ward_id || c.ward_id === lookupWard)
      )
      .sort((a, b) => a.priority - b.priority);

    const primary = matches.find((c) => c.priority === 1) || matches[0] || null;
    const backup = matches.find((c) => c.priority > 1 && c.staff_id !== primary?.staff_id) || null;

    setLookupResult({
      found: matches.length > 0,
      specialty: lookupSpecialty.trim(),
      checkedAt: nowIso,
      primary,
      backup,
      message:
        matches.length > 0
          ? `Active on-call coverage found in Firestore for ${lookupSpecialty.trim()}.`
          : `No active on-call specialist scheduled for '${lookupSpecialty.trim()}'. Escalate to Clinical Management.`,
    });
  }

  async function handleCreateChain(e: React.FormEvent) {
    e.preventDefault();
    if (!activeStaff) return;
    const targetStaffId = newStaffId || specialists[0]?.staff_id;
    if (!targetStaffId) {
      setError('Add a Specialist or General Doctor staff profile first.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const now = new Date();
      await createOnCallChain(
        {
          specialty: newSpecialty,
          ward_id: newWardId || null,
          staff_id: targetStaffId,
          priority: newPriority,
          effective_start: new Date(now.getTime() - 3600 * 1000).toISOString(),
          effective_end: new Date(now.getTime() + 12 * 3600 * 1000).toISOString(),
        },
        activeStaff.staff_id
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create on-call chain.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(chainId: string) {
    if (!activeStaff) return;
    try {
      await deactivateOnCallChain(chainId, activeStaff.staff_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to deactivate on-call chain.');
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--cc-text-main)' }}>
          On-Call Specialist Chains
        </h1>
        <p className="text-sm mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
          Configure primary and backup specialist escalation chains in Firestore and resolve live Track 2 on-call coverage.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded border p-3 flex items-center gap-3" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}>
          <StatusLabel tone="error" label="Error" />
          <span className="text-sm" style={{ color: 'var(--cc-error)' }}>{error}</span>
        </div>
      )}

      {/* Track 2 Live Lookup */}
      <section className="rounded-md border p-5 space-y-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <PhoneCall className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
            <h2 className="text-sm font-semibold">Active On-Call Specialist Lookup (Firestore Query)</h2>
          </div>
          <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
            collection: on_call_chains
          </span>
        </div>

        <form onSubmit={handleLookup} className="flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label htmlFor="lookup-spec" className="block text-xs font-medium mb-1">Specialty</label>
            <input
              id="lookup-spec"
              required
              value={lookupSpecialty}
              onChange={(e) => setLookupSpecialty(e.target.value)}
              className="w-full rounded border px-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            />
          </div>
          <div className="min-w-48">
            <label htmlFor="lookup-ward" className="block text-xs font-medium mb-1">Ward Scope (Optional)</label>
            <select
              id="lookup-ward"
              value={lookupWard}
              onChange={(e) => setLookupWard(e.target.value)}
              className="w-full rounded border px-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            >
              <option value="">Any Hospital Ward</option>
              {wards.map((w) => (
                <option key={w.ward_id} value={w.ward_id}>{w.ward_id}</option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer whitespace-nowrap"
            style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Resolve On-Call</span>
          </button>
        </form>

        {lookupResult && (
          <div
            className="rounded border p-4 space-y-3"
            style={{
              backgroundColor: lookupResult.found ? 'var(--cc-pale-blue)' : 'var(--cc-slate-surface)',
              borderColor: 'var(--cc-border-slate)',
            }}
          >
            <div className="flex items-center justify-between">
              <StatusLabel tone={lookupResult.found ? 'success' : 'warning'} label={lookupResult.found ? 'On-Call Active' : 'No Active Match'} />
              <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                {new Date(lookupResult.checkedAt).toLocaleTimeString()}
              </span>
            </div>
            <p className="text-xs">{lookupResult.message}</p>
            {lookupResult.found && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  { label: 'Priority 1 · Primary', entry: lookupResult.primary },
                  { label: 'Priority 2 · Backup', entry: lookupResult.backup },
                ].map((slot) => {
                  const stf = staffList.find((s) => s.staff_id === slot.entry?.staff_id);
                  return (
                    <div key={slot.label} className="rounded border p-3" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
                      <div className="text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>{slot.label}</div>
                      <div className="text-sm font-semibold mt-1">{stf?.full_name || slot.entry?.staff_id || 'None configured'}</div>
                      {slot.entry && (
                        <div className="text-xs font-mono-data mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
                          {stf?.employee_code || slot.entry.staff_id} · Until {new Date(slot.entry.effective_end).toLocaleTimeString()}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className={`${canManage ? 'lg:col-span-8' : 'lg:col-span-12'} rounded-md border overflow-hidden`} style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                <th className="py-2.5 px-4 font-medium">Specialty</th>
                <th className="py-2.5 px-4 font-medium">Priority</th>
                <th className="py-2.5 px-4 font-medium">Specialist</th>
                <th className="py-2.5 px-4 font-medium">Scope</th>
                <th className="py-2.5 px-4 font-medium">Status</th>
                {canManage && <th className="py-2.5 px-4 font-medium text-right">Action</th>}
              </tr>
            </thead>
            <tbody>
              {dataLoading ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>Loading on-call chains...</td>
                </tr>
              ) : onCallChains.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>No on-call chains stored in Firestore yet.</td>
                </tr>
              ) : (
                onCallChains.map((c) => {
                  const stf = staffList.find((s) => s.staff_id === c.staff_id);
                  return (
                    <tr key={c.chain_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <td className="py-2.5 px-4 font-medium">{c.specialty}</td>
                      <td className="py-2.5 px-4 font-mono-data">P{c.priority}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{stf?.full_name || c.staff_id}</div>
                        <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>{stf?.employee_code || ''}</div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>{c.ward_id || 'Hospital-Wide'}</td>
                      <td className="py-2.5 px-4">
                        <StatusLabel tone={c.active ? 'success' : 'neutral'} label={c.active ? 'ACTIVE' : 'INACTIVE'} />
                      </td>
                      {canManage && (
                        <td className="py-2.5 px-4 text-right">
                          {c.active && (
                            <button
                              type="button"
                              onClick={() => handleDeactivate(c.chain_id)}
                              className="inline-flex items-center gap-1 rounded border px-2 py-1 text-xs cursor-pointer"
                              style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-error)' }}
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>Deactivate</span>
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

        {canManage && (
          <form onSubmit={handleCreateChain} className="lg:col-span-4 rounded-md border p-5 space-y-4" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}>
            <h2 className="text-sm font-semibold">Add On-Call Specialist Link</h2>
            <div>
              <label htmlFor="onc-spec" className="block text-xs font-medium mb-1">Specialty</label>
              <input id="onc-spec" required value={newSpecialty} onChange={(e) => setNewSpecialty(e.target.value)} className="w-full rounded border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }} />
            </div>
            <div>
              <label htmlFor="onc-staff" className="block text-xs font-medium mb-1">Specialist</label>
              <select id="onc-staff" value={newStaffId || specialists[0]?.staff_id || ''} onChange={(e) => setNewStaffId(e.target.value)} className="w-full rounded border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                {specialists.map((s) => (
                  <option key={s.staff_id} value={s.staff_id}>{s.employee_code} — {s.full_name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="onc-prio" className="block text-xs font-medium mb-1">Priority</label>
                <select id="onc-prio" value={newPriority} onChange={(e) => setNewPriority(Number(e.target.value))} className="w-full rounded border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                  <option value={1}>1 — Primary</option>
                  <option value={2}>2 — Backup</option>
                  <option value={3}>3 — Escalation</option>
                </select>
              </div>
              <div>
                <label htmlFor="onc-ward" className="block text-xs font-medium mb-1">Ward Scope</label>
                <select id="onc-ward" value={newWardId} onChange={(e) => setNewWardId(e.target.value)} className="w-full rounded border px-3 py-1.5 text-xs" style={{ borderColor: 'var(--cc-border-slate)' }}>
                  <option value="">Hospital-Wide</option>
                  {wards.map((w) => (
                    <option key={w.ward_id} value={w.ward_id}>{w.ward_id}</option>
                  ))}
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={saving || specialists.length === 0}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Adding...' : 'Activate 12h On-Call Link'}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
