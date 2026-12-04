import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import type {
  AlertDeliveryRecord,
  AuditLogEntry,
  BreakGlassGrant,
  DepartmentWard,
  OnCallChainEntry,
  PatientRecord,
  Permission,
  RosterPolicyMap,
  ShiftRosterEntry,
  ShiftTemplate,
  StaffMember,
} from '../../shared/contracts.ts';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase.ts';
import { seedDemoDataToFirestore } from '../services/demoSeed.ts';
import {
  subscribeAlertDeliveries,
  subscribeAuditLogs,
  subscribeBreakGlassGrants,
  subscribeOnCallChains,
  subscribePatients,
  subscribeRosterPolicies,
  subscribeShiftRosters,
  subscribeShiftTemplates,
  subscribeStaff,
  subscribeWards,
  writeAuditLog,
} from '../services/firestoreService.ts';
import { ROLE_PERMISSIONS } from '../services/rbacEngine.ts';

interface FirebaseAuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  isVerifiedUser: boolean;
  isBootstrappedAdmin: boolean;
  activeStaff: StaffMember | null;
  permissions: Permission[];
  wards: DepartmentWard[];
  staffList: StaffMember[];
  templates: ShiftTemplate[];
  shifts: ShiftRosterEntry[];
  activeShifts: ShiftRosterEntry[];
  onCallChains: OnCallChainEntry[];
  policies: RosterPolicyMap;
  patients: (PatientRecord & { chart_summary: string })[];
  breakGlassGrants: BreakGlassGrant[];
  activeBreakGlassGrants: BreakGlassGrant[];
  alerts: AlertDeliveryRecord[];
  auditLogs: AuditLogEntry[];
  dataLoading: boolean;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  refreshUserVerification: () => Promise<void>;
  signOutAll: () => Promise<void>;
  runSeedDemoData: () => Promise<{ seededCount: number }>;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

const DEFAULT_POLICIES: RosterPolicyMap = {
  min_rest_hours: 11,
  max_consecutive_nights: 3,
  break_glass_max_minutes: 120,
  audit_retention_days: 2555,
};

