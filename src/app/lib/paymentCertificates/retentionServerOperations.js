import { activeCertifiedCertificates } from "./paymentCertificateHistory.js";

const ID = /^[A-Za-z0-9:_-]{1,128}$/;

function invalid(message, status = 400, code = "invalid-retention-release") {
  const error = new Error(message); error.status = status; error.code = code; return error;
}
function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function cents(value) {
  const amount = typeof value === "number" ? value : Number(value);
  const scaled = amount * 100;
  const result = Math.round(scaled);
  return Number.isSafeInteger(result) && result > 0 && Math.abs(scaled - result) < 1e-6 ? result : null;
}
function safeSum(values) {
  let total = 0;
  for (const value of values) { if (!Number.isSafeInteger(value) || !Number.isSafeInteger(total + value)) return null; total += value; }
  return total;
}

export async function createRetentionReleaseTransaction({ db, uid, input, serverTimestamp, timestampFromDate }) {
  const allowed = ["action", "eventId", "projectId", "certificateId", "amount", "date", "reference", "reason"];
  if (!input || Object.keys(input).some((key) => !allowed.includes(key)) || input.action !== "release") throw invalid("Choose a valid retention release action.");
  if (!uid) throw invalid("Sign in to continue.", 401, "unauthorized");
  const { eventId, projectId } = input;
  if (typeof eventId !== "string" || !ID.test(eventId) || typeof projectId !== "string" || !ID.test(projectId)) throw invalid("A project and release reference are required.");
  const amountCents = cents(input.amount);
  if (amountCents === null) throw invalid("Enter a positive retention release to two decimal places.");
  if (!validDate(input.date)) throw invalid("Enter a valid release date.");
  if (typeof input.reference !== "string" || input.reference.trim().length > 160) throw invalid("The release reference is invalid.");
  if (typeof input.reason !== "string" || !input.reason.trim() || input.reason.trim().length > 1000) throw invalid("Enter a reason or supporting reference for this release.");
  const projectRef = db.collection("projects").doc(projectId);
  const eventRef = db.collection("retentionEvents").doc(eventId);
  const certificateRef = input.certificateId ? db.collection("paymentCertificates").doc(input.certificateId) : null;
  const certificatesQuery = db.collection("paymentCertificates").where("ownerId", "==", uid).where("projectId", "==", projectId);
  const eventsQuery = db.collection("retentionEvents").where("ownerId", "==", uid).where("projectId", "==", projectId);
  return db.runTransaction(async (transaction) => {
    const [projectSnapshot, eventSnapshot, certificateSnapshot, certificatesSnapshot, eventsSnapshot] = await Promise.all([
      transaction.get(projectRef), transaction.get(eventRef), certificateRef ? transaction.get(certificateRef) : Promise.resolve(null),
      transaction.get(certificatesQuery), transaction.get(eventsQuery),
    ]);
    if (!projectSnapshot.exists || projectSnapshot.data().userId !== uid || projectSnapshot.data().archivedAt) throw invalid("The project is unavailable to this account.", 404, "project-not-found");
    if (eventSnapshot.exists) {
      const existing = eventSnapshot.data();
      if (existing.ownerId === uid && existing.projectId === projectId && existing.amountCents === amountCents && existing.releaseDate === input.date && existing.reference === input.reference.trim() && existing.reason === input.reason.trim()) return { eventId, replayed: true };
      throw invalid("This release reference already exists with different details.", 409, "retention-release-conflict");
    }
    if (input.reference.trim() && eventsSnapshot.docs.some((entry) => entry.data().ownerId === uid && entry.data().reference === input.reference.trim() && entry.data().amountCents === amountCents && entry.data().releaseDate === input.date)) {
      throw invalid("A retention release with this payment reference, date and amount is already recorded.", 409, "duplicate-retention-release");
    }
    let activeCertificates;
    try {
      activeCertificates = activeCertifiedCertificates(certificatesSnapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
    } catch {
      throw invalid("The project's certified replacement history is ambiguous. Retention cannot be reconciled safely; review certificate history before recording a release.", 409, "retention-history-ambiguous");
    }
    let certificateNumber = "";
    if (certificateRef) {
      const certificate = certificateSnapshot?.data();
      if (!certificateSnapshot?.exists || certificate?.ownerId !== uid || certificate?.projectId !== projectId || certificate?.status !== "certified") throw invalid("Link only a certified certificate in this project.", 409, "certificate-link-invalid");
      if (!activeCertificates.some((entry) => entry.id === input.certificateId)) throw invalid("Link only an active certified certificate in this project.", 409, "certificate-link-invalid");
      certificateNumber = certificate.number || "";
    }
    const withheldValues = activeCertificates.map((row) => row.finance?.retentionAmountCents);
    const releasedValues = eventsSnapshot.docs.map((entry) => { const row = entry.data(); return row.ownerId === uid && row.projectId === projectId && row.eventType === "release" ? row.amountCents : 0; });
    if (withheldValues.some((value) => !Number.isSafeInteger(value) || value < 0) ||
        releasedValues.some((value) => !Number.isSafeInteger(value) || value < 0)) {
      throw invalid("Saved certificate retention or release records are incomplete or invalid. No new release was recorded; review the project history first.", 409, "retention-history-ambiguous");
    }
    const withheld = safeSum(withheldValues);
    const released = safeSum(releasedValues);
    if (withheld === null || released === null || !Number.isSafeInteger(released + amountCents)) {
      throw invalid("Saved certificate retention or release totals cannot be reconciled safely. No new release was recorded; review the project history first.", 409, "retention-history-ambiguous");
    }
    if (released + amountCents > withheld) throw invalid("The release exceeds the project's recorded unreleased retention balance.", 409, "retention-release-exceeds-balance");
    transaction.create(eventRef, {
      eventId, ownerId: uid, projectId, eventType: "release", amountCents, releaseDate: input.date, date: timestampFromDate(new Date(`${input.date}T00:00:00.000Z`)),
      certificateId: certificateRef ? input.certificateId : "", certificateNumber, reference: input.reference.trim(), reason: input.reason.trim(),
      recordedBy: uid, createdAt: serverTimestamp(),
    });
    return { eventId, replayed: false, releasedTotalCents: released + amountCents, outstandingCents: withheld - released - amountCents };
  });
}
