import { calculateBoqTotals } from "./calculateBoqTotals.js";
import { validateBoqItems } from "./boqItemContract.js";

const ESSENTIAL_BOQ_CONFLICT_FIELDS = new Set(["scopeDescription"]);

export function getBoqTaskConflict(
  unresolvedProjectConflicts = [],
  taskLabel = "BOQ work"
) {
  const conflict = (Array.isArray(unresolvedProjectConflicts)
    ? unresolvedProjectConflicts
    : []
  ).find(({ field }) => ESSENTIAL_BOQ_CONFLICT_FIELDS.has(field));

  if (!conflict) return null;
  return {
    ...conflict,
    taskLabel,
    message: `Clarify the conflicting project scope before continuing with ${taskLabel}. Neither disputed scope is being used.`,
  };
}

function sectionTotals(items, sections) {
  const labelsById = new Map(
    sections.map(({ id, label }) => [id, label])
  );
  const grouped = new Map();
  items.forEach((item, index) => {
    const sectionId =
      typeof item.sectionId === "string" && item.sectionId
        ? item.sectionId
        : "";
    const key = sectionId || "__unassigned__";
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push({ item, index });
  });

  return [...grouped.entries()].map(([id, entries]) => {
    const totals = calculateBoqTotals(entries.map(({ item }) => item));
    return {
      id,
      label: id === "__unassigned__"
        ? "Unassigned"
        : labelsById.get(id) || `Unregistered section (${id})`,
      itemCount: entries.length,
      classification: totals.classification,
      confirmedGrandTotal: totals.confirmedGrandTotal,
      provisionalSubtotal: totals.provisionalSubtotal,
      arithmeticValid: totals.arithmeticValid,
    };
  });
}

export function assessBoqReview({
  items = [],
  sections = [],
  unresolvedProjectConflicts = [],
} = {}) {
  const itemList = Array.isArray(items) ? items : [];
  const sectionList = Array.isArray(sections) ? sections : [];
  const validation = validateBoqItems(itemList);
  const blockingConflict = getBoqTaskConflict(
    unresolvedProjectConflicts,
    "BOQ approval"
  );
  const findings = validation.issues.map((issue) => ({
    type: "boq-validation",
    severity: "blocking",
    ...issue,
  }));

  if (itemList.length === 0) {
    findings.push({
      type: "boq-validation",
      severity: "blocking",
      field: "items",
      index: null,
      message: "Add at least one BOQ item before review.",
    });
  }

  (Array.isArray(unresolvedProjectConflicts)
    ? unresolvedProjectConflicts
    : []
  ).forEach((conflict) => {
    const isBlocking = ESSENTIAL_BOQ_CONFLICT_FIELDS.has(conflict.field);
    findings.push({
      type: "project-information-conflict",
      severity: isBlocking ? "blocking" : "notice",
      field: conflict.field,
      values: conflict.values || [],
      message: isBlocking
        ? "The project scope remains conflicting and requires clarification."
        : "This project fact remains conflicting; it has not been selected as established information.",
    });
  });

  return {
    classification: validation.classification,
    valid: validation.valid,
    validation,
    findings,
    blockingConflict,
    sectionTotals: sectionTotals(itemList, sectionList),
    canApprove:
      validation.valid &&
      itemList.length > 0 &&
      blockingConflict === null,
  };
}
