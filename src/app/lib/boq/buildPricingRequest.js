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