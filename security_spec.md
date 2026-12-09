# Global Courier Ltd — Firestore Security Specification

## 1. Data Invariants
1. **Parcel Waybill Integrity**: A `/parcels/{parcelId}` document must use an uppercase alphanumeric ID matching `^[a-zA-Z0-9_\\-]+$`, its `waybill` must match `parcelId`, `createdAt` is immutable, and `updatedAt` must equal `request.time`.
2. **No Unauthenticated Listing of Parcels**: Public customers can `get` a single parcel by exact waybill code (`allow get`), but `allow list` on `/parcels` is strictly restricted to verified admins (`isAdmin()`).
3. **Checkpoint Relational Integrity**: Every `/parcels/{parcelId}/history/{eventId}` document requires the parent `/parcels/{parcelId}` document to exist (`exists(...)`), and can only be written by verified admins (`isAdmin()`).
4. **PII Isolation on Quote Inquiries**: `/quotes/{quoteId}` contains `contactEmail`. Public visitors may `create` a quote inquiry with `status == 'New'` and `createdAt == request.time`, while `get`, `list`, `update`, and `delete` are strictly restricted to `isAdmin()`.
5. **Admin RBAC & Courier Roster**: `/couriers/{courierId}` and `/admins/{adminId}` writes require verified admin status (`isAdmin()`). Users cannot self-assign admin roles.
6. **Terminal State Protection**: Once a parcel reaches `'Delivered & Signed'`, only `isAdmin()` can modify or correct its status or fields.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. Unauthenticated `list` query on `/parcels` to scrape all customer consignments.
2. Unauthenticated `create` or `update` on `/parcels/GLC-729041` to spoof delivery status.
3. Unauthenticated `get` or `list` on `/quotes` to harvest `contactEmail` PII.
4. Quote creation with `status: 'Quoted'` instead of `'New'`.
5. Quote creation with spoofed `createdAt` client timestamp (`new Date(0)`) instead of `request.time`.
6. Quote creation with an extra shadow field (`isApproved: true`).
7. Quote creation with a >160 char `contactEmail` or negative `weightKg`.
8. Non-admin authenticated user writing to `/admins/{uid}` with `role: 'admin'`.
9. Non-admin authenticated user creating or deleting `/couriers/cr-99`.
10. Admin or attacker writing a parcel with invalid path ID (e.g. 200-char string or spaces).
11. Admin updating a parcel while attempting to mutate immutable `createdAt`.
12. Creating a `/parcels/MISSING-999/history/evt-1` checkpoint when parent parcel does not exist.
