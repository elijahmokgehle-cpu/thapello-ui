import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../lib/commercial/commercialRouteHandlers.js";
import { createCostReportingEntryTransaction, createRegisterAdjustmentTransaction } from "../../lib/costReporting/costReportingServerOperations.js";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../../lib/firebaseAdmin.js";

export const runtime = "nodejs";

export function createCostReportingPostHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "cost-reporting",
    operation: ({ db, uid, input }) => (String(input?.action || "").startsWith("correct") || String(input?.action || "").startsWith("reverse")
      ? createRegisterAdjustmentTransaction({ db, uid, input, serverTimestamp: () => FieldValue.serverTimestamp(), timestampFromDate: (date) => Timestamp.fromDate(date) })
      : createCostReportingEntryTransaction({ db, uid, input, serverTimestamp: () => FieldValue.serverTimestamp(), timestampFromDate: (date) => Timestamp.fromDate(date) })),
  });
}

export const POST = createCostReportingPostHandler();
