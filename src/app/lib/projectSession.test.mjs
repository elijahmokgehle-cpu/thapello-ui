import assert from "node:assert/strict";
import test from "node:test";

import {
  applyIfProjectSessionCurrent,
  createProjectSessionKey,
} from "./projectSession.js";

function deferred() {
  let resolve;
  const promise = new Promise((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

test("session identity is stable across rerenders and changes on every project-open event", () => {
  const projectAFirstOpen = createProjectSessionKey("project-a", 1);
  const projectAReopened = createProjectSessionKey("project-a", 2);
  const projectB = createProjectSessionKey("project-b", 3);

  assert.equal(createProjectSessionKey("project-a", 1), projectAFirstOpen);
  assert.notEqual(projectAFirstOpen, projectAReopened);
  assert.notEqual(projectAReopened, projectB);
});

test("draft session identity also changes when the document session is reset", () => {
  assert.notEqual(
    createProjectSessionKey(null, 0),
    createProjectSessionKey(null, 1)
  );
});

test("stale document extraction cannot publish into a newly opened project", async () => {
  const extraction = deferred();
  let currentSession = "project-a:1";
  let documentContext = { session: "project-b:2", documents: [] };
  let published = false;
  const publish = applyIfProjectSessionCurrent(
    "project-a:1",
    () => currentSession,
    () => extraction.promise,
    (result) => {
      published = true;
      documentContext = result;
    }
  );

  currentSession = "project-b:2";
  extraction.resolve({
    session: "project-a:1",
    documents: [{ documentId: "stale-document" }],
  });

  assert.equal(await publish, false);
  assert.equal(published, false);
  assert.deepEqual(documentContext, { session: "project-b:2", documents: [] });
});

test("document extraction publishes normally while its originating session is active", async () => {
  let currentSession = "project-a:1";
  let documentContext = { session: "project-a:1", documents: [] };
  const result = await applyIfProjectSessionCurrent(
    "project-a:1",
    () => currentSession,
    async () => ({ session: "project-a:1", documents: [{ documentId: "doc-1" }] }),
    (nextContext) => {
      documentContext = nextContext;
    }
  );

  assert.equal(result, true);
  assert.deepEqual(documentContext.documents, [{ documentId: "doc-1" }]);
  assert.equal(currentSession, documentContext.session);
});

test("stale BOQ generation cannot modify the newly opened project's BOQ", async () => {
  const generation = deferred();
  let currentSession = "project-a:1";
  const projectBBoq = [{ id: "project-b-item" }];
  let boq = projectBBoq;
  const apply = applyIfProjectSessionCurrent(
    "project-a:1",
    () => currentSession,
    () => generation.promise,
    (generatedItems) => {
      boq = [...boq, ...generatedItems];
    }
  );

  currentSession = "project-b:2";
  generation.resolve([{ id: "project-a-generated-item" }]);

  assert.equal(await apply, false);
  assert.equal(boq, projectBBoq);
  assert.deepEqual(boq, [{ id: "project-b-item" }]);
});

test("BOQ generation applies normally while its originating session is active", async () => {
  let currentSession = "project-a:1";
  let boq = [{ id: "existing-item" }];
  const applied = await applyIfProjectSessionCurrent(
    "project-a:1",
    () => currentSession,
    async () => [{ id: "generated-item" }],
    (generatedItems) => {
      boq = [...boq, ...generatedItems];
    }
  );

  assert.equal(applied, true);
  assert.deepEqual(boq, [
    { id: "existing-item" },
    { id: "generated-item" },
  ]);
});
