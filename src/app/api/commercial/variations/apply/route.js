import { FieldValue } from "firebase-admin/firestore";
import { createCommercialPostHandler } from "../../../../lib/commercial/commercialRouteHandlers.js";
import { applyVariationToBoqTransaction } from "../../../../lib/commercial/commercialServerOperations.js";
export const runtime = "nodejs";

export function createVariationApplyPostHandler({ getAuth, getDb } = {}) {
  return createCommercialPostHandler({
    getAuth,
    getDb,
    mode: "variation-apply",
    operation: ({ db, uid, input }) => applyVariationToBoqTransaction({
      db,
      uid,
      input,
      serverTimestamp: () => FieldValue.serverTimestamp(),
    }),
  });
}

export const POST = createVariationApplyPostHandler();
