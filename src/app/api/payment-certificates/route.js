import { FieldValue } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../lib/commercial/commercialRouteHandlers.js";
import { savePaymentCertificateTransaction } from "../../lib/paymentCertificates/paymentCertificateServerOperations.js";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../../lib/firebaseAdmin.js";

export const runtime = "nodejs";

export function createPaymentCertificatePostHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore, now } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "payment-certificate",
    operation: ({ db, uid, input }) => savePaymentCertificateTransaction({
      db,
      uid,
      input,
      serverTimestamp: () => FieldValue.serverTimestamp(),
      ...(now ? { now } : {}),
    }),
  });
}

export const POST = createPaymentCertificatePostHandler();
