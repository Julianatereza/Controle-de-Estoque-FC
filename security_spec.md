# Security Specification & Hardened Audit Spec

## 1. Data Invariants
1. **Identity & Single Admin**: Authenticated operations require Firebase Auth (`email_verified == true` for Google or `sign_in_provider == 'password'` for Email/Password). Only `julianamteixeira01@gmail.com` holds full manager/admin access (`isAdmin()`).
2. **First Access Atomic Unit Claim**: Unauthenticated users can list only unclaimed active units from `/unitDirectory` (non-PII: unitId, name, code, active, claimed). Claiming a unit requires an atomic batch creating `/units/{unitId}/members/{uid}`, marking `/unitDirectory/{unitId}.claimed = true`, and setting `/units/{unitId}.operatorUid` + `operatorEmail` while `claimed == false` and `operatorUid == ''` (and blocking the admin email from claiming a unit).
3. **Master Gate & Unit Isolation**: Unit operators can only read/write `/units/{unitId}/entries/{productId}` and summary counters on `/units/{unitId}` if `exists(/databases/$(database)/documents/units/$(unitId)/members/$(request.auth.uid))` is true.
4. **PII Isolation**: User emails in `/users/{uid}` and `operatorEmail` in `/units/{unitId}` are readable only by the document owner/unit member or `isAdmin()`.
5. **Temporal Integrity & Immutability**: `createdAt` and `updatedAt` must equal `request.time` on creation/update; `createdAt`, `uid`, `unitId`, and `productId` are immutable after creation.
6. **Strict Key & Size Boundaries**: Every write enforces `hasAll` + `hasOnly` (on create) or `affectedKeys().hasOnly(...)` (on update), plus string `.size()` limits and integer range guards.
7. **Per-Unit Minimum Stock**: `/units/{unitId}/minStocks/{productId}` is writable only by `isAdmin()` and readable only by `isAdmin()` or `isUnitMember(unitId)`.
8. **Order Cycle Control**: `/orderCycles/{cycleId}` is readable only via single-document `get` by verified users (no collection `list` for operators) and writable only by `isAdmin()` with strict server timestamp `request.time`.

## 2. Dirty Dozen Attack Payloads (Must All Be Rejected)
1. **Unauthenticated Read/Write**: Reading `/products` or writing `/units/u1/entries/p1` with `auth == null` -> `PERMISSION_DENIED`.
2. **Unverified Email Write**: Signed-in user with `email_verified: false` attempting to create `/users/{uid}` -> `PERMISSION_DENIED`.
3. **Self-Assigned Manager Role**: Non-admin user creating `/users/{uid}` with `role: "manager"` -> `PERMISSION_DENIED`.
4. **Admin Escalation**: Non-admin user creating `/admins/{uid}` -> `PERMISSION_DENIED`.
5. **Cross-Unit Count Injection**: Operator of `unitA` attempting to write `/units/unitB/entries/p1` -> `PERMISSION_DENIED`.
6. **Forged Invite Claim**: User `eve@gmail.com` attempting to create `/units/unitA/members/eveUid` referencing an invite for `alice@gmail.com` -> `PERMISSION_DENIED`.
7. **Shadow Ghost Field Injection**: Creating a `/units/unitA/entries/p1` payload with an extra key `isApproved: true` -> `PERMISSION_DENIED`.
8. **ID Poisoning**: Attempting to write `/products/` with a 200-char ID or invalid characters `../etc` -> `PERMISSION_DENIED`.
9. **Client Timestamp Forgery**: Creating `/activityLogs/log1` with `createdAt` set to a past date instead of `request.time` -> `PERMISSION_DENIED`.
10. **PII Scraping on Users**: Non-admin user calling `list` on `/users` or `get` on `/users/otherUid` -> `PERMISSION_DENIED`.
11. **Invite Scraping**: Non-admin user calling `list` on `/unitInvites` without filtering to their own email -> `PERMISSION_DENIED`.
12. **Unit Name Hijack by Operator**: Unit operator attempting to update `name` or `active` on `/units/{unitId}` (only summary count fields allowed) -> `PERMISSION_DENIED`.
