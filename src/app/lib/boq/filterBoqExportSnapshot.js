const SCOPE_LABELS = {
  visible: "All visible / active items",
  selected: "Selected line items",
  hidden: "Hidden items only",
  all: "All items, including hidden items",
};

export function filterBoqExportSnapshot(snapshot, scope = "visible", selectedIds = []) {
  if (!snapshot || !Array.isArray(snapshot.items)) throw new TypeError("A BOQ export snapshot is required.");
  if (!Object.hasOwn(SCOPE_LABELS, scope)) throw new TypeError("Choose a valid BOQ export scope.");
  const selected = new Set(selectedIds);
  const original = snapshot.items.map((item) => ({ ...item }));
  const items = original.filter((item, index) => {
    if (scope === "visible") return !item.hidden;
    if (scope === "hidden") return Boolean(item.hidden);
    if (scope === "selected") return selected.has(`index:${index}`);
    return true;
  });
  if (scope === "selected" && items.length === 0) throw new Error("Select at least one BOQ item for this export.");
  if (items.length === 0) throw new Error("No BOQ items are available in this export scope.");
  const isExtract = items.length !== original.length || scope === "selected";
  return {
    ...snapshot,
    items,
    exportScope: scope,
    exportScopeLabel: SCOPE_LABELS[scope],
    isExtract,
    sourceItemCount: original.length,
    itemCount: items.length,
    version: snapshot.version?.status === "issued" && isExtract
      ? { ...snapshot.version, exportLabel: `Selected extract from issued version ${snapshot.version.number}` }
      : { ...snapshot.version },
  };
}
