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

  const seenItems = new Map();
  itemList.forEach((item, index) => {
    const description = typeof item?.name === "string" ? item.name.trim() : "";
    const unit = typeof item?.unit === "string" ? item.unit.trim() : "";
    const sectionId = typeof item?.sectionId === "string" ? item.sectionId : "";
    const normalizedDescription = description.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
    const key = `${sectionId}\u0000${normalizedDescription}\u0000${unit.normalize("NFKC").toLowerCase()}`;
    if (description && unit && seenItems.has(key)) {
      findings.push({
        type: "possible-duplicate-item",
        severity: "notice",
        field: "name",
        index,
        relatedIndex: seenItems.get(key),
        message: `This item has the same description, unit, and section as item ${seenItems.get(key) + 1}; check whether it is a duplicate or a valid separate quantity.`,
      });
    } else if (description && unit) {
      seenItems.set(key, index);
    }

    const pricing = calculateBoqTotals([item]).items?.[0];
    if (
      ["incomplete", "provisional"].includes(pricing?.pricingStatus) &&
      pricing.baseRate === undefined &&
      pricing.provisionalRate === undefined &&
      pricing.rate === undefined
    ) {
      findings.push({
        type: "unpriced-item",
        severity: "notice",
        field: "pricing",
        index,
        message: `Item ${index + 1} has no confirmed rate.`,
      });
    } else if (pricing?.pricingStatus === "incomplete" || pricing?.pricingStatus === "provisional") {
      findings.push({
        type: "provisional-pricing",
        severity: "notice",
        field: "pricing",
        index,
        message: `Item ${index + 1} has incomplete or provisional pricing; review its inputs before relying on the total.`,
      });
    }
  });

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
