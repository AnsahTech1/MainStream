import { useState } from 'react';
import { Database, Lock, LogIn, MailCheck, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import { StatusLabel } from './StatusLabel.tsx';

export function StaffLoginView() {
  const {
    firebaseUser,
    isVerifiedUser,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerification,
    refreshUserVerification,
    signOutAll,
    runSeedDemoData,
  } = useFirebaseAuth();

  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function formatFirebaseAuthError(err: unknown): string {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('auth/operation-not-allowed')) {
      return 'Email/Password sign-in is not enabled in Firebase Console yet. Enable it under Authentication > Sign-in method, or use Google Sign-In.';
    }
    if (raw.includes('auth/popup-closed-by-user')) {
      return 'Google Sign-In window was closed before completing authentication.';
    }
    if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
      return 'Invalid email or password.';
    }
    return raw;
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail(email, password, displayName);
        setNotice('Account created. A verification email has been sent; verify your email to unlock Firestore access.');
      }
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleSeedDemoData() {
    setError(null);
    setNotice(null);
    setSeeding(true);
    try {
      const res = await runSeedDemoData();
      setNotice(
        `Seeded ${res.seededCount} Firestore records (MGT-901, DOC-101, NUR-201, float nurse, demographic wards, shift rosters, on-call chains, and patients).`
      );
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setSeeding(false);
    }
  }

  // Unverified email gate
  if (firebaseUser && !isVerifiedUser) {
    return (
      <div className="max-w-lg mx-auto px-6 py-12">
        <section
          aria-labelledby="verify-email-heading"
          className="rounded-md border p-6 space-y-4"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex items-center gap-2.5">
            <MailCheck className="w-5 h-5" style={{ color: 'var(--cc-warning)' }} aria-hidden="true" />
            <h1 id="verify-email-heading" className="text-lg font-semibold" style={{ color: 'var(--cc-text-main)' }}>
              Email Verification Required
            </h1>
          </div>
          <p className="text-sm" style={{ color: 'var(--cc-text-muted)' }}>
            Signed in as <span className="font-mono-data">{firebaseUser.email}</span>. Firestore security rules require a verified email before clinical data can be read or written.
          </p>
          {notice && <StatusLabel tone="info" label={notice} />}
          {error && <StatusLabel tone="error" label={error} />}
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={refreshUserVerification}
              className="inline-flex items-center gap-1.5 rounded px-4 py-2 text-xs font-medium cursor-pointer"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>I&apos;ve Verified — Refresh</span>
            </button>
            <button
              type="button"
              onClick={async () => {
                await resendVerification();
                setNotice('Verification email resent.');
              }}
              className="rounded border px-4 py-2 text-xs font-medium cursor-pointer"
              style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
            >
              Resend Verification Email
            </button>
            <button
              type="button"
              onClick={signOutAll}
              className="rounded border px-4 py-2 text-xs font-medium cursor-pointer"
              style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-muted)' }}
            >
              Sign Out
            </button>
          </div>
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Firebase Authentication Panel */}
      <section
        aria-labelledby="staff-login-heading"
        className="lg:col-span-7 rounded-md border p-6 space-y-5"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="flex items-center justify-between border-b pb-4" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <div>
            <p className="text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
              Firebase Authentication · Internal Hospital Gateway
            </p>
            <h1 id="staff-login-heading" className="text-xl font-semibold mt-0.5" style={{ color: 'var(--cc-text-main)' }}>
              Clinic Care Staff Sign-In
            </h1>
          </div>
          <Lock className="w-5 h-5 shrink-0" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
        </div>

        {/* Mode toggle */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError(null);
            }}
            className="rounded border px-3 py-1.5 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: mode === 'signin' ? 'var(--cc-navy)' : 'var(--cc-white)',
              borderColor: mode === 'signin' ? 'var(--cc-navy)' : 'var(--cc-border-slate)',
              color: mode === 'signin' ? 'var(--cc-white)' : 'var(--cc-text-main)',
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              setError(null);
            }}
            className="rounded border px-3 py-1.5 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: mode === 'register' ? 'var(--cc-navy)' : 'var(--cc-white)',
              borderColor: mode === 'register' ? 'var(--cc-navy)' : 'var(--cc-border-slate)',
              color: mode === 'register' ? 'var(--cc-white)' : 'var(--cc-text-main)',
            }}
          >
            Register Email Account
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded border p-3 space-y-1" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: 'var(--cc-error)' }}>
            <StatusLabel tone="error" label="Authentication Error" />
            <p className="text-xs pt-1" style={{ color: 'var(--cc-error)' }}>
              {error}
            </p>
          </div>
        )}

        {notice && (
          <div role="status" className="rounded border p-3 space-y-1" style={{ backgroundColor: 'var(--cc-pale-blue)', borderColor: 'var(--cc-blue)' }}>
            <StatusLabel tone="success" label="Completed" />
            <p className="text-xs pt-1" style={{ color: 'var(--cc-text-main)' }}>
              {notice}
            </p>
          </div>
        )}

        <form onSubmit={handleEmailSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label htmlFor="staff-display-name" className="block text-xs font-medium mb-1">
                Full Name
              </label>
              <input
                id="staff-display-name"
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Dr. Samuel Okafor"
                className="w-full rounded border px-3 py-2 text-sm"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
          )}

          <div>
            <label htmlFor="staff-email" className="block text-xs font-medium mb-1">
              Work Email Address
            </label>
            <input
              id="staff-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@hospital.org"
              className="w-full rounded border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            />
          </div>

          <div>
            <label htmlFor="staff-password" className="block text-xs font-medium mb-1">
              Password
            </label>
            <input
              id="staff-password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password (min 6 characters)"
              className="w-full rounded border px-3 py-2 text-sm"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full inline-flex items-center justify-center gap-2 rounded px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
          >
            {mode === 'signin' ? (
              <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {loading
                ? 'Authenticating...'
                : mode === 'signin'
                ? 'Sign In with Email & Password'
                : 'Create Staff Account & Send Verification'}
            </span>
          </button>
        </form>

        <div className="relative py-1 flex items-center">
          <div className="flex-1 border-t" style={{ borderColor: 'var(--cc-border-slate)' }} />
          <span className="px-3 text-xs" style={{ color: 'var(--cc-text-muted)' }}>
            or
          </span>
          <div className="flex-1 border-t" style={{ borderColor: 'var(--cc-border-slate)' }} />
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={handleGoogleSignIn}
          className="w-full inline-flex items-center justify-center gap-2 rounded border px-4 py-2.5 text-sm font-medium cursor-pointer disabled:opacity-60"
          style={{
            backgroundColor: 'var(--cc-white)',
            borderColor: 'var(--cc-border-slate)',
            color: 'var(--cc-text-main)',
          }}
        >
          <span>Continue with Google Sign-In</span>
        </button>
      </section>

      {/* First-Run Firestore Initialization Panel */}
      <section
        aria-labelledby="seed-panel-heading"
        className="lg:col-span-5 rounded-md border p-6 space-y-4"
        style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="flex items-center justify-between">
          <h2 id="seed-panel-heading" className="text-base font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            First-Run Firestore Setup
          </h2>
          <Database className="w-4 h-4" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
        </div>

        <p className="text-xs leading-relaxed" style={{ color: 'var(--cc-text-muted)' }}>
          All wards, staff profiles, shift rosters, on-call chains, patients, and audit logs are stored live in Cloud Firestore—nothing is hardcoded in the UI.
        </p>

        <div className="rounded border p-3.5 space-y-2 text-xs" style={{ backgroundColor: 'var(--cc-pale-blue)', borderColor: 'var(--cc-border-slate)' }}>
          <div className="font-semibold" style={{ color: 'var(--cc-text-main)' }}>
            Initial Demo Profiles Seeded on Click
          </div>
          <ul className="space-y-1 font-mono-data" style={{ color: 'var(--cc-text-muted)' }}>
            <li>MGT-901 · MANAGEMENT · DEPT-MGMT</li>
            <li>DOC-101 · GENERAL_DOCTOR · WARD-GEN-A</li>
            <li>NUR-201 · WARD_NURSE · WARD-GEN-A</li>
            <li>NUR-202 · Float Nurse · WARD-PED-1</li>
            <li>SPC-301 / SPC-302 · Cardiology On-Call</li>
          </ul>
        </div>

        <button
          type="button"
          disabled={seeding || loading}
          onClick={handleSeedDemoData}
          className="w-full inline-flex items-center justify-center gap-2 rounded px-4 py-2.5 text-xs font-medium cursor-pointer disabled:opacity-60"
          style={{ backgroundColor: 'var(--cc-navy)', color: 'var(--cc-white)' }}
        >
          <Database className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{seeding ? 'Populating Cloud Firestore...' : 'Seed Demo Data'}</span>
        </button>

        <div className="pt-3 border-t flex items-start gap-2" style={{ borderColor: 'var(--cc-border-slate)' }}>
          <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
          <p className="text-xs leading-relaxed" style={{ color: 'var(--cc-text-muted)' }}>
            Clicking Seed Demo Data signs in with your verified Google Management account (if not already signed in) and writes initial records directly to Cloud Firestore with zero hardcoded passwords.
          </p>
        </div>
      </section>
    </div>
  );
}
