import { classifyBoqItem } from "./calculateBoqTotals.js";
import { createBoqItem, normalizeBoqItem } from "./boqItemContract.js";

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : value;
}

function copyDefinedValues(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  );
}

/**
 * Build a deterministic, serializable pricing request without inferring data.
 *
 * @param {Object} input
 * @returns {Object}
 */
export function buildPricingRequest(input = {}) {
  const item = input.item ? normalizeBoqItem(input.item) : null;
  const request = {
    description: normalizeText(item?.name ?? input.description ?? ""),
  };

  const quantity = item?.qty ?? input.quantity;
  if (quantity !== undefined && quantity !== "") {
    request.quantity = quantity;
  }

  const unit = item?.unit ?? input.unit;
  if (unit !== undefined && unit !== "") {
    request.unit = normalizeText(unit);
  }

  const projectContext = copyDefinedValues(input.projectContext);
  const pricingInputs = copyDefinedValues(input.pricingInputs);

  if (Object.keys(projectContext).length > 0) {
    request.projectContext = projectContext;
  }

  if (Object.keys(pricingInputs).length > 0) {
    request.pricingInputs = pricingInputs;
  }

  return request;
}

/**
 * Convert a structured pricing request into an unpriced BOQ item.
 * Explicit pricing inputs are preserved; no rate is invented.
 *
 * @param {Object} request
 * @returns {Object}
 */
export function pricingRequestToBoqItem(request = {}) {
  const item = {
    name: request.description ?? "",
    pricingRequest: true,
    pricingBasis: "unresolved",
  };
  if (request.quantity !== undefined && request.quantity !== "") {
    item.qty = request.quantity;
  }
  if (request.unit !== undefined && request.unit !== "") {
    item.unit = request.unit;
  }
  Object.assign(item, copyDefinedValues(request.pricingInputs));
  return createBoqItem(item);
}

export function isPricingRequest(item) {
  return Boolean(item?.pricingRequest);
}

export function getPricingRequest(item, projectContext = {}) {
  if (!isPricingRequest(item)) return null;
  return buildPricingRequest({ item, projectContext });
}

/**
 * Derive the request lifecycle from the canonical BOQ item state.
 *
 * @param {Object} item
 * @returns {"Pricing Required"|"Pricing In Progress"|"Priced"|"Clarification Required"|"Invalid Pricing"|null}
 */
export function getPricingRequestStatus(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return "Invalid Pricing";
  }

  if (!isPricingRequest(item)) {
    return null;
  }

  const classification = classifyBoqItem(item);
  if (classification === "complete") return "Priced";
  if (classification === "provisional") return "Clarification Required";
  if (classification === "invalid") return "Invalid Pricing";

  const hasPricingInput = [
    "manualRate",
    "materialRate",
    "labourRate",
    "otherCost",
  ].some((field) => item[field] !== undefined && item[field] !== "");
  return hasPricingInput ? "Pricing In Progress" : "Pricing Required";
}

/**
 * Summarize request completion without creating redundant project state.
 *
 * @param {Array} items
 * @returns {{ requested: number, completed: number, inProgress: number, requiringPricing: number }}
 */
export function summarizePricingRequests(items = []) {
  const requests = Array.isArray(items)
    ? items.filter(isPricingRequest)
    : [];
  const completed = requests.filter(
    (item) => getPricingRequestStatus(item) === "Priced"
  ).length;
  const inProgress = requests.filter(
    (item) => getPricingRequestStatus(item) === "Pricing In Progress"
  ).length;

  return {
    requested: requests.length,
    completed,
    inProgress,
    requiringPricing: requests.length - completed - inProgress,
  };
}