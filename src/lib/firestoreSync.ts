import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  extractWaybillCode,
  findParcelInList,
  INITIAL_PARCELS,
  type GeoPoint,
  type ParcelHistoryEvent,
  type ParcelPhoto,
  type TrackableParcel,
} from '../data/shipments';

export interface AdminCourier {
  id: string;
  name: string;
  hub: string;
  routeCode: string;
}

export interface QuoteInquiryRecord {
  id: string;
  reference: string;
  originCountry: string;
  destinationCountry: string;
  serviceTier: string;
  weightKg: number;
  contactEmail: string;
  shipmentNotes: string;
  status: 'New' | 'Quoted' | 'Booked';
}

function clampString(val: string, maxLen: number, fallback = '', minLen = 0): string {
  const trimmed = (val || '').trim();
  const resolved = trimmed.length >= minLen ? trimmed : (fallback || trimmed).trim();
  return resolved.slice(0, maxLen);
}

function sanitizeGeoPoint(pt: GeoPoint): GeoPoint {
  return {
    lat: Math.max(-90, Math.min(90, Number(pt.lat) || 0)),
    lng: Math.max(-180, Math.min(180, Number(pt.lng) || 0)),
  };
}

function docToParcel(
  waybill: string,
  data: Record<string, unknown>,
  history: ParcelHistoryEvent[],
  photos: ParcelPhoto[] = []
): TrackableParcel {
  return {
    waybill: String(data.waybill ?? waybill),
    status: String(data.status ?? 'In Transit'),
    statusExplanation: String(data.statusExplanation ?? ''),
    nextAction: String(data.nextAction ?? ''),
    currentStageIndex: Number(data.currentStageIndex ?? 0),
    originCity: String(data.originCity ?? ''),
    originFacility: String(data.originFacility ?? ''),
    originCode: String(data.originCode ?? ''),
    originPosition: (data.originPosition as GeoPoint) ?? { lat: 0, lng: 0 },
    currentPosition: (data.currentPosition as GeoPoint) ?? { lat: 0, lng: 0 },
    currentLocationLabel: String(data.currentLocationLabel ?? ''),
    currentLocationDetails: String(data.currentLocationDetails ?? ''),
    activeGroundOrigin: (data.activeGroundOrigin as GeoPoint) ?? { lat: 0, lng: 0 },
    activeGroundOriginLabel: String(data.activeGroundOriginLabel ?? ''),
    destinationCity: String(data.destinationCity ?? ''),
    destinationAddress: String(data.destinationAddress ?? ''),
    destinationCode: String(data.destinationCode ?? ''),
    destinationPosition: (data.destinationPosition as GeoPoint) ?? { lat: 0, lng: 0 },
    service: String(data.service ?? ''),
    incoterms: String(data.incoterms ?? ''),
    weight: String(data.weight ?? ''),
    dimensions: String(data.dimensions ?? ''),
    pieceCount: String(data.pieceCount ?? ''),
    flightRef: String(data.flightRef ?? ''),
    customsEntryRef: String(data.customsEntryRef ?? ''),
    customsStatus: String(data.customsStatus ?? ''),
    securitySeal: String(data.securitySeal ?? ''),
    handlingProtocol: String(data.handlingProtocol ?? ''),
    shipper: String(data.shipper ?? ''),
    senderPhone: data.senderPhone ? String(data.senderPhone) : '',
    senderEmail: data.senderEmail ? String(data.senderEmail) : '',
    senderAddress: data.senderAddress ? String(data.senderAddress) : '',
    recipient: String(data.recipient ?? ''),
    recipientPhone: data.recipientPhone ? String(data.recipientPhone) : '',
    recipientEmail: data.recipientEmail ? String(data.recipientEmail) : '',
    parcelDescription: data.parcelDescription ? String(data.parcelDescription) : '',
    declaredValue: data.declaredValue ? String(data.declaredValue) : '',
    dispatchedDate: String(data.dispatchedDate ?? ''),
    estimatedDelivery: String(data.estimatedDelivery ?? ''),
    photos,
    history,
  };
}

