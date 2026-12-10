import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { calculateBoqTotals } from "./calculateBoqTotals.js";
import { buildBoqExportData } from "./buildBoqExportData.js";
import { projectClassificationLabel } from "./projectPersistence.js";

function assertIssuedProjectSnapshot(snapshot) {
  if (
    !snapshot ||
    snapshot.type !== "project-brief-snapshot" ||
    typeof snapshot.projectId !== "string" ||
    !snapshot.projectId ||
    snapshot.version?.status !== "issued" ||
    typeof snapshot.version.id !== "string" ||
    snapshot.version.projectId !== snapshot.projectId ||
    !Array.isArray(snapshot.items) ||
    !Array.isArray(snapshot.sections)
  ) {
    throw new Error("A Project Brief is available only from the saved issued BOQ version for this project.");
  }
}

export function buildProjectBriefModel(snapshot = {}) {
  assertIssuedProjectSnapshot(snapshot);
  const project = snapshot.projectSnapshot || {};
  const totals = calculateBoqTotals(snapshot.items);
  const exportData = buildBoqExportData(snapshot.items, project.currency || "R", snapshot.sections);
  const sectionLabels = new Map(snapshot.sections.map(({ id, label }) => [id, label]));
  const includedSections = [];
  const seen = new Set();
  for (const item of snapshot.items) {
    const sectionId = item.sectionId || "unassigned";
    if (seen.has(sectionId)) continue;
    seen.add(sectionId);
    includedSections.push({
      id: sectionId,
      label: sectionId === "unassigned"
        ? "Unassigned"
        : sectionLabels.get(sectionId) || `Unregistered section (${sectionId})`,
      items: snapshot.items
        .filter((row) => (row.sectionId || "unassigned") === sectionId)
        .map((row) => ({
          description: row.name || "Unnamed item",
          quantity: row.qty ?? null,
          unit: row.unit || null,
          pricingStatus: row.pricingStatus || null,
          catalogueStatus: row.catalogueStatus || row.catalogueDefinitionSnapshot?.status || null,
        })),
    });
  }
  const qualifications = [];
  if (Array.isArray(snapshot.projectInformationConflicts) && snapshot.projectInformationConflicts.length > 0) {
    qualifications.push(`${snapshot.projectInformationConflicts.length} project information conflict(s) remain recorded with this issued version.`);
  }
  const provisionalCount = snapshot.items.filter((item) =>
    item.catalogueStatus === "provisional" || item.catalogueDefinitionSnapshot?.status === "provisional"
  ).length;
  if (provisionalCount) qualifications.push(`${provisionalCount} BOQ line item(s) use provisional catalogue definitions and require appropriate review.`);
  if (totals.outstandingItems.length) qualifications.push(`${totals.outstandingItems.length} line item(s) have unresolved or incomplete pricing information.`);
  const missingQuantities = snapshot.items.filter((item) => item.qty === "" || item.qty === null || item.qty === undefined).length;
  if (missingQuantities) qualifications.push(`${missingQuantities} line item(s) have no quantity recorded; no quantity has been inferred for this brief.`);
  if (project.scopeDescription) qualifications.push("The narrative scope is the project scope recorded at issue; it is not a certification that every work item or omission has been identified.");

  let costSummary;
  if (!totals.arithmeticValid || totals.classification === "invalid") {
    costSummary = {
      status: "not-established",
      label: "Project cost not established",
      amount: null,
      currency: project.currency || null,
      detail: "The issued BOQ does not provide a reliable total. Resolve invalid or incomplete calculation information before relying on a cost figure.",
    };
  } else if (totals.classification === "complete" && Number.isFinite(totals.confirmedGrandTotal)) {
    costSummary = {
      status: "complete-boq-total",
      label: "Issued BOQ total",
      amount: totals.confirmedGrandTotal,
      currency: project.currency || "R",
      detail: "Calculated from the issued BOQ items using the application's authoritative BOQ totals. It is not an independently verified market estimate.",
    };
  } else if (
    exportData.summaryLabel === "Provisional subtotal" &&
    Number.isFinite(exportData.summaryAmount)
  ) {
    costSummary = {
      status: "provisional-subtotal",
      label: "Provisional known subtotal",
      amount: totals.provisionalSubtotal,
      currency: project.currency || "R",
      detail: "This is an incomplete subtotal of known priced amounts. Unpriced or unresolved items remain excluded; it is not the final project cost.",
    };
  } else {
    costSummary = {
      status: "not-established",
      label: "Project cost not established",
      amount: null,
      currency: project.currency || null,
      detail: "No reliable priced amount is available in the issued BOQ.",
    };
  }

  return {
    title: "Project Brief",
    projectId: snapshot.projectId,
    version: {
      id: snapshot.version.id,
      number: snapshot.version.number,
      issuedAt: snapshot.version.issuedAt || null,
    },
    project: {
      name: project.projectName || "Unnamed project",
      location: project.location || "Not supplied",
      area: project.area || null,
      currency: project.currency || "R",
      projectType: projectClassificationLabel(project.projectType, project.projectTypeOtherDescription) || null,
      buildingCategory: project.buildingCategory || null,
      constructionMethod: projectClassificationLabel(project.constructionMethod, project.constructionMethodOtherDescription) || null,
      qualityLevel: project.qualityLevel || null,
    },
    overview: `${project.projectName || "The project"} is recorded as an issued construction BOQ for ${project.location || "a location not supplied"}. This brief summarises the project information and work items in issued BOQ version ${snapshot.version.number}.`,
    proposedWorks: project.scopeDescription || "No separate narrative scope description was recorded. The proposed works below are described only by the items present in the issued BOQ.",
    sections: includedSections,
    qualifications,
    costSummary,
    lineItemCount: snapshot.items.length,
    pricingSummary: exportData.summaryLabel,
  };
}

