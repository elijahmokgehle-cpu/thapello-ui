import {
  collection,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { restoreChangedBoqItemInputs } from "./commercialModel.js";
import { calculateBoqTotals } from "../boq/calculateBoqTotals.js";
import { serializeBoqItems } from "../boq/boqItemContract.js";

export function createCommercialNumber(prefix) {
  const token = crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
  return `${prefix}-${new Date().getFullYear()}-${token}`;
}

export async function createCommercialRecord(db, uid, { projectId, kind, status, snapshot, number }) {
  if (!uid || (!projectId && !["quotation", "variation", "report"].includes(kind))) throw new TypeError("An authenticated owner and project are required.");
  if (["invoice", "payment"].includes(kind)) throw new TypeError("Invoices and payments must use their authenticated server operations.");
  if (!number) throw new TypeError("A unique commercial number is required.");
  const recordId = number;
  const ref = doc(db, "commercialRecords", recordId);
  return runTransaction(db, async (transaction) => {
    if ((await transaction.get(ref)).exists()) throw new Error("That commercial number already exists. Retry to generate another.");
    transaction.set(ref, {
      recordId,
      ownerId: uid,
      projectId: projectId || "",
      kind,
      number,
      status,
      snapshot,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: recordId, recordId, ownerId: uid, projectId: projectId || "", kind, number, status, snapshot };
  });
}

export async function saveCompanyProfile(db, uid, profile) {
  const ref = doc(db, "companyProfiles", uid);
  const current = await getDoc(ref);
  await setDoc(ref, {
    ...profile,
    userId: uid,
    updatedAt: serverTimestamp(),
  }, { merge: current.exists() });
}

export async function updateCommercialStatus(db, uid, record, status) {
  if (["accepted", "rejected"].includes(status)) {
    throw new Error("Client decisions must be recorded through the authenticated commercial decision operation.");
  }
  const ref = doc(db, "commercialRecords", record.id);
  const current = await getDoc(ref);
  if (!current.exists() || current.data().ownerId !== uid) throw new Error("This record is not available to your account.");
  await updateDoc(ref, { status, updatedAt: serverTimestamp() });
}

export async function dismissCommercialChange(db, uid, record) {
  const ref = doc(db, "commercialRecords", record.id);
  const current = await getDoc(ref);
  if (!current.exists() || current.data().ownerId !== uid || current.data().kind !== "change") {
    throw new Error("This change notice is not available to your account.");
  }
  await updateDoc(ref, { dismissedAt: serverTimestamp(), updatedAt: serverTimestamp() });
}

export async function restoreCommercialChange(db, uid, record) {
  const changeRef = doc(db, "commercialRecords", record.id);
  return runTransaction(db, async (transaction) => {
    const changeSnapshot = await transaction.get(changeRef);
    if (!changeSnapshot.exists() || changeSnapshot.data().ownerId !== uid || changeSnapshot.data().kind !== "change") {
      throw new Error("This change notice is not available to your account.");
    }
    const change = changeSnapshot.data();
    const projectRef = doc(db, "projects", change.projectId);
    const projectSnapshot = await transaction.get(projectRef);
    if (!projectSnapshot.exists() || projectSnapshot.data().userId !== uid || projectSnapshot.data().archivedAt) {
      throw new Error("Restore the project before changing its BOQ.");
    }
    const project = projectSnapshot.data();
    if (project.boqWorkflow?.currentVersion?.status && project.boqWorkflow.currentVersion.status !== "draft") {
      throw new Error("This BOQ version is read-only. Return it to draft or create a revision before restoring a line.");
    }
    const items = restoreChangedBoqItemInputs(project.boq || [], change.snapshot || {});
    const totals = calculateBoqTotals(items);
    transaction.update(projectRef, {
      boq: serializeBoqItems(items),
      confirmedGrandTotal: totals.confirmedGrandTotal,
      grandTotal: totals.confirmedGrandTotal,
      timestamp: serverTimestamp(),
    });
    return { projectId: change.projectId, restoredItemId: change.snapshot?.sourceItemId };
  });
}

export function newCommercialChangeId(uid, key) {
  const bytes = new TextEncoder().encode(`${uid}:${key}`);
  let hash = 2166136261;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 16777619);
  return `CHANGE-${(hash >>> 0).toString(16).toUpperCase()}`;
}

export async function createChangeRecord(db, uid, projectId, change) {
  const recordId = newCommercialChangeId(uid, change.key);
  const ref = doc(db, "commercialRecords", recordId);
  await runTransaction(db, async (transaction) => {
    if ((await transaction.get(ref)).exists()) return;
    transaction.set(ref, {
      recordId,
      ownerId: uid,
      projectId,
      kind: "change",
      number: recordId,
      status: "observed",
      snapshot: { ...change, observedAt: new Date().toISOString() },
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}

export function makeCommercialCollection(db) {
  return collection(db, "commercialRecords");
}