function docToParcelPhoto(data: Record<string, unknown>, id: string): ParcelPhoto {
  return {
    id: String(data.id ?? id),
    dataUrl: String(data.dataUrl ?? ''),
    caption: String(data.caption ?? ''),
  };
}

function docToHistoryEvent(data: Record<string, unknown>, id: string): ParcelHistoryEvent {
  return {
    id: String(data.id ?? id),
    date: String(data.date ?? ''),
    localTime: String(data.localTime ?? ''),
    utcTime: String(data.utcTime ?? ''),
    hubCode: String(data.hubCode ?? ''),
    location: String(data.location ?? ''),
    title: String(data.title ?? ''),
    explanation: String(data.explanation ?? ''),
    scanCode: String(data.scanCode ?? ''),
    completed: Boolean(data.completed),
    isCurrent: Boolean(data.isCurrent),
  };
}

function buildParcelPayload(parcel: TrackableParcel, checkpointCount: number) {
  return {
    waybill: clampString(parcel.waybill, 32),
    status: clampString(parcel.status, 120, 'Parcel Registered', 2),
    statusExplanation: clampString(parcel.statusExplanation, 1200, 'Registered in Global Courier Ltd system.', 2),
    nextAction: clampString(parcel.nextAction, 600, 'Scheduled for dispatch.', 2),
    currentStageIndex: Math.max(0, Math.min(4, Math.trunc(parcel.currentStageIndex))),
    originCity: clampString(parcel.originCity, 120, 'Origin Hub', 2),
    originFacility: clampString(parcel.originFacility, 180, 'Origin Dispatch Facility', 2),
    originCode: clampString(parcel.originCode, 16, 'GLC', 2),
    originPosition: sanitizeGeoPoint(parcel.originPosition),
    currentPosition: sanitizeGeoPoint(parcel.currentPosition),
    currentLocationLabel: clampString(parcel.currentLocationLabel, 180, 'Dispatch Hub', 2),
    currentLocationDetails: clampString(parcel.currentLocationDetails, 400, 'Parcel registered.', 2),
    activeGroundOrigin: sanitizeGeoPoint(parcel.activeGroundOrigin),
    activeGroundOriginLabel: clampString(parcel.activeGroundOriginLabel, 180, 'Dispatch Hub', 2),
    destinationCity: clampString(parcel.destinationCity, 120, 'Destination City', 2),
    destinationAddress: clampString(parcel.destinationAddress, 240, 'Destination Address', 2),
    destinationCode: clampString(parcel.destinationCode, 16, 'DEST', 2),
    destinationPosition: sanitizeGeoPoint(parcel.destinationPosition),
    service: clampString(parcel.service, 120, 'Air Express Priority', 2),
    incoterms: clampString(parcel.incoterms, 120, 'DDP · Duties Pre-Paid', 2),
    weight: clampString(parcel.weight, 64, '1.0 kg', 1),
    dimensions: clampString(parcel.dimensions, 100, '30 × 20 × 15 cm', 1),
    pieceCount: clampString(parcel.pieceCount, 80, '1 Parcel', 1),
    flightRef: clampString(parcel.flightRef, 120, 'Flight GC-200', 1),
    customsEntryRef: clampString(parcel.customsEntryRef, 80, 'GLC-CUS-10000', 1),
    customsStatus: clampString(parcel.customsStatus, 160, 'Pre-Cleared Electronic Manifest', 1),
    securitySeal: clampString(parcel.securitySeal, 80, 'SEAL-GLC-10000', 1),
    handlingProtocol: clampString(parcel.handlingProtocol, 160, 'Chain-of-Custody Verification', 1),
    shipper: clampString(parcel.shipper, 180, 'Sender', 1),
    senderPhone: clampString(parcel.senderPhone ?? '', 64),
    senderEmail: clampString(parcel.senderEmail ?? '', 160),
    senderAddress: clampString(parcel.senderAddress ?? '', 240),
    recipient: clampString(parcel.recipient, 180, 'Recipient', 1),
    recipientPhone: clampString(parcel.recipientPhone ?? '', 64),
    recipientEmail: clampString(parcel.recipientEmail ?? '', 160),
    parcelDescription: clampString(parcel.parcelDescription ?? '', 500),
    declaredValue: clampString(parcel.declaredValue ?? '', 80),
    photoCount: Math.max(0, Math.min(12, Math.trunc(parcel.photos?.length ?? 0))),
    dispatchedDate: clampString(parcel.dispatchedDate, 80, 'Today', 1),
    estimatedDelivery: clampString(parcel.estimatedDelivery, 80, 'Pending', 1),
    checkpointCount: Math.max(0, Math.min(500, Math.trunc(checkpointCount))),
  };
}

