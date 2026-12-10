import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
  addDoc,
} from "firebase/firestore";
import {
  buildProjectRecord,
  restoreProjectRecord,
} from "../src/app/lib/boq/projectPersistence.js";
import { createBoqItem } from "../src/app/lib/boq/boqItemContract.js";
import {
  approveBoqVersion,
  createBoqWorkflow,
  issueBoqVersion,
  markBoqReviewed,
  submitBoqForReview,
} from "../src/app/lib/boq/boqLifecycle.js";

const projectId = "demo-thapello-firestore-rules";
let testEnvironment;

function projectRecord(userId, overrides = {}) {
  return {
    projectName: "Test residence",
    area: "120",
    location: "Johannesburg",
    currency: "ZAR",
    projectType: "residential",
    buildingCategory: "house",
    constructionMethod: "",
    qualityLevel: "",
    selectedBoqStructureId: "",
    scopeDescription: "",
    scopeProvenance: null,
    intelligenceAnalysis: {},
    boq: [],
    userId,
    timestamp: Timestamp.fromDate(new Date("2026-12-01T00:00:00.000Z")),
    projectSchemaVersion: 2,
    confirmedGrandTotal: null,
    grandTotal: null,
    ...overrides,
  };
}

async function seedProject(id, data) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "projects", id), data);
  });
}

async function seedCommercialRecord(id, data) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "commercialRecords", id), {
      recordId: id,
      ownerId: data.ownerId,
      projectId: data.projectId,
      kind: data.kind,
      number: id,
      status: data.status,
      snapshot: data.snapshot || {},
      ...(data.paidTotalCents === undefined ? {} : { paidTotalCents: data.paidTotalCents }),
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });
  });
}

function conversationRecord(userId, overrides = {}) {
  const timestamp = Timestamp.fromDate(new Date("2026-12-05T00:00:00.000Z"));
  return {
    conversationId: "test-conversation",
    userId,
    title: "Prepare a BOQ",
    projectId: null,
    schemaVersion: 1,
    createdAt: timestamp,
    updatedAt: timestamp,
    conversationContext: {},
    ...overrides,
  };
}

async function seedConversation(id, ownerId) {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "conversations", id), conversationRecord(ownerId, { conversationId: id }));
    await setDoc(doc(db, "conversations", id, "messages", "turn-1-user"), {
      userId: ownerId,
      turnId: "turn-1",
      role: "user",
      sequence: 0,
      content: "Prepare a BOQ",
      createdAt: Timestamp.now(),
    });
  });
}

before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  testEnvironment = await initializeTestEnvironment({
    projectId,
    firestore: { rules, host: "127.0.0.1", port: 8080 },
  });
});

beforeEach(async () => {
  await testEnvironment.clearFirestore();
});

after(async () => {
  await testEnvironment?.cleanup();
});

test("unauthenticated users cannot read, list, create, update, or delete projects", async () => {
  await seedProject("owner-project", projectRecord("user-a"));
  const db = testEnvironment.unauthenticatedContext().firestore();
  const ref = doc(db, "projects", "owner-project");

  await assertFails(getDoc(ref));
  await assertFails(getDocs(collection(db, "projects")));
  await assertFails(setDoc(doc(db, "projects", "new-project"), projectRecord("user-a")));
  await assertFails(updateDoc(ref, { projectName: "Changed" }));
  await assertFails(deleteDoc(ref));
});

test("authenticated clients cannot read or mutate server-only AI usage windows", async () => {
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "aiUsageWindows", "gemini-user-hash"), {
      provider: "gemini",
      userHash: "private-hash",
      timestamps: [Date.now()],
    });
  });
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "aiUsageWindows", "gemini-user-hash");
  await assertFails(getDoc(ref));
  await assertFails(getDocs(collection(db, "aiUsageWindows")));
  await assertFails(setDoc(doc(db, "aiUsageWindows", "client-write"), { timestamps: [] }));
  await assertFails(updateDoc(ref, { timestamps: [] }));
  await assertFails(deleteDoc(ref));
});

test("disabled accounts and pre-revocation tokens cannot access customer records", async () => {
  await seedProject("locked-project", projectRecord("user-a"));
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "adminAccountAccess", "user-a"), {
      enabled: true,
      validAfterSeconds: 200,
    });
  });

  const staleDb = testEnvironment.authenticatedContext("user-a", {
    auth_time: 200,
    platformRole: "PLATFORM_SUPER_ADMIN",
  }).firestore();
  const freshDb = testEnvironment.authenticatedContext("user-a", { auth_time: 201 }).firestore();
  await assertFails(getDoc(doc(staleDb, "projects", "locked-project")));
  await assertSucceeds(getDoc(doc(freshDb, "projects", "locked-project")));
  await assertFails(getDoc(doc(staleDb, "adminAccountAccess", "user-a")));
  await assertFails(setDoc(doc(staleDb, "adminAccountAccess", "user-a"), { enabled: true }));

  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "adminAccountAccess", "user-a"), {
      enabled: false,
      validAfterSeconds: 202,
    });
  });
  const disabledDb = testEnvironment.authenticatedContext("user-a", { auth_time: 203 }).firestore();
  await assertFails(getDoc(doc(disabledDb, "projects", "locked-project")));
});

