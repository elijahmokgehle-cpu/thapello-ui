import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../lib/commercial/commercialRouteHandlers.js";
import { createRetentionReleaseTransaction } from "../../lib/paymentCertificates/retentionServerOperations.js";
export const runtime = "nodejs";

export function createRetentionReleasePostHandler({ getAuth, getDb } = {}) {
  return createCommercialPostHandler({
    getAuth, getDb, mode: "retention-release",
    operation: ({ db, uid, input }) => createRetentionReleaseTransaction({
      db, uid, input, serverTimestamp: () => FieldValue.serverTimestamp(), timestampFromDate: (date) => Timestamp.fromDate(date),
    }),
  });
}

export const POST = createRetentionReleasePostHandler();
