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
  const request = {
    description: normalizeText(input.description ?? ""),
  };

  if (input.quantity !== undefined && input.quantity !== "") {
    request.quantity = input.quantity;
  }

  if (input.unit !== undefined && input.unit !== "") {
    request.unit = normalizeText(input.unit);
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
    pricingRequest: { ...request },
  };

  if (request.quantity !== undefined && request.quantity !== "") {
    item.qty = request.quantity;
  }

  if (request.unit !== undefined && request.unit !== "") {
    item.unit = request.unit;
  }

  Object.assign(item, copyDefinedValues(request.pricingInputs));
  return item;
}

/**
 * Derive the request lifecycle from the canonical BOQ item state.
 *
 * @param {Object} item
 * @returns {"Requested"|"Pricing Required"|"Priced"|null}
 */
export function getPricingRequestStatus(item = {}) {
  if (!item.pricingRequest) {
    return null;
  }

  const costFields = ["materialRate", "labourRate", "otherCost"];
  const hasPricingInput = costFields.some(
    (field) => item[field] !== undefined && item[field] !== ""
  );

  if (!hasPricingInput) {
    return "Pricing Required";
  }

  const hasCompleteCostBreakdown = costFields.every(
    (field) => item[field] !== undefined && item[field] !== ""
  );

  return item.rate !== undefined && hasCompleteCostBreakdown
    ? "Priced"
    : "Pricing In Progress";
}

/**
 * Summarize request completion without creating redundant project state.
 *
 * @param {Array} items
 * @returns {{ requested: number, completed: number, inProgress: number, requiringPricing: number }}
 */
export function summarizePricingRequests(items = []) {
  const requests = Array.isArray(items)
    ? items.filter((item) => item && item.pricingRequest)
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