/**
 * Real-time subscription to a single tracked parcel by waybill code,
 * including its chain-of-custody history subcollection.
 * Falls back to built-in sample parcels if the document has not yet been seeded to Firestore.
 */
export function subscribeToParcelByWaybill(
  rawCode: string,
  onResult: (parcel: TrackableParcel | null, isLiveFromFirestore: boolean) => void,
  onNotFound: () => void
): Unsubscribe {
  const waybill = extractWaybillCode(rawCode);
  if (!waybill || !/^[A-Z0-9][A-Z0-9_-]{3,31}$/.test(waybill)) {
    onNotFound();
    return () => {};
  }

  let historyUnsub: Unsubscribe | null = null;
  let photosUnsub: Unsubscribe | null = null;
  let latestParcelData: Record<string, unknown> | null = null;
  let latestHistory: ParcelHistoryEvent[] = [];
  let latestPhotos: ParcelPhoto[] = [];

  const parcelRef = doc(db, 'parcels', waybill);
  const unsubParcel = onSnapshot(
    parcelRef,
    (snap) => {
      if (!snap.exists()) {
        if (historyUnsub) {
          historyUnsub();
          historyUnsub = null;
        }
        if (photosUnsub) {
          photosUnsub();
          photosUnsub = null;
        }
        const fallback = findParcelInList(INITIAL_PARCELS, waybill);
        if (fallback) {
          onResult(fallback, false);
        } else {
          onResult(null, false);
          onNotFound();
        }
        return;
      }

      latestParcelData = snap.data() as Record<string, unknown>;
      onResult(docToParcel(waybill, latestParcelData, latestHistory, latestPhotos), true);

      if (!historyUnsub) {
        const historyPath = `parcels/${waybill}/history`;
        const historyQuery = query(
          collection(db, 'parcels', waybill, 'history'),
          orderBy('orderIndex', 'asc'),
          limit(100)
        );
        historyUnsub = onSnapshot(
          historyQuery,
          (histSnap) => {
            latestHistory = histSnap.docs.map((d) =>
              docToHistoryEvent(d.data() as Record<string, unknown>, d.id)
            );
            if (latestParcelData) {
              onResult(docToParcel(waybill, latestParcelData, latestHistory, latestPhotos), true);
            }
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, historyPath);
          }
        );
      }

      if (!photosUnsub) {
        const photosPath = `parcels/${waybill}/photos`;
        const photosQuery = query(
          collection(db, 'parcels', waybill, 'photos'),
          orderBy('orderIndex', 'asc'),
          limit(12)
        );
        photosUnsub = onSnapshot(
          photosQuery,
          (photoSnap) => {
            latestPhotos = photoSnap.docs.map((d) =>
              docToParcelPhoto(d.data() as Record<string, unknown>, d.id)
            );
            if (latestParcelData) {
              onResult(docToParcel(waybill, latestParcelData, latestHistory, latestPhotos), true);
            }
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, photosPath);
          }
        );
      }
    },
    (err) => {
      handleFirestoreError(err, OperationType.GET, `parcels/${waybill}`);
    }
  );

  return () => {
    unsubParcel();
    if (historyUnsub) historyUnsub();
    if (photosUnsub) photosUnsub();
  };
}

/**
 * Real-time subscription to all parcels for authenticated Admins.
 */
export function subscribeToAdminParcels(
  onUpdate: (parcels: TrackableParcel[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = 'parcels';
  const q = query(collection(db, path), orderBy('updatedAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return docToParcel(d.id, data, []);
      });
      onUpdate(list);
    },
    (err) => {
      if (onError) {
        onError(err);
      } else {
        handleFirestoreError(err, OperationType.LIST, path);
      }
    }
  );
}

/**
 * Real-time subscription to a parcel's history subcollection for Admin Portal.
 */
export function subscribeToParcelHistory(
  waybill: string,
  onUpdate: (events: ParcelHistoryEvent[]) => void
): Unsubscribe {
  const clean = extractWaybillCode(waybill);
  if (!clean) {
    onUpdate([]);
    return () => {};
  }
  const path = `parcels/${clean}/history`;
  const q = query(collection(db, 'parcels', clean, 'history'), orderBy('orderIndex', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => docToHistoryEvent(d.data() as Record<string, unknown>, d.id))
      );
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

/**
 * Real-time subscription to a parcel's photos subcollection for Admin Portal.
 */
export function subscribeToParcelPhotos(
  waybill: string,
  onUpdate: (photos: ParcelPhoto[]) => void
): Unsubscribe {
  const clean = extractWaybillCode(waybill);
  if (!clean) {
    onUpdate([]);
    return () => {};
  }
  const path = `parcels/${clean}/photos`;
  const q = query(collection(db, 'parcels', clean, 'photos'), orderBy('orderIndex', 'asc'), limit(12));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => docToParcelPhoto(d.data() as Record<string, unknown>, d.id))
      );
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

/**
 * Real-time subscription to fleet courier roster for authenticated Admins.
 */
export function subscribeToCouriers(
  onUpdate: (couriers: AdminCourier[]) => void
): Unsubscribe {
  const path = 'couriers';
  const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: String(data.id ?? d.id),
            name: String(data.name ?? ''),
            hub: String(data.hub ?? ''),
            routeCode: String(data.routeCode ?? ''),
          };
        })
      );
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

/**
 * Real-time subscription to customer quote inquiries for authenticated Admins.
 */
