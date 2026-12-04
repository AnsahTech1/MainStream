import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Lock, LogIn, LogOut, MailCheck, RefreshCw, ShieldCheck, UserPlus } from 'lucide-react';
import { useFirebaseAuth } from '../context/FirebaseAuthContext.tsx';
import {
  fetchMyPatientPortalProfile,
  updateMyPatientPortalFields,
  type PatientPortalProfileDoc,
} from '../services/firestoreService.ts';
import { StatusLabel } from './StatusLabel.tsx';

export function PatientPortalSurface() {
  const {
    authReady,
    firebaseUser,
    isVerifiedUser,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerification,
    refreshUserVerification,
    signOutAll,
  } = useFirebaseAuth();

  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');

  const [profile, setProfile] = useState<PatientPortalProfileDoc | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [allergiesDraft, setAllergiesDraft] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const loadPortalProfile = useCallback(async (uid: string) => {
    setProfileLoading(true);
    setError(null);
    try {
      const doc = await fetchMyPatientPortalProfile(uid);
      setProfile(doc);
      if (doc) {
        setPhoneDraft(doc.phone);
        setAllergiesDraft(doc.allergies);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch patient portal profile.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && firebaseUser && isVerifiedUser) {
      void loadPortalProfile(firebaseUser.uid);
    } else {
      setProfile(null);
    }
  }, [authReady, firebaseUser, isVerifiedUser, loadPortalProfile]);

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setAuthLoading(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await registerWithEmail(email, password, displayName);
        setFeedback({
          tone: 'success',
          text: 'Account created. Verify your email address to unlock your isolated patient portal profile.',
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleGoogleSignIn() {
    setError(null);
    setAuthLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSaveSelfService(e: React.FormEvent) {
    e.preventDefault();
    if (!firebaseUser || !profile) return;
    setFeedback(null);
    try {
      await updateMyPatientPortalFields(firebaseUser.uid, profile.mrn, {
        phone: phoneDraft.trim(),
        allergies: allergiesDraft.trim() || 'None reported',
      });
      await loadPortalProfile(firebaseUser.uid);
      setFeedback({ tone: 'success', text: 'Contact phone and allergy notes saved to Firestore.' });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Update failed.',
      });
    }
  }

  async function handleTestLockedFieldEnforcement() {
    if (!firebaseUser || !profile) return;
    setFeedback(null);
    try {
      await updateMyPatientPortalFields(firebaseUser.uid, profile.mrn, {
        dob: '1999-01-01',
        sex: 'OTHER',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text:
          err instanceof Error
            ? `Firestore security rules blocked protected edit: ${err.message}`
            : 'Firestore security rules blocked protected edit.',
      });
    }
  }

  return (
    <div className="max-w-3xl mx-auto px-6 py-10 space-y-6">
      <div
        className="rounded-md border p-4 flex flex-wrap items-center justify-between gap-4"
        style={{ backgroundColor: 'var(--cc-pale-blue)', borderColor: 'var(--cc-border-slate)' }}
      >
        <div className="flex items-start gap-3">
          <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
          <div>
            <h1 className="text-base font-semibold" style={{ color: 'var(--cc-text-main)' }}>
              Clinic Care Public Patient Portal
            </h1>
            <p className="text-xs mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
              Isolated patient collection (<code className="font-mono-data">patient_portal_profiles/&#123;uid&#125;</code>) enforced by Firebase Auth &amp; Firestore security rules.
            </p>
          </div>
        </div>
        {firebaseUser && (
          <button
            type="button"
            onClick={signOutAll}
            className="inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium cursor-pointer"
            style={{
              backgroundColor: 'var(--cc-white)',
              borderColor: 'var(--cc-border-slate)',
              color: 'var(--cc-text-main)',
            }}
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border p-3.5 flex items-center gap-3"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-error)' }}
        >
          <StatusLabel tone="error" label="Portal Error" />
          <span className="text-xs" style={{ color: 'var(--cc-error)' }}>
            {error}
          </span>
        </div>
      )}

      {!firebaseUser ? (
        <section
          aria-labelledby="portal-auth-heading"
          className="rounded-md border p-6 space-y-5"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex items-center justify-between border-b pb-3" style={{ borderColor: 'var(--cc-border-slate)' }}>
            <div>
              <h2 id="portal-auth-heading" className="text-base font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                Patient Portal Sign-In (Firebase Auth)
              </h2>
              <p className="text-xs mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
                Sign in with your verified email or Google account to view your verified hospital identity record.
              </p>
            </div>
            <KeyRound className="w-5 h-5" style={{ color: 'var(--cc-blue)' }} aria-hidden="true" />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMode('signin')}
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
              onClick={() => setMode('register')}
              className="rounded border px-3 py-1.5 text-xs font-medium cursor-pointer"
              style={{
                backgroundColor: mode === 'register' ? 'var(--cc-navy)' : 'var(--cc-white)',
                borderColor: mode === 'register' ? 'var(--cc-navy)' : 'var(--cc-border-slate)',
                color: mode === 'register' ? 'var(--cc-white)' : 'var(--cc-text-main)',
              }}
            >
              Register Patient Account
            </button>
          </div>

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="portal-reg-name" className="block text-xs font-medium mb-1">
                  Full Name
                </label>
                <input
                  id="portal-reg-name"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full rounded border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
            )}
            <div>
              <label htmlFor="portal-email" className="block text-xs font-medium mb-1">
                Email Address
              </label>
              <input
                id="portal-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>
            <div>
              <label htmlFor="portal-password" className="block text-xs font-medium mb-1">
                Password
              </label>
              <input
                id="portal-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded border px-3 py-2 text-xs"
                style={{ borderColor: 'var(--cc-border-slate)' }}
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full inline-flex items-center justify-center gap-2 rounded px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
            >
              {mode === 'signin' ? <LogIn className="w-3.5 h-3.5" /> : <UserPlus className="w-3.5 h-3.5" />}
              <span>{authLoading ? 'Authenticating...' : mode === 'signin' ? 'Sign In with Email' : 'Register & Verify Email'}</span>
            </button>
          </form>

          <button
            type="button"
            disabled={authLoading}
            onClick={handleGoogleSignIn}
            className="w-full rounded border px-4 py-2 text-xs font-medium cursor-pointer disabled:opacity-60"
            style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-main)' }}
          >
            Continue with Google Sign-In
          </button>
        </section>
      ) : !isVerifiedUser ? (
        <section
          className="rounded-md border p-6 space-y-4"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex items-center gap-2">
            <MailCheck className="w-5 h-5" style={{ color: 'var(--cc-warning)' }} aria-hidden="true" />
            <h2 className="text-base font-semibold">Email Verification Required</h2>
          </div>
          <p className="text-xs" style={{ color: 'var(--cc-text-muted)' }}>
            Verify <span className="font-mono-data">{firebaseUser.email}</span> before accessing your patient portal profile.
          </p>
          <div className="flex flex-wrap gap-3">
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
              onClick={resendVerification}
              className="rounded border px-4 py-2 text-xs font-medium cursor-pointer"
              style={{ borderColor: 'var(--cc-border-slate)' }}
            >
              Resend Verification Email
            </button>
          </div>
        </section>
      ) : profileLoading ? (
        <div
          className="rounded-md border p-8 text-center text-xs"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-muted)' }}
        >
          Loading isolated patient portal profile from Firestore...
        </div>
      ) : !profile ? (
        <section
          className="rounded-md border p-6 space-y-3"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <StatusLabel tone="info" label="Portal Profile Not Linked Yet" />
          <p className="text-xs leading-relaxed" style={{ color: 'var(--cc-text-main)' }}>
            No record exists at <code className="font-mono-data">patient_portal_profiles/{firebaseUser.uid}</code> yet.
            Hospital reception or clinical management must verify your identity and link your Firebase UID under{' '}
            <strong>Patients &amp; Wards</strong> (or click <strong>Seed Demo Data</strong> on the staff login screen to link the current account).
          </p>
          <div className="rounded border p-3 text-xs font-mono-data" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: 'var(--cc-border-slate)' }}>
            Your Verified Firebase UID: {firebaseUser.uid}
          </div>
        </section>
      ) : (
        <section
          aria-labelledby="portal-profile-heading"
          className="rounded-md border p-6 space-y-5"
          style={{ backgroundColor: 'var(--cc-white)', borderColor: 'var(--cc-border-slate)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--cc-border-slate)' }}>
            <div>
              <h2 id="portal-profile-heading" className="text-base font-semibold" style={{ color: 'var(--cc-text-main)' }}>
                {profile.full_name}
              </h2>
              <p className="text-xs font-mono-data mt-0.5" style={{ color: 'var(--cc-text-muted)' }}>
                MRN: {profile.mrn} · Updated {new Date(profile.updatedAt).toLocaleString()}
              </p>
            </div>
            <StatusLabel tone={profile.verified ? 'success' : 'warning'} label={profile.verified ? 'Verified Identity' : 'Unverified'} />
          </div>

          {/* Read-only Protected Identity Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded border p-4" style={{ backgroundColor: 'var(--cc-slate-surface)', borderColor: 'var(--cc-border-slate)' }}>
            <div>
              <div className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Date of Birth (Locked)</span>
              </div>
              <div className="text-sm font-mono-data font-medium mt-1">{profile.dob}</div>
            </div>
            <div>
              <div className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Biological Sex (Locked)</span>
              </div>
              <div className="text-sm font-mono-data font-medium mt-1">{profile.sex}</div>
            </div>
            <div>
              <div className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: 'var(--cc-text-muted)' }}>
                <Lock className="w-3 h-3" aria-hidden="true" />
                <span>Blood Group</span>
              </div>
              <div className="text-sm font-mono-data font-medium mt-1">{profile.blood_group || 'Not Recorded'}</div>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              className="rounded border p-3"
              style={{
                backgroundColor: 'var(--cc-slate-surface)',
                borderColor: feedback.tone === 'success' ? 'var(--cc-success)' : 'var(--cc-error)',
              }}
            >
              <StatusLabel tone={feedback.tone} label={feedback.tone === 'success' ? 'Saved' : 'Blocked by Firestore Rules'} />
              <p className="text-xs mt-1" style={{ color: 'var(--cc-text-main)' }}>
                {feedback.text}
              </p>
            </div>
          )}

          {/* Editable Self-Service Fields */}
          <form onSubmit={handleSaveSelfService} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="self-phone" className="block text-xs font-medium mb-1">
                  Contact Phone (Editable)
                </label>
                <input
                  id="self-phone"
                  required
                  value={phoneDraft}
                  onChange={(e) => setPhoneDraft(e.target.value)}
                  className="w-full rounded border px-3 py-2 text-xs font-mono-data"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
              <div>
                <label htmlFor="self-allergies" className="block text-xs font-medium mb-1">
                  Reported Allergies (Editable)
                </label>
                <input
                  id="self-allergies"
                  value={allergiesDraft}
                  onChange={(e) => setAllergiesDraft(e.target.value)}
                  className="w-full rounded border px-3 py-2 text-xs"
                  style={{ borderColor: 'var(--cc-border-slate)' }}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="submit"
                className="rounded px-4 py-2 text-xs font-medium cursor-pointer"
                style={{ backgroundColor: 'var(--cc-blue)', color: 'var(--cc-white)' }}
              >
                Save Contact &amp; Allergy Updates
              </button>

              <button
                type="button"
                onClick={handleTestLockedFieldEnforcement}
                className="rounded border px-3 py-2 text-xs font-medium cursor-pointer"
                style={{ borderColor: 'var(--cc-border-slate)', color: 'var(--cc-text-muted)' }}
              >
                Test Locked DOB/Sex Guardrail (Firestore Rules)
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
