import { useState } from 'react';
import {
  Building2,
  CalendarClock,
  FileSearch,
  LogOut,
  PhoneCall,
  ShieldAlert,
  Terminal,
} from 'lucide-react';
import { AuditAndAlertsView } from './components/AuditAndAlertsView.tsx';
import { IntegrationContractsView } from './components/IntegrationContractsView.tsx';
import { OnCallManager } from './components/OnCallManager.tsx';
import { PatientPortalSurface } from './components/PatientPortalSurface.tsx';
import { PatientsAndWardsView } from './components/PatientsAndWardsView.tsx';
import { RosterDashboard } from './components/RosterDashboard.tsx';
import { StaffLoginView } from './components/StaffLoginView.tsx';
import { StatusLabel } from './components/StatusLabel.tsx';
import { WardAccessAndBreakGlass } from './components/WardAccessAndBreakGlass.tsx';
import { useFirebaseAuth } from './context/FirebaseAuthContext.tsx';

type AudienceSurface = 'internal' | 'portal';
type InternalSection = 'roster' | 'oncall' | 'access' | 'audit' | 'patients' | 'contracts';

const NAV_ITEMS: Array<{
  id: InternalSection;
  label: string;
  icon: typeof CalendarClock;
}> = [
  { id: 'roster', label: 'Workforce Roster', icon: CalendarClock },
  { id: 'oncall', label: 'On-Call Chains', icon: PhoneCall },
  { id: 'access', label: 'Ward Access & Break-Glass', icon: ShieldAlert },
  { id: 'audit', label: 'Audit & Alerts', icon: FileSearch },
  { id: 'patients', label: 'Patients & Wards', icon: Building2 },
  { id: 'contracts', label: 'Track 2–5 Contracts', icon: Terminal },
];

