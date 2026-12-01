import assert from "node:assert/strict";
import test from "node:test";

import { saveProjectRecord } from "./projectSave.js";

test("saving a new project once and then again updates its existing document", async () => {
  const calls = [];
  const projectRecord = { projectName: "Riverside Clinic", userId: "user-1" };
  const createProject = async (record) => {
    calls.push({ operation: "create", record });
    return "project-1";
  };
  const updateProject = async (id, record) => {
    calls.push({ operation: "update", id, record });
  };

  const created = await saveProjectRecord({
    userId: "user-1",
    projectRecord,
    createProject,
    updateProject,
  });
  const projects = [{ id: created.id, ...projectRecord }];
  const updated = await saveProjectRecord({
    activeProjectId: created.id,
    projects,
    userId: "user-1",
    projectRecord: { ...projectRecord, projectName: "Riverside Clinic Phase 2" },
    createProject,
    updateProject,
  });

  assert.deepEqual(created, { id: "project-1", operation: "created" });
  assert.deepEqual(updated, { id: "project-1", operation: "updated" });
  assert.deepEqual(calls.map(({ operation }) => operation), ["create", "update"]);
  assert.equal(calls[1].id, "project-1");
  assert.equal(calls[1].record.projectName, "Riverside Clinic Phase 2");
});

test("an active project missing from the signed-in user's list cannot fall back to creation", async () => {
  let created = false;
  await assert.rejects(
    saveProjectRecord({
      activeProjectId: "project-other",
      projects: [],
      userId: "user-1",
      projectRecord: { projectName: "Clinic", userId: "user-1" },
      createProject: async () => {
        created = true;
        return "unexpected-project";
      },
      updateProject: async () => {},
    }),
    /not in the signed-in user's saved project list/
  );
  assert.equal(created, false);
});

test("project owner identity must match the authenticated user", async () => {
  await assert.rejects(
    saveProjectRecord({
      activeProjectId: "project-1",
      projects: [{ id: "project-1", userId: "user-2" }],
      userId: "user-1",
      projectRecord: { projectName: "Clinic", userId: "user-1" },
      updateProject: async () => {},
    }),
    /owned by another user/
  );
  await assert.rejects(
    saveProjectRecord({
      userId: "user-1",
      projectRecord: { projectName: "Clinic", userId: "user-2" },
      createProject: async () => "project-2",
    }),
    /record owner/
  );
});
