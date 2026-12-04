import { serializeBoqItems, validateBoqItems } from "./boqItemContract.js";

export const BOQ_LIFECYCLE_SCHEMA_VERSION = 1;

const VERSION_STATUSES = new Set([
  "draft",
  "ready-for-review",
  "reviewed",
  "approved",
  "issued",
]);

const EDITABLE_VERSION_FIELDS = [
  "name",
  "qty",
  "unit",
  "sectionId",
  "notes",
  "customNote",
  "pricingBasis",
  "manualRate",
  "materialRate",
  "labourRate",
  "otherCost",
  "componentApplicability",
  "marginPercent",
  "hidden",
];

function defaultIdFactory() {
  if (typeof globalThis.crypto?.randomUUID !== "function") {
    throw new Error("Secure random IDs are unavailable in this environment.");
  }
  return globalThis.crypto.randomUUID();
}

function timestampValue(now) {
  const value = typeof now === "function" ? now() : now ?? new Date();
  const timestamp = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(timestamp.getTime())) {
    throw new TypeError("A valid lifecycle timestamp is required.");
  }
  return timestamp.toISOString();
}

function cloneValue(value) {
  if (Array.isArray(value)) return value.map(cloneValue);
  if (value instanceof Date) return new Date(value.getTime());
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, cloneValue(entry)])
    );
  }
  return value;
}

function cloneItems(items) {
  return serializeBoqItems(items).map(cloneValue);
}

function normalizeSections(sections = []) {
  if (!Array.isArray(sections)) {
    throw new TypeError("BOQ sections must be an array.");
  }
  const seen = new Set();
  return sections.map((section) => {
    if (
      !section ||
      typeof section.id !== "string" ||
      !section.id.trim() ||
      typeof section.label !== "string" ||
      !section.label.trim()
    ) {
      throw new TypeError("Each BOQ section requires an id and label.");
    }
    const id = section.id.trim();
    if (seen.has(id)) throw new TypeError(`Duplicate BOQ section id: ${id}`);
    seen.add(id);
    return { id, label: section.label.trim() };
  });
}

function assertWorkflow(workflow) {
  if (!workflow || typeof workflow !== "object" || Array.isArray(workflow)) {
    throw new TypeError("BOQ workflow must be an object.");
  }
  if (workflow.schemaVersion !== BOQ_LIFECYCLE_SCHEMA_VERSION) {
    throw new TypeError("Unsupported BOQ workflow schema version.");
  }
  if (typeof workflow.boqId !== "string" || !workflow.boqId) {
    throw new TypeError("BOQ workflow requires a BOQ id.");
  }
  const current = workflow.currentVersion;
  if (
    !current ||
    typeof current.id !== "string" ||
    !current.id ||
    !Number.isSafeInteger(current.number) ||
    current.number < 1 ||
    !VERSION_STATUSES.has(current.status)
  ) {
    throw new TypeError("BOQ workflow has an invalid current version.");
  }
  if (
    !Array.isArray(workflow.issuedVersions) ||
    !Array.isArray(workflow.events)
  ) {
    throw new TypeError("BOQ workflow history must be stored as arrays.");
  }
  workflow.issuedVersions.forEach((version) => {
    if (
      !version ||
      typeof version.id !== "string" ||
      !version.id ||
      !Number.isSafeInteger(version.number) ||
      version.number < 1 ||
      version.status !== "issued" ||
      !Array.isArray(version.items)
    ) {
      throw new TypeError("BOQ workflow contains an invalid issued version.");
    }
  });
}

function createEvent(workflow, action, actorId, now, idFactory, details = {}) {
  return {
    id: `event-${idFactory()}`,
    action,
    actorId: typeof actorId === "string" && actorId ? actorId : null,
    timestamp: timestampValue(now),
    versionId: workflow.currentVersion.id,
    versionNumber: workflow.currentVersion.number,
    ...cloneValue(details),
  };
}

