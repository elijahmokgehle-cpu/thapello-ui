import { FieldValue } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../lib/commercial/commercialRouteHandlers.js";
import { savePaymentCertificateTransaction } from "../../lib/paymentCertificates/paymentCertificateServerOperations.js";
export const runtime = "nodejs";

export function createPaymentCertificatePostHandler({ getAuth, getDb, now } = {}) {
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
