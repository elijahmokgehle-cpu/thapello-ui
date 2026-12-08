# Commercial server operations

Invoice and payment creation now use authenticated Node.js route handlers:

- `POST /api/commercial/invoices`
- `POST /api/commercial/payments`
- `POST /api/commercial/decisions` for recorded client acceptance or rejection of an issued quotation or submitted variation
- `GET /api/commercial/payments` for owner-scoped, accurate invoice balances (including legacy payment records)

Both routes require `Authorization: Bearer <Firebase ID token>`. The payment route also requires an `Idempotency-Key` header. The server verifies the token with Firebase Admin Authentication and derives the owner ID from the verified token; request bodies cannot choose an owner.

## Firebase Admin configuration

Configure these server-only variables in the hosting platform's secret manager, or in the ignored local `.env.local` file for development:

- `FIREBASE_ADMIN_PROJECT_ID`: Firebase project ID. If omitted, the existing `NEXT_PUBLIC_FIREBASE_PROJECT_ID` is used.
- `FIREBASE_ADMIN_CLIENT_EMAIL`: service account email.
- `FIREBASE_ADMIN_PRIVATE_KEY`: service account private key, with newlines represented as `\n` when stored on one line.

`.env.example` contains placeholders only. Do not commit a service-account file or private key. Use a dedicated least-privilege service account; the routes require Firestore read/write and Firebase Authentication token verification. The deployment runtime must support Node.js 22 or later for the installed Firebase Admin SDK.

## Transaction behavior

Invoice creation reads the project, accepted quotation, selected variation records, existing invoice claim and legacy invoice query in a Firestore transaction. The invoice snapshot is rebuilt on the server from the accepted source snapshots. The invoice and claim are created atomically. Existing invoices without claims are detected by quotation reference and are not overwritten.

Payment creation reads the project and invoice, validates the amount and records, then atomically creates the payment, idempotency claim and updated `paidTotalCents` on the invoice. Legacy invoices without this field are initialized from their existing payment records in that same transaction. A retry with the same idempotency key and identical details returns the prior payment; reusing the key with different details is rejected. The invoice snapshot is not changed. A separate authenticated balance read includes all owner payment records so a 300-record UI listing cap cannot understate legacy balances. Archived projects retain their commercial record associations and can still use the commercial operations.

Quotation and variation decisions are recorded by the authenticated decision route. The server derives the owner from the verified token, checks the record and owned project, and permits only issued quotations or submitted variations to transition. It stores a decision history entry with the decision, server-recorded time, authenticated Thapello user ID, and optional note. Repeating the same decision returns the existing entry without replacing it; a different decision cannot replace a recorded outcome. The UI records the user's entry of what the client communicated; it does not verify the client's identity, signature, or legal acceptance.

The Firestore rules allow owners to read existing commercial records but deny browser creation of invoices, payments and invoice claims. New quotations and variations must be created as drafts; browser updates can issue or submit them but cannot set accepted or rejected status or alter decision history. Only the trusted Admin-backed route can record those outcomes. The rules also prevent browser updates to the invoice's paid-total field. Deploy the rules before deploying application code that uses these routes; older clients will then be unable to use the previous direct-write flow until the updated application is deployed.

Existing accepted quotations and variations without decision history remain unchanged and eligible under their saved status for backwards compatibility. Their acceptance metadata is not backfilled; review those records before relying on them as evidence of client approval.

No Firebase project is selected by this repository. Configure the intended project and secrets in the deployment environment, then deploy the repository's Firestore rules and indexes to that explicitly selected project before enabling the routes.

## Local emulator transaction tests

The emulator integration suite uses the `demo-thapello-firestore-rules` demo project and requires Java plus the Firebase CLI emulator. From PowerShell, run:

```powershell
$env:FIREBASE_ADMIN_PROJECT_ID = "demo-thapello-firestore-rules"
firebase emulators:exec --project demo-thapello-firestore-rules --only firestore "node --test security-tests/firestoreRules.emulator.mjs security-tests/commercialTransactions.emulator.mjs"
```

The Admin transaction test connects only when `FIRESTORE_EMULATOR_HOST` is set and the project ID begins with `demo-`; it does not use service-account credentials.