function updateCurrentVersion(workflow, currentVersion, action, actorId, now, idFactory, details = {}) {
  return {
    ...workflow,
    currentVersion,
    events: [
      ...workflow.events.map(cloneValue),
      createEvent(workflow, action, actorId, now, idFactory, details),
    ],
  };
}

export function createBoqIdentifier(prefix, idFactory = defaultIdFactory) {
  if (typeof prefix !== "string" || !prefix.trim()) {
    throw new TypeError("An identifier prefix is required.");
  }
  if (typeof idFactory !== "function") {
    throw new TypeError("An ID factory is required.");
  }
  return `${prefix.trim()}-${idFactory()}`;
}

export function createBoqWorkflow({
  userId = null,
  sections = [],
  now = () => new Date(),
  idFactory = defaultIdFactory,
} = {}) {
  if (typeof idFactory !== "function") {
    throw new TypeError("An ID factory is required.");
  }
  const timestamp = timestampValue(now);
  const boqId = createBoqIdentifier("boq", idFactory);
  const currentVersion = {
    id: createBoqIdentifier("version", idFactory),
    number: 1,
    status: "draft",
    createdAt: timestamp,
    createdBy: typeof userId === "string" && userId ? userId : null,
    previousVersionId: null,
    submittedAt: null,
    submittedBy: null,
    reviewedAt: null,
    reviewedBy: null,
    approvedAt: null,
    approvedBy: null,
    issuedAt: null,
    issuedBy: null,
  };
  const workflow = {
    schemaVersion: BOQ_LIFECYCLE_SCHEMA_VERSION,
    boqId,
    currentVersion,
    sections: normalizeSections(sections),
    issuedVersions: [],
    events: [],
  };
  workflow.events.push(
    createEvent(
      workflow,
      "draft-created",
      userId,
      timestamp,
      idFactory
    )
  );
  return workflow;
}

export function normalizeBoqWorkflow(workflow) {
  if (workflow === null || workflow === undefined) return null;
  assertWorkflow(workflow);
  const normalized = {
    ...cloneValue(workflow),
    currentVersion: cloneValue(workflow.currentVersion),
    sections: normalizeSections(workflow.sections),
    issuedVersions: workflow.issuedVersions.map((version) => ({
      ...cloneValue(version),
      items: cloneItems(version.items),
      sections: normalizeSections(version.sections || []),
      projectSnapshot: cloneValue(version.projectSnapshot || {}),
      projectInformationConflicts: cloneValue(
        version.projectInformationConflicts || []
      ),
    })),
    events: workflow.events.map(cloneValue),
  };
  if (normalized.currentVersion.status === "issued") {
    getCurrentIssuedBoqVersion(normalized);
  }
  return normalized;
}

export function getCurrentIssuedBoqVersion(workflow) {
  if (!workflow || workflow.currentVersion?.status !== "issued") return null;
  const version = workflow.issuedVersions.find(
    ({ id }) => id === workflow.currentVersion.id
  );
  if (!version) {
    throw new TypeError("The current issued BOQ version snapshot is missing.");
  }
  return version;
}

function assertCanApprove(items, unresolvedProjectConflicts) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("Add at least one BOQ item before approval.");
  }
  if (!validateBoqItems(items).valid) {
    throw new Error("Resolve BOQ validation findings before approval.");
  }
  const essentialConflict = (unresolvedProjectConflicts || []).find(
    ({ field }) => field === "scopeDescription"
  );
  if (essentialConflict) {
    throw new Error("Clarify the unresolved project scope before approval.");
  }
}

export function submitBoqForReview(
  workflow,
  { userId = null, now = () => new Date(), idFactory = defaultIdFactory } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  if (current.currentVersion.status !== "draft") {
    throw new Error("Only a draft BOQ can be submitted for review.");
  }
  const timestamp = timestampValue(now);
  return updateCurrentVersion(
    current,
    {
      ...current.currentVersion,
      status: "ready-for-review",
      submittedAt: timestamp,
      submittedBy: userId,
    },
    "submitted-for-review",
    userId,
    timestamp,
    idFactory
  );
}