export function subscribeToQuotes(
  onUpdate: (quotes: QuoteInquiryRecord[]) => void
): Unsubscribe {
  const path = 'quotes';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snap) => {
      onUpdate(
        snap.docs.map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            reference: String(data.reference ?? d.id),
            originCountry: String(data.originCountry ?? ''),
            destinationCountry: String(data.destinationCountry ?? ''),
            serviceTier: String(data.serviceTier ?? ''),
            weightKg: Number(data.weightKg ?? 0),
            contactEmail: String(data.contactEmail ?? ''),
            shipmentNotes: String(data.shipmentNotes ?? ''),
            status: (data.status as QuoteInquiryRecord['status']) ?? 'New',
          };
        })
      );
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function createParcelInFirestore(parcel: TrackableParcel): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Admin session expired. Please sign in again.');
  }
  await auth.currentUser.getIdToken(true);

  const waybill = clampString(extractWaybillCode(parcel.waybill), 32);
  const path = `parcels/${waybill}`;
  const parcelRef = doc(db, 'parcels', waybill);

  const existingSnap = await getDoc(parcelRef);
  if (existingSnap.exists()) {
    throw new Error(
      `Tracking code "${waybill}" already exists. Click "New" to generate a fresh tracking code.`
    );
  }

  try {
    await setDoc(parcelRef, {
      ...buildParcelPayload({ ...parcel, waybill }, parcel.history.length),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  for (let i = 0; i < parcel.history.length; i++) {
    const evt = parcel.history[i];
    const evtId = clampString(evt.id, 64, `${waybill}-${i + 1}`, 1);
    const evtPath = `parcels/${waybill}/history/${evtId}`;
    try {
      await setDoc(doc(db, 'parcels', waybill, 'history', evtId), {
        id: evtId,
        orderIndex: i,
        date: clampString(evt.date, 40, 'Today', 1),
        localTime: clampString(evt.localTime, 40, '00:00 UTC', 1),
        utcTime: clampString(evt.utcTime, 40, '00:00 UTC', 1),
        hubCode: clampString(evt.hubCode, 24, 'GLC-HUB', 1),
        location: clampString(evt.location, 200, 'Origin Hub', 1),
        title: clampString(evt.title, 160, 'Parcel Registered', 1),
        explanation: clampString(evt.explanation, 1000, 'Parcel registered.', 1),
        scanCode: clampString(evt.scanCode, 32, 'COL-100', 1),
        completed: Boolean(evt.completed),
        isCurrent: Boolean(evt.isCurrent),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      await deleteDoc(parcelRef).catch(() => {});
      handleFirestoreError(err, OperationType.CREATE, evtPath);
    }
  }

  const photos = parcel.photos ?? [];
  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const photoId = clampString(photo.id, 64, `ph-${i + 1}`, 1);
    const photoPath = `parcels/${waybill}/photos/${photoId}`;
    try {
      await setDoc(doc(db, 'parcels', waybill, 'photos', photoId), {
        id: photoId,
        orderIndex: i,
        dataUrl: photo.dataUrl.slice(0, 380000),
        caption: clampString(photo.caption, 160),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      await deleteDoc(parcelRef).catch(() => {});
      handleFirestoreError(err, OperationType.CREATE, photoPath);
    }
  }
}

export async function addParcelPhotoInFirestore(
  waybill: string,
  photo: ParcelPhoto,
  nextOrderIndex: number
): Promise<void> {
  const clean = extractWaybillCode(waybill);
  const photoId = clampString(photo.id, 64);
  const path = `parcels/${clean}/photos/${photoId}`;
  try {
    await setDoc(doc(db, 'parcels', clean, 'photos', photoId), {
      id: photoId,
      orderIndex: Math.max(0, Math.min(20, Math.trunc(nextOrderIndex))),
      dataUrl: photo.dataUrl.slice(0, 380000),
      caption: clampString(photo.caption, 160),
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'parcels', clean), {
      photoCount: Math.max(0, Math.min(12, Math.trunc(nextOrderIndex + 1))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteParcelPhotoInFirestore(
  waybill: string,
  photoId: string,
  remainingCount: number
): Promise<void> {
  const clean = extractWaybillCode(waybill);
  const cleanPhotoId = clampString(photoId, 64);
  const path = `parcels/${clean}/photos/${cleanPhotoId}`;
  try {
    await deleteDoc(doc(db, 'parcels', clean, 'photos', cleanPhotoId));
    await updateDoc(doc(db, 'parcels', clean), {
      photoCount: Math.max(0, Math.min(12, Math.trunc(remainingCount))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function updateParcelStatusInFirestore(
  waybill: string,
  nextStatus: string,
  stageIndex: number
): Promise<void> {
  const clean = extractWaybillCode(waybill);
  const path = `parcels/${clean}`;
  try {
    await updateDoc(doc(db, 'parcels', clean), {
      status: clampString(nextStatus, 120),
      currentStageIndex: Math.max(0, Math.min(4, Math.trunc(stageIndex))),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function appendCheckpointInFirestore(
  parcel: TrackableParcel,
  newEvent: ParcelHistoryEvent,
  existingHistory: ParcelHistoryEvent[]
): Promise<void> {
  const waybill = extractWaybillCode(parcel.waybill);
  const path = `parcels/${waybill}/history/${newEvent.id}`;
  try {
    for (const prevEvt of existingHistory) {
      if (prevEvt.isCurrent) {
        await updateDoc(doc(db, 'parcels', waybill, 'history', prevEvt.id), {
          isCurrent: false,
          completed: prevEvt.completed,
        });
      }
    }

    const orderIndex = existingHistory.length;
    await setDoc(doc(db, 'parcels', waybill, 'history', newEvent.id), {
      id: clampString(newEvent.id, 64),
      orderIndex,
      date: clampString(newEvent.date, 40),
      localTime: clampString(newEvent.localTime, 40),
      utcTime: clampString(newEvent.utcTime, 40),
      hubCode: clampString(newEvent.hubCode, 24),
      location: clampString(newEvent.location, 200),
      title: clampString(newEvent.title, 160),
      explanation: clampString(newEvent.explanation, 1000),
      scanCode: clampString(newEvent.scanCode, 32),
      completed: Boolean(newEvent.completed),
      isCurrent: true,
      createdAt: serverTimestamp(),
    });

    await updateDoc(doc(db, 'parcels', waybill), {
      currentLocationLabel: clampString(newEvent.location, 180),
      currentLocationDetails: clampString(newEvent.explanation, 400),
      checkpointCount: existingHistory.length + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteParcelInFirestore(waybill: string): Promise<void> {
  const clean = extractWaybillCode(waybill);
  const path = `parcels/${clean}`;
  try {
    const histSnap = await getDocs(query(collection(db, 'parcels', clean, 'history'), limit(200)));
    for (const d of histSnap.docs) {
      await deleteDoc(d.ref);
    }
    const photoSnap = await getDocs(query(collection(db, 'parcels', clean, 'photos'), limit(50)));
    for (const d of photoSnap.docs) {
      await deleteDoc(d.ref);
    }
    await deleteDoc(doc(db, 'parcels', clean));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function seedOrResetSampleParcelsInFirestore(): Promise<void> {
  for (const parcel of INITIAL_PARCELS) {
    const existingSnap = await getDoc(doc(db, 'parcels', parcel.waybill));
    if (existingSnap.exists()) {
      await deleteParcelInFirestore(parcel.waybill);
    }
    await createParcelInFirestore(parcel);
  }
}

export async function addCourierInFirestore(courier: AdminCourier): Promise<void> {
  const path = `couriers/${courier.id}`;
  try {
    await setDoc(doc(db, 'couriers', courier.id), {
      id: clampString(courier.id, 64),
      name: clampString(courier.name, 120),
      hub: clampString(courier.hub, 120),
      routeCode: clampString(courier.routeCode, 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function removeCourierInFirestore(id: string): Promise<void> {
  const path = `couriers/${id}`;
  try {
    await deleteDoc(doc(db, 'couriers', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function submitQuoteInquiryToFirestore(input: {
  reference: string;
  originCountry: string;
  destinationCountry: string;
  serviceTier: string;
  weightKg: number;
  contactEmail: string;
  shipmentNotes: string;
}): Promise<void> {
  const refCode = clampString(input.reference, 32);
  const path = `quotes/${refCode}`;
  try {
    await setDoc(doc(db, 'quotes', refCode), {
      reference: refCode,
      originCountry: clampString(input.originCountry, 120),
      destinationCountry: clampString(input.destinationCountry, 120),
      serviceTier: clampString(input.serviceTier, 120),
      weightKg: Math.max(0.1, Math.min(100000, Number(input.weightKg))),
      contactEmail: clampString(input.contactEmail, 160),
      shipmentNotes: clampString(input.shipmentNotes, 500),
      status: 'New',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateQuoteStatusInFirestore(
  quoteId: string,
  status: QuoteInquiryRecord['status']
): Promise<void> {
  const path = `quotes/${quoteId}`;
  try {
    await updateDoc(doc(db, 'quotes', quoteId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