test("users cannot read, update, or delete another user's project", async () => {
  await seedProject("user-b-project", projectRecord("user-b"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "user-b-project");

  await assertFails(getDoc(ref));
  await assertFails(updateDoc(ref, { projectName: "Changed by A" }));
  await assertFails(deleteDoc(ref));
});

test("users cannot list projects without a constraint rules can prove", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  await seedProject("user-b-project", projectRecord("user-b"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();

  await assertFails(getDocs(query(collection(db, "projects"), orderBy("timestamp", "desc"))));
});

test("user A cannot query for user B's projects", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  await seedProject("user-b-project", projectRecord("user-b"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();

  await assertFails(getDocs(query(
    collection(db, "projects"),
    where("userId", "==", "user-b"),
    orderBy("timestamp", "desc"),
  )));
});

test("payment certificate records are private to their owner and require an owned project", async () => {
  await seedProject("certificate-project", projectRecord("user-a"));
  await seedProject("foreign-certificate-project", projectRecord("user-b"));
  const ownerDb = testEnvironment.authenticatedContext("user-a").firestore();
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  const certificate = (ownerId, projectId) => ({
    certificateId: "certificate-1", ownerId, projectId, number: "PC-001", status: "draft", sequence: 1,
    project: { projectId, projectName: "Test residence", projectReference: "TR-01", location: "", projectType: "", currency: "R" },
    contractor: {}, client: {}, valuationDate: "2026-12-01", periodStart: "2026-11-01", periodEnd: "2026-11-30",
    boqReference: "TR-01", previousCertificateId: null,
    lines: [{ boqItemId: "brick", contractQuantity: 10, contractRate: 100, previousCumulativeQuantity: 0, currentCumulativeQuantity: 2 }],
    adjustments: {}, vatRatePercent: 15, finance: {}, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), certifiedAt: null,
  });
  const ownerRef = doc(ownerDb, "paymentCertificates", "certificate-1");
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "paymentCertificates", "certificate-1"), certificate("user-a", "certificate-project"));
    await setDoc(doc(context.firestore(), "paymentCertificates", "mislinked-certificate"), certificate("user-a", "foreign-certificate-project"));
  });
  await assertSucceeds(getDoc(ownerRef));
  await assertSucceeds(getDocs(query(collection(ownerDb, "paymentCertificates"), where("ownerId", "==", "user-a"), where("projectId", "==", "certificate-project"), orderBy("sequence", "desc"))));
  await assertFails(getDoc(doc(otherDb, "paymentCertificates", "certificate-1")));
  await assertFails(getDoc(doc(ownerDb, "paymentCertificates", "mislinked-certificate")));
  await assertFails(getDocs(query(collection(otherDb, "paymentCertificates"), where("ownerId", "==", "user-a"))));
  await assertFails(setDoc(doc(otherDb, "paymentCertificates", "foreign-certificate"), certificate("user-b", "certificate-project")));
  await assertFails(setDoc(doc(ownerDb, "paymentCertificates", "client-created"), certificate("user-a", "certificate-project")));
  await assertFails(setDoc(doc(ownerDb, "paymentCertificates", "client-replacement"), { ...certificate("user-a", "certificate-project"), status: "draft", replacesCertificateId: "certificate-1", correctionReason: "Client-side replacement attempt" }));
  await assertFails(updateDoc(ownerRef, { number: "PC-CLIENT-EDIT", updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(ownerRef));
  await assertFails(updateDoc(doc(otherDb, "paymentCertificates", "certificate-1"), { number: "PC-HACK", updatedAt: serverTimestamp() }));
});

