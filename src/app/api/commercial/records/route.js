import { FieldValue } from "firebase-admin/firestore";
import {
  createCommercialGetHandler,
  createCommercialPostHandler,
} from "../../../lib/commercial/commercialRouteHandlers.js";
import {
  createCommercialRecordTransaction,
  listCommercialRecordsForOwner,
} from "../../../lib/commercial/commercialServerOperations.js";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../../../lib/firebaseAdmin.js";

export const runtime = "nodejs";

export function createCommercialRecordsGetHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore } = {}) {
  return createCommercialGetHandler({
    getAuth,
    getDb,
    responseKey: "records",
    configurationMessage: "Commercial records are not available yet. Contact support.",
    failureMessage: "Commercial records could not be loaded. Retry in a moment.",
    operation: ({ db, uid, request }) => listCommercialRecordsForOwner({
      db,
      uid,
      projectId: new URL(request.url).searchParams.get("projectId") || "",
    }),
  });
}

export function createCommercialRecordsPostHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "commercial-record",
    maxBodyBytes: 250_000,
    operation: async ({ db, uid, input }) => {
      const result = await createCommercialRecordTransaction({
        db,
        uid,
        input,
        serverTimestamp: () => FieldValue.serverTimestamp(),
      });
      return { recordId: result.id, replayed: result.replayed };
    },
  });
}

export const GET = createCommercialRecordsGetHandler();
export const POST = createCommercialRecordsPostHandler();
