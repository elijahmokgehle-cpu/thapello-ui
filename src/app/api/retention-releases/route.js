import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../lib/commercial/commercialRouteHandlers.js";
import { createRetentionReleaseTransaction } from "../../lib/paymentCertificates/retentionServerOperations.js";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../../lib/firebaseAdmin.js";

export const runtime = "nodejs";

export function createRetentionReleasePostHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore } = {}) {
  return createCommercialPostHandler({
    getAuth, getDb, mode: "retention-release",
    operation: ({ db, uid, input }) => createRetentionReleaseTransaction({
      db, uid, input, serverTimestamp: () => FieldValue.serverTimestamp(), timestampFromDate: (date) => Timestamp.fromDate(date),
    }),
  });
}

export const POST = createRetentionReleasePostHandler();