test("payment certificate drafts cannot change ownership and certified certificates are immutable", async () => {
  await seedProject("certificate-project", projectRecord("user-a"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "paymentCertificates", "certificate-1");
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "paymentCertificates", "certificate-1"), {
      certificateId: "certificate-1", ownerId: "user-a", projectId: "certificate-project", number: "PC-001", status: "draft", sequence: 1,
      project: {}, contractor: {}, client: {}, valuationDate: "2026-12-01", periodStart: "2026-11-01", periodEnd: "2026-11-30",
      boqReference: "TR-01", previousCertificateId: null, lines: [{ boqItemId: "brick" }], adjustments: {}, vatRatePercent: 15, finance: {},
      createdAt: Timestamp.now(), updatedAt: Timestamp.now(), certifiedAt: null,
    });
  });
  await assertFails(updateDoc(ref, { projectId: "other-project", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { ownerId: "user-b", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { status: "certified", updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref, { number: "PC-EDITED", updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(db, "paymentCertificateHeads", "certificate-project")));
});

test("cost reporting preferences and registers are project-scoped and append-only", async () => {
  await seedProject("cost-project-a", projectRecord("user-a"));
  await seedProject("cost-project-b", projectRecord("user-b"));
  const ownerDb = testEnvironment.authenticatedContext("user-a").firestore();
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  const preferenceRef = doc(ownerDb, "costReportPreferences", "cost-project-a");
  await assertSucceeds(setDoc(preferenceRef, {
    ownerId: "user-a", projectId: "cost-project-a", perspective: "client", updatedAt: serverTimestamp(),
  }));
  await assertSucceeds(getDoc(preferenceRef));
  await assertSucceeds(updateDoc(preferenceRef, { perspective: "contractor", updatedAt: serverTimestamp() }));
  await assertFails(getDoc(doc(otherDb, "costReportPreferences", "cost-project-a")));
  await assertFails(setDoc(doc(ownerDb, "costReportPreferences", "cost-project-b"), {
    ownerId: "user-a", projectId: "cost-project-b", perspective: "client", updatedAt: serverTimestamp(),
  }));

  const progress = {
    ownerId: "user-a", projectId: "cost-project-a", date: Timestamp.fromDate(new Date("2026-12-01T00:00:00.000Z")), boqItemId: "item-1",
    itemDescription: "Concrete", quantity: 1.25, notes: "Measured on site", createdAt: serverTimestamp(),
  };
  const progressRef = doc(ownerDb, "actualProgressEntries", "progress-1");
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "actualProgressEntries", "progress-1"), progress);
  });
  await assertSucceeds(getDocs(query(collection(ownerDb, "actualProgressEntries"), where("ownerId", "==", "user-a"), where("projectId", "==", "cost-project-a"), orderBy("date", "desc"))));
  await assertFails(getDoc(doc(otherDb, "actualProgressEntries", "progress-1")));
  await assertFails(setDoc(doc(ownerDb, "actualProgressEntries", "foreign-progress"), { ...progress, projectId: "cost-project-b" }));
  await assertFails(setDoc(doc(ownerDb, "actualProgressEntries", "client-progress"), progress));
  await assertFails(updateDoc(progressRef, { quantity: 99 }));
  await assertFails(deleteDoc(progressRef));

  const expense = {
    ownerId: "user-a", projectId: "cost-project-a", date: Timestamp.fromDate(new Date("2026-12-01T00:00:00.000Z")), description: "Cement",
    category: "Materials", supplier: "Supplier", reference: "INV-01", inputAmountCents: 10000,
    vatTreatment: "exclusive", vatRatePercent: 15, notes: "", createdAt: serverTimestamp(),
  };
  const expenseRef = doc(ownerDb, "projectExpenses", "expense-1");
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "projectExpenses", "expense-1"), expense);
  });
  await assertSucceeds(getDocs(query(collection(ownerDb, "projectExpenses"), where("ownerId", "==", "user-a"), where("projectId", "==", "cost-project-a"), orderBy("date", "desc"))));
  await assertFails(getDoc(doc(otherDb, "projectExpenses", "expense-1")));
  await assertFails(setDoc(doc(ownerDb, "projectExpenses", "client-expense"), expense));
  await assertFails(setDoc(doc(ownerDb, "projectExpenses", "bad-expense"), { ...expense, inputAmountCents: 9007199254740992 }));
  await assertFails(updateDoc(expenseRef, { inputAmountCents: 1 }));
  await assertFails(deleteDoc(expenseRef));

  const retention = { ownerId: "user-a", projectId: "cost-project-a", eventType: "release", amountCents: 2500,
    releaseDate: "2026-12-02", date: Timestamp.fromDate(new Date("2026-12-02T00:00:00.000Z")), certificateId: "", certificateNumber: "",
    reference: "BANK-1", reason: "Release recorded", recordedBy: "user-a", createdAt: serverTimestamp() };
  const retentionRef = doc(ownerDb, "retentionEvents", "release-1");
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "retentionEvents", "release-1"), retention);
    await setDoc(doc(context.firestore(), "retentionEvents", "foreign-release"), { ...retention, projectId: "cost-project-b", ownerId: "user-b" });
  });
  await assertSucceeds(getDocs(query(collection(ownerDb, "retentionEvents"), where("ownerId", "==", "user-a"), where("projectId", "==", "cost-project-a"), orderBy("date", "desc"))));
  await assertFails(getDoc(doc(otherDb, "retentionEvents", "release-1")));
  await assertFails(getDoc(doc(ownerDb, "retentionEvents", "foreign-release")));
  await assertFails(setDoc(doc(ownerDb, "retentionEvents", "client-release"), retention));
  await assertFails(updateDoc(retentionRef, { amountCents: 1 }));
  await assertFails(deleteDoc(retentionRef));

  const adjustment = { adjustmentId: "adjustment-1", ownerId: "user-a", projectId: "cost-project-a", entryType: "progress", targetEntryId: "progress-1", targetCollection: "actualProgressEntries", eventType: "reversal", reason: "Duplicate", effectiveDate: "2026-12-03", replacementData: null, requestHash: "hash", recordedBy: "user-a", createdAt: serverTimestamp() };
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "registerAdjustments", "adjustment-1"), adjustment);
  });
  await assertSucceeds(getDocs(query(collection(ownerDb, "registerAdjustments"), where("ownerId", "==", "user-a"), where("projectId", "==", "cost-project-a"))));
  await assertFails(getDoc(doc(otherDb, "registerAdjustments", "adjustment-1")));
  await assertFails(setDoc(doc(ownerDb, "registerAdjustments", "client-adjustment"), adjustment));
  await assertFails(deleteDoc(doc(ownerDb, "registerAdjustments", "adjustment-1")));
});

test("owner-filtered ordered project query loads only the caller's projects", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  await seedProject("user-a-project-2", projectRecord("user-a", {
    projectName: "Second project",
    timestamp: Timestamp.fromDate(new Date("2026-12-02T00:00:00.000Z")),
  }));
  await seedProject("user-b-project", projectRecord("user-b"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ownProjects = await assertSucceeds(getDocs(query(
    collection(db, "projects"),
    where("userId", "==", "user-a"),
    orderBy("timestamp", "desc"),
  )));

  assert.deepEqual(ownProjects.docs.map(({ id }) => id), ["user-a-project-2", "user-a-project"]);
});

test("valid owner project creation and updates remain allowed", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "user-a-new-project");
  await assertSucceeds(setDoc(ref, projectRecord("user-a")));
  await assertSucceeds(updateDoc(ref, {
    projectName: "Revised residence",
    timestamp: Timestamp.fromDate(new Date("2026-12-03T00:00:00.000Z")),
  }));

  const saved = await assertSucceeds(getDoc(ref));
  assert.equal(saved.data().projectName, "Revised residence");
  assert.equal(saved.data().userId, "user-a");
});

test("projects can be archived and restored but cannot be deleted", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "archive-project");
  await assertSucceeds(setDoc(ref, projectRecord("user-a")));
  await assertSucceeds(updateDoc(ref, { archivedAt: Timestamp.now() }));
  await assertFails(updateDoc(ref, { projectName: "Change while archived" }));
  await assertSucceeds(updateDoc(ref, { archivedAt: null }));
  await assertSucceeds(updateDoc(ref, { projectName: "Change after restore" }));
  await assertFails(deleteDoc(ref));
});