export function FirebaseAuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [dataLoading, setDataLoading] = useState(false);

  const [wards, setWards] = useState<DepartmentWard[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [shifts, setShifts] = useState<ShiftRosterEntry[]>([]);
  const [onCallChains, setOnCallChains] = useState<OnCallChainEntry[]>([]);
  const [policies, setPolicies] = useState<RosterPolicyMap>(DEFAULT_POLICIES);
  const [patients, setPatients] = useState<(PatientRecord & { chart_summary: string })[]>([]);
  const [breakGlassGrants, setBreakGlassGrants] = useState<BreakGlassGrant[]>([]);
  const [alerts, setAlerts] = useState<AlertDeliveryRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const isVerifiedUser = Boolean(firebaseUser && firebaseUser.emailVerified);
  const isBootstrappedAdmin = Boolean(
    isVerifiedUser && firebaseUser?.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );

  // Attach real-time Firestore listeners only when auth is ready and email is verified
  useEffect(() => {
    if (!authReady || !firebaseUser || !firebaseUser.emailVerified) {
      setWards([]);
      setStaffList([]);
      setTemplates([]);
      setShifts([]);
      setOnCallChains([]);
      setPatients([]);
      setBreakGlassGrants([]);
      setAlerts([]);
      setAuditLogs([]);
      return;
    }

    const scope = {
      isAdmin: isBootstrappedAdmin,
      uid: firebaseUser.uid,
      email: (firebaseUser.email || '').toLowerCase(),
    };

    let cancelled = false;
    const unsubs: Array<() => void> = [];
    setDataLoading(true);

    if (isBootstrappedAdmin) {
      unsubs.push(
        subscribeWards(setWards, scope),
        subscribeStaff(setStaffList, scope),
        subscribeShiftTemplates(setTemplates, scope),
        subscribeShiftRosters(setShifts, scope),
        subscribeOnCallChains(setOnCallChains, scope),
        subscribeRosterPolicies(setPolicies, scope),
        subscribePatients(setPatients, scope),
        subscribeBreakGlassGrants(setBreakGlassGrants, scope),
        subscribeAlertDeliveries(setAlerts, scope),
        subscribeAuditLogs(setAuditLogs, scope)
      );
      setDataLoading(false);
    } else {
      // Check if verified user is a registered staff member before attaching internal listeners
      unsubs.push(
        subscribeStaff((matchedStaff) => {
          setStaffList(matchedStaff);
          if (cancelled || matchedStaff.length === 0 || unsubs.length > 1) {
            setDataLoading(false);
            return;
          }
          unsubs.push(
            subscribeWards(setWards, scope),
            subscribeShiftTemplates(setTemplates, scope),
            subscribeShiftRosters(setShifts, scope),
            subscribeOnCallChains(setOnCallChains, scope),
            subscribeRosterPolicies(setPolicies, scope),
            subscribePatients(setPatients, scope),
            subscribeBreakGlassGrants(setBreakGlassGrants, scope),
            subscribeAlertDeliveries(setAlerts, scope),
            subscribeAuditLogs(setAuditLogs, scope)
          );
          setDataLoading(false);
        }, scope)
      );
    }

    return () => {
      cancelled = true;
      for (const u of unsubs) u();
    };
  }, [authReady, firebaseUser, isVerifiedUser, isBootstrappedAdmin]);

  // Resolve active staff profile strictly from Firestore `staff` collection (with admin bootstrap fallback)
  const activeStaff: StaffMember | null = useMemo(() => {
    if (!isVerifiedUser || !firebaseUser) return null;
    const emailLower = (firebaseUser.email || '').toLowerCase();
    const matched = staffList.find((s) => s.email.toLowerCase() === emailLower);
    if (matched) return matched;

    if (isBootstrappedAdmin) {
      return {
        staff_id: 'STF-MGT-901',
        employee_code: 'MGT-901',
        email: emailLower,
        full_name: firebaseUser.displayName || 'Clinical Operations Admin',
        role: 'MANAGEMENT',
        specialty: 'Clinical Operations',
        assigned_ward_id: 'DEPT-MGMT',
        is_float_nurse: false,
        active: true,
      };
    }
    return null;
  }, [isVerifiedUser, firebaseUser, staffList, isBootstrappedAdmin]);

  // Auto-link verified staff member's UID to their Firestore `users/{uid}` and `staff/{staffId}` records
  useEffect(() => {
    if (!isVerifiedUser || !firebaseUser || !activeStaff) return;
    const staffId = activeStaff.staff_id;
    const uid = firebaseUser.uid;
    const email = (firebaseUser.email || '').toLowerCase();

    void (async () => {
      try {
        const userRef = doc(db, 'users', uid);
        const userSnap = await getDoc(userRef);
        if (!userSnap.exists()) {
          const staffDocSnap = await getDoc(doc(db, 'staff', staffId)).catch(() => null);
          if (staffDocSnap?.exists() || isBootstrappedAdmin) {
            await setDoc(userRef, {
              uid,
              email,
              displayName: firebaseUser.displayName || activeStaff.full_name,
              audience: 'STAFF',
              staff_id: staffId,
              role: activeStaff.role,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        const staffRef = doc(db, 'staff', staffId);
        const staffSnap = await getDoc(staffRef).catch(() => null);
        if (staffSnap?.exists() && !staffSnap.data().auth_uid) {
          await updateDoc(staffRef, { auth_uid: uid });
        }
      } catch {
        // Handled cleanly if unseeded yet
      }
    })();
  }, [isVerifiedUser, firebaseUser, activeStaff, isBootstrappedAdmin]);

  const permissions: Permission[] = useMemo(() => {
    if (!activeStaff) return [];
    return ROLE_PERMISSIONS[activeStaff.role] || [];
  }, [activeStaff]);

  const activeShifts = useMemo(() => {
    if (!activeStaff) return [];
    const nowMs = Date.now();
    return shifts.filter(
      (s) =>
        s.staff_id === activeStaff.staff_id &&
        (s.assignment_status === 'ACTIVE' || s.assignment_status === 'SCHEDULED') &&
        Date.parse(s.shift_start) <= nowMs &&
        Date.parse(s.shift_end) >= nowMs
    );
  }, [activeStaff, shifts]);

  const activeBreakGlassGrants = useMemo(() => {
    if (!activeStaff) return [];
    const nowIso = new Date().toISOString();
    return breakGlassGrants.filter(
      (g) => g.staff_id === activeStaff.staff_id && !g.revoked_at && g.expires_at > nowIso
    );
  }, [activeStaff, breakGlassGrants]);

  const signInWithGoogle = useCallback(async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user.emailVerified) {
      await writeAuditLog({
        actorType: 'STAFF',
        action: 'FIREBASE_GOOGLE_SIGN_IN',
        outcome: 'ALLOW',
        metadata: { email: cred.user.email || '' },
      }).catch(() => undefined);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (cred.user.emailVerified) {
      await writeAuditLog({
        actorType: 'STAFF',
        action: 'FIREBASE_EMAIL_SIGN_IN',
        outcome: 'ALLOW',
        metadata: { email: cred.user.email || '' },
      }).catch(() => undefined);
    }
  }, []);

  const registerWithEmail = useCallback(async (email: string, password: string, displayName: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    if (displayName.trim()) {
      await updateProfile(cred.user, { displayName: displayName.trim() });
    }
    await sendEmailVerification(cred.user);
    setFirebaseUser({ ...cred.user });
  }, []);

  const resendVerification = useCallback(async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  }, []);

  const refreshUserVerification = useCallback(async () => {
    if (auth.currentUser) {
      await reload(auth.currentUser);
      setFirebaseUser(auth.currentUser ? { ...auth.currentUser } : null);
    }
  }, []);

  const signOutAll = useCallback(async () => {
    if (auth.currentUser?.emailVerified) {
      await writeAuditLog({
        actorType: 'STAFF',
        staffId: activeStaff?.staff_id || null,
        action: 'FIREBASE_SIGN_OUT',
        outcome: 'INFO',
      }).catch(() => undefined);
    }
    await signOut(auth);
  }, [activeStaff]);

  const runSeedDemoData = useCallback(async () => {
    let user = auth.currentUser;
    if (!user) {
      const cred = await signInWithPopup(auth, googleProvider);
      user = cred.user;
    }
    if (!user.emailVerified) {
      throw new Error('Verify your email address before seeding Firestore collections.');
    }
    try {
      return await seedDemoDataToFirestore();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'seed_demo_data');
    }
  }, []);

  const value: FirebaseAuthContextValue = {
    authReady,
    firebaseUser,
    isVerifiedUser,
    isBootstrappedAdmin,
    activeStaff,
    permissions,
    wards,
    staffList,
    templates,
    shifts,
    activeShifts,
    onCallChains,
    policies,
    patients,
    breakGlassGrants,
    activeBreakGlassGrants,
    alerts,
    auditLogs,
    dataLoading,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    resendVerification,
    refreshUserVerification,
    signOutAll,
    runSeedDemoData,
  };

  return <FirebaseAuthContext.Provider value={value}>{children}</FirebaseAuthContext.Provider>;
}

export function useFirebaseAuth(): FirebaseAuthContextValue {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseAuthProvider');
  }
  return ctx;
}
