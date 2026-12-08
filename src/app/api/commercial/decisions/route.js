import { FieldValue } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../../lib/commercial/commercialRouteHandlers.js";
import { recordCommercialDecisionTransaction } from "../../../lib/commercial/commercialServerOperations.js";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../../../lib/firebaseAdmin.js";

export const runtime = "nodejs";

export function createCommercialDecisionPostHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore, now } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "decision",
    operation: ({ db, uid, input }) => recordCommercialDecisionTransaction({
      db,
      uid,
      input,
      serverTimestamp: () => FieldValue.serverTimestamp(),
      ...(now ? { now } : {}),
    }),
  });
}

export const POST = createCommercialDecisionPostHandler();
