export const PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE = 50;

export function sortPaymentCertificateHistory(records = []) {
  return [...records].sort((a, b) =>
    (b.sequence || 0) - (a.sequence || 0) ||
    Number(a.status === "cancelled") - Number(b.status === "cancelled") ||
    (b.replacementVersion || 0) - (a.replacementVersion || 0) ||
    (b.updatedAt?.seconds || 0) - (a.updatedAt?.seconds || 0)
  );
}

function ambiguousCertificateHistory() {
  const error = new Error("The certified replacement history cannot be reconciled safely.");
  error.code = "certificate-history-ambiguous";
  return error;
}

export function activeCertifiedCertificates(records = []) {
  if (!Array.isArray(records)) throw ambiguousCertificateHistory();
  const byId = new Map();
  for (const record of records) {
    const id = typeof record?.id === "string" ? record.id : record?.certificateId;
    if (typeof id !== "string" || !id || byId.has(id)) throw ambiguousCertificateHistory();
    byId.set(id, { ...record, id });
  }

  const certified = [...byId.values()].filter((record) => record.status === "certified");
  const superseded = new Set();
  const childrenByParent = new Map();
  for (const replacement of certified) {
    if (typeof replacement.ownerId !== "string" || !replacement.ownerId ||
        typeof replacement.projectId !== "string" || !replacement.projectId ||
        !Number.isSafeInteger(replacement.sequence) || replacement.sequence < 1) {
      throw ambiguousCertificateHistory();
    }
    if (!replacement.replacesCertificateId) continue;
    const parentId = replacement.replacesCertificateId;
    const parent = byId.get(parentId);
    if (!parent || parent.status !== "certified" || parent.ownerId !== replacement.ownerId ||
        parent.projectId !== replacement.projectId || parent.sequence !== replacement.sequence ||
        parent.id === replacement.id) {
      throw ambiguousCertificateHistory();
    }
    const children = childrenByParent.get(parentId) || [];
    children.push(replacement.id);
    childrenByParent.set(parentId, children);
    superseded.add(parentId);

    const ancestors = new Set([replacement.id]);
    let current = parent;
    while (current?.replacesCertificateId) {
      if (ancestors.has(current.id)) throw ambiguousCertificateHistory();
      ancestors.add(current.id);
      current = byId.get(current.replacesCertificateId);
    }
  }
  if ([...childrenByParent.values()].some((children) => children.length > 1)) {
    throw ambiguousCertificateHistory();
  }
  const active = certified.filter((record) => !superseded.has(record.id));
  const sequences = active.map((record) => record.sequence).sort((a, b) => a - b);
  if (sequences.some((sequence, index) => sequence !== index + 1)) {
    throw ambiguousCertificateHistory();
  }
  return active;
}

export function mergePaymentCertificateHistory(current = [], page = [], { append = false } = {}) {
  const merged = append
    ? [...current.filter((entry) => !page.some((next) => next.id === entry.id)), ...page]
    : page;
  return sortPaymentCertificateHistory(merged);
}

export function paymentCertificateHistoryHasMore(page = []) {
  return page.length === PAYMENT_CERTIFICATE_HISTORY_PAGE_SIZE;
}
