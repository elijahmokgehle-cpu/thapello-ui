import { listSouthAfricanBuildingItems } from "./southAfricanBuildingCatalogue.js";

const ACTION_PATTERNS = [
  { field: "qty", regex: /\b(?:set|change|update)\s+(?:the\s+)?quantity\s+(?:of\s+)?item\s+(\d+)\s+to\s+([\d,.]+)(?:\s+(m\s*(?:\^?2|²)|sqm|square\s+met(?:re|er)s?|m\s*(?:\^?3|³)|cum|cubic\s+met(?:re|er)s?|met(?:re|er)s?|kg|tonnes?|each|nr|no))?/i },
  { field: "unit", regex: /\b(?:set|change|update)\s+(?:the\s+)?unit\s+(?:of\s+)?item\s+(\d+)\s+to\s+(m\s*(?:\^?2|²)|sqm|square\s+met(?:re|er)s?|m\s*(?:\^?3|³)|cum|cubic\s+met(?:re|er)s?|met(?:re|er)s?|kg|tonnes?|each|nr|no)\b/i },
  { field: "name", regex: /\b(?:set|change|update)\s+(?:the\s+)?description\s+(?:of\s+)?item\s+(\d+)\s+to\s+(.+?)(?:[.!?]|$)/i },
  { field: "delete", regex: /\b(?:remove|delete)\s+item\s+(\d+)\b/i },
];

export function createConversationalBoqAction(text, items = [], context = {}) {
  const addMatch = String(text || "").trim().match(/^add\s+(?:this item to the boq:\s*)?(.+?)\s+to\s+(?:the\s+)?boq[.!]?$/i);
  if (addMatch) {
    const description = addMatch[1].replace(/^this item to the boq:\s*/i, "").trim();
    const normalized = (value) => String(value || "").replace(/\[[^\]]+\]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
    const exact = listSouthAfricanBuildingItems().filter((item) => normalized(item.description) === normalized(description));
    if (exact.length === 1) {
      return {
        kind: "add-catalogue-item", catalogueItemId: exact[0].id,
        description: exact[0].description, unit: exact[0].unit,
        projectSessionId: context.projectSessionId, projectId: context.projectId || null,
        workflowContextId: context.workflowContextId,
      };
    }
    return null;
  }
  for (const { field, regex } of ACTION_PATTERNS) {
    const match = String(text || "").trim().match(regex);
    if (!match) continue;
    const position = Number(match[1]);
    if (!Number.isSafeInteger(position) || position < 1) return null;
    const item = items[position - 1];
    if (!item || typeof item.id !== "string" || !item.id) return null;
    let value;
    if (field === "qty") {
      value = Number(match[2].replace(/,/g, ""));
      if (!Number.isFinite(value) || value < 0) return null;
    } else if (field === "unit" || field === "name") {
      value = match[2].trim();
      if (!value || value.length > 240) return null;
      if (field === "unit" && !/^(?:m\s*(?:\^?2|²)|sqm|square\s+met(?:re|er)s?|m\s*(?:\^?3|³)|cum|cubic\s+met(?:re|er)s?|met(?:re|er)s?|kg|tonnes?|each|nr|no)$/i.test(value)) return null;
    }
    return {
      kind: field === "delete" ? "delete" : "update",
      field: field === "delete" ? null : field,
      value: field === "delete" ? null : value,
      changes: field === "qty" && match[3]
        ? { qty: value, unit: match[3] }
        : field === "delete" ? null : { [field]: value },
      itemId: item.id,
      position,
      snapshot: { id: item.id, name: item.name, qty: item.qty, unit: item.unit, manualRate: item.manualRate, pricingBasis: item.pricingBasis },
      projectSessionId: context.projectSessionId,
      projectId: context.projectId || null,
      workflowContextId: context.workflowContextId,
    };
  }
  return null;
}

export function createAnalysedRateProposal(result, context = {}) {
  const target = result?.rateAnalysisTarget;
  const calculation = result?.results?.rateAnalysis?.rateBuildUp?.calculation;
  if (!target?.itemId || !calculation || result.results.rateAnalysis.rateBuildUp.status !== "calculated") return null;
  if (!Number.isFinite(calculation.rate) || calculation.rate < 0 || !calculation.outputUnit || !calculation.currency) return null;
  return {
    kind: "analysed-rate",
    itemId: target.itemId,
    position: target.position,
    snapshot: target.snapshot,
    rate: calculation.rate,
    unit: calculation.outputUnit,
    currency: calculation.currency,
    projectSessionId: context.projectSessionId,
    projectId: context.projectId || null,
    workflowContextId: context.workflowContextId,
    rateAnalysisStatus: "calculated",
  };
}