test("company profiles are readable and writable only by their owner", async () => {
  const ownerDb = testEnvironment.authenticatedContext("user-a").firestore();
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  const ref = doc(ownerDb, "companyProfiles", "user-a");
  await assertSucceeds(setDoc(ref, {
    userId: "user-a", companyName: "Example QS", logoDataUrl: "data:image/png;base64,AAAA", updatedAt: Timestamp.now(),
  }));
  await assertSucceeds(getDoc(ref));
  await assertFails(getDoc(doc(otherDb, "companyProfiles", "user-a")));
  await assertFails(updateDoc(doc(otherDb, "companyProfiles", "user-a"), { companyName: "Hijacked" }));
  await assertFails(deleteDoc(doc(otherDb, "companyProfiles", "user-a")));
});

test("commercial records are owner-scoped immutable snapshots with server-only terminal decisions", async () => {
  await seedProject("commercial-project", projectRecord("user-b"));
  await seedCommercialRecord("user-b-quote", {
    ownerId: "user-b", projectId: "commercial-project", kind: "quotation", status: "issued",
    snapshot: { lines: [{ description: "Work" }], finance: { total: 100 } },
  });
  await seedCommercialRecord("user-b-variation", {
    ownerId: "user-b", projectId: "commercial-project", kind: "variation", status: "draft",
    snapshot: { lines: [{ description: "Extra work" }] },
  });
  await seedCommercialRecord("user-b-invoice", {
    ownerId: "user-b", projectId: "commercial-project", kind: "invoice", status: "issued",
    snapshot: { quotationId: "user-b-quote", finance: { total: 100 } },
  });
  await seedCommercialRecord("user-b-payment", {
    ownerId: "user-b", projectId: "commercial-project", kind: "payment", status: "recorded",
    snapshot: { invoiceId: "user-b-invoice", amount: 10, date: "2026-12-05" },
  });
  const ownerDb = testEnvironment.authenticatedContext("user-b").firestore();
  const otherDb = testEnvironment.authenticatedContext("user-a").firestore();
  const ownerRef = doc(ownerDb, "commercialRecords", "user-b-quote");
  const otherRef = doc(otherDb, "commercialRecords", "user-b-quote");
  await assertSucceeds(getDoc(ownerRef));
  await assertFails(getDoc(otherRef));
  await assertFails(updateDoc(otherRef, { status: "accepted" }));
  await assertFails(deleteDoc(otherRef));
  await assertFails(updateDoc(ownerRef, { status: "accepted", updatedAt: Timestamp.now() }));
  await assertFails(updateDoc(ownerRef, { status: "rejected", updatedAt: Timestamp.now() }));
  await assertFails(updateDoc(ownerRef, { "snapshot.finance.total": 1 }));
  await assertFails(deleteDoc(ownerRef));
  for (const id of ["user-b-variation", "user-b-invoice", "user-b-payment"]) {
    const foreignRecord = doc(otherDb, "commercialRecords", id);
    await assertFails(getDoc(foreignRecord));
    await assertFails(updateDoc(foreignRecord, { status: "rejected" }));
    await assertFails(deleteDoc(foreignRecord));
  }
});

test("commercial register queries succeed only when constrained to the authenticated owner", async () => {
  await seedCommercialRecord("query-user-a", { ownerId: "user-a", projectId: "", kind: "report", status: "saved" });
  await seedCommercialRecord("query-user-b", { ownerId: "user-b", projectId: "", kind: "report", status: "saved" });
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ownRecords = await assertSucceeds(getDocs(query(
    collection(db, "commercialRecords"),
    where("ownerId", "==", "user-a"),
    orderBy("updatedAt", "desc"),
    limit(300),
  )));
  assert.deepEqual(ownRecords.docs.map((entry) => entry.id), ["query-user-a"]);
  await assertFails(getDocs(query(
    collection(db, "commercialRecords"),
    where("ownerId", "==", "user-b"),
    orderBy("updatedAt", "desc"),
    limit(300),
  )));
});

test("clients can only create draft commercial documents and cannot record client decisions directly", async () => {
  await seedProject("decision-project", projectRecord("user-a"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const makeRecord = (id, kind, status) => ({
    recordId: id,
    ownerId: "user-a",
    projectId: "decision-project",
    kind,
    number: id,
    status,
    snapshot: { lines: [], finance: { total: 100 } },
    createdAt: Timestamp.now(),
    updatedAt: Timestamp.now(),
  });

  for (const [kind, status] of [
    ["quotation", "accepted"], ["quotation", "rejected"],
    ["variation", "accepted"], ["variation", "rejected"],
  ]) {
    const id = `direct-${kind}-${status}`;
    await assertFails(setDoc(doc(db, "commercialRecords", id), makeRecord(id, kind, status)));
  }

  const draftQuote = doc(db, "commercialRecords", "decision-draft-quote");
  const draftVariation = doc(db, "commercialRecords", "decision-draft-variation");
  await assertSucceeds(setDoc(draftQuote, makeRecord("decision-draft-quote", "quotation", "draft")));
  await assertSucceeds(setDoc(draftVariation, makeRecord("decision-draft-variation", "variation", "draft")));
  await assertSucceeds(updateDoc(draftQuote, { status: "issued", updatedAt: Timestamp.now() }));
  await assertSucceeds(updateDoc(draftVariation, { status: "submitted", updatedAt: Timestamp.now() }));

  for (const ref of [draftQuote, draftVariation]) {
    for (const decision of ["accepted", "rejected"]) {
      await assertFails(updateDoc(ref, { status: decision, updatedAt: Timestamp.now() }));
    }
    await assertFails(updateDoc(ref, { decisionHistory: [{ decision: "accepted" }] }));
  }
  const acceptedVariation = doc(db, "commercialRecords", "accepted-variation");
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "commercialRecords", "accepted-variation"), makeRecord("accepted-variation", "variation", "accepted"));
  });
  await assertFails(updateDoc(acceptedVariation, { status: "approved", updatedAt: Timestamp.now() }));
});

