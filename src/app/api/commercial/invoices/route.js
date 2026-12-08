import { FieldValue } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../../lib/commercial/commercialRouteHandlers.js";
import { createInvoiceTransaction } from "../../../lib/commercial/commercialServerOperations.js";
import { getFirebaseAdminAuth, getFirebaseAdminFirestore } from "../../../lib/firebaseAdmin.js";

export const runtime = "nodejs";

export function createInvoicePostHandler({ getAuth = getFirebaseAdminAuth, getDb = getFirebaseAdminFirestore } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "invoice",
    operation: async ({ db, uid, input }) => {
      const invoice = await createInvoiceTransaction({
        db,
        uid,
        input,
        serverTimestamp: () => FieldValue.serverTimestamp(),
      });
      return { invoiceId: invoice.id };
    },
  });
}

export const POST = createInvoicePostHandler();
