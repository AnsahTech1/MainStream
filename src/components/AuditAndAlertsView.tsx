import { useMemo, useState } from 'react';
import { BellRing, Check, FileSearch, Lock } from 'lucide-react';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import { acknowledgeSupervisorAlert, revokeBreakGlassGrant } from '../services/firestoreService.ts';
import { StatusLabel } from './StatusLabel.tsx';

export function AuditAndAlertsView() {
  const {
    activeStaff,
    permissions,
    alerts,
    breakGlassGrants,
    auditLogs,
    wards,
    staffList,
    policies,
    dataLoading,
  } = useFirebaseAuth();

  const canViewAudit = permissions.includes('audit:view');
  const canSupervise = permissions.includes('break_glass:supervise');

  const [page, setPage] = useState(1);
  const pageSize = 20;

  // Filters
  const [filterStaffId, setFilterStaffId] = useState('');
  const [filterMrn, setFilterMrn] = useState('');
  const [filterAction, setFilterAction] = useState('');
  const [filterWard, setFilterWard] = useState('');
  const [filterEmergencyOnly, setFilterEmergencyOnly] = useState(false);
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');

  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const staffById = useMemo(() => {
    const map = new Map<string, (typeof staffList)[number]>();
    for (const s of staffList) map.set(s.staff_id, s);
    return map;
  }, [staffList]);

  const grantById = useMemo(() => {
    const map = new Map<string, (typeof breakGlassGrants)[number]>();
    for (const g of breakGlassGrants) map.set(g.grant_id, g);
    return map;
  }, [breakGlassGrants]);

  const enrichedAlerts = useMemo(() => {
    return alerts.map((a) => {
      const grant = grantById.get(a.grant_id);
      const requester = grant ? staffById.get(grant.staff_id) : undefined;
      return {
        ...a,
        requester_name: requester?.full_name || grant?.staff_id || 'Clinical Staff',
        target_mrn: grant?.target_mrn || '',
        target_ward_id: grant?.target_ward_id || '',
        reason: grant?.reason || '',
        grant_revoked_at: grant?.revoked_at || null,
      };
    });
  }, [alerts, grantById, staffById]);

  const filteredLogs = useMemo(() => {
    const mrnNeedle = filterMrn.trim().toLowerCase();
    const actionNeedle = filterAction.trim().toLowerCase();
    const startIso = filterStartDate ? new Date(filterStartDate).toISOString() : '';
    const endIso = filterEndDate ? new Date(`${filterEndDate}T23:59:59Z`).toISOString() : '';

    return auditLogs
      .filter((entry) => {
        if (filterStaffId && entry.staff_id !== filterStaffId) return false;
        if (
          mrnNeedle &&
          !(entry.target_mrn || '').toLowerCase().includes(mrnNeedle) &&
          !(entry.patient_mrn || '').toLowerCase().includes(mrnNeedle)
        ) {
          return false;
        }
        if (actionNeedle && !entry.action.toLowerCase().includes(actionNeedle)) return false;
        if (filterWard && entry.ward_id !== filterWard) return false;
        if (filterEmergencyOnly && !entry.emergency_override) return false;
        if (startIso && entry.timestamp < startIso) return false;
        if (endIso && entry.timestamp > endIso) return false;
        return true;
      })
      .map((entry) => {
        const stf = entry.staff_id ? staffById.get(entry.staff_id) : undefined;
        return {
          ...entry,
          staff_name: stf?.full_name || entry.staff_name || null,
          staff_role: stf?.role || entry.staff_role || null,
        };
      });
  }, [
    auditLogs,
    filterStaffId,
    filterMrn,
    filterAction,
    filterWard,
    filterEmergencyOnly,
    filterStartDate,
    filterEndDate,
    staffById,
  ]);

  const total = filteredLogs.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedLogs = filteredLogs.slice((safePage - 1) * pageSize, safePage * pageSize);

  async function handleAcknowledgeAlert(alertId: string, grantId: string) {
    if (!activeStaff) return;
    setBusyId(alertId);
    setError(null);
    try {
      await acknowledgeSupervisorAlert(alertId, grantId, activeStaff.staff_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge alert.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRevokeFromAlert(grantId: string, targetMrn: string, targetWardId: string) {
    if (!activeStaff) return;
    setBusyId(grantId);
    setError(null);
    try {
      await revokeBreakGlassGrant(
        grantId,
        targetMrn,
        targetWardId,
        activeStaff.staff_id,
        'Revoked via supervisor alert inbox'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to revoke break-glass grant.');
    } finally {
      setBusyId(null);
    }
  }

  if (!canViewAudit) {
    return (
      <div
        role="alert"
        className="rounded-md border p-6 space-y-2"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}
      >
        <StatusLabel tone="error" label="403 Forbidden · Supervisor Role Required" />
        <p className="text-sm" style={{ color: 'var(--cc-text-main)' }}>
          Audit logs and supervisor Matron alerts are restricted to authorized MANAGEMENT supervisors.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            Supervisor Alerts &amp; Immutable Audit Ledger
          </h1>
          <p className="text-sm mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
            Append-only Firestore audit trail enforced by security rules (retention policy: {policies.audit_retention_days} days).
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Append-Only · Updates &amp; Deletes Prohibited</span>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded border p-3 flex items-center gap-3" style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}>
          <StatusLabel tone="error" label="Error" />
          <span className="text-sm" style={{ color: 'var(--cc-error)' }}>
            {error}
          </span>
        </div>
      )}

      {/* Supervisor Alert Inbox */}
      {canSupervise && (
        <section
          aria-labelledby="supervisor-alerts-heading"
          className="rounded-md border overflow-hidden"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--cc-border-slate)' }}>
            <div className="flex items-center gap-2">
              <BellRing className="w-4 h-4" style={{ color: 'var(--cc-warning)' }} aria-hidden="true" />
              <h2 id="supervisor-alerts-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                Break-Glass Supervisor / Matron Alert Deliveries
              </h2>
            </div>
            <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
              {enrichedAlerts.length} alerts
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                  <th className="py-2.5 px-4 font-medium">Attempted At</th>
                  <th className="py-2.5 px-4 font-medium">Requester &amp; Target</th>
                  <th className="py-2.5 px-4 font-medium">Reason</th>
                  <th className="py-2.5 px-4 font-medium">Delivery Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Supervisor Actions</th>
                </tr>
              </thead>
              <tbody>
                {enrichedAlerts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                      No break-glass supervisor alerts recorded in Firestore yet.
                    </td>
                  </tr>
                ) : (
                  enrichedAlerts.map((a) => (
                    <tr key={a.alert_id} className="border-t" style={{ borderColor: 'var(--cc-border-slate)' }}>
                      <td className="py-2.5 px-4 font-mono-data" style={{ color: 'var(--cc-text-main)' }}>
                        {new Date(a.attempted_at).toLocaleString()}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium" style={{ color: 'var(--cc-text-main)' }}>
                          {a.requester_name}
                        </div>
                        <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                          {a.target_mrn || '—'} · {a.target_ward_id || '—'}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 max-w-xs" style={{ color: 'var(--cc-text-main)' }}>
                        <div>{a.reason || 'Emergency break-glass notification'}</div>
                        {a.error_detail && (
                          <div className="mt-1 font-medium" style={{ color: 'var(--cc-error)' }}>
                            {a.error_detail}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        <StatusLabel
                          tone={a.delivery_status === 'DELIVERED' ? 'success' : 'error'}
                          label={a.delivery_status === 'DELIVERED' ? 'DELIVERED' : 'FAILED'}
                        />
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-2">
                          {a.acknowledged_at ? (
                            <StatusLabel tone="info" label="Acknowledged" />
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === a.alert_id}
                              onClick={() => handleAcknowledgeAlert(a.alert_id, a.grant_id)}
                              className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-50"
                              style={{ borderColor: 'var(--cc-blue)', color: 'var(--cc-blue)' }}
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              <span>Acknowledge</span>
                            </button>
                          )}
                          {!a.grant_revoked_at && a.target_mrn && a.target_ward_id && (
                            <button
                              type="button"
                              disabled={busyId === a.grant_id}
                              onClick={() => handleRevokeFromAlert(a.grant_id, a.target_mrn, a.target_ward_id)}
                              className="rounded border px-2.5 py-1 text-xs font-medium cursor-pointer disabled:opacity-50"
                              style={{ borderColor: 'var(--cc-error)', color: 'var(--cc-error)' }}
                            >
                              Revoke Grant
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Searchable Paginated Audit Log Viewer */}
      <section
        aria-labelledby="audit-search-heading"
        className="rounded-md border overflow-hidden"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="p-5 border-b space-y-4" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileSearch className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
              <h2 id="audit-search-heading" className="text-sm font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                Audit Event Search
              </h2>
            </div>
            <span className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
              {total} matching events · {pageSize}/page (max 50)
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label htmlFor="aud-staff" className="block text-xs font-medium mb-1" style={{ color: 'var(--cc-text-muted)' }}>
                Staff Member
              </label>
              <select
                id="aud-staff"
                value={filterStaffId}
                onChange={(e) => {
                  setFilterStaffId(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border px-2.5 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
              >
                <option value="">All Staff</option>
                {staffList.map((s) => (
                  <option key={s.staff_id} value={s.staff_id}>
                    {s.employee_code} — {s.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="aud-mrn" className="block text-xs font-medium mb-1" style={{ color: 'var(--cc-text-muted)' }}>
                Patient MRN
              </label>
              <input
                id="aud-mrn"
                value={filterMrn}
                onChange={(e) => {
                  setFilterMrn(e.target.value);
                  setPage(1);
                }}
                placeholder="Filter by MRN"
                className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
              />
            </div>

            <div>
              <label htmlFor="aud-action" className="block text-xs font-medium mb-1" style={{ color: 'var(--cc-text-muted)' }}>
                Action Contains
              </label>
              <input
                id="aud-action"
                value={filterAction}
                onChange={(e) => {
                  setFilterAction(e.target.value);
                  setPage(1);
                }}
                placeholder="e.g. BREAK_GLASS, DENIED, PRINT"
                className="w-full rounded border px-2.5 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
              />
            </div>

            <div>
              <label htmlFor="aud-ward" className="block text-xs font-medium mb-1" style={{ color: 'var(--cc-text-muted)' }}>
                Ward / Department
              </label>
              <select
                id="aud-ward"
                value={filterWard}
                onChange={(e) => {
                  setFilterWard(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border px-2.5 py-1.5 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
              >
                <option value="">All Wards</option>
                {wards.map((w) => (
                  <option key={w.ward_id} value={w.ward_id}>
                    {w.ward_id}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="aud-start" className="block text-xs font-medium mb-1" style={{ color: 'var(--cc-text-muted)' }}>
                From Date
              </label>
              <input
                id="aud-start"
                type="date"
                value={filterStartDate}
                onChange={(e) => {
                  setFilterStartDate(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
              />
            </div>

            <div>
              <label htmlFor="aud-end" className="block text-xs font-medium mb-1" style={{ color: 'var(--cc-text-muted)' }}>
                To Date
              </label>
              <input
                id="aud-end"
                type="date"
                value={filterEndDate}
                onChange={(e) => {
                  setFilterEndDate(e.target.value);
                  setPage(1);
                }}
                className="w-full rounded border px-2.5 py-1.5 text-xs font-mono-data"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
              />
            </div>

            <div className="flex items-end pb-1.5 sm:col-span-2">
              <label className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--cc-text-main)' }}>
                <input
                  type="checkbox"
                  checked={filterEmergencyOnly}
                  onChange={(e) => {
                    setFilterEmergencyOnly(e.target.checked);
                    setPage(1);
                  }}
                />
                <span>Emergency Break-Glass Overrides Only</span>
              </label>
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}>
                <th className="py-2.5 px-4 font-medium">Timestamp (UTC)</th>
                <th className="py-2.5 px-4 font-medium">Actor</th>
                <th className="py-2.5 px-4 font-medium">Action &amp; Outcome</th>
                <th className="py-2.5 px-4 font-medium">MRN / Ward</th>
                <th className="py-2.5 px-4 font-medium">Reason &amp; Correlation</th>
              </tr>
            </thead>
            <tbody>
              {dataLoading ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                    Querying Firestore audit ledger...
                  </td>
                </tr>
              ) : pagedLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 px-4 text-center" style={{ color: 'var(--cc-text-muted)' }}>
                    No audit entries matched the search criteria.
                  </td>
                </tr>
              ) : (
                pagedLogs.map((entry) => {
                  const tone =
                    entry.outcome === 'DENY' || entry.outcome === 'ERROR'
                      ? 'error'
                      : entry.emergency_override
                      ? 'warning'
                      : entry.outcome === 'ALLOW'
                      ? 'success'
                      : 'info';

                  return (
                    <tr
                      key={entry.audit_id}
                      className="border-t"
                      style={{
                        borderColor: 'var(--cc-border-slate)',
                        backgroundColor: entry.emergency_override ? 'var(--cc-pale-blue)' : 'var(--cc-white)',
                      }}
                    >
                      <td className="py-2.5 px-4 font-mono-data whitespace-nowrap" style={{ color: 'var(--cc-text-main)' }}>
                        {entry.timestamp}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium" style={{ color: 'var(--cc-text-main)' }}>
                          {entry.staff_name || entry.patient_mrn || entry.actor_type}
                        </div>
                        <div className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                          {entry.staff_role || entry.actor_type}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 space-y-1">
                        <div className="font-mono-data font-medium" style={{ color: 'var(--cc-text-main)' }}>
                          {entry.action}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <StatusLabel tone={tone} label={entry.outcome} />
                          {entry.emergency_override && <StatusLabel tone="warning" label="Break-Glass Override" />}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 font-mono-data">
                        <div style={{ color: 'var(--cc-text-main)' }}>{entry.target_mrn || '—'}</div>
                        <div style={{ color: 'var(--cc-text-muted)' }}>{entry.ward_id || '—'}</div>
                      </td>
                      <td className="py-2.5 px-4 max-w-sm">
                        {entry.reason && (
                          <div style={{ color: 'var(--cc-text-main)' }}>{entry.reason}</div>
                        )}
                        <div className="font-mono-data mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
                          {entry.request_correlation_id}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div
          className="px-5 py-3 border-t flex items-center justify-between text-xs"
          style={{ borderColor: 'var(--cc-border-slate)', backgroundColor: 'var(--cc-slate-surface)' }}
        >
          <span className="font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
            Page {safePage} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded border px-3 py-1 font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded border px-3 py-1 font-medium cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