test("owners can save unassigned commercial reports and cannot save them as another record type", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  for (const [kind, status] of [["quotation", "draft"], ["variation", "draft"]]) {
    const id = `unassigned-${kind}`;
    await assertSucceeds(setDoc(doc(db, "commercialRecords", id), {
      recordId: id, ownerId: "user-a", projectId: "", kind, number: id, status,
      snapshot: { lines: [{ description: "Recorded scope" }] },
      createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
    }));
  }
  const report = {
    recordId: "report-1", ownerId: "user-a", projectId: "", kind: "report", number: "report-1", status: "saved",
    snapshot: { documentType: "report", lines: [], finance: { total: 0 } },
    createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  };
  await assertSucceeds(setDoc(doc(db, "commercialRecords", "report-1"), report));
  await assertFails(setDoc(doc(db, "commercialRecords", "bad-report"), { ...report, recordId: "bad-report", number: "bad-report", status: "issued" }));
  await assertFails(setDoc(doc(db, "commercialRecords", "report-linked-elsewhere"), { ...report, recordId: "report-linked-elsewhere", number: "report-linked-elsewhere", projectId: "foreign-project" }));
});

test("owners can read historical payments but cannot create or mutate payment accounting from a client", async () => {
  await seedProject("payment-project", projectRecord("user-a"));
  await seedCommercialRecord("payment-invoice", {
    ownerId: "user-a", projectId: "payment-project", kind: "invoice", status: "issued",
    snapshot: { quotationId: "quote", finance: { total: 100 } },
  });
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const makePayment = (id, amount, invoiceId = "payment-invoice", projectId = "payment-project") => ({
    recordId: id, ownerId: "user-a", projectId, kind: "payment", number: id, status: "recorded",
    snapshot: { invoiceId, amount, date: "2026-12-05" }, createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  });
  await seedCommercialRecord("existing-payment", {
    ownerId: "user-a", projectId: "payment-project", kind: "payment", status: "recorded",
    snapshot: { invoiceId: "payment-invoice", amount: 10, date: "2026-12-05" },
  });
  await assertSucceeds(getDoc(doc(db, "commercialRecords", "existing-payment")));
  await assertSucceeds(getDoc(doc(db, "commercialRecords", "payment-invoice")));
  await assertFails(setDoc(doc(db, "commercialRecords", "valid-payment"), makePayment("valid-payment", 50)));
  await assertFails(setDoc(doc(db, "commercialRecords", "negative-payment"), makePayment("negative-payment", -1)));
  await assertFails(setDoc(doc(db, "commercialRecords", "wrong-invoice-project"), makePayment("wrong-invoice-project", 10, "missing-invoice")));
  await assertFails(updateDoc(doc(db, "commercialRecords", "payment-invoice"), { paidTotalCents: 9000 }));
  await assertFails(updateDoc(doc(db, "commercialRecords", "existing-payment"), { "snapshot.amount": 900 }));
  await assertFails(deleteDoc(doc(db, "commercialRecords", "existing-payment")));
  await assertFails(setDoc(doc(db, "paymentIdempotency", "forged-claim"), { ownerId: "user-a", paymentId: "fake" }));
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  await assertFails(getDoc(doc(otherDb, "commercialRecords", "payment-invoice")));
});

