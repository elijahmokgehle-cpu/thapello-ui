import { randomUUID } from "node:crypto";

const LOCK_DOCUMENT = "superAdminMutation";
const LOCK_COLLECTION = "adminControl";
const LOCK_LEASE_MS = 5 * 60 * 1000;

function busyError() {
  const error = new Error("Another platform super-administrator change is in progress. Try again shortly.");
  error.status = 409;
  error.code = "super-admin-update-busy";
  return error;
}

export async function withSuperAdminMutationLock(db, operation, {
  now = Date.now,
  createLockId = randomUUID,
} = {}) {
  const reference = db.collection(LOCK_COLLECTION).doc(LOCK_DOCUMENT);
  const lockId = createLockId();
  const acquiredAt = now();

  await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(reference);
    const leaseUntil = snapshot.exists ? Number(snapshot.data()?.leaseUntil) : 0;
    if (leaseUntil > acquiredAt) throw busyError();
    transaction.set(reference, { lockId, leaseUntil: acquiredAt + LOCK_LEASE_MS });
  });

  try {
    return await operation();
  } finally {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (snapshot.exists && snapshot.data()?.lockId === lockId) transaction.delete(reference);
    });
  }
}
