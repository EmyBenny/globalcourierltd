import React, { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import {
  ArrowUpRight,
  Camera,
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
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import GlobalCourierLogo from './GlobalCourierLogo';
import { WHATSAPP_DISPLAY_PHONE, WHATSAPP_E164 } from './WhatsAppChatWidget';
import type { ParcelHistoryEvent, ParcelPhoto, TrackableParcel } from '../data/shipments';
import { auth, isAdminEmail } from '../lib/firebase';
import { compressParcelPhotoFile } from '../lib/imageUpload';
import {
  addCourierInFirestore,
  addParcelPhotoInFirestore,
  appendCheckpointInFirestore,
  createParcelInFirestore,
  deleteParcelInFirestore,
  deleteParcelPhotoInFirestore,
  removeCourierInFirestore,
  seedOrResetSampleParcelsInFirestore,
  subscribeToAdminParcels,
  subscribeToCouriers,
  subscribeToParcelHistory,
  subscribeToParcelPhotos,
  subscribeToQuotes,
  updateParcelStatusInFirestore,
  updateQuoteStatusInFirestore,
  type AdminCourier,
  type QuoteInquiryRecord,
} from '../lib/firestoreSync';

interface HubPreset {
  code: string;
  label: string;
  city: string;
  facility: string;
  position: { lat: number; lng: number };
}

const HUB_PRESETS: Record<string, HubPreset> = {
  FRA: {
    code: 'FRA',
    label: 'Frankfurt, Germany (FRA)',
    city: 'Frankfurt, Germany',
    facility: 'Frankfurt CargoCity South',
    position: { lat: 50.0379, lng: 8.5622 },
  },
  LHR: {
    code: 'LHR',
    label: 'London Heathrow, UK (LHR)',
    city: 'London, United Kingdom',
    facility: 'London Heathrow Bonded Hub',
    position: { lat: 51.47, lng: -0.4543 },
  },
  JFK: {
    code: 'JFK',
    label: 'New York JFK, USA (JFK)',
    city: 'New York, United States',
    facility: 'JFK International Airfreight Building 78',
    position: { lat: 40.7529, lng: -73.9749 },
  },
  SIN: {
    code: 'SIN',
    label: 'Singapore Changi (SIN)',
    city: 'Singapore',
    facility: 'Singapore Changi Airfreight Centre',
    position: { lat: 1.3644, lng: 103.9915 },
  },
  ZRH: {
    code: 'ZRH',
    label: 'Zurich, Switzerland (ZRH)',
    city: 'Zurich, Switzerland',
    facility: 'Zurich Airport Pharma Dispatch Vault',
    position: { lat: 47.4647, lng: 8.5492 },
  },
  YYZ: {
    code: 'YYZ',
    label: 'Toronto Pearson, Canada (YYZ)',
    city: 'Toronto, Canada',
    facility: 'Toronto Pearson Bonded Terminal',
    position: { lat: 43.6596, lng: -79.3889 },
  },
  DXB: {
    code: 'DXB',
    label: 'Dubai, UAE (DXB)',
    city: 'Dubai, United Arab Emirates',
    facility: 'Dubai Jebel Ali Bonded Logistics Hub',
    position: { lat: 25.2532, lng: 55.3657 },
  },
  LOS: {
    code: 'LOS',
    label: 'Lagos, Nigeria (LOS)',
    city: 'Lagos, Nigeria',
    facility: 'Murtala Muhammed Cargo Terminal',
    position: { lat: 6.5774, lng: 3.3212 },
  },
  HKG: {
    code: 'HKG',
    label: 'Hong Kong (HKG)',
    city: 'Hong Kong SAR',
    facility: 'Hong Kong SuperTerminal 1',
    position: { lat: 22.308, lng: 113.9185 },
  },
  NRT: {
    code: 'NRT',
    label: 'Tokyo Narita, Japan (NRT)',
    city: 'Tokyo, Japan',
    facility: 'Tokyo Narita Express Cargo Hub',
    position: { lat: 35.772, lng: 140.3929 },
  },
  CDG: {
    code: 'CDG',
    label: 'Paris CDG, France (CDG)',
    city: 'Paris, France',
    facility: 'Paris Charles de Gaulle Cargo Hub',
    position: { lat: 49.0097, lng: 2.5479 },
  },
  SYD: {
    code: 'SYD',
    label: 'Sydney, Australia (SYD)',
    city: 'Sydney, Australia',
    facility: 'Sydney Kingsford Smith Freight Terminal',
    position: { lat: -33.9399, lng: 151.1753 },
  },
};

const INITIAL_STATUS_OPTIONS = [
  { label: 'Parcel Registered · Awaiting Dispatch', stageIndex: 0 },
  { label: 'Export Customs Clearance Approved', stageIndex: 1 },
  { label: 'In Transit · Customs Pre-Cleared', stageIndex: 2 },
  { label: 'Arrived at Destination Hub · Import Clearance', stageIndex: 3 },
  { label: 'Out for Final-Mile Delivery', stageIndex: 4 },
  { label: 'Delivered & Signed', stageIndex: 4 },
];

const generateWaybillCode = () => `GLC-${Math.floor(100000 + Math.random() * 899999)}`;

function formatActionError(err: unknown): string {
  if (err instanceof Error) {
    try {
      const parsed = JSON.parse(err.message) as {
        error?: string;
        path?: string;
        authInfo?: {
          email?: string | null;
          providerInfo?: { providerId?: string | null }[];
        };
      };
      if (parsed && typeof parsed.error === 'string') {
        const who = parsed.authInfo?.email
          ? ` [Account: ${parsed.authInfo.email}]`
          : ' [Not signed in]';
        return `${parsed.error}${parsed.path ? ` (${parsed.path})` : ''}${
          parsed.error.toLowerCase().includes('permission') ? who : ''
        }`;
      }
    } catch {
      // plain error message
    }
    return err.message;
  }
  return 'An unexpected error occurred while saving to Firestore.';
}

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
  const [selectedPhotos, setSelectedPhotos] = useState<ParcelPhoto[]>([]);
  const [couriers, setCouriers] = useState<AdminCourier[]>([]);
  const [quotes, setQuotes] = useState<QuoteInquiryRecord[]>([]);

  const [selectedWaybill, setSelectedWaybill] = useState<string>('');
  const [copiedWaybill, setCopiedWaybill] = useState<string | null>(null);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [lastCreatedWaybill, setLastCreatedWaybill] = useState<string | null>(null);

  // Checkpoint form state
  const [scanTitle, setScanTitle] = useState('');
  const [scanLocation, setScanLocation] = useState('');
  const [scanHubCode, setScanHubCode] = useState('');
  const [scanExplanation, setScanExplanation] = useState('');
  const [scanNotice, setScanNotice] = useState<string | null>(null);

  // New parcel creation state (Tracking, Sender, Receiver, Parcel, Photos)
  const [newCode, setNewCode] = useState(generateWaybillCode);
  const [newOriginHub, setNewOriginHub] = useState<string>('LHR');
  const [newDestHub, setNewDestHub] = useState<string>('JFK');
  const [newInitialStatus, setNewInitialStatus] = useState<string>(
    'In Transit · Customs Pre-Cleared'
  );
  const [newEstimatedDelivery, setNewEstimatedDelivery] = useState('Tomorrow · 14:00 Local');

  // Sender fields
  const [newSenderName, setNewSenderName] = useState('');
  const [newSenderPhone, setNewSenderPhone] = useState('');
  const [newSenderEmail, setNewSenderEmail] = useState('');
  const [newOriginCity, setNewOriginCity] = useState(HUB_PRESETS.LHR.city);
  const [newSenderAddress, setNewSenderAddress] = useState('');

  // Receiver fields
  const [newRecipient, setNewRecipient] = useState('');
  const [newRecipientPhone, setNewRecipientPhone] = useState('');
  const [newRecipientEmail, setNewRecipientEmail] = useState('');
  const [newDestinationCity, setNewDestinationCity] = useState(HUB_PRESETS.JFK.city);
  const [newDestinationAddress, setNewDestinationAddress] = useState('');

  // Parcel details & pictures
  const [newParcelDescription, setNewParcelDescription] = useState('');
  const [newService, setNewService] = useState('Air Express Priority');
  const [newWeight, setNewWeight] = useState('5.0 kg');
  const [newDimensions, setNewDimensions] = useState('40 × 30 × 20 cm');
  const [newPieceCount, setNewPieceCount] = useState('1 Sealed Parcel');
  const [newDeclaredValue, setNewDeclaredValue] = useState('$1,250 USD');
  const [newIncoterms, setNewIncoterms] = useState('DDP · Duties Pre-Paid');
  const [newHandlingProtocol, setNewHandlingProtocol] = useState(
    'Direct Chain-of-Custody Signature Verification'
  );
  const [newPhotos, setNewPhotos] = useState<ParcelPhoto[]>([]);
  const [newPhotoUrlInput, setNewPhotoUrlInput] = useState('');
  const [photoUploadBusy, setPhotoUploadBusy] = useState(false);
  const [createFormError, setCreateFormError] = useState<string | null>(null);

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

    const unsubParcels = subscribeToAdminParcels(
      (list) => {
        setParcels(list);
        setSelectedWaybill((cur) => {
          if (cur && list.some((p) => p.waybill === cur)) return cur;
          return list[0]?.waybill ?? '';
        });
      },
      (err) => {
        setScanNotice(
          `Database permission notice: ${err instanceof Error ? err.message : 'Unable to load parcels.'}`
        );
      }
    );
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
      setSelectedPhotos([]);
      return;
    }
    const unsubHist = subscribeToParcelHistory(selectedParcel.waybill, setSelectedHistory);
    const unsubPhotos = subscribeToParcelPhotos(selectedParcel.waybill, setSelectedPhotos);
    return () => {
      unsubHist();
      unsubPhotos();
    };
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
    } catch (err) {
      setScanNotice(`Could not update status: ${formatActionError(err)}`);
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
    } catch (err) {
      setScanNotice(`Could not add checkpoint: ${formatActionError(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handlePhotoFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setCreateFormError(null);
    setPhotoUploadBusy(true);
    try {
      const remainingSlots = Math.max(0, 6 - newPhotos.length);
      const selectedFiles = Array.from(files).slice(0, remainingSlots);
      const added: ParcelPhoto[] = [];
      for (const file of selectedFiles) {
        const dataUrl = await compressParcelPhotoFile(file);
        added.push({
          id: `ph-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`,
          dataUrl,
          caption: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Parcel Inspection Photo',
        });
      }
      setNewPhotos((prev) => [...prev, ...added].slice(0, 6));
    } catch (err) {
      setCreateFormError(
        err instanceof Error ? err.message : 'Unable to process selected image.'
      );
    } finally {
      setPhotoUploadBusy(false);
      e.target.value = '';
    }
  };

  const handleAddPhotoUrl = () => {
    const trimmed = newPhotoUrlInput.trim();
    if (!trimmed) return;
    if (!trimmed.startsWith('https://')) {
      setCreateFormError('Photo URL must begin with https://');
      return;
    }
    if (newPhotos.length >= 6) {
      setCreateFormError('Maximum 6 pictures per parcel.');
      return;
    }
    setCreateFormError(null);
    setNewPhotos((prev) => [
      ...prev,
      {
        id: `ph-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`,
        dataUrl: trimmed,
        caption: 'Parcel Verification Photo',
      },
    ]);
    setNewPhotoUrlInput('');
  };

  const handleSelectedParcelPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !selectedParcel) return;
    if (selectedPhotos.length >= 6) {
      setScanNotice('Maximum 6 photos allowed per parcel.');
      return;
    }
    setBusyAction(true);
    try {
      const file = files[0];
      const dataUrl = await compressParcelPhotoFile(file);
      const photo: ParcelPhoto = {
        id: `ph-${Date.now()}-${Math.floor(Math.random() * 9000 + 1000)}`,
        dataUrl,
        caption: file.name.replace(/\.[^.]+$/, '').slice(0, 100) || 'Dispatch Verification Photo',
      };
      await addParcelPhotoInFirestore(selectedParcel.waybill, photo, selectedPhotos.length);
      setScanNotice(`Added new picture to ${selectedParcel.waybill}.`);
    } catch (err) {
      setScanNotice(err instanceof Error ? err.message : 'Unable to attach picture.');
    } finally {
      setBusyAction(false);
      e.target.value = '';
    }
  };

  const handleCreateParcel = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateFormError(null);
    const cleanedCode = newCode
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '-')
      .replace(/^[-_]+/, '');
    const originHub = HUB_PRESETS[newOriginHub] ?? HUB_PRESETS.LHR;
    const destHub = HUB_PRESETS[newDestHub] ?? HUB_PRESETS.JFK;
    const statusOption =
      INITIAL_STATUS_OPTIONS.find((s) => s.label === newInitialStatus) ?? INITIAL_STATUS_OPTIONS[2];

    if (!cleanedCode || !/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(cleanedCode)) {
      setCreateFormError(
        'Tracking Code must be 4–32 letters/numbers (starting with a letter or number, e.g. GLC-482910).'
      );
      return;
    }

    if (
      newSenderName.trim().length < 2 ||
      newSenderAddress.trim().length < 2 ||
      newRecipient.trim().length < 2 ||
      newDestinationAddress.trim().length < 2 ||
      newParcelDescription.trim().length < 2
    ) {
      setCreateFormError(
        'Please enter at least 2 characters for Sender Name, Sender Address, Receiver Name, Receiver Delivery Address, and Parcel Contents/Description.'
      );
      return;
    }

    const originCityVal = newOriginCity.trim().length >= 2 ? newOriginCity.trim() : originHub.city;
    const destCityVal =
      newDestinationCity.trim().length >= 2 ? newDestinationCity.trim() : destHub.city;

    const currentPos =
      statusOption.stageIndex <= 1
        ? originHub.position
        : statusOption.stageIndex === 2
          ? {
              lat: Number(((originHub.position.lat + destHub.position.lat) / 2).toFixed(4)),
              lng: Number(((originHub.position.lng + destHub.position.lng) / 2).toFixed(4)),
            }
          : destHub.position;

    const activeGroundOrigin =
      statusOption.stageIndex <= 1 ? originHub.position : destHub.position;
    const activeGroundOriginLabel =
      statusOption.stageIndex <= 1 ? originHub.facility : destHub.facility;

    const currentLocationLabel =
      statusOption.stageIndex === 0
        ? `${originHub.facility} · Intake Desk`
        : statusOption.stageIndex === 1
          ? `${originHub.code} Export Customs Bonded Gate`
          : statusOption.stageIndex === 2
            ? `Air Corridor · ${originHub.code} → ${destHub.code}`
            : statusOption.stageIndex === 3
              ? `${destHub.facility} · Import Clearance`
              : statusOption.label.includes('Delivered')
                ? `Delivered · ${newDestinationAddress.trim()}`
                : `${destHub.code} Local Courier Dispatch Route`;

    const now = new Date();
    const dateStr = now.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    const utcStr = now.toISOString().slice(11, 16) + ' UTC';
    const flightNumber = `Flight GC-${Math.floor(200 + Math.random() * 700)}`;
    const sealNumber = `SEAL-${originHub.code}-${Math.floor(10000 + Math.random() * 89999)}`;

    const created: TrackableParcel = {
      waybill: cleanedCode,
      status: statusOption.label,
      statusExplanation: `Consignment ${cleanedCode} (${newWeight.trim() || '5.0 kg'}, ${newParcelDescription.trim()}) shipped by ${newSenderName.trim()} from ${originCityVal} to ${newRecipient.trim()} in ${destCityVal}. ${newHandlingProtocol.trim() || 'Standard Handling'}.`,
      nextAction:
        statusOption.stageIndex >= 4 && statusOption.label.includes('Delivered')
          ? `Delivered to ${newRecipient.trim()} at ${newDestinationAddress.trim()}.`
          : `Scheduled for delivery to ${newRecipient.trim()} at ${newDestinationAddress.trim()} (${newEstimatedDelivery.trim() || 'Tomorrow · 14:00 Local'}).`,
      currentStageIndex: statusOption.stageIndex,
      originCity: originCityVal,
      originFacility: newSenderAddress.trim() || originHub.facility,
      originCode: originHub.code,
      originPosition: originHub.position,
      currentPosition: currentPos,
      currentLocationLabel,
      currentLocationDetails: `${newParcelDescription.trim()} · ${newService}`,
      activeGroundOrigin,
      activeGroundOriginLabel,
      destinationCity: destCityVal,
      destinationAddress: newDestinationAddress.trim(),
      destinationCode: destHub.code,
      destinationPosition: destHub.position,
      service: newService,
      incoterms: newIncoterms.trim() || 'DDP · Duties Pre-Paid',
      weight: newWeight.trim() || '5.0 kg',
      dimensions: newDimensions.trim() || '40 × 30 × 20 cm',
      pieceCount: newPieceCount.trim() || '1 Sealed Parcel',
      flightRef: flightNumber,
      customsEntryRef: `GLC-CUS-${Math.floor(10000 + Math.random() * 89999)}`,
      customsStatus:
        statusOption.stageIndex >= 3
          ? 'Import Customs Cleared'
          : 'Pre-Cleared Electronic Manifest',
      securitySeal: sealNumber,
      handlingProtocol:
        newHandlingProtocol.trim() || 'Direct Chain-of-Custody Signature Verification',
      shipper: newSenderName.trim(),
      senderPhone: newSenderPhone.trim(),
      senderEmail: newSenderEmail.trim(),
      senderAddress: newSenderAddress.trim(),
      recipient: newRecipient.trim(),
      recipientPhone: newRecipientPhone.trim(),
      recipientEmail: newRecipientEmail.trim(),
      parcelDescription: newParcelDescription.trim(),
      declaredValue: newDeclaredValue.trim() || '$1,250 USD',
      dispatchedDate: `${dateStr} · ${utcStr}`,
      estimatedDelivery: newEstimatedDelivery.trim() || 'Tomorrow · 14:00 Local',
      photos: newPhotos,
      history: [
        {
          id: `${cleanedCode}-1`,
          date: dateStr,
          localTime: utcStr,
          utcTime: utcStr,
          hubCode: `${originHub.code}-HUB`,
          location: `${newSenderAddress.trim()} (${originCityVal})`,
          title: statusOption.label,
          explanation: `Waybill ${cleanedCode} registered by Global Courier Ltd for ${newParcelDescription.trim()}. Sender: ${newSenderName.trim()} → Receiver: ${newRecipient.trim()}.`,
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
      setLastCreatedWaybill(created.waybill);
      setNewCode(generateWaybillCode());
      setNewSenderName('');
      setNewSenderPhone('');
      setNewSenderEmail('');
      setNewSenderAddress('');
      setNewRecipient('');
      setNewRecipientPhone('');
      setNewRecipientEmail('');
      setNewDestinationAddress('');
      setNewParcelDescription('');
      setNewPhotos([]);
      setNewPhotoUrlInput('');
      setShowCreateForm(false);
      setScanNotice(
        `Registered live parcel ${created.waybill} with sender, receiver, and ${created.photos?.length ?? 0} picture(s).`
      );
    } catch (err) {
      setCreateFormError(`Could not create parcel: ${formatActionError(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetSamples = async () => {
    setBusyAction(true);
    try {
      await seedOrResetSampleParcelsInFirestore();
      setScanNotice('Synced and restored the 3 live sample parcels to Firestore.');
    } catch (err) {
      setScanNotice(`Could not reset samples: ${formatActionError(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteParcel = async (waybill: string) => {
    setBusyAction(true);
    try {
      await deleteParcelInFirestore(waybill);
      setScanNotice(`Removed consignment ${waybill}.`);
    } catch (err) {
      setScanNotice(`Could not remove parcel: ${formatActionError(err)}`);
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
    } catch (err) {
      setScanNotice(`Could not add courier: ${formatActionError(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeletePhoto = async (waybill: string, photoId: string, remainingCount: number) => {
    setBusyAction(true);
    try {
      await deleteParcelPhotoInFirestore(waybill, photoId, remainingCount);
      setScanNotice(`Removed picture from ${waybill}.`);
    } catch (err) {
      setScanNotice(`Could not remove picture: ${formatActionError(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleRemoveCourier = async (id: string) => {
    setBusyAction(true);
    try {
      await removeCourierInFirestore(id);
    } catch (err) {
      setScanNotice(`Could not remove courier: ${formatActionError(err)}`);
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuoteStatusChange = async (
    quoteId: string,
    status: QuoteInquiryRecord['status']
  ) => {
    try {
      await updateQuoteStatusInFirestore(quoteId, status);
    } catch (err) {
      setScanNotice(`Could not update quote status: ${formatActionError(err)}`);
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

          {lastCreatedWaybill && (
            <section className="rounded-xl bg-[#6C151E] border border-[#F5DABF]/50 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#F5DABF]/85">
                  Parcel Live &amp; Ready for Tracking
                </div>
                <div className="text-base sm:text-lg font-bold text-[#F5DABF]">
                  Tracking Code:{' '}
                  <span className="font-mono bg-[#092A28] px-2.5 py-0.5 rounded">
                    {lastCreatedWaybill}
                  </span>
                </div>
                <p className="text-xs text-[#F5DABF]/80">
                  Copy this tracking code or open the live tracking view directly with full sender,
                  receiver, parcel specifications, and pictures.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => handleCopyCode(lastCreatedWaybill)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#F5DABF]/45 text-[#F5DABF] hover:bg-[#092A28] transition-colors"
                >
                  {copiedWaybill === lastCreatedWaybill ? (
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
                <a
                  href={`/track?code=${encodeURIComponent(lastCreatedWaybill)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors"
                >
                  <span>Track Parcel Now</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => setLastCreatedWaybill(null)}
                  aria-label="Dismiss created notice"
                  className="p-2 rounded-lg text-[#F5DABF]/75 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </section>
          )}

          {/* Register New Parcel Form */}
          {showCreateForm && (
            <section className="rounded-xl bg-[#092A28] border border-[#6C151E] p-6 sm:p-8 space-y-6">
              <div className="border-b border-[#F5DABF]/15 pb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold text-[#F5DABF]">
                    Register New Parcel Consignment
                  </h2>
                  <p className="text-xs text-[#F5DABF]/75">
                    Fill in complete sender, receiver, parcel specifications, and inspection
                    pictures. Immediately trackable with the tracking code.
                  </p>
                </div>
              </div>

              {createFormError && (
                <div className="rounded-lg bg-[#6C151E] border border-[#F5DABF]/45 px-4 py-2.5 text-xs text-[#F5DABF]">
                  {createFormError}
                </div>
              )}

              <form onSubmit={handleCreateParcel} noValidate className="space-y-7">
                {/* 1. Waybill, Hubs & Dispatch Status */}
                <div className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#F5DABF]/85">
                    1. Tracking Code &amp; Route Hubs
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                        Tracking Code *
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={newCode}
                          onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                          required
                          className="w-full px-3 py-2.5 text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                        />
                        <button
                          type="button"
                          onClick={() => setNewCode(generateWaybillCode())}
                          title="Generate new tracking code"
                          className="px-2.5 py-2 text-xs font-semibold rounded-lg border border-[#F5DABF]/30 text-[#F5DABF] hover:bg-[#6C151E] transition-colors shrink-0"
                        >
                          New
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                        Origin Hub
                      </label>
                      <select
                        value={newOriginHub}
                        onChange={(e) => {
                          const code = e.target.value;
                          setNewOriginHub(code);
                          if (HUB_PRESETS[code]) setNewOriginCity(HUB_PRESETS[code].city);
                        }}
                        className="w-full px-3 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      >
                        {Object.values(HUB_PRESETS).map((hub) => (
                          <option key={hub.code} value={hub.code}>
                            {hub.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                        Destination Hub
                      </label>
                      <select
                        value={newDestHub}
                        onChange={(e) => {
                          const code = e.target.value;
                          setNewDestHub(code);
                          if (HUB_PRESETS[code]) setNewDestinationCity(HUB_PRESETS[code].city);
                        }}
                        className="w-full px-3 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      >
                        {Object.values(HUB_PRESETS).map((hub) => (
                          <option key={hub.code} value={hub.code}>
                            {hub.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                        Initial Status
                      </label>
                      <select
                        value={newInitialStatus}
                        onChange={(e) => setNewInitialStatus(e.target.value)}
                        className="w-full px-3 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      >
                        {INITIAL_STATUS_OPTIONS.map((opt) => (
                          <option key={opt.label} value={opt.label}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1.5">
                        Estimated Delivery
                      </label>
                      <input
                        type="text"
                        value={newEstimatedDelivery}
                        onChange={(e) => setNewEstimatedDelivery(e.target.value)}
                        placeholder="e.g. 24 Nov 2026 · 14:00"
                        className="w-full px-3 py-2.5 text-xs sm:text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                  </div>
                </div>

                {/* 2. Sender & Receiver Information */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-[#F5DABF]/15">
                  {/* Sender Details */}
                  <div className="space-y-3 rounded-xl bg-[#0F3D3A]/60 border border-[#F5DABF]/20 p-4 sm:p-5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#F5DABF]">
                      2. Sender Information
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Sender Full Name / Company *
                        </label>
                        <input
                          type="text"
                          value={newSenderName}
                          onChange={(e) => setNewSenderName(e.target.value)}
                          placeholder="e.g. Apex Medical Supplies Ltd"
                          required
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Sender Phone
                        </label>
                        <input
                          type="tel"
                          value={newSenderPhone}
                          onChange={(e) => setNewSenderPhone(e.target.value)}
                          placeholder="+44 20 7946 0192"
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Sender Email
                        </label>
                        <input
                          type="text"
                          value={newSenderEmail}
                          onChange={(e) => setNewSenderEmail(e.target.value)}
                          placeholder="dispatch@sender.com"
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Origin City / Country *
                        </label>
                        <input
                          type="text"
                          value={newOriginCity}
                          onChange={(e) => setNewOriginCity(e.target.value)}
                          placeholder="London, United Kingdom"
                          required
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Sender Street Address *
                        </label>
                        <input
                          type="text"
                          value={newSenderAddress}
                          onChange={(e) => setNewSenderAddress(e.target.value)}
                          placeholder="24 Bishopsgate, London EC2N"
                          required
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Receiver Details */}
                  <div className="space-y-3 rounded-xl bg-[#0F3D3A]/60 border border-[#F5DABF]/20 p-4 sm:p-5">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#F5DABF]">
                      3. Receiver Information
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Receiver Full Name / Organization *
                        </label>
                        <input
                          type="text"
                          value={newRecipient}
                          onChange={(e) => setNewRecipient(e.target.value)}
                          placeholder="e.g. Dr. Elena Vance / Thornton LLP"
                          required
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Receiver Phone
                        </label>
                        <input
                          type="tel"
                          value={newRecipientPhone}
                          onChange={(e) => setNewRecipientPhone(e.target.value)}
                          placeholder="+1 346 525 4839"
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Receiver Email
                        </label>
                        <input
                          type="text"
                          value={newRecipientEmail}
                          onChange={(e) => setNewRecipientEmail(e.target.value)}
                          placeholder="recipient@company.com"
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Destination City / Country *
                        </label>
                        <input
                          type="text"
                          value={newDestinationCity}
                          onChange={(e) => setNewDestinationCity(e.target.value)}
                          placeholder="New York, United States"
                          required
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                          Receiver Delivery Street Address *
                        </label>
                        <input
                          type="text"
                          value={newDestinationAddress}
                          onChange={(e) => setNewDestinationAddress(e.target.value)}
                          placeholder="450 Lexington Ave, Suite 2200"
                          required
                          className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#092A28] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                        />
                      </div>
                    </div>
                  </div>
                </div>

                {/* 4. Parcel Information */}
                <div className="space-y-3 pt-2 border-t border-[#F5DABF]/15">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#F5DABF]/85">
                    4. Parcel Information &amp; Specifications
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Parcel Contents / Description *
                      </label>
                      <input
                        type="text"
                        value={newParcelDescription}
                        onChange={(e) => setNewParcelDescription(e.target.value)}
                        placeholder="e.g. Sealed diagnostic hardware & commercial documents"
                        required
                        className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Service Tier
                      </label>
                      <select
                        value={newService}
                        onChange={(e) => setNewService(e.target.value)}
                        className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      >
                        <option>Air Express Priority</option>
                        <option>Diplomatic &amp; Commercial Express</option>
                        <option>Cold-Chain Biotech (+2°C to +8°C)</option>
                        <option>Worldwide Ocean-Air Consolidation</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Weight
                      </label>
                      <input
                        type="text"
                        value={newWeight}
                        onChange={(e) => setNewWeight(e.target.value)}
                        placeholder="5.0 kg"
                        className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Dimensions
                      </label>
                      <input
                        type="text"
                        value={newDimensions}
                        onChange={(e) => setNewDimensions(e.target.value)}
                        placeholder="40 × 30 × 20 cm"
                        className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Piece / Carton Count
                      </label>
                      <input
                        type="text"
                        value={newPieceCount}
                        onChange={(e) => setNewPieceCount(e.target.value)}
                        placeholder="1 Sealed Parcel"
                        className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Declared Customs Value
                      </label>
                      <input
                        type="text"
                        value={newDeclaredValue}
                        onChange={(e) => setNewDeclaredValue(e.target.value)}
                        placeholder="$1,250 USD"
                        className="w-full px-3.5 py-2 text-sm font-mono rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Trade Incoterms
                      </label>
                      <input
                        type="text"
                        value={newIncoterms}
                        onChange={(e) => setNewIncoterms(e.target.value)}
                        placeholder="DDP · Duties Pre-Paid"
                        className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="block text-xs font-medium text-[#F5DABF]/80 mb-1">
                        Handling Protocol / Special Instructions
                      </label>
                      <input
                        type="text"
                        value={newHandlingProtocol}
                        onChange={(e) => setNewHandlingProtocol(e.target.value)}
                        placeholder="Direct Chain-of-Custody Signature Verification"
                        className="w-full px-3.5 py-2 text-sm rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] focus:outline-none focus:border-[#F5DABF]"
                      />
                    </div>
                  </div>
                </div>

                {/* 5. Parcel Pictures */}
                <div className="space-y-3 pt-2 border-t border-[#F5DABF]/15">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#F5DABF]/85 flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      <span>5. Parcel Pictures ({newPhotos.length}/6)</span>
                    </h3>
                    <span className="text-[11px] text-[#F5DABF]/65">
                      Upload photos of the parcel, packaging, or security seal (auto-optimized).
                    </span>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
                    <label className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold rounded-lg bg-[#0F3D3A] border border-dashed border-[#F5DABF]/45 text-[#F5DABF] hover:bg-[#6C151E] transition-colors cursor-pointer shrink-0">
                      <Upload className="w-4 h-4" />
                      <span>{photoUploadBusy ? 'Optimizing...' : 'Upload Parcel Pictures'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={photoUploadBusy || newPhotos.length >= 6}
                        onChange={handlePhotoFilesSelected}
                        className="sr-only"
                      />
                    </label>

                    <div className="flex-1 flex gap-2">
                      <input
                        type="url"
                        value={newPhotoUrlInput}
                        onChange={(e) => setNewPhotoUrlInput(e.target.value)}
                        placeholder="Or paste https:// image URL..."
                        className="flex-1 px-3.5 py-2 text-xs rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/30 text-[#F5DABF] placeholder:text-[#F5DABF]/45 focus:outline-none focus:border-[#F5DABF]"
                      />
                      <button
                        type="button"
                        onClick={handleAddPhotoUrl}
                        disabled={newPhotos.length >= 6}
                        className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-[#F5DABF]/35 text-[#F5DABF] hover:bg-[#6C151E] transition-colors disabled:opacity-50 shrink-0"
                      >
                        Add URL
                      </button>
                    </div>
                  </div>

                  {newPhotos.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2">
                      {newPhotos.map((photo, idx) => (
                        <div
                          key={photo.id}
                          className="rounded-lg bg-[#0F3D3A] border border-[#F5DABF]/25 overflow-hidden flex flex-col"
                        >
                          <div className="relative aspect-square bg-[#092A28]">
                            <img
                              src={photo.dataUrl}
                              alt={photo.caption || `Parcel photo ${idx + 1}`}
                              className="w-full h-full object-cover"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setNewPhotos((prev) => prev.filter((p) => p.id !== photo.id))
                              }
                              aria-label="Remove parcel photo"
                              className="absolute top-1.5 right-1.5 p-1 rounded-full bg-[#6C151E] text-[#F5DABF] hover:bg-white hover:text-[#6C151E] transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <input
                            type="text"
                            value={photo.caption}
                            onChange={(e) =>
                              setNewPhotos((prev) =>
                                prev.map((p) =>
                                  p.id === photo.id ? { ...p, caption: e.target.value } : p
                                )
                              )
                            }
                            placeholder="Photo label"
                            className="px-2 py-1.5 text-[11px] bg-[#0F3D3A] text-[#F5DABF] border-t border-[#F5DABF]/15 focus:outline-none"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {createFormError && (
                  <div className="rounded-lg bg-[#6C151E] border border-[#F5DABF]/45 px-4 py-2.5 text-xs text-[#F5DABF]">
                    {createFormError}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-3 pt-3 border-t border-[#F5DABF]/15">
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-[#F5DABF]/30 text-[#F5DABF] hover:bg-[#6C151E] transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busyAction || photoUploadBusy}
                    className="px-6 py-2.5 text-xs sm:text-sm font-bold rounded-lg bg-[#F5DABF] text-[#6C151E] hover:bg-white transition-colors disabled:opacity-60"
                  >
                    {busyAction ? 'Creating Live Parcel...' : 'Create & Activate Live Tracking Code'}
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
                      {INITIAL_STATUS_OPTIONS.map((opt) => (
                        <option key={opt.label} value={opt.label}>
                          {opt.label}
                        </option>
                      ))}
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

                {/* Attached Parcel Pictures Manager */}
                <div className="pt-5 border-t border-[#F5DABF]/15 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-[#F5DABF] flex items-center gap-1.5">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Parcel Inspection Pictures ({selectedPhotos.length}/6)</span>
                    </div>
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-[#F5DABF]/35 text-[#F5DABF] hover:bg-[#6C151E] transition-colors cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Attach Picture</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={busyAction || selectedPhotos.length >= 6}
                        onChange={handleSelectedParcelPhotoUpload}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {selectedPhotos.length === 0 ? (
                    <p className="text-xs text-[#F5DABF]/65">
                      No pictures attached to {selectedParcel.waybill} yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                      {selectedPhotos.map((photo) => (
                        <div
                          key={photo.id}
                          className="relative aspect-square rounded-lg overflow-hidden border border-[#F5DABF]/25 bg-[#0F3D3A]"
                        >
                          <img
                            src={photo.dataUrl}
                            alt={photo.caption || 'Parcel photo'}
                            className="w-full h-full object-cover"
                          />
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() =>
                              handleDeletePhoto(
                                selectedParcel.waybill,
                                photo.id,
                                Math.max(0, selectedPhotos.length - 1)
                              )
                            }
                            aria-label="Delete parcel photo"
                            className="absolute top-1 right-1 p-1 rounded-full bg-[#6C151E] text-[#F5DABF] hover:bg-white hover:text-[#6C151E] transition-colors"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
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
                      onClick={() => handleRemoveCourier(courier.id)}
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
                        handleQuoteStatusChange(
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