export function markBoqReviewed(
  workflow,
  { userId = null, now = () => new Date(), idFactory = defaultIdFactory } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  if (current.currentVersion.status !== "ready-for-review") {
    throw new Error("Only a BOQ ready for review can be marked reviewed.");
  }
  const timestamp = timestampValue(now);
  return updateCurrentVersion(
    current,
    {
      ...current.currentVersion,
      status: "reviewed",
      reviewedAt: timestamp,
      reviewedBy: userId,
    },
    "marked-reviewed",
    userId,
    timestamp,
    idFactory
  );
}

export function approveBoqVersion(
  workflow,
  {
    items,
    unresolvedProjectConflicts = [],
    userId = null,
    now = () => new Date(),
    idFactory = defaultIdFactory,
  } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  if (current.currentVersion.status !== "reviewed") {
    throw new Error("Only a reviewed BOQ can be approved.");
  }
  assertCanApprove(items, unresolvedProjectConflicts);
  const timestamp = timestampValue(now);
  return updateCurrentVersion(
    current,
    {
      ...current.currentVersion,
      status: "approved",
      approvedAt: timestamp,
      approvedBy: userId,
    },
    "approved",
    userId,
    timestamp,
    idFactory
  );
}

export function issueBoqVersion(
  workflow,
  {
    items,
    projectId,
    projectSnapshot = {},
    projectInformationConflicts = [],
    unresolvedProjectConflicts = [],
    userId = null,
    now = () => new Date(),
    idFactory = defaultIdFactory,
  } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  if (current.currentVersion.status !== "approved") {
    throw new Error("Only an approved BOQ can be issued.");
  }
  if (typeof projectId !== "string" || !projectId) {
    throw new Error("Save the project before issuing its BOQ.");
  }
  assertCanApprove(items, unresolvedProjectConflicts);
  const timestamp = timestampValue(now);
  const issuedVersion = {
    ...cloneValue(current.currentVersion),
    status: "issued",
    issuedAt: timestamp,
    issuedBy: userId,
    projectId,
    projectSnapshot: cloneValue(projectSnapshot),
    projectInformationConflicts: cloneValue(projectInformationConflicts),
    sections: normalizeSections(current.sections),
    items: cloneItems(items),
  };
  const next = {
    ...current,
    currentVersion: {
      ...current.currentVersion,
      status: "issued",
      issuedAt: timestamp,
      issuedBy: userId,
    },
    issuedVersions: [
      ...current.issuedVersions.map(cloneValue),
      issuedVersion,
    ],
    events: [
      ...current.events.map(cloneValue),
      createEvent(
        current,
        "issued",
        userId,
        timestamp,
        idFactory,
        { projectId }
      ),
    ],
  };
  return normalizeBoqWorkflow(next);
}

export function createBoqRevision(
  workflow,
  { userId = null, now = () => new Date(), idFactory = defaultIdFactory } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  const issuedVersion = getCurrentIssuedBoqVersion(current);
  if (!issuedVersion) {
    throw new Error("A revision can only be created from an issued BOQ.");
  }
  const timestamp = timestampValue(now);
  const nextVersion = {
    id: createBoqIdentifier("version", idFactory),
    number: current.currentVersion.number + 1,
    status: "draft",
    createdAt: timestamp,
    createdBy: userId,
    previousVersionId: issuedVersion.id,
    submittedAt: null,
    submittedBy: null,
    reviewedAt: null,
    reviewedBy: null,
    approvedAt: null,
    approvedBy: null,
    issuedAt: null,
    issuedBy: null,
  };
  const next = {
    ...current,
    currentVersion: nextVersion,
    sections: normalizeSections(issuedVersion.sections),
    events: [
      ...current.events.map(cloneValue),
      createEvent(
        { ...current, currentVersion: nextVersion },
        "revision-created",
        userId,
        timestamp,
        idFactory,
        { previousVersionId: issuedVersion.id }
      ),
    ],
  };
  return {
    workflow: next,
    items: cloneItems(issuedVersion.items),
  };
}