test("clients cannot create invoices or claims while owners retain read access to historical records", async () => {
  await seedProject("invoice-project", projectRecord("user-a"));
  await seedCommercialRecord("accepted-quote", {
    ownerId: "user-a", projectId: "invoice-project", kind: "quotation", status: "accepted",
    snapshot: { company: { companyName: "Example QS" }, lines: [], finance: { total: 100 } },
  });
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const invoice = {
    recordId: "invoice-1", ownerId: "user-a", projectId: "invoice-project", kind: "invoice",
    number: "invoice-1", status: "issued", snapshot: { quotationId: "accepted-quote", lines: [], finance: { total: 100 } }, paidTotalCents: 0,
    createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  };
  await assertFails(setDoc(doc(db, "commercialRecords", "invoice-without-claim"), {
    ...invoice, recordId: "invoice-without-claim", number: "invoice-without-claim",
  }));
  await assertFails(runTransaction(db, async (transaction) => {
    transaction.set(doc(db, "commercialRecords", "invoice-1"), invoice);
    transaction.set(doc(db, "invoiceClaims", "accepted-quote"), {
      quotationId: "accepted-quote", invoiceId: "invoice-1", ownerId: "user-a",
      projectId: "invoice-project", createdAt: Timestamp.now(),
    });
  }));
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "commercialRecords", "invoice-1"), invoice);
    await setDoc(doc(adminDb, "invoiceClaims", "accepted-quote"), {
      quotationId: "accepted-quote", invoiceId: "invoice-1", ownerId: "user-a",
      projectId: "invoice-project", createdAt: Timestamp.now(),
    });
  });
  await assertSucceeds(getDoc(doc(db, "commercialRecords", "invoice-1")));
  await assertSucceeds(getDoc(doc(db, "invoiceClaims", "accepted-quote")));
  await seedCommercialRecord("draft-invoice", {
    ownerId: "user-a", projectId: "invoice-project", kind: "invoice", status: "draft",
    snapshot: { lines: [], finance: { total: 100 } }, paidTotalCents: 0,
  });
  await assertSucceeds(updateDoc(doc(db, "commercialRecords", "draft-invoice"), { status: "issued", updatedAt: Timestamp.now() }));
  await assertFails(updateDoc(doc(db, "commercialRecords", "draft-invoice"), { status: "draft", updatedAt: Timestamp.now() }));
  await assertFails(updateDoc(doc(db, "commercialRecords", "draft-invoice"), { paidTotalCents: 100 }));
  await seedCommercialRecord("standalone-draft-invoice", {
    ownerId: "user-a", projectId: null, kind: "invoice", status: "draft",
    snapshot: { lines: [], finance: { total: 100 } }, paidTotalCents: 0,
  });
  await assertSucceeds(updateDoc(doc(db, "commercialRecords", "standalone-draft-invoice"), { status: "issued", updatedAt: Timestamp.now() }));
  await assertFails(updateDoc(doc(db, "commercialRecords", "standalone-draft-invoice"), { status: "issued", updatedAt: Timestamp.now(), paidTotalCents: 100 }));
  await assertFails(setDoc(doc(db, "commercialRecords", "another-invoice"), {
    ...invoice, recordId: "another-invoice", number: "another-invoice",
  }));
  await assertFails(updateDoc(doc(db, "commercialRecords", "invoice-1"), { status: "accepted" }));
  await assertFails(updateDoc(doc(db, "commercialRecords", "invoice-1"), { paidTotalCents: 10000 }));
  await assertFails(setDoc(doc(db, "invoiceClaims", "second-claim"), {
    quotationId: "accepted-quote", invoiceId: "another-invoice", ownerId: "user-a",
    projectId: "invoice-project", createdAt: Timestamp.now(),
  }));
  await assertFails(updateDoc(doc(db, "invoiceClaims", "accepted-quote"), { invoiceId: "another-invoice" }));
  await assertFails(deleteDoc(doc(db, "invoiceClaims", "accepted-quote")));
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  await assertFails(getDoc(doc(otherDb, "invoiceClaims", "accepted-quote")));

  await seedCommercialRecord("draft-quote", {
    ownerId: "user-a", projectId: "invoice-project", kind: "quotation", status: "draft",
    snapshot: { company: { companyName: "Example QS" }, lines: [], finance: { total: 100 } },
  });
  await assertFails(setDoc(doc(db, "invoiceClaims", "draft-quote"), {
    quotationId: "draft-quote", invoiceId: "invoice-2", ownerId: "user-a",
    projectId: "invoice-project", createdAt: Timestamp.now(),
  }));
});

test("current Thapello project builder can create, reopen, and update an issued BOQ", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const now = () => new Date("2026-12-03T00:00:00.000Z");
  let nextId = 0;
  const options = {
    userId: "user-a",
    now,
    idFactory: () => `emulator-${nextId++}`,
  };
  const item = createBoqItem({
    id: "roof-covering",
    name: "Roof covering",
    qty: 12,
    unit: "m²",
    sectionId: "roof",
    pricingBasis: "manual",
    manualRate: 20,
  });
  const draft = createBoqWorkflow({
    ...options,
    sections: [{ id: "roof", label: "Roofing" }],
  });
  const ready = submitBoqForReview(draft, options);
  const reviewed = markBoqReviewed(ready, options);
  const approved = approveBoqVersion(reviewed, { ...options, items: [item] });
  const issued = issueBoqVersion(approved, {
    ...options,
    items: [item],
    projectId: "emulator-project",
    projectSnapshot: { projectName: "Test residence", currency: "ZAR" },
  });
  const input = {
    projectName: "Test residence",
    area: "120",
    location: "Johannesburg",
    currency: "ZAR",
    projectType: "residential",
    buildingCategory: "house",
    constructionMethod: "",
    qualityLevel: "",
    selectedBoqStructureId: "flat-manual",
    scopeDescription: "Replace roof covering",
    scopeProvenance: {
      source: "user-message",
      userConfirmationStatus: "confirmed-by-user",
    },
    intelligenceAnalysis: { engineVersion: "test" },
    boq: [item],
    boqWorkflow: issued,
    userId: "user-a",
    timestamp: now(),
  };
  const record = buildProjectRecord(input);
  const created = await assertSucceeds(addDoc(collection(db, "projects"), record));
  const saved = await assertSucceeds(getDoc(created));
  const reopened = restoreProjectRecord({ id: created.id, ...saved.data() });

  assert.equal(reopened.boqWorkflow.currentVersion.status, "issued");
  assert.equal(reopened.boq[0].total, 240);
  assert.equal(reopened.scopeProvenance.userConfirmationStatus, "confirmed-by-user");

  await assertSucceeds(updateDoc(created, buildProjectRecord({
    ...input,
    projectName: "Updated test residence",
    timestamp: new Date("2026-12-04T00:00:00.000Z"),
  })));
  const updated = await assertSucceeds(getDoc(created));
  assert.equal(updated.data().projectName, "Updated test residence");
  assert.equal(updated.data().userId, "user-a");
});

test("owners can archive and restore their own projects but cannot delete them", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  const ownerDb = testEnvironment.authenticatedContext("user-a").firestore();
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  const ownerProject = doc(ownerDb, "projects", "user-a-project");
  const otherProject = doc(otherDb, "projects", "user-a-project");

  await assertFails(updateDoc(otherProject, { archivedAt: Timestamp.now() }));
  await assertSucceeds(updateDoc(ownerProject, { archivedAt: Timestamp.now() }));
  await assertFails(updateDoc(otherProject, { archivedAt: null }));
  await assertFails(deleteDoc(otherProject));
  await assertSucceeds(updateDoc(ownerProject, { archivedAt: null }));
  await assertFails(deleteDoc(ownerProject));
});

