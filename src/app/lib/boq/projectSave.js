export async function saveProjectRecord({
  activeProjectId = null,
  projects = [],
  userId,
  projectRecord,
  createProject,
  updateProject,
}) {
  if (typeof userId !== "string" || !userId) {
    throw new Error("A signed-in user is required to save a project.");
  }
  if (!projectRecord || typeof projectRecord !== "object") {
    throw new TypeError("A project record is required.");
  }
  if (projectRecord.userId !== userId) {
    throw new Error("The project record owner does not match the signed-in user.");
  }

  if (activeProjectId) {
    const activeProject = projects.find(
      (project) => project.id === activeProjectId
    );
    if (!activeProject) {
      throw new Error(
        "The active project is not in the signed-in user's saved project list. Reload projects before saving."
      );
    }
    if (activeProject.userId !== userId) {
      throw new Error("You cannot update a project owned by another user.");
    }
    if (typeof updateProject !== "function") {
      throw new TypeError("An update operation is required for an active project.");
    }
    await updateProject(activeProjectId, projectRecord);
    return { id: activeProjectId, operation: "updated" };
  }

  if (typeof createProject !== "function") {
    throw new TypeError("A create operation is required for a new project.");
  }
  const id = await createProject(projectRecord);
  if (typeof id !== "string" || !id) {
    throw new Error("Project creation did not return a valid project id.");
  }
  return { id, operation: "created" };
}
