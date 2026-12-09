import React, { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MapPin,
  Package,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import GlobalCourierLogo from './GlobalCourierLogo';
import { WHATSAPP_DISPLAY_PHONE, WHATSAPP_E164 } from './WhatsAppChatWidget';
import type { ParcelHistoryEvent, TrackableParcel } from '../data/shipments';
import { auth, isAdminEmail } from '../lib/firebase';
import {
  addCourierInFirestore,
  appendCheckpointInFirestore,
  createParcelInFirestore,
  deleteParcelInFirestore,
  removeCourierInFirestore,
  seedOrResetSampleParcelsInFirestore,
  subscribeToAdminParcels,
  subscribeToCouriers,
  subscribeToParcelHistory,
  subscribeToQuotes,
  updateParcelStatusInFirestore,
  updateQuoteStatusInFirestore,
  type AdminCourier,
  type QuoteInquiryRecord,
} from '../lib/firestoreSync';

const PRESET_CORRIDORS: Record<
  string,
  {
    originCity: string;
    originFacility: string;
    originCode: string;
    originPosition: { lat: number; lng: number };
    currentPosition: { lat: number; lng: number };
    activeGroundOrigin: { lat: number; lng: number };
    activeGroundOriginLabel: string;
    destinationCity: string;
    destinationCode: string;
    destinationPosition: { lat: number; lng: number };
  }
> = {
  'FRA-JFK': {
    originCity: 'Frankfurt, Germany',
    originFacility: 'Frankfurt CargoCity South',
    originCode: 'FRA',
    originPosition: { lat: 50.0379, lng: 8.5622 },
    currentPosition: { lat: 40.758, lng: -73.9855 },
    activeGroundOrigin: { lat: 40.758, lng: -73.9855 },
    activeGroundOriginLabel: 'Midtown West Dispatch Hub, New York',
    destinationCity: 'New York, United States',
    destinationCode: 'JFK',
    destinationPosition: { lat: 40.7529, lng: -73.9749 },
  },
  'LHR-SIN': {
    originCity: 'London, United Kingdom',
    originFacility: 'London Heathrow Bonded Hub',
    originCode: 'LHR',
    originPosition: { lat: 51.47, lng: -0.4543 },
    currentPosition: { lat: 1.3521, lng: 103.8198 },
    activeGroundOrigin: { lat: 1.3644, lng: 103.9915 },
    activeGroundOriginLabel: 'Singapore Changi Airfreight Centre',
    destinationCity: 'Singapore',
    destinationCode: 'SIN',
    destinationPosition: { lat: 1.2797, lng: 103.8545 },
  },
  'ZRH-YYZ': {
    originCity: 'Zurich, Switzerland',
    originFacility: 'Zurich Airport Pharma Dispatch Vault',
    originCode: 'ZRH',
    originPosition: { lat: 47.4647, lng: 8.5492 },
    currentPosition: { lat: 43.6596, lng: -79.3889 },
    activeGroundOrigin: { lat: 43.6777, lng: -79.6248 },
    activeGroundOriginLabel: 'Toronto Pearson Bonded Terminal',
    destinationCity: 'Toronto, Canada',
    destinationCode: 'YYZ',
    destinationPosition: { lat: 43.6596, lng: -79.3889 },
  },
};

export default function AdminPortalPage() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  const [parcels, setParcels] = useState<TrackableParcel[]>([]);
  const [selectedHistory, setSelectedHistory] = useState<ParcelHistoryEvent[]>([]);
  const [couriers, setCouriers] = useState<AdminCourier[]>([]);
  const [quotes, setQuotes] = useState<QuoteInquiryRecord[]>([]);

  const [selectedWaybill, setSelectedWaybill] = useState<string>('');
  const [copiedWaybill, setCopiedWaybill] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  // Checkpoint form state
  const [scanTitle, setScanTitle] = useState('');
  const [scanLocation, setScanLocation] = useState('');
  const [scanHubCode, setScanHubCode] = useState('');
  const [scanExplanation, setScanExplanation] = useState('');
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  // New parcel creation state
  const [newCode, setNewCode] = useState(
    () => `GLC-${Math.floor(100000 + Math.random() * 899999)}`
  );
  const [newCorridor, setNewCorridor] = useState<string>('FRA-JFK');
  const [newRecipient, setNewRecipient] = useState('');
  const [newDestinationAddress, setNewDestinationAddress] = useState('');
  const [newWeight, setNewWeight] = useState('5.0 kg');
  const [newService, setNewService] = useState('Air Express Priority');

  // New courier state
  const [courierName, setCourierName] = useState('');
  const [courierHub, setCourierHub] = useState('London Heathrow (LHR)');
  const [courierRoute, setCourierRoute] = useState('');

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const isAuthorizedAdmin =
    Boolean(user) &&
    isAdminEmail(user?.email) &&
    Boolean(user?.providerData?.some((provider) => provider.providerId === 'password'));

  useEffect(() => {
    if (!authReady || !isAuthorizedAdmin) return;

    const unsubParcels = subscribeToAdminParcels((list) => {
      setParcels(list);
      setSelectedWaybill((cur) => {
        if (cur && list.some((p) => p.waybill === cur)) return cur;
        return list[0]?.waybill ?? '';
      });
    });
    const unsubCouriers = subscribeToCouriers(setCouriers);
    const unsubQuotes = subscribeToQuotes(setQuotes);

    return () => {
      unsubParcels();
      unsubCouriers();
      unsubQuotes();
    };
  }, [authReady, isAuthorizedAdmin]);

  const selectedParcel =
    parcels.find((p) => p.waybill === selectedWaybill) ?? parcels[0] ?? null;

  useEffect(() => {
    if (!authReady || !isAuthorizedAdmin || !selectedParcel?.waybill) {
      setSelectedHistory([]);
      return;
    }
    const unsubHist = subscribeToParcelHistory(selectedParcel.waybill, setSelectedHistory);
    return unsubHist;
  }, [authReady, isAuthorizedAdmin, selectedParcel?.waybill]);

  const handleEmailPasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanedEmail = loginEmail.trim().toLowerCase();
    if (!cleanedEmail || !loginPassword) {
      setAuthError('Enter your admin email and password.');
      return;
    }
    if (!isAdminEmail(cleanedEmail)) {
      setAuthError(
        `Account "${cleanedEmail}" is not authorized for the Global Courier Ltd Admin Portal. Sign in with admin@portal.com.`
      );
      return;
    }
    setSigningIn(true);
    try {
      await signInWithEmailAndPassword(auth, cleanedEmail, loginPassword);
      setLoginPassword('');
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/operation-not-allowed') {
        setAuthError(
          'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method).'
        );
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found'
      ) {
        setAuthError(
          'Invalid credentials or user not yet created in Firebase Console (Authentication → Users).'
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Unable to sign in.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const deliveredCount = parcels.filter((p) =>
    p.status.toLowerCase().includes('delivered')
  ).length;
  const activeTransitCount = parcels.length - deliveredCount;

  const handleCopyCode = async (waybill: string) => {
    try {
      await navigator.clipboard.writeText(waybill);
      setCopiedWaybill(waybill);
      window.setTimeout(() => {
        setCopiedWaybill((cur) => (cur === waybill ? null : cur));
      }, 2000);
    } catch {
      setCopiedWaybill(null);
    }
  };

  const handleStatusChange = async (waybill: string, nextStatus: string) => {
    const stageIndex =
      nextStatus.toLowerCase().includes('delivered') ||
      nextStatus.toLowerCase().includes('out for')
        ? 4
        : 2;
    setBusyAction(true);
    try {
      await updateParcelStatusInFirestore(waybill, nextStatus, stageIndex);
      setScanNotice(`Real-time status updated to "${nextStatus}" for ${waybill}.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleAppendCheckpoint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedParcel) return;
    const title = scanTitle.trim();
    const location = scanLocation.trim();
    const explanation = scanExplanation.trim();
    if (!title || !location || !explanation) {
      setScanNotice('Please enter checkpoint title, facility location, and explanation.');
      return;
    }

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const utcStr = now.toISOString().slice(11, 16) + ' UTC';
    const eventId = `${selectedParcel.waybill}-${Date.now()}`;
    const newEvent: ParcelHistoryEvent = {
      id: eventId,
      date: dateStr,
      localTime: utcStr,
      utcTime: utcStr,
      hubCode: (scanHubCode.trim() || selectedParcel.destinationCode).toUpperCase(),
      location,
      title,
      explanation,
      scanCode: `ADM-${Math.floor(100 + Math.random() * 899)}`,
      completed: true,
      isCurrent: true,
    };

    setBusyAction(true);
    try {
      await appendCheckpointInFirestore(selectedParcel, newEvent, selectedHistory);
      setScanTitle('');
      setScanLocation('');
      setScanHubCode('');
      setScanExplanation('');
      setScanNotice(`Real-time checkpoint added to ${selectedParcel.waybill} history.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateParcel = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedCode = newCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
    const corridor = PRESET_CORRIDORS[newCorridor] ?? PRESET_CORRIDORS['FRA-JFK'];
    if (!cleanedCode || !newRecipient.trim() || !newDestinationAddress.trim()) {
      return;
    }

    const created: TrackableParcel = {
      waybill: cleanedCode,
      status: 'In Transit · Customs Pre-Cleared',
      statusExplanation: `Consignment ${cleanedCode} (${newWeight}) is routed on Global Courier Ltd ${newService} from ${corridor.originCity} to ${corridor.destinationCity}. Electronic pre-clearance has been filed ahead of destination hub arrival.`,
      nextAction: `Scheduled for ground dispatch from ${corridor.activeGroundOriginLabel} to ${newDestinationAddress.trim()}.`,
      currentStageIndex: 2,
      originCity: corridor.originCity,
      originFacility: corridor.originFacility,
      originCode: corridor.originCode,
      originPosition: corridor.originPosition,
      currentPosition: corridor.currentPosition,
      currentLocationLabel: corridor.activeGroundOriginLabel,
      currentLocationDetails: `Active consignment handled under ${newService}.`,
      activeGroundOrigin: corridor.activeGroundOrigin,
      activeGroundOriginLabel: corridor.activeGroundOriginLabel,
      destinationCity: corridor.destinationCity,
      destinationAddress: newDestinationAddress.trim(),
      destinationCode: corridor.destinationCode,
      destinationPosition: corridor.destinationPosition,
      service: newService,
      incoterms: 'DDP · Duties Pre-Paid',
      weight: newWeight.trim() || '5.0 kg',
      dimensions: '40 × 30 × 20 cm',
      pieceCount: '1 Priority Parcel',
      flightRef: `Flight GC-${Math.floor(200 + Math.random() * 700)}`,
      customsEntryRef: `GLC-CUS-${Math.floor(10000 + Math.random() * 89999)}`,
      customsStatus: 'Pre-Cleared Electronic Manifest',
      securitySeal: `SEAL-${corridor.originCode}-${Math.floor(10000 + Math.random() * 89999)}`,
      handlingProtocol: 'Direct Chain-of-Custody Verification',
      shipper: 'Global Courier Ltd Commercial Dispatch',
      recipient: newRecipient.trim(),
      dispatchedDate: 'Today · Automated Intake',
      estimatedDelivery: 'Tomorrow · 14:00 Local',
      history: [
        {
          id: `${cleanedCode}-1`,
          date: 'Today',
          localTime: '09:00 UTC',
          utcTime: '09:00 UTC',
          hubCode: `${corridor.originCode}-HUB`,
          location: corridor.originFacility,
          title: 'Consignment Registered & Bonded Intake',
          explanation: `Waybill ${cleanedCode} created in Global Courier Ltd Admin Portal and verified for ${newService}.`,
          scanCode: 'COL-100',
          completed: true,
          isCurrent: true,
        },
      ],
    };

    setBusyAction(true);
    try {
      await createParcelInFirestore(created);
      setSelectedWaybill(created.waybill);
      setNewCode(`GLC-${Math.floor(100000 + Math.random() * 899999)}`);
      setNewRecipient('');
      setNewDestinationAddress('');
      setShowCreateForm(false);
      setScanNotice(`Registered live consignment ${created.waybill}.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetSamples = async () => {
    setBusyAction(true);
    try {
      await seedOrResetSampleParcelsInFirestore();
      setScanNotice('Synced and restored the 3 live sample parcels to Firestore.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteParcel = async (waybill: string) => {
    setBusyAction(true);
    try {
      await deleteParcelInFirestore(waybill);
      setScanNotice(`Removed consignment ${waybill}.`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleAddCourierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courierName.trim() || !courierRoute.trim()) return;
    setBusyAction(true);
    try {
      await addCourierInFirestore({
        id: `cr-${Date.now()}`,
        name: courierName.trim(),
        hub: courierHub,
        routeCode: courierRoute.trim().toUpperCase(),
      });
      setCourierName('');
      setCourierRoute('');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F3D3A] text-[#F5DABF] flex flex-col">
      {/* Standalone Admin Top Utility Bar */}
      <header className="sticky top-0 z-40 h-16 bg-[#092A28]/95 backdrop-blur-md border-b border-[#F5DABF]/20 px-4 sm:px-8 flex items-center justify-between gap-6">
        <div className="flex items-center gap-3 min-w-0">
          <a href="/" className="shrink-0">
            <GlobalCourierLogo size="sm" />
          </a>
          <span aria-hidden="true" className="text-[#F5DABF]/45">
            /
          </span>
          <span className="text-xs sm:text-sm font-mono font-semibold text-[#F5DABF] bg-[#6C151E] px-2 py-0.5 rounded whitespace-nowrap">
            Admin Console
          </span>
        </div>

        <div className="flex items-center gap-4 text-xs font-medium text-[#F5DABF]/80 shrink-0">
          <a
            href="/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-[#F5DABF] transition-colors whitespace-nowrap"
          >
            <span>Public Site</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          <a
            href="/track"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-[#F5DABF]/35 text-[#F5DABF] hover:bg-[#6C151E] transition-colors whitespace-nowrap"
          >
            <span>Tracking Page</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          {user && (
            <button
              type="button"
              onClick={handleSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] hover:bg-[#6C151E] transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </div>
      </header>

      {!authReady ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <p className="text-sm text-[#F5DABF]/80">Verifying operator credentials...</p>
        </main>
      ) : !isAuthorizedAdmin ? (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-xl bg-[#092A28] border border-[#F5DABF]/25 p-6 sm:p-8 space-y-6">
            <div className="text-center space-y-2">
              <ShieldCheck className="w-9 h-9 text-[#F5DABF] mx-auto" />
              <h1 className="text-xl font-bold text-[#F5DABF]">
                Global Courier Ltd · Admin Portal Login
              </h1>
              <p className="text-xs sm:text-sm text-[#F5DABF]/75 leading-relaxed">
                Dedicated operator console at <span className="font-mono text-[#F5DABF]">/adminportal</span>.
                Sign in with your administrator email and password to manage consignments, live
                checkpoints, couriers, and quote inquiries.
              </p>
            </div>

            {user && !isAuthorizedAdmin && (
              <p className="text-xs text-[#F5DABF] bg-[#6C151E] border border-[#F5DABF]/40 rounded-lg px-4 py-2.5">
                Signed in as {user.email}, which is not an authorized dispatch admin.
              </p>
            )}
            {authError && (
              <p className="text-xs text-[#F5DABF] bg-[#6C151E] border border-[#F5DABF]/40 rounded-lg px-4 py-2.5">
                {authError}
              </p>
            )}

            <form onSubmit={handleEmailPasswordSignIn} className="space-y-4">
              <div>
                <label
                  htmlFor="admin-login-email"
                  className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5"
                >
                  Admin Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#F5DABF]/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="admin-login-email"
                    type="email"
                    autoComplete="username"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="admin@portal.com"
                    required
                    className="w-full pl-10 pr-3.5 py-2.5 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-login-password"
                  className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#F5DABF]/60 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="admin-login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter admin password"
                    required
                    className="w-full pl-10 pr-10 py-2.5 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#F5DABF]/60 hover:text-[#F5DABF] transition-colors"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={signingIn}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                <span>{signingIn ? 'Signing In...' : 'Sign In to Admin Portal'}</span>
              </button>
            </form>
          </div>
        </main>
      ) : (
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-10">
          {/* Admin Heading & Primary Actions */}
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 border-b border-[#F5DABF]/20 pb-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-medium text-[#F5DABF]/80 flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                <span>Real-Time Dispatch Operations · Signed in as {user?.email}</span>
              </p>
              <h1
                className="text-3xl sm:text-4xl font-bold tracking-tight text-[#F5DABF]"
                style={{ textWrap: 'balance' }}
              >
                Global Courier Ltd · Admin Portal
              </h1>
              <p className="text-sm text-[#F5DABF]/75 leading-relaxed">
                All parcel updates, scan checkpoints, and courier roster changes synchronize in
                real time across every tracking screen worldwide.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                disabled={busyAction}
                onClick={handleResetSamples}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#F5DABF]/35 text-[#F5DABF] hover:bg-[#6C151E] transition-colors disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Seed / Reset 3 Samples</span>
              </button>
              <button
                type="button"
                onClick={() => setShowCreateForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>{showCreateForm ? 'Close Form' : 'New Parcel'}</span>
              </button>
            </div>
          </div>

          {/* KPI Summary Bar */}
          <section className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#F5DABF]/20 rounded-xl bg-[#092A28] border border-[#F5DABF]/25 overflow-hidden">
            {[
              { label: 'Live Parcel Records', value: String(parcels.length) },
              { label: 'Delivered & Signed', value: String(deliveredCount) },
              { label: 'In Transit / Final-Mile', value: String(activeTransitCount) },
              { label: 'Live Quote Inquiries', value: String(quotes.length) },
            ].map((metric) => (
              <div key={metric.label} className="p-5 sm:p-6">
                <div className="font-mono text-2xl sm:text-3xl font-bold text-[#F5DABF] tabular-nums">
                  {metric.value}
                </div>
                <div className="text-xs text-[#F5DABF]/75 mt-1">{metric.label}</div>
              </div>
            ))}
          </section>

          {/* Register New Parcel Form */}
          {showCreateForm && (
            <section className="rounded-xl bg-[#092A28] border border-[#6C151E] p-6 sm:p-8 space-y-5">
              <div className="border-b border-[#F5DABF]/15 pb-3">
                <h2 className="text-lg font-bold text-[#F5DABF]">Register New Consignment</h2>
                <p className="text-xs text-[#F5DABF]/75">
                  Creates a live Firestore waybill record immediately trackable on /track.
                </p>
              </div>

              <form onSubmit={handleCreateParcel} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                    Tracking Code
                  </label>
                  <input
                    type="text"
                    value={newCode}
                    onChange={(e) => setNewCode(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                    Corridor Hub Pair
                  </label>
                  <select
                    value={newCorridor}
                    onChange={(e) => setNewCorridor(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  >
                    <option value="FRA-JFK">Frankfurt (FRA) → New York (JFK)</option>
                    <option value="LHR-SIN">London (LHR) → Singapore (SIN)</option>
                    <option value="ZRH-YYZ">Zurich (ZRH) → Toronto (YYZ)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                    Service Tier
                  </label>
                  <select
                    value={newService}
                    onChange={(e) => setNewService(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  >
                    <option>Air Express Priority</option>
                    <option>Diplomatic &amp; Commercial Express</option>
                    <option>Cold-Chain Biotech (+2°C to +8°C)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                    Recipient Name / Desk
                  </label>
                  <input
                    type="text"
                    value={newRecipient}
                    onChange={(e) => setNewRecipient(e.target.value)}
                    placeholder="Recipient organization"
                    required
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                    Delivery Street Address
                  </label>
                  <input
                    type="text"
                    value={newDestinationAddress}
                    onChange={(e) => setNewDestinationAddress(e.target.value)}
                    placeholder="Street, suite, city"
                    required
                    className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                    Weight
                  </label>
                  <input
                    type="text"
                    value={newWeight}
                    onChange={(e) => setNewWeight(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3 flex justify-end pt-2">
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-5 py-2.5 text-xs sm:text-sm font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors disabled:opacity-60"
                  >
                    Create &amp; Activate Live Tracking Code
                  </button>
                </div>
              </form>
            </section>
          )}

          {scanNotice && (
            <div className="rounded-lg bg-[#6C151E] border border-[#F5DABF]/45 px-4 py-3 text-xs text-[#F5DABF] flex items-center justify-between gap-4">
              <span>{scanNotice}</span>
              <button
                type="button"
                onClick={() => setScanNotice(null)}
                className="text-[#F5DABF] underline hover:text-white font-semibold"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Parcel Consignments Directory */}
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-[#F5DABF]">
                  Live Parcel Consignments &amp; Tracking Codes
                </h2>
                <p className="text-xs text-[#F5DABF]/75">
                  Copy any tracking code below to paste on the Track Parcel page, or select a
                  parcel to log a real-time scan checkpoint.
                </p>
              </div>
            </div>

            {parcels.length === 0 ? (
              <div className="rounded-xl bg-[#092A28] border border-[#F5DABF]/20 p-8 text-center space-y-4">
                <p className="text-sm text-[#F5DABF]/80">
                  No live parcels in Firestore yet. Seed the 3 sample consignments or create a new
                  parcel above.
                </p>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={handleResetSamples}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Seed 3 Sample Parcels</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {parcels.map((parcel) => {
                  const isSelected = selectedParcel?.waybill === parcel.waybill;
                  const isCopied = copiedWaybill === parcel.waybill;
                  return (
                    <article
                      key={parcel.waybill}
                      className={`rounded-xl bg-[#092A28] border p-5 sm:p-6 flex flex-col justify-between space-y-5 transition-colors ${
                        isSelected
                          ? 'border-[#6C151E] ring-1 ring-[#6C151E]'
                          : 'border-[#F5DABF]/20 hover:border-[#F5DABF]/45'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-lg font-bold text-[#F5DABF] tracking-tight">
                            {parcel.waybill}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyCode(parcel.waybill)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] hover:bg-[#6C151E] transition-colors"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy Code</span>
                              </>
                            )}
                          </button>
                        </div>

                        <div className="space-y-1 text-xs">
                          <div className="font-semibold text-[#F5DABF]">{parcel.status}</div>
                          <div className="text-[#F5DABF]/75">
                            {parcel.originCity} ({parcel.originCode}) → {parcel.destinationCity} (
                            {parcel.destinationCode})
                          </div>
                        </div>

                        <div className="pt-2 border-t border-[#F5DABF]/15 space-y-1 text-xs text-[#F5DABF]/75">
                          <div className="flex items-center gap-1.5 text-[#F5DABF]/90">
                            <Package className="w-3.5 h-3.5 shrink-0 text-[#F5DABF]/75" />
                            <span className="truncate">{parcel.service}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{parcel.currentLocationLabel}</span>
                          </div>
                          <div className="font-mono text-[11px] tabular-nums">
                            {parcel.weight} · {parcel.estimatedDelivery}
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-[#F5DABF]/15 flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedWaybill(parcel.waybill)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                            isSelected
                              ? 'bg-[#6C151E] text-[#F5DABF]'
                              : 'border border-[#F5DABF]/35 text-[#F5DABF] hover:bg-[#6C151E]'
                          }`}
                        >
                          {isSelected ? 'Selected' : 'Manage'}
                        </button>

                        <div className="flex items-center gap-2">
                          <a
                            href={`/track?code=${encodeURIComponent(parcel.waybill)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold rounded-md bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors"
                          >
                            <span>Track</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </a>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => handleDeleteParcel(parcel.waybill)}
                            aria-label={`Remove ${parcel.waybill}`}
                            className="p-1.5 rounded-md text-[#F5DABF]/70 hover:text-[#F5DABF] hover:bg-[#6C151E] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          {/* Selected Parcel Checkpoint Logger & Fleet Courier Roster */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {selectedParcel && (
              <div className="lg:col-span-7 rounded-xl bg-[#092A28] border border-[#F5DABF]/20 p-6 sm:p-7 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F5DABF]/15 pb-4">
                  <div>
                    <div className="text-xs font-medium text-[#F5DABF]/75">
                      Selected Consignment ({selectedHistory.length} checkpoints)
                    </div>
                    <h3 className="text-xl font-bold font-mono text-[#F5DABF]">
                      {selectedParcel.waybill}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2">
                    <label htmlFor="admin-status-select" className="text-xs text-[#F5DABF]/75">
                      Status:
                    </label>
                    <select
                      id="admin-status-select"
                      value={selectedParcel.status}
                      disabled={busyAction}
                      onChange={(e) =>
                        handleStatusChange(selectedParcel.waybill, e.target.value)
                      }
                      className="px-3 py-1.5 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                    >
                      <option>In Transit · Customs Pre-Cleared</option>
                      <option>Out for Final-Mile Delivery</option>
                      <option>Delivered &amp; Signed</option>
                    </select>
                  </div>
                </div>

                <form onSubmit={handleAppendCheckpoint} className="space-y-4">
                  <div className="text-xs font-semibold text-[#F5DABF]">
                    Append Live Custody Scan Checkpoint
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <input
                        type="text"
                        value={scanTitle}
                        onChange={(e) => setScanTitle(e.target.value)}
                        placeholder="Checkpoint title (e.g. Customs Cleared)"
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        value={scanHubCode}
                        onChange={(e) => setScanHubCode(e.target.value)}
                        placeholder="Hub code (e.g. JFK-CBP)"
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    value={scanLocation}
                    onChange={(e) => setScanLocation(e.target.value)}
                    placeholder="Facility or street location"
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                  <textarea
                    rows={2}
                    value={scanExplanation}
                    onChange={(e) => setScanExplanation(e.target.value)}
                    placeholder="Operational explanation shown in parcel history..."
                    className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors disabled:opacity-60"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Log Checkpoint to Live History</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Fleet Courier Roster */}
            <div className="lg:col-span-5 rounded-xl bg-[#092A28] border border-[#F5DABF]/20 p-6 sm:p-7 space-y-5">
              <div className="border-b border-[#F5DABF]/15 pb-4">
                <div className="text-xs font-medium text-[#F5DABF]/80 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-[#F5DABF]" />
                  <span>Regional Courier Roster</span>
                </div>
                <h3 className="text-lg font-bold text-[#F5DABF] mt-1">
                  Active Hub &amp; Route Personnel
                </h3>
              </div>

              <ul className="divide-y divide-[#F5DABF]/15">
                {couriers.map((courier) => (
                  <li
                    key={courier.id}
                    className="py-3 first:pt-0 flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[#F5DABF]">{courier.name}</div>
                      <div className="text-[#F5DABF]/75 mt-0.5">
                        {courier.hub} ·{' '}
                        <span className="font-mono text-[#F5DABF]">{courier.routeCode}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => removeCourierInFirestore(courier.id)}
                      aria-label={`Remove ${courier.name}`}
                      className="p-1.5 rounded-md text-[#F5DABF]/70 hover:text-[#F5DABF] hover:bg-[#6C151E] transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </li>
                ))}
              </ul>

              <form
                onSubmit={handleAddCourierSubmit}
                className="space-y-3 pt-2 border-t border-[#F5DABF]/15"
              >
                <div className="text-xs font-semibold text-[#F5DABF]">Add Fleet Courier</div>
                <input
                  type="text"
                  value={courierName}
                  onChange={(e) => setCourierName(e.target.value)}
                  placeholder="Courier full name"
                  className="w-full px-3.5 py-2 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={courierHub}
                    onChange={(e) => setCourierHub(e.target.value)}
                    className="px-3 py-2 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  >
                    <option>London Heathrow (LHR)</option>
                    <option>New York JFK (JFK)</option>
                    <option>Singapore Changi (SIN)</option>
                    <option>Zurich Pharma (ZRH)</option>
                  </select>
                  <input
                    type="text"
                    value={courierRoute}
                    onChange={(e) => setCourierRoute(e.target.value)}
                    placeholder="Route ID (e.g. LHR-08)"
                    className="px-3 py-2 text-xs font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/50 focus:outline-none focus:border-[#F5DABF] focus:ring-1 focus:ring-[#6C151E]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="w-full px-4 py-2 text-xs font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors disabled:opacity-60"
                >
                  Assign Courier
                </button>
              </form>
            </div>
          </section>

          {/* Live Customer Quote Inquiries */}
          <section className="rounded-xl bg-[#092A28] border border-[#F5DABF]/20 p-6 sm:p-7 space-y-5">
            <div className="border-b border-[#F5DABF]/15 pb-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-xs font-medium text-[#F5DABF]/80 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#F5DABF]" />
                  <span>Incoming Rate Requests</span>
                </div>
                <h3 className="text-lg font-bold text-[#F5DABF] mt-1">
                  Live Customer Quote Inquiries
                </h3>
              </div>
              <span className="font-mono text-xs text-[#F5DABF]/75 tabular-nums">
                {quotes.length} active
              </span>
            </div>

            {quotes.length === 0 ? (
              <p className="text-xs text-[#F5DABF]/70">
                Quote requests submitted on the public homepage appear here in real time.
              </p>
            ) : (
              <div className="divide-y divide-[#F5DABF]/15">
                {quotes.map((q) => (
                  <div
                    key={q.id}
                    className="py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-[#F5DABF]">{q.reference}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#F5DABF]">
                          {q.originCountry} → {q.destinationCountry}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-[#F5DABF]/80">
                          {q.weightKg} kg
                        </span>
                      </div>
                      <div className="text-[#F5DABF]/75">
                        {q.serviceTier} · {q.contactEmail}
                        {q.shipmentNotes ? ` · "${q.shipmentNotes}"` : ''}
                      </div>
                    </div>

                    <select
                      value={q.status}
                      onChange={(e) =>
                        updateQuoteStatusInFirestore(
                          q.id,
                          e.target.value as QuoteInquiryRecord['status']
                        )
                      }
                      className="px-3 py-1.5 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] self-start sm:self-center"
                    >
                      <option value="New">New</option>
                      <option value="Quoted">Quoted</option>
                      <option value="Booked">Booked</option>
                    </select>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
      )}

      <footer className="border-t border-[#F5DABF]/20 bg-[#092A28] px-4 sm:px-8 py-5 text-xs text-[#F5DABF]/75">
        <div className="max-w-[1280px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span className="font-semibold text-[#F5DABF]">
            Global Courier Ltd · Internal Dispatch Admin (/adminportal)
          </span>
          <a href={`tel:${WHATSAPP_E164}`} className="hover:text-[#F5DABF] font-mono tabular-nums">
            Dispatch Hotline &amp; WhatsApp: {WHATSAPP_DISPLAY_PHONE}
          </a>
        </div>
      </footer>
    </div>
  );
}