test("updateDoc-style full record saves preserve unmodified legacy fields", async () => {
  const legacy = {
    projectName: "Old residence",
    area: "120",
    location: "Johannesburg",
    currency: "ZAR",
    projectType: "residential",
    buildingCategory: "house",
    constructionMethod: "",
    qualityLevel: "",
    structureId: "legacy-structure",
    boq: [],
    userId: "user-a",
    timestamp: Timestamp.fromDate(new Date("2025-01-01T00:00:00.000Z")),
    legacyImportMarker: "retained-existing-field",
  };
  await seedProject("legacy-project", legacy);
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "legacy-project");
  const updatedRecord = projectRecord("user-a", {
    projectName: "Saved through current app",
    selectedBoqStructureId: legacy.structureId,
  });

  const loadedList = await assertSucceeds(getDocs(query(
    collection(db, "projects"),
    where("userId", "==", "user-a"),
    orderBy("timestamp", "desc"),
  )));
  assert.equal(loadedList.docs[0].id, "legacy-project");
  const loaded = await assertSucceeds(getDoc(ref));
  assert.equal(loaded.data().projectSchemaVersion, undefined);
  await assertSucceeds(updateDoc(ref, updatedRecord));
  const saved = await assertSucceeds(getDoc(ref));
  assert.equal(saved.data().legacyImportMarker, "retained-existing-field");
  assert.equal(saved.data().projectName, "Saved through current app");
});

test("ownership changes and mismatched create owners are denied", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();

  await assertFails(updateDoc(doc(db, "projects", "user-a-project"), { userId: "user-b" }));
  await assertFails(setDoc(doc(db, "projects", "spoofed-owner"), projectRecord("user-b")));
});

test("users cannot add unrecognised fields through project updates", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();

  await assertFails(updateDoc(doc(db, "projects", "user-a-project"), {
    administrator: true,
  }));
});

test("project ownership and legacy structure aliases are protected on update", async () => {
  await seedProject("user-a-project", projectRecord("user-a", {
    structureId: "original-structure",
    boqStructureId: "original-structure",
  }));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "user-a-project");

  await assertFails(updateDoc(ref, { userId: "user-b" }));
  await assertFails(updateDoc(ref, { userId: "" }));
  await assertFails(updateDoc(ref, { structureId: "changed-structure" }));
  await assertFails(updateDoc(ref, { boqStructureId: "changed-structure" }));
});

test("project names longer than 240 characters are allowed by the UI schema", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "long-project-name");

  await assertSucceeds(setDoc(ref, projectRecord("user-a", {
    projectName: "A".repeat(241),
  })));
});

test("project owners can persist optional Other classification descriptions", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const ref = doc(db, "projects", "other-classifications");
  await assertSucceeds(setDoc(ref, projectRecord("user-a", {
    projectType: "Other",
    projectTypeOtherDescription: "Public transport facility",
    constructionMethod: "Other",
    constructionMethodOtherDescription: "",
  })));
  await assertFails(updateDoc(ref, { projectTypeOtherDescription: "x".repeat(121) }));
  const otherDb = testEnvironment.authenticatedContext("user-b").firestore();
  await assertFails(updateDoc(doc(otherDb, "projects", "other-classifications"), {
    constructionMethodOtherDescription: "Changed by another owner",
  }));
});

test("malformed or unrecognised project fields are denied", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  await assertFails(setDoc(doc(db, "projects", "unknown-field"), projectRecord("user-a", {
    admin: true,
  })));
  await assertFails(setDoc(doc(db, "projects", "wrong-total-type"), projectRecord("user-a", {
    grandTotal: "100",
  })));
  await assertFails(setDoc(doc(db, "projects", "wrong-schema"), projectRecord("user-a", {
    projectSchemaVersion: 1,
  })));
});

test("unrecognised collections and paths are denied", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  await assertFails(setDoc(doc(db, "privateNotes", "note-1"), { userId: "user-a" }));
  await assertFails(getDoc(doc(db, "privateNotes", "note-1")));
  await assertFails(getDoc(doc(db, "projects", "project-1", "privateNotes", "note-1")));
});

test("conversation records and messages are private to their authenticated owner", async () => {
  await seedConversation("user-b-conversation", "user-b");
  const userA = testEnvironment.authenticatedContext("user-a").firestore();
  const userB = testEnvironment.authenticatedContext("user-b").firestore();
  const conversationA = doc(userA, "conversations", "user-b-conversation");
  const messageA = doc(userA, "conversations", "user-b-conversation", "messages", "turn-1-user");

  await assertFails(getDoc(conversationA));
  await assertFails(getDoc(messageA));
  await assertFails(updateDoc(conversationA, { title: "Hijacked" }));
  await assertFails(updateDoc(messageA, { content: "Hijacked" }));
  await assertFails(deleteDoc(conversationA));
  await assertFails(deleteDoc(messageA));
  const ownerMessages = await assertSucceeds(getDocs(collection(userB, "conversations", "user-b-conversation", "messages")));
  assert.equal(ownerMessages.size, 1);
});

test("conversation queries must constrain results to the authenticated owner", async () => {
  await seedConversation("user-a-conversation", "user-a");
  await seedConversation("user-b-conversation", "user-b");
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const owned = await assertSucceeds(getDocs(query(
    collection(db, "conversations"),
    where("userId", "==", "user-a"),
    orderBy("updatedAt", "desc"),
  )));
  assert.deepEqual(owned.docs.map((entry) => entry.id), ["user-a-conversation"]);
  await assertFails(getDocs(query(
    collection(db, "conversations"),
    where("userId", "==", "user-b"),
    orderBy("updatedAt", "desc"),
  )));
});

