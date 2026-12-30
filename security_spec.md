# Nova PDF — Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership**: A document at `/users/{userId}` may only be read, created, updated, or deleted by the authenticated owner whose `request.auth.uid == userId`.
2. **No Enumeration**: Listing `/users` is strictly forbidden (`allow list: if false`).
3. **Verified Writes**: Standard Firestore writes require `request.auth.token.email_verified == true`.
4. **No Shadow Fields**: Creates must contain only the declared `UserProfile` keys; updates must declare exact allowed keys via `affectedKeys().hasOnly(...)`.
5. **Immutable Identity & Creation Time**: `uid` and `createdAt` can never change after creation.
6. **Temporal Integrity**: `createdAt` (on create) and `updatedAt` (on create and update) must equal `request.time`.
7. **Bounded Arrays & Safe Strings**:
   - `userId` and `uid` match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
   - `displayName <= 120`, `email <= 254` (and matches `request.auth.token.email` on verified writes), `photoURL <= 1000` (must match `^https://.+` when present).
   - `provider` is one of `['google.com', 'facebook.com', 'password', 'unknown']`.
   - `favorites.size() <= 37`, `recentTools.size() <= 8`, with element-type validation on both first and last elements when non-empty.
8. **Batched Preference Updates**:
   - Verified owners may batch any subset of `favorites`, `recentTools`, `autoDownload` with `updatedAt == request.time` in a single `updateDoc` call.
9. **Zero Server-Side PDF Storage**: No PDF documents or base64 blobs are ever stored in Firestore.

## 2. "Dirty Dozen" Attack Payloads (All Must Yield `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/alice`.
2. Authenticated user `bob` calling `get` on `/users/alice` (PII leak test).
3. Any user calling `list` on `/users` (query scraping test).
4. Unverified email user attempting `create` on `/users/{uid}`.
5. User `bob` attempting `create` on `/users/bob` with `uid: "alice"` (identity spoofing).
6. User `alice` attempting `create` with extra shadow field `{ isAdmin: true }`.
7. User `alice` attempting `update` modifying `uid` or `createdAt` (immortal field tampering).
8. User `alice` attempting `update` with client-forged `updatedAt` instead of `request.time`.
9. User `alice` attempting `update` with `displayName` exceeding 120 characters (value poisoning).
10. User `alice` attempting `create` with `favorites` array containing 38 elements (unbounded array attack).
11. User `alice` attempting `create` with `provider: "admin_bypass"` or `photoURL: "javascript:alert(1)"` (enum/URL injection).
12. Path poisoning: `create` at `/users/bad$id!with*invalidchars` or >128 char ID, or spoofing another user's `email`.