export default function App() {
  const {
    authReady,
    firebaseUser,
    isVerifiedUser,
    activeStaff,
    activeShifts,
    signOutAll,
  } = useFirebaseAuth();

  const [surface, setSurface] = useState<AudienceSurface>('internal');
  const [section, setSection] = useState<InternalSection>('roster');

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'var(--cc-slate-surface)', color: 'var(--cc-text-main)' }}>
      {/* Top Bar — Enforces Primary Navy (#111827) and clean 3-zone structure */}
      <header
        className="border-b px-6 py-3 flex flex-wrap items-center justify-between gap-6"
        style={{ backgroundColor: 'var(--cc-navy)', borderColor: 'var(--cc-border-slate)', color: 'var(--cc-white)' }}
      >
        <span className="text-base font-semibold tracking-tight whitespace-nowrap shrink-0" style={{ color: 'var(--cc-white)' }}>
          Clinic Care
        </span>

        {/* Surface Isolation Selector */}
        <nav aria-label="Application Surface" className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSurface('internal')}
            className="rounded px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 border"
            style={{
              backgroundColor: surface === 'internal' ? 'var(--cc-blue)' : 'transparent',
              borderColor: surface === 'internal' ? 'var(--cc-bright-blue)' : 'var(--cc-text-muted)',
              color: 'var(--cc-white)',
            }}
          >
            Internal Clinical Operations
          </button>
          <button
            type="button"
            onClick={() => setSurface('portal')}
            className="rounded px-3 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 border"
            style={{
              backgroundColor: surface === 'portal' ? 'var(--cc-blue)' : 'transparent',
              borderColor: surface === 'portal' ? 'var(--cc-bright-blue)' : 'var(--cc-text-muted)',
              color: 'var(--cc-white)',
            }}
          >
            Public Patient Portal
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {surface === 'internal' && activeStaff ? (
            <div className="flex items-center gap-3">
              <span className="text-xs font-mono-data hidden sm:inline whitespace-nowrap" style={{ color: 'var(--cc-pale-blue)' }}>
                {activeStaff.employee_code} · {activeStaff.role}
              </span>
              <button
                type="button"
                onClick={signOutAll}
                className="inline-flex items-center gap-1 rounded border px-2.5 py-1 text-xs font-medium cursor-pointer whitespace-nowrap"
                style={{ borderColor: 'var(--cc-text-muted)', color: 'var(--cc-white)' }}
              >
                <LogOut className="w-3 h-3" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <span className="text-xs whitespace-nowrap" style={{ color: 'var(--cc-border-slate)' }}>
              {surface === 'internal' ? 'Firebase Clinical Gateway' : 'External Patient Portal'}
            </span>
          )}
        </div>
      </header>

      {/* Main Content */}
      {surface === 'portal' ? (
        <main className="flex-1">
          <PatientPortalSurface />
        </main>
      ) : !authReady ? (
        <main className="flex-1">
          <div className="max-w-md mx-auto py-16 text-center text-sm" style={{ color: 'var(--cc-text-muted)' }}>
            Initializing Firebase Authentication...
          </div>
        </main>
      ) : !firebaseUser || !isVerifiedUser ? (
        <main className="flex-1">
          <StaffLoginView />
        </main>
      ) : !activeStaff ? (
        <main className="flex-1">
          <div className="max-w-lg mx-auto px-6 py-14">
            <section
              className="rounded-md border p-6 space-y-4"
              style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
            >
              <StatusLabel tone="warning" label="Staff Profile Not Registered" />
              <h1 className="text-lg font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                No Hospital Staff Record Linked to {firebaseUser.email}
              </h1>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--cc-text-muted)' }}>
                Your Firebase account is verified, but no matching document exists in the Firestore <code className="font-mono-data">staff</code> collection.
                Ask Clinical Management to add your work email under <strong>Workforce Roster → Staff Directory</strong>, or switch to the Public Patient Portal if you are a patient.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setSurface('portal')}
                  className="rounded px-4 py-2 text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
                >
                  Open Public Patient Portal
                </button>
                <button
                  type="button"
                  onClick={signOutAll}
                  className="rounded border px-4 py-2 text-xs font-medium cursor-pointer"
                  style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
                >
                  Sign Out
                </button>
              </div>
            </section>
          </div>
        </main>
      ) : (
        <div className="flex-1 flex flex-col lg:flex-row">
          {/* Sidebar Navigation */}
          <aside
            aria-label="Clinical Operations Navigation"
            className="w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r p-4 flex flex-col justify-between gap-6"
            style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
          >
            <div className="space-y-4">
              {/* Authenticated Caller Summary */}
              <div className="rounded border p-3 space-y-1.5" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: 'var(--cc-border-slate)' }}>
                <div className="text-xs font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                  {activeStaff.full_name}
                </div>
                <div className="text-xs font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
                  {activeStaff.role} · {activeStaff.assigned_ward_id}
                </div>
                <div className="pt-1">
                  <StatusLabel
                    tone={activeShifts.length > 0 ? 'success' : 'error'}
                    label={activeShifts.length > 0 ? 'Active Shift' : 'No Active Shift'}
                  />
                </div>
              </div>

              <nav className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSection(item.id)}
                      className="w-full flex items-center gap-2.5 rounded px-3 py-2 text-xs font-medium text-left cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: active ? 'var(--cc-pale-blue)' : 'transparent',
                        color: active ? 'var(--cc-blue)' : 'var(--cc-text-main)',
                      }}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>

            <div className="pt-4 border-t text-xs space-y-1" style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-muted)' }}>
              <div>Authenticated Email</div>
              <div className="font-mono-data truncate" style={{ color: 'var(--cc-text-main)' }}>
                {firebaseUser.email}
              </div>
            </div>
          </aside>

          {/* Main Workspace Viewport */}
          <main className="flex-1 p-6 lg:p-8 max-w-7xl w-full">
            {section === 'roster' && <RosterDashboard />}
            {section === 'oncall' && <OnCallManager />}
            {section === 'access' && <WardAccessAndBreakGlass />}
            {section === 'audit' && <AuditAndAlertsView />}
            {section === 'patients' && <PatientsAndWardsView />}
            {section === 'contracts' && <IntegrationContractsView />}
          </main>
        </div>
      )}
    </div>
  );
}
