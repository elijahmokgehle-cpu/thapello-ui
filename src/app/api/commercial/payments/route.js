import { FieldValue } from "firebase-admin/firestore";
import { createCommercialGetHandler, createCommercialPostHandler } from "../../../lib/commercial/commercialRouteHandlers.js";
import { createPaymentTransaction, getPaymentBalances } from "../../../lib/commercial/commercialServerOperations.js";
export const runtime = "nodejs";

export function createPaymentGetHandler({ getAuth, getDb } = {}) {
  return createCommercialGetHandler({
    getAuth,
    getDb,
    operation: ({ db, uid }) => getPaymentBalances({ db, uid }),
  });
}

export function createPaymentPostHandler({ getAuth, getDb, now } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "payment",
    operation: ({ db, uid, input, idempotencyKey }) => createPaymentTransaction({
      db,
      uid,
      input,
      idempotencyKey,
      serverTimestamp: () => FieldValue.serverTimestamp(),
      ...(now ? { now } : {}),
    }),
  });
}

export const POST = createPaymentPostHandler();
export const GET = createPaymentGetHandler();
