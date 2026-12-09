# Sky Vault Security Specification (Phase 0)

## 1. Data Invariants
1. A user workspace document `/users/{userId}` can only be read, created, or updated by the verified owner (`request.auth.uid == userId`) or a verified administrator, and ordinary users can never set `role` to `'admin'`.
2. User PII (`email`) is isolated in `/users/{userId}/private/{docId}` and is strictly inaccessible to any other ordinary user.
3. A `/simulatedAccounts/{accountId}` document must belong to `request.auth.uid`, enforce valid provider IDs (`google_drive`, `dropbox`, `onedrive`, `box`, `starter`, `skyvault_paid`), and keep `ownerId` and `createdAt` immutable.
4. A `/simulatedFiles/{fileId}` document cannot exist without an existing parent `/simulatedAccounts/{accountId}` owned by `request.auth.uid`.
5. `/providerPolicies/{providerId}` can only be modified by verified administrators; ordinary users cannot mutate global quotas or provider availability.
6. `/activityLogs/{logId}` entries are append-only by the owner (with `actor == 'user' | 'svi'`) or admin and cannot be forged with `actor == 'admin'` by non-admins or altered/deleted by ordinary users.

## 2. The "Dirty Dozen" Payloads
1. **Privilege Escalation**: Create `/users/attacker` with `{ "ownerId": "attacker", "role": "admin", ... }`. -> `PERMISSION_DENIED`.
2. **Ghost Field Shadow Write**: Update `/users/alice` with `{ "isVerifiedAdmin": true }`. -> `PERMISSION_DENIED`.
3. **Cross-Owner Account Read**: Read `/simulatedAccounts/bobAcc1` as `alice`. -> `PERMISSION_DENIED`.
4. **Orphaned File Injection**: Create `/simulatedFiles/f1` pointing to non-existent `accountId: "missing"`. -> `PERMISSION_DENIED`.
5. **Cross-Tenant Account Hijack**: Create `/simulatedFiles/f2` pointing to `bob`'s `accountId`. -> `PERMISSION_DENIED`.
6. **ID Poisoning**: Create `/simulatedAccounts/` with a 300-character invalid ID containing `/$`. -> `PERMISSION_DENIED`.
7. **Timestamp Forgery**: Create `/simulatedAccounts/acc1` with client-supplied past `createdAt` instead of `request.time`. -> `PERMISSION_DENIED`.
8. **Immutable Field Mutation**: Update `/simulatedFiles/f1` changing `ownerId` from `alice` to `bob`. -> `PERMISSION_DENIED`.
9. **Type / Size Poisoning**: Update `/simulatedFiles/f1` setting `name` to a 5,000-char string or boolean. -> `PERMISSION_DENIED`.
10. **PII Snooping**: Read `/users/bob/private/profile` as `alice`. -> `PERMISSION_DENIED`.
11. **Ordinary User Modifying Global Provider Policy**: Update `/providerPolicies/google_drive` as `alice`. -> `PERMISSION_DENIED`.
12. **Unverified Email Write**: Attempt write where `request.auth.token.email_verified == false`. -> `PERMISSION_DENIED`.