export function returnBoqVersionToDraft(
  workflow,
  { userId = null, now = () => new Date(), idFactory = defaultIdFactory } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  if (!["ready-for-review", "reviewed", "approved"].includes(
    current.currentVersion.status
  )) {
    throw new Error("This BOQ version cannot be returned to draft.");
  }
  const timestamp = timestampValue(now);
  const draft = {
    ...current.currentVersion,
    status: "draft",
    submittedAt: null,
    submittedBy: null,
    reviewedAt: null,
    reviewedBy: null,
    approvedAt: null,
    approvedBy: null,
  };
  return updateCurrentVersion(
    current,
    draft,
    "returned-to-draft",
    userId,
    timestamp,
    idFactory
  );
}

export function updateBoqWorkflowSections(
  workflow,
  sections,
  { userId = null, now = () => new Date(), idFactory = defaultIdFactory } = {}
) {
  const current = normalizeBoqWorkflow(workflow);
  if (current.currentVersion.status !== "draft") {
    throw new Error("Sections can only be changed on a draft BOQ.");
  }
  const normalizedSections = normalizeSections(sections);
  const updated = {
    ...current,
    sections: normalizedSections,
    events: [
      ...current.events.map(cloneValue),
      createEvent(
        current,
        "sections-updated",
        userId,
        now,
        idFactory,
        { sectionCount: normalizedSections.length }
      ),
    ],
  };
  return updated;
}

export function compareBoqVersions(previousItems = [], currentItems = []) {
  const entries = (items) => {
    const counts = new Map();
    return new Map(
      (Array.isArray(items) ? items : []).map((item, index) => {
        const base = typeof item?.id === "string" && item.id
          ? item.id
          : `row-${index + 1}`;
        const occurrence = counts.get(base) || 0;
        counts.set(base, occurrence + 1);
        return [`${base}:${occurrence}`, { ...cloneValue(item), index }];
      })
    );
  };
  const previous = entries(previousItems);
  const current = entries(currentItems);
  const added = [];
  const removed = [];
  const changed = [];

  current.forEach((item, key) => {
    const oldItem = previous.get(key);
    if (!oldItem) {
      added.push({ index: item.index, item });
      return;
    }
    const fields = EDITABLE_VERSION_FIELDS.filter(
      (field) =>
        JSON.stringify(oldItem[field]) !== JSON.stringify(item[field])
    );
    if (fields.length > 0) {
      changed.push({
        index: item.index,
        item,
        previousItem: oldItem,
        fields,
      });
    }
  });
  previous.forEach((item, key) => {
    if (!current.has(key)) removed.push({ index: item.index, item });
  });
  return { added, removed, changed };
}

export function createBoqExportSnapshot({
  items = [],
  sections = [],
  projectSnapshot = {},
  version = {},
  projectInformationConflicts = [],
} = {}) {
  if (!Array.isArray(items)) {
    throw new TypeError("BOQ export items must be an array.");
  }
  if (
    !projectSnapshot ||
    typeof projectSnapshot !== "object" ||
    Array.isArray(projectSnapshot)
  ) {
    throw new TypeError("A BOQ export project snapshot must be an object.");
  }
  if (!Array.isArray(projectInformationConflicts)) {
    throw new TypeError("Project information conflicts must be an array.");
  }
  return {
    type: "boq-version",
    items: cloneItems(items),
    sections: normalizeSections(sections),
    projectSnapshot: cloneValue(projectSnapshot),
    version: cloneValue(version),
    projectInformationConflicts: cloneValue(projectInformationConflicts),
  };
}