function addParagraph(document, text, x, y, maxWidth, lineHeight = 5) {
  const lines = document.splitTextToSize(String(text || ""), maxWidth);
  if (y + lines.length * lineHeight > 275) {
    document.addPage();
    y = 20;
  }
  document.text(lines, x, y);
  return y + lines.length * lineHeight + 3;
}

export function generateProjectBriefPdf(snapshot) {
  const model = buildProjectBriefModel(snapshot);
  const document = new jsPDF();
  const left = 16;
  const width = document.internal.pageSize.getWidth() - left * 2;
  let y = 22;
  document.setFont("helvetica", "bold");
  document.setFontSize(20);
  document.text(model.title, left, y);
  document.setFont("helvetica", "normal");
  document.setFontSize(10);
  y = addParagraph(document, `Project: ${model.project.name} · Issued BOQ version ${model.version.number} · Project ID ${model.projectId}`, left, y + 8, width);

  const information = [
    ["Location", model.project.location],
    ["Building area", model.project.area ? `${model.project.area} m²` : "Not supplied"],
    ["Project type", model.project.projectType || "Not supplied"],
    ["Building category", model.project.buildingCategory || "Not supplied"],
    ["Construction method", model.project.constructionMethod || "Not confirmed"],
    ["Quality level", model.project.qualityLevel || "Not confirmed"],
    ["Issued on", model.version.issuedAt || "Issue date not recorded"],
  ];
  autoTable(document, {
    startY: y,
    margin: { left, right: left },
    head: [["Project information", "Recorded value"]],
    body: information,
    styles: { fontSize: 9, cellPadding: 2.5, overflow: "linebreak" },
    headStyles: { fillColor: [24, 50, 79] },
    columnStyles: { 0: { cellWidth: 45, fontStyle: "bold" }, 1: { cellWidth: width - 45 } },
  });
  y = document.lastAutoTable.finalY + 8;

  const sectionTitle = (title) => {
    if (y > 270) { document.addPage(); y = 20; }
    document.setFont("helvetica", "bold");
    document.setFontSize(12);
    document.text(title, left, y);
    document.setFont("helvetica", "normal");
    document.setFontSize(10);
    y += 7;
  };
  sectionTitle("Project overview");
  y = addParagraph(document, model.overview, left, y, width);
  sectionTitle("Description of proposed works");
  y = addParagraph(document, model.proposedWorks, left, y, width);
  sectionTitle("Main components in the issued BOQ");
  const componentRows = model.sections.flatMap((section) => section.items.map((item) => [
    section.label,
    item.description,
    item.quantity === null || item.quantity === "" ? "Not supplied" : `${item.quantity} ${item.unit || ""}`.trim(),
    item.pricingStatus || "Unresolved",
  ]));
  autoTable(document, {
    startY: y,
    margin: { left, right: left },
    head: [["BOQ section", "Included work item", "Recorded quantity", "Pricing status"]],
    body: componentRows,
    styles: { fontSize: 8, cellPadding: 2.2, overflow: "linebreak" },
    headStyles: { fillColor: [24, 50, 79] },
    columnStyles: { 0: { cellWidth: 32 }, 1: { cellWidth: 78 }, 2: { cellWidth: 32 }, 3: { cellWidth: 25 } },
  });
  y = document.lastAutoTable.finalY + 8;
  if (model.qualifications.length) {
    sectionTitle("Scope and qualifications");
    y = addParagraph(document, model.qualifications.map((item) => `• ${item}`).join("\n"), left, y, width);
  }
  sectionTitle("Cost summary");
  const costText = model.costSummary.amount === null
    ? model.costSummary.detail
    : `${model.costSummary.label}: ${model.costSummary.currency} ${model.costSummary.amount.toFixed(2)}. ${model.costSummary.detail}`;
  addParagraph(document, costText, left, y, width);

  const safeProject = model.project.name.replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "") || "Project";
  return {
    filename: `Thapello_Project_Brief_${safeProject}_v${model.version.number}.pdf`,
    contentType: "application/pdf",
    blob: document.output("blob"),
    projectName: model.project.name,
    versionId: model.version.id,
  };
}