test("owners can create, update metadata, and add valid role-tagged messages", async () => {
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const conversationRef = doc(db, "conversations", "user-a-conversation");
  const now = Timestamp.now();
  await assertSucceeds(setDoc(conversationRef, conversationRecord("user-a", { conversationId: "user-a-conversation" })));
  await assertSucceeds(updateDoc(conversationRef, {
    updatedAt: Timestamp.fromDate(new Date(Date.now() + 1000)),
    conversationContext: { projectName: "Test residence" },
  }));
  const userMessage = doc(db, "conversations", "user-a-conversation", "messages", "turn-1-user");
  await assertSucceeds(setDoc(userMessage, {
    userId: "user-a",
    turnId: "turn-1",
    role: "user",
    sequence: 0,
    content: "Prepare a BOQ",
    createdAt: now,
  }));
  const assistantMessage = doc(db, "conversations", "user-a-conversation", "messages", "turn-1-assistant");
  await assertSucceeds(setDoc(assistantMessage, {
    userId: "user-a",
    turnId: "turn-1",
    role: "assistant",
    sequence: 1,
    content: "I can help with that.",
    followUp: null,
    evidenceClass: "local-response",
    createdAt: now,
  }));
  await assertSucceeds(deleteDoc(userMessage));
  await assertSucceeds(deleteDoc(assistantMessage));
  await assertSucceeds(deleteDoc(conversationRef));
});

test("conversation project links can only be added for the same user's project", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  await seedProject("user-b-project", projectRecord("user-b"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const linked = doc(db, "conversations", "linked-conversation");
  await assertSucceeds(setDoc(linked, conversationRecord("user-a", {
    conversationId: "linked-conversation",
    projectId: "user-a-project",
  })));
  await assertFails(setDoc(doc(db, "conversations", "foreign-project-link"), conversationRecord("user-a", {
    conversationId: "foreign-project-link",
    projectId: "user-b-project",
  })));

  const unlinked = doc(db, "conversations", "unlinked-conversation");
  await assertSucceeds(setDoc(unlinked, conversationRecord("user-a", { conversationId: "unlinked-conversation" })));
  await assertSucceeds(updateDoc(unlinked, { projectId: "user-a-project" }));
  await assertFails(updateDoc(unlinked, { projectId: "user-b-project" }));
});

test("conversation ownership, schema fields, and immutable messages are enforced", async () => {
  await seedConversation("user-a-conversation", "user-a");
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  const conversationRef = doc(db, "conversations", "user-a-conversation");
  const messageRef = doc(db, "conversations", "user-a-conversation", "messages", "turn-1-user");
  await assertFails(updateDoc(conversationRef, { userId: "user-b" }));
  await assertFails(updateDoc(conversationRef, { unexpected: true }));
  await assertFails(setDoc(doc(db, "conversations", "invalid-conversation"), conversationRecord("user-a", { secret: "unexpected" })));
  await assertFails(updateDoc(messageRef, { content: "overwritten" }));
  await assertFails(setDoc(doc(db, "conversations", "user-a-conversation", "messages", "invalid-role"), {
    userId: "user-a", turnId: "turn-2", role: "system", sequence: 2,
    content: "not allowed", createdAt: Timestamp.now(),
  }));
});

test("unauthenticated users cannot access conversations or messages", async () => {
  await seedConversation("private-conversation", "user-a");
  const db = testEnvironment.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, "conversations", "private-conversation")));
  await assertFails(getDocs(collection(db, "conversations", "private-conversation", "messages")));
  await assertFails(updateDoc(doc(db, "conversations", "private-conversation"), { title: "Not signed in" }));
  await assertFails(deleteDoc(doc(db, "conversations", "private-conversation")));
  await assertFails(deleteDoc(doc(db, "conversations", "private-conversation", "messages", "turn-1-user")));
  await assertFails(setDoc(doc(db, "conversations", "new-conversation"), conversationRecord("user-a", { conversationId: "new-conversation" })));
});

test("platform claims do not bypass customer ownership or expose administrative collections to clients", async () => {
  await seedProject("customer-private-project", projectRecord("customer-a"));
  await testEnvironment.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "adminAuditLogs", "audit-entry"), {
      actorUid: "platform-owner", actorRole: "PLATFORM_SUPER_ADMIN", action: "customer-project.read",
    });
    await setDoc(doc(adminDb, "platformSettings", "general"), {
      supportContactEmail: "support@example.test",
    });
    await setDoc(doc(adminDb, "adminControl", "superAdminMutation"), {
      lockId: "test-lock", leaseUntil: Date.now() + 60_000,
    });
  });

  for (const role of ["CUSTOMER", "PLATFORM_ADMIN", "PLATFORM_SUPER_ADMIN"]) {
    const db = testEnvironment.authenticatedContext("platform-user", { platformRole: role }).firestore();
    await assertFails(getDoc(doc(db, "projects", "customer-private-project")));
    await assertFails(getDoc(doc(db, "adminAuditLogs", "audit-entry")));
    await assertFails(getDocs(collection(db, "adminAuditLogs")));
    await assertFails(setDoc(doc(db, "adminAuditLogs", `forged-${role}`), { action: "forged" }));
    await assertFails(getDoc(doc(db, "platformSettings", "general")));
    await assertFails(setDoc(doc(db, "platformSettings", "general"), { supportContactEmail: "attacker@example.test" }));
    await assertFails(getDoc(doc(db, "adminControl", "superAdminMutation")));
    await assertFails(setDoc(doc(db, "adminControl", "superAdminMutation"), { lockId: "forged" }));
  }
});
