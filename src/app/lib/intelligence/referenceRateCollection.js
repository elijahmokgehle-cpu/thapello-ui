import {
  normalizeReferenceRate,
  validateReferenceRate,
} from "./referenceRateContract.js";

function sortReferences(references) {
  return [...references].sort((left, right) => String(left.id).localeCompare(String(right.id)));
}

/**
 * Build an immutable collection, retaining valid unique references only.
 * Duplicate IDs and validation failures are reported rather than overwritten.
 *
 * @param {Array} records
 * @returns {{ references: Array, invalid: Array, duplicates: Array }}
 */
export function buildReferenceRateCollection(records = []) {
  const references = [];
  const invalid = [];
  const duplicates = [];
  const seenIds = new Set();

  (Array.isArray(records) ? records : []).forEach((record) => {
    const reference = normalizeReferenceRate(record);
    const validation = validateReferenceRate(reference);
    if (!validation.valid) {
      invalid.push({ reference, errors: validation.errors });
      return;
    }
    if (seenIds.has(reference.id)) {
      duplicates.push(reference.id);
      return;
    }
    seenIds.add(reference.id);
    references.push(reference);
  });

  return {
    references: sortReferences(references),
    invalid,
    duplicates: [...new Set(duplicates)].sort((left, right) => left.localeCompare(right)),
  };
}

/**
 * Add one reference without replacing an existing ID.
 *
 * @param {{ references: Array, invalid: Array, duplicates: Array }} collection
 * @param {Object} record
 * @returns {{ collection: Object, accepted: boolean, duplicate: boolean, errors: string[] }}
 */
export function addReferenceToCollection(collection, record) {
  const current = buildReferenceRateCollection(collection?.references || []);
  const reference = normalizeReferenceRate(record);
  const validation = validateReferenceRate(reference);
  if (!validation.valid) {
    return {
      collection: { ...current, invalid: [...current.invalid, { reference, errors: validation.errors }] },
      accepted: false,
      duplicate: false,
      errors: validation.errors,
    };
  }
  if (current.references.some((entry) => entry.id === reference.id)) {
    return {
      collection: { ...current, duplicates: [...new Set([...current.duplicates, reference.id])].sort() },
      accepted: false,
      duplicate: true,
      errors: [],
    };
  }
  return {
    collection: { ...current, references: sortReferences([...current.references, reference]) },
    accepted: true,
    duplicate: false,
    errors: [],
  };
}

export function findReferenceById(collection, id) {
  return (collection?.references || []).find((reference) => reference.id === id) || null;
}

export function findReferencesByUnit(collection, unit) {
  return (collection?.references || []).filter((reference) => reference.unit === unit);
}

export function findReferencesBySourceType(collection, sourceType) {
  return (collection?.references || []).filter((reference) => reference.sourceType === sourceType);
}

export function findReferencesByLocation(collection, location = {}) {
  const fields = ["country", "region", "province", "city"];
  return (collection?.references || []).filter((reference) =>
    fields.some((field) => location[field] && reference[field] === location[field])
  );
}