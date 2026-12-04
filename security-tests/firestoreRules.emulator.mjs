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
  orderBy,
  query,
  setDoc,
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

test("owners can delete their own projects", async () => {
  await seedProject("user-a-project", projectRecord("user-a"));
  const db = testEnvironment.authenticatedContext("user-a").firestore();
  await assertSucceeds(deleteDoc(doc(db, "projects", "user-a-project")));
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
