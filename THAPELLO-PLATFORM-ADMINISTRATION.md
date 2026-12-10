# Thapello platform administration

## Trusted role claims

Application roles are stored only in Firebase Authentication custom claims under
`platformRole`. Supported values are `CUSTOMER`, `PLATFORM_ADMIN`, and
`PLATFORM_SUPER_ADMIN`. A missing or unrecognized claim is treated as
`CUSTOMER`. Firestore client rules remain owner-scoped and do not grant access
based on these claims.

The browser reads claims only to display the administrative link. Every admin
API verifies the Firebase ID token, checks revocation, and enforces the role
again on the server. Customer project and commercial data can only be viewed
through the super-admin oversight API; normal customer APIs remain scoped to
the authenticated UID.

## Initial super-admin bootstrap

1. In Firebase Authentication, identify the application owner's Firebase UID.
   Do not use an email address as the role selector.
2. Provide the server-side Firebase Admin configuration expected by the app:
   `FIREBASE_ADMIN_PROJECT_ID` (or the matching
   `NEXT_PUBLIC_FIREBASE_PROJECT_ID`), `FIREBASE_ADMIN_CLIENT_EMAIL`, and
   `FIREBASE_ADMIN_PRIVATE_KEY`. Use a protected local environment or secret
   manager; do not put a service-account JSON file or private key in the
   repository, command history, or source code.
3. From the repository root, an operator with access to those credentials runs
   the explicit local command:

   ```powershell
   node scripts/admin/set-platform-role.mjs --uid "<owner-firebase-uid>" --role PLATFORM_SUPER_ADMIN --actor-uid "<owner-firebase-uid>" --reason "Initial Thapello platform owner bootstrap" --bootstrap-initial-super-admin
   ```

The script has no HTTP endpoint. It requires the explicit target UID, operator
UID, role, reason, and—only for the initial bootstrap—the bootstrap flag. It
preserves unrelated custom claims, checks that a super-admin is not disabled
or removed as the last active super-admin, serializes super-admin changes with
a Firestore lock, and records the assignment in the admin audit log. Existing
refresh tokens are revoked; the selected user must sign in again before the
new claim can be used.

## Future role changes

Only a current platform super administrator, acting through a trusted operator
with Firebase Admin credentials, may run the same script for another explicit
UID and role. Use `PLATFORM_ADMIN` for delegated account and platform-settings
administration, `PLATFORM_SUPER_ADMIN` for full oversight, or `CUSTOMER` to
remove administrative access. The script refuses to remove the last active
super-admin. Role assignment is deliberately not available through the
application UI or any public API. After each change, the affected user must
sign in again; current administrative API requests also check token revocation.

Examples (run locally from the repository root, with protected environment
configuration already available):

```powershell
node scripts/admin/set-platform-role.mjs --uid "<delegated-admin-uid>" --role PLATFORM_ADMIN --actor-uid "<current-super-admin-uid>" --reason "Delegate customer account support"
node scripts/admin/set-platform-role.mjs --uid "<new-owner-uid>" --role PLATFORM_SUPER_ADMIN --actor-uid "<current-super-admin-uid>" --reason "Approve platform owner succession"
```

Platform administrators can list and enable/disable customer accounts and
manage the supported customer-support contact setting. They cannot view
customer projects or financial/commercial records. Super-admin project
oversight is read-only and requires a reason; administrative actions are
recorded separately from customer records in server-only audit history.
Financial/project corrections are not performed by impersonating a customer.
Audit finalization is retried; if it still fails after an action completes, the
system records an explicit finalization-failure outcome or a linked recovery
event where possible, and returns an explicit error advising administrators to
check the audit history and current state before retrying.
Disabling an account also writes a server-only Firestore access lock and
revokes refresh tokens, so existing direct Firestore sessions are blocked.
Re-enabling also revokes old tokens; the customer must sign in again to restore
access. Existing accounts without an access-lock document remain compatible
and retain their current owner-scoped access.

The workspace reports that support-case management is unavailable when no
support-case source exists. It does not generate synthetic customer metrics.
Platform settings currently support only the configured customer-support
contact email; no other runtime configuration or secrets are exposed.
