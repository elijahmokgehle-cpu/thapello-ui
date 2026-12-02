import { buildBoqExportData } from "../boq/buildBoqExportData.js";
import { reviewConstructionDocuments } from "./constructionDocumentReview.js";
import { getProjectFactConflictValues } from "./conversationContinuity.js";

const PROJECT_FIELDS = [
  ["projectName", "Project name"],
  ["projectType", "Project type"],
  ["buildingCategory", "Building category"],
  ["constructionMethod", "Construction method"],
  ["qualityLevel", "Quality level"],
  ["area", "Project area"],
  ["location", "Project location"],
  ["currency", "Currency"],
  ["scopeDescription", "Supplied scope description"],
];

const REPORT_TYPES = [
  {
    id: "project-brief",
    pattern: /\b(?:project brief|project summary|project overview|project information summary)\b/i,
    title: "Project brief",
    filenameBase: "Thapello_Project_Brief",
  },
  {
    id: "document-review",
    pattern: /\b(?:document review report|document review|drawing review report|specification review report)\b/i,
    title: "Document review summary",
    filenameBase: "Thapello_Document_Review",
  },
  {
    id: "information-gaps",
    pattern: /\b(?:missing[- ]information report|information gap report|information gaps?|outstanding information schedule)\b/i,
    title: "Information gaps and follow-ups",
    filenameBase: "Thapello_Information_Gaps",
  },
  {
    id: "scope-review",
    pattern: /\b(?:scope assessment|scope review|scope summary|scope report)\b/i,
    title: "Scope review summary",
    filenameBase: "Thapello_Scope_Review",
  },
  {
    id: "risk-summary",
    pattern: /\b(?:risk register|risk summary|risk report|risk assessment|commercial risk review)\b/i,
    title: "Risk review summary",
    filenameBase: "Thapello_Risk_Review",
  },
  {
    id: "rate-analysis-report",
    pattern: /\b(?:rate analysis|rate build[- ]?up) report\b/i,
    title: "Rate analysis report",
    filenameBase: "Thapello_Rate_Analysis",
  },
  {
    id: "boq-review-report",
    pattern: /\b(?:boq|bill of quantities) (?:quality )?review report\b/i,
    title: "BOQ quality review report",
    filenameBase: "Thapello_BOQ_Review",
  },
  {
    id: "boq-pricing-report",
    pattern: /\b(?:boq|bill of quantities) pricing report\b/i,
    title: "BOQ pricing report",
    filenameBase: "Thapello_BOQ_Pricing",
  },
  {
    id: "boq-summary",
    pattern: /\b(?:boq|bill of quantities|schedule of quantities)\b/i,
    title: "BOQ summary",
    filenameBase: "Thapello_BOQ_Summary",
  },
];

const QS_TASK_REPORT_TYPE = Object.freeze({
  id: "qs-task-report",
  title: "QS task report",
  filenameBase: "Thapello_QS_Task_Report",
});
const SPECIALIST_REPORT_TYPES = Object.freeze({
  "rate-analysis": REPORT_TYPES.find(({ id }) => id === "rate-analysis-report"),
  "boq-review": REPORT_TYPES.find(({ id }) => id === "boq-review-report"),
  "boq-pricing": REPORT_TYPES.find(({ id }) => id === "boq-pricing-report"),
});
const REPORT_TYPE_BY_ID = new Map(
  [...REPORT_TYPES, QS_TASK_REPORT_TYPE, ...Object.values(SPECIALIST_REPORT_TYPES)].map((reportType) => [
    reportType.id,
    reportType,
  ])
);
const exportableReports = new WeakSet();

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasValue(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function displayValue(value, seen = new WeakSet()) {
  if (value === null || value === undefined) return "Not available";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.map((entry) => displayValue(entry, seen)).join("; ");
  }
  if (isObject(value)) {
    if (seen.has(value)) return "Circular reference not expanded.";
    seen.add(value);
    const formatted = Object.entries(value)
      .filter(([, entry]) => entry !== undefined)
      .map(([key, entry]) =>
        `${key.replace(/([a-z])([A-Z])/g, "$1 $2")}: ${displayValue(entry, seen)}`
      )
      .join(" · ");
    seen.delete(value);
    return formatted || "No details recorded.";
  }
  return String(value);
}

function item(label, value, options = {}) {
  return {
    label,
    value: displayValue(value),
    evidenceClass: options.evidenceClass || null,
    userConfirmationStatus: options.userConfirmationStatus || null,
    userCorrectionStatus: options.userCorrectionStatus || null,
    verificationStatus: options.verificationStatus || null,
    sourceReference: options.sourceReference || null,
  };
}

function section(title, items = []) {
  return { title, items };
}

function uniqueEntries(entries) {
  const unique = new Map();
  for (const entry of entries) {
    const key = [
      entry.id || "",
      entry.field || entry.fieldId || "",
      entry.label || "",
      entry.question || "",
      entry.reason || "",
    ].join("|");
    if (!unique.has(key)) unique.set(key, entry);
  }
  return [...unique.values()];
}

function resolveTaskResult(result) {
  if (!isObject(result)) return null;
  if (isObject(result.taskResult)) return result.taskResult;
  return result.understood?.taskId ? result : null;
}

function resolveReportType(text, taskResult, existingItems, exportFormats) {
  const explicit = REPORT_TYPES.find(({ pattern }) => pattern.test(text));
  if (explicit) return explicit;
  if (taskResult && exportFormats.length > 0) {
    return SPECIALIST_REPORT_TYPES[taskResult.understood?.taskId] || QS_TASK_REPORT_TYPE;
  }
  if (existingItems.length > 0 && exportFormats.length > 0) {
    return REPORT_TYPES.find(({ id }) => id === "boq-summary");
  }
  return null;
}

function normalizedDocuments(documentContext) {
  return Array.isArray(documentContext?.documents)
    ? documentContext.documents
    : [];
}

function documentReviewFor(documents, taskResult) {
  if (isObject(taskResult?.documentReview)) return taskResult.documentReview;
  return reviewConstructionDocuments({
    documents,
    taskId: taskResult?.understood?.taskId || null,
    assessment: taskResult?.informationAssessment || null,
  });
}

function projectInformationItems(projectContext, conversationContext) {
  const supplied = {
    ...(isObject(projectContext) ? projectContext : {}),
    ...(isObject(conversationContext?.projectInformation)
      ? conversationContext.projectInformation
      : {}),
  };
  const ledger = isObject(conversationContext?.projectFactLedger)
    ? conversationContext.projectFactLedger
    : {};

  const items = [];
  for (const [field, label] of PROJECT_FIELDS) {
    const fact = ledger[field];
    if (fact?.status === "conflicting-user-statement") {
      const conflictingValues = getProjectFactConflictValues(fact);
      const valueSummary = conflictingValues
        .map(({ value }) => displayValue(value))
        .join(" / ");
      const sourceReferences = conflictingValues
        .map(({ sourceReference }) => sourceReference)
        .filter(Boolean);
      items.push(item(
        label,
        `Conflicting values: ${valueSummary || "details unavailable"}. Unresolved; neither value has been selected.`,
        {
          evidenceClass: "conflicting-user-provided-information",
          userConfirmationStatus: "unconfirmed",
          verificationStatus: "not-independently-verified",
          sourceReference: sourceReferences.join(" · ") || null,
        }
      ));
      continue;
    }
    const value = supplied[field];
    if (!hasValue(value)) continue;
    items.push(item(label, value, {
      evidenceClass: field === "currency" ? "project-context-input" : "user-supplied",
      userConfirmationStatus:
        fact?.userConfirmationStatus === "confirmed-by-user"
          ? "confirmed-by-user"
          : "unconfirmed",
      userCorrectionStatus:
        fact?.status === "user-corrected" ? "user-corrected" : "not-corrected",
      verificationStatus: "not-independently-verified",
    }));
  }
  return items;
}

function documentRegisterItems(documents) {
  return documents.map((document) =>
    item(
      document.originalFilename || "Unnamed document",
      [
        `Format: ${document.fileFormat || "unknown"}`,
        `Extraction: ${document.extractionStatus || "unknown"}`,
        `Uploaded: ${document.uploadedAt || "date not recorded"}`,
        "Review and verification: not established",
      ].join(" · "),
      {
        evidenceClass: "document-retrieved",
        verificationStatus: "not-verified",
      }
    )
  );
}

function documentStatementItems(documentReview, documents) {
  const confirmedReferences = new Set(
    documents.flatMap((document) =>
      (document.userConfirmedBlocks || []).map((block) =>
        `${document.documentId}:${block.sourceReference}`
      )
    )
  );
  return (documentReview?.categories || []).flatMap((category) =>
    (category.statements || []).map((statement) =>
      item(
        `${category.label} — ${statement.filename || "Unnamed document"}`,
        statement.text,
        {
          evidenceClass: "document-retrieved",
          userConfirmationStatus:
            confirmedReferences.has(
              `${statement.documentId}:${statement.sourceReference}`
            )
              ? "confirmed-by-user"
              : "unconfirmed",
          verificationStatus: "not-verified",
          sourceReference: statement.sourceReference,
        }
      )
    )
  );
}

function documentFindingItems(documentReview) {
  return (documentReview?.findings || []).map((finding) =>
    item(
      finding.title || finding.kind || "Document review cue",
      [
        finding.interpretation,
        finding.excerpt ? `Extracted wording: ${finding.excerpt}` : null,
        finding.values?.length ? `Different extracted values: ${finding.values.join(" / ")}` : null,
        finding.nextStep ? `Next step: ${finding.nextStep}` : null,
      ].filter(Boolean).join(" "),
      {
        evidenceClass: finding.evidenceStatus || "extracted-unverified",
        verificationStatus: "not-verified",
        sourceReference:
          finding.sourceReference ||
          finding.sourceReferences
            ?.map(({ filename, sourceReference }) =>
              `${filename || "Document"}: ${sourceReference || "location unavailable"}`
            )
            .join("; "),
      }
    )
  );
}

function taskReportSections(taskResult, conversationContext, documents) {
  if (!taskResult) return [];
  const sections = [];
  const workPerformed = (taskResult.workPerformed || []).map((work, index) =>
    item(
      work.capability || `Task step ${index + 1}`,
      `${work.description || "Assessment step"}${work.status ? ` · ${work.status}` : ""}`,
      { evidenceClass: "task-assessment" }
    )
  );
  const taskOutput = taskResult.results?.task;
  if (taskOutput !== null && taskOutput !== undefined) {
    workPerformed.push(item("Task output", taskOutput, {
      evidenceClass: "calculated-or-assessed",
    }));
  }
  if (workPerformed.length > 0) {
    sections.push(section("QS task assessment", workPerformed));
  }

  const evidenceGroups = [
    ["User-supplied information", taskResult.evidence?.userProvided, "user-supplied"],
    ["Extracted document evidence", taskResult.evidence?.extractedDocuments, "document-retrieved"],
    ["Task-relevant document evidence", taskResult.evidence?.taskRelevantDocuments, "document-retrieved"],
    ["Scope interpretation", taskResult.evidence?.scopeActivities, "task-assessment"],
    ["Derived calculations", taskResult.evidence?.calculations, "calculated"],
    ["Reference-rate candidates", taskResult.evidence?.referenceRates, "unverified-external"],
  ];
  for (const [title, records, evidenceClass] of evidenceGroups) {
    if (!Array.isArray(records) || records.length === 0) continue;
    sections.push(section(title, records.map((record, index) =>
      item(
        record.description ||
          record.label ||
          record.term ||
          record.kind ||
          record.id ||
          `${title} ${index + 1}`,
          evidenceClass === "calculated"
            ? record
            : record.value ?? record.explanation ?? record,
        {
          evidenceClass: record.evidenceClass || evidenceClass,
          userConfirmationStatus: record.userConfirmationStatus || null,
          verificationStatus: record.verificationStatus || "not-established",
          sourceReference: record.sourceReference,
        }
      )
    )));
  }

  const missing = uniqueEntries([
    ...(Array.isArray(taskResult.missingInformation)
      ? taskResult.missingInformation
      : []),
    ...(Array.isArray(conversationContext?.outstandingQuestions)
      ? conversationContext.outstandingQuestions
      : []),
  ]);
  if (missing.length > 0) {
    sections.push(section("Missing information and follow-ups", missing.map((entry, index) =>
      item(
        entry.label || entry.field || entry.fieldId || `Follow-up ${index + 1}`,
        entry.reason || entry.question || entry.why || entry,
        { evidenceClass: "missing-information" }
      )
    )));
  }

  const assumptions = taskResult.assumptions?.length
    ? taskResult.assumptions
    : conversationContext?.workingAssumptions || [];
  if (assumptions.length > 0) {
    sections.push(section("Assumptions and unresolved estimates", assumptions.map((assumption, index) =>
      item(
        assumption.description || assumption.label || `Assumption ${index + 1}`,
        assumption.description || assumption.reason || assumption,
        {
          evidenceClass: assumption.evidenceClass || "assumption",
          sourceReference: assumption.sourceReference,
        }
      )
    )));
  }

  const risks = (taskResult.risks || []).map((risk, index) =>
    item(
      risk.kind || risk.title || `Risk or review cue ${index + 1}`,
      risk.explanation || risk.description || risk,
      {
        evidenceClass: risk.evidenceClass || risk.status || "task-assessment",
        sourceReference: risk.sourceReferences
          ?.map(({ filename, sourceReference }) =>
            `${filename || "Source"}: ${sourceReference || "location unavailable"}`
          )
          .join("; "),
      }
    )
  );
  if (risks.length > 0) sections.push(section("Risks and review cues", risks));

  const limitations = [
    ...(taskResult.limitations || []),
    ...(taskResult.capability?.limitations || []),
    ...(taskResult.nextActions || []),
  ];
  if (limitations.length > 0) {
    sections.push(section("Limitations and next actions", limitations.map((entry, index) =>
      item(`Note ${index + 1}`, entry, { evidenceClass: "limitation" })
    )));
  }

  if (documents.length > 0) {
    const review = documentReviewFor(documents, taskResult);
    const findings = documentFindingItems(review);
    if (findings.length > 0) sections.push(section("Document review cues", findings));
  }
  return sections;
}

function boqSections(existingItems, currency) {
  if (existingItems.length === 0) return [];
  const data = buildBoqExportData(existingItems, currency);
  const rows = data.rows.map((row, index) =>
    item(
      `BOQ row ${index + 1} — ${row[0]}`,
      `Quantity: ${row[3]} ${row[4]} · Pricing status: ${row[6]} · Rate: ${row[7]} · Total: ${row[8]}`,
      {
        evidenceClass: row[6] === "complete" ? "calculated" : "estimate",
        verificationStatus: row[6] === "complete" ? "not-independently-verified" : "incomplete",
      }
    )
  );
  rows.unshift(item(data.summaryLabel, data.summaryValue, {
    evidenceClass:
      data.summaryLabel.toLowerCase().includes("provisional")
        ? "provisional"
        : "calculated",
  }));
  const sections = [section("Current BOQ and pricing status", rows)];
  if (data.outstandingItems.length > 0) {
    sections.push(section(
      "Outstanding BOQ rows",
      data.outstandingItems.map((entry) =>
        item(
          `BOQ row ${entry.index + 1} — ${entry.name}`,
          entry.classification,
          { evidenceClass: "incomplete" }
        )
      )
    ));
  }
  return sections;
}

function specialistReportSections(type, taskResult, existingItems, existingSections, currency, projectContext, workflowContextId) {
  const sections = [];
  if (Object.keys(projectContext || {}).some((key) => hasValue(projectContext[key]))) {
    sections.push(section("Selected project and BOQ context", [
      ...projectInformationItems(projectContext, {}).map((entry) => entry),
      ...(workflowContextId ? [item("Selected BOQ version", workflowContextId, { evidenceClass: "user-supplied" })] : []),
    ]));
  }
  if (type === "rate-analysis-report") {
    const rate = taskResult?.results?.rateAnalysis;
    const buildUp = rate?.rateBuildUp;
    if (buildUp) {
      const calculation = buildUp.calculation || {};
      sections.push(section("Supplied rate build-up and calculation", [
        item("Description", rate.context?.description || buildUp.context?.description || taskResult.requested?.text || "Not recorded", { evidenceClass: "user-supplied" }),
        item("Calculation status", buildUp.status || "not calculated", { evidenceClass: buildUp.evidenceClass || "unresolved", verificationStatus: buildUp.verificationStatus }),
        item("Output quantity and unit", `${displayValue(calculation.outputQuantity)} ${displayValue(calculation.outputUnit)}`, { evidenceClass: "calculated" }),
        ...((calculation.components || []).map((component, index) => item(
          component.description || component.category || `Component ${index + 1}`,
          { quantity: component.quantity, unit: component.unit, rate: component.rate, extendedAmount: component.extendedAmount, currency: component.currency },
          { evidenceClass: "user-supplied", sourceReference: component.sourceReference, verificationStatus: "not-independently-verified" }
        ))),
        item("Known cost subtotal", calculation.knownCostSubtotal, { evidenceClass: "calculated" }),
        item("Calculated rate", calculation.rate ?? calculation.provisionalRate ?? "No supported rate calculated", { evidenceClass: calculation.rate !== null ? "calculated" : "provisional" }),
        item("Currency and pricing context", { currency: calculation.currency, pricingDate: buildUp.context?.pricingDate, location: buildUp.context?.location, specification: buildUp.context?.specification }, { evidenceClass: "user-supplied" }),
      ]));
      const missing = buildUp.missingInformation || taskResult.missingInformation || [];
      if (missing.length) sections.push(section("Missing information and qualification", missing.map((entry, index) => item(entry.field || `Gap ${index + 1}`, entry.reason || entry, { evidenceClass: "missing-information" }))));
      sections.push(section("Evidence and limitations", [item("Input qualification", buildUp.verificationStatus || "User-supplied inputs have not been independently verified.", { evidenceClass: "qualification" }), ...(buildUp.limitations || []).map((entry, index) => item(`Limitation ${index + 1}`, entry, { evidenceClass: "limitation" }))]));
    }
  } else if (type === "boq-review-report") {
    const review = taskResult?.results?.boqReview;
    if (review) sections.push(...boqSections(existingItems, currency));
    if (review && existingSections.length) sections.push(section("Selected BOQ sections", existingSections.map((entry, index) => item(entry.label || entry.name || `Section ${index + 1}`, { id: entry.id, itemCount: review.sectionTotals?.find(({ id }) => id === entry.id)?.itemCount ?? 0 }, { evidenceClass: "user-supplied" }))));
    if (review?.findings?.length) sections.push(section("BOQ review findings", review.findings.map((finding, index) => item(`${finding.type || "Finding"} ${index + 1}`, finding.message || finding, { evidenceClass: finding.type === "possible-duplicate-item" ? "possible-duplicate" : "task-assessment", verificationStatus: "requires-QS-review" }))));
    sections.push(section("Review coverage and limitation", [item("Coverage", "Contract validation, exact description/unit/section possible-duplicate screening, and pricing status checks. This review does not determine scope omissions; that requires comparison with project scope documents.", { evidenceClass: "limitation" })]));
  } else if (type === "boq-pricing-report") {
    const pricing = taskResult?.results?.boqPricing;
    if (pricing) {
      sections.push(...boqSections(existingItems, currency));
      if (existingSections.length) sections.push(section("Selected BOQ sections", existingSections.map((entry, index) => {
        const totals = pricing.sectionTotals?.find(({ id }) => id === entry.id);
        return item(entry.label || entry.name || `Section ${index + 1}`, {
          itemCount: totals?.itemCount ?? 0,
          classification: totals?.classification || "not classified",
          confirmedGrandTotal: totals?.confirmedGrandTotal,
          provisionalSubtotal: totals?.provisionalSubtotal,
        }, { evidenceClass: "calculated" });
      })));
      sections.push(section("Authoritative pricing assessment", [
        item("Pricing classification", pricing.pricing?.classification || pricing.status || "not calculated", { evidenceClass: "calculated" }),
        item("Confirmed total", pricing.pricing?.confirmedGrandTotal, { evidenceClass: "calculated" }),
        item("Provisional subtotal", pricing.pricing?.provisionalSubtotal, { evidenceClass: "provisional" }),
        ...(pricing.findings || []).map((finding, index) => item(`Pricing finding ${index + 1}`, finding.message || finding, { evidenceClass: finding.type || "task-assessment" })),
      ]));
    }
  }
  return sections;
}

function reportReadiness(reportType, {
  projectItems,
  documents,
  existingItems,
  taskResult,
  documentReview,
  informationItems,
  riskItems,
  scopeItems,
  workflowContextId,
}) {
  if (reportType.id === "project-brief") {
    return projectItems.length > 0 ||
      documents.length > 0 ||
      existingItems.length > 0 ||
      Boolean(taskResult);
  }
  if (reportType.id === "document-review") {
    return documents.some((document) =>
      document?.extractionStatus?.startsWith("processed") &&
      Array.isArray(document.extractedContent) &&
      document.extractedContent.length > 0
    ) || Boolean(documentReview?.documents?.length && taskResult);
  }
  if (reportType.id === "information-gaps") {
    return informationItems.length > 0 || Boolean(taskResult?.informationAssessment);
  }
  if (reportType.id === "risk-summary") {
    return riskItems.length > 0 ||
      taskResult?.understood?.taskId === "commercial-cost-risk-review";
  }
  if (reportType.id === "scope-review") {
    return scopeItems.length > 0 ||
      taskResult?.understood?.taskId === "scope-assessment";
  }
  if (reportType.id === "boq-summary") return existingItems.length > 0;
  if (reportType.id === "rate-analysis-report") return taskResult?.understood?.taskId === "rate-analysis" && Boolean(taskResult.results?.rateAnalysis?.rateBuildUp);
  if (reportType.id === "boq-review-report") return taskResult?.understood?.taskId === "boq-review" && existingItems.length > 0 && Array.isArray(taskResult.results?.boqReview?.findings);
  if (reportType.id === "boq-pricing-report") return taskResult?.understood?.taskId === "boq-pricing" && existingItems.length > 0 && Array.isArray(taskResult.results?.boqPricing?.pricing?.items);
  return Boolean(taskResult);
}

function sectionHasItems(sections, title, predicate = () => true) {
  return sections.some((reportSection) =>
    reportSection.title === title &&
    reportSection.items.some(predicate)
  );
}

function hasRequiredReportContent(type, sections) {
  switch (type) {
    case "project-brief":
      return sections.some(({ items }) => items.length > 0);
    case "document-review":
      return sectionHasItems(sections, "Project document register") &&
        (
          sectionHasItems(sections, "Extracted statements (unverified)") ||
          sectionHasItems(sections, "Findings and possible conflicts")
        );
    case "information-gaps":
      return sectionHasItems(sections, "Missing information and follow-ups");
    case "scope-review":
      return sectionHasItems(sections, "Scope interpretation candidates") ||
        sectionHasItems(sections, "QS task assessment");
    case "risk-summary":
      return sectionHasItems(sections, "Risks and review cues") ||
        sectionHasItems(sections, "Risk review result") ||
        sectionHasItems(sections, "QS task assessment");
    case "boq-summary":
      return sectionHasItems(
        sections,
        "Current BOQ and pricing status",
        ({ label }) => /^BOQ row \d+/i.test(label)
      );
    case "qs-task-report":
      return sections.some(({ items }) => items.length > 0);
    case "rate-analysis-report":
      return sectionHasItems(sections, "Supplied rate build-up and calculation") && sectionHasItems(sections, "Evidence and limitations");
    case "boq-review-report":
      return sectionHasItems(sections, "BOQ review findings") || sectionHasItems(sections, "Current BOQ and pricing status");
    case "boq-pricing-report":
      return sectionHasItems(sections, "Authoritative pricing assessment") && sectionHasItems(sections, "Current BOQ and pricing status");
    default:
      return false;
  }
}

function hasValidReportShape(report) {
  const reportType = REPORT_TYPE_BY_ID.get(report?.type);
  return Boolean(
    reportType &&
    report.available === true &&
    report.title === reportType.title &&
    report.filenameBase === reportType.filenameBase &&
    typeof report.summary === "string" &&
    report.summary.trim() &&
    Array.isArray(report.sections) &&
    report.sections.length > 0 &&
    report.sections.every((reportSection) =>
      isObject(reportSection) &&
      typeof reportSection.title === "string" &&
      reportSection.title.trim() &&
      Array.isArray(reportSection.items) &&
      reportSection.items.every((entry) =>
        isObject(entry) &&
        typeof entry.label === "string" &&
        entry.label.trim() &&
        typeof entry.value === "string" &&
        entry.value.trim()
      )
    ) &&
    Array.isArray(report.limitations) &&
    report.limitations.length > 0 &&
    report.limitations.every((limitation) =>
      typeof limitation === "string" && limitation.trim()
    ) &&
    hasRequiredReportContent(report.type, report.sections)
  );
}

function freezeReport(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) return value;
  Object.values(value).forEach(freezeReport);
  return Object.freeze(value);
}

export function isExportableConversationReport(report) {
  return Boolean(
    isObject(report) &&
    exportableReports.has(report) &&
    hasValidReportShape(report)
  );
}

export function buildConversationReport({
  text,
  projectContext = {},
  existingItems = [],
  existingSections = [],
  documentContext = {},
  conversationContext = {},
  result = null,
  exportFormats = [],
  workflowContextId = null,
} = {}) {
  if (typeof text !== "string") {
    throw new TypeError("text must be a string.");
  }
  if (!isObject(projectContext)) {
    throw new TypeError("projectContext must be an object.");
  }
  if (!Array.isArray(existingItems)) {
    throw new TypeError("existingItems must be an array.");
  }
  if (!Array.isArray(existingSections)) {
    throw new TypeError("existingSections must be an array.");
  }
  if (!Array.isArray(exportFormats)) {
    throw new TypeError("exportFormats must be an array.");
  }

  const taskResult = resolveTaskResult(result);
  const reportType = resolveReportType(
    text,
    taskResult,
    existingItems,
    exportFormats
  );
  if (!reportType && exportFormats.length === 0) return null;
  if (
    exportFormats.length === 0 &&
    !/\b(?:report|summary|brief|register|schedule|missing information|information gaps?)\b/i.test(text)
  ) {
    return null;
  }

  const selectedType = reportType || {
    id: "unavailable",
    title: "Document report",
    filenameBase: "Thapello_Report",
  };
  const documents = normalizedDocuments(documentContext);
  const projectItems = projectInformationItems(projectContext, conversationContext);
  const documentReview = documentReviewFor(documents, taskResult);
  const documentRegister = documentRegisterItems(documents);
  const documentStatements = documentStatementItems(documentReview, documents);
  const documentFindings = documentFindingItems(documentReview);
  const informationItems = uniqueEntries([
    ...(taskResult?.missingInformation || []),
    ...(conversationContext?.outstandingQuestions || []),
  ]);
  const riskItems = taskResult?.risks || [];
  const scopeItems = taskResult?.evidence?.scopeActivities || [];
  const sections = [];

  if (selectedType.id === "project-brief") {
    if (projectItems.length > 0) sections.push(section("Project information supplied", projectItems));
    if (conversationContext?.answerHistory?.length > 0) {
      sections.push(section(
        "User corrections and prior values",
        conversationContext.answerHistory.map((entry, index) =>
          item(
            entry.field || `Correction ${index + 1}`,
            `Prior value: ${displayValue(entry.previousValue)} · Current correction: ${displayValue(entry.value)} · Source: ${entry.source || "user correction"}`,
            { evidenceClass: "user-corrected" }
          )
        )
      ));
    }
    if (documentRegister.length > 0) sections.push(section("Project document register", documentRegister));
    if (documentStatements.length > 0) {
      sections.push(section("Extracted document statements (unverified)", documentStatements));
    }
    if (documentFindings.length > 0) {
      sections.push(section("Document review cues (not verified)", documentFindings));
    }
    sections.push(...boqSections(existingItems, projectContext.currency || ""));
    sections.push(...taskReportSections(taskResult, conversationContext, documents));
  } else if (selectedType.id === "document-review") {
    if (documentRegister.length > 0) sections.push(section("Project document register", documentRegister));
    if (documentStatements.length > 0) {
      sections.push(section("Extracted statements (unverified)", documentStatements));
    }
    if (documentFindings.length > 0) {
      sections.push(section("Findings and possible conflicts", documentFindings));
    }
    if (documentReview?.taskInformationGaps?.length > 0) {
      sections.push(section(
        "Task-specific information gaps",
        documentReview.taskInformationGaps.map((gap, index) =>
          item(
            gap.requirementId || `Information gap ${index + 1}`,
            gap.question || gap.consequence || gap,
            { evidenceClass: "missing-information" }
          )
        )
      ));
    }
  } else if (selectedType.id === "information-gaps") {
    if (informationItems.length > 0) {
      sections.push(section("Missing information and follow-ups", informationItems.map((entry, index) =>
        item(
          entry.label || entry.field || entry.fieldId || `Follow-up ${index + 1}`,
          entry.reason || entry.question || entry.why || entry,
          { evidenceClass: "missing-information" }
        )
      )));
    } else if (taskResult?.informationAssessment) {
      sections.push(section("Missing information and follow-ups", [
        item(
          "Assessment result",
          "No information gaps were returned by this task assessment. This does not certify that the project information is complete.",
          { evidenceClass: "task-assessment" }
        ),
      ]));
    }
  } else if (selectedType.id === "scope-review") {
    sections.push(...taskReportSections(taskResult, conversationContext, documents));
    if (scopeItems.length > 0) {
      sections.push(section("Scope interpretation candidates", scopeItems.map((scope, index) =>
        item(
          scope.term || scope.activityId || `Scope candidate ${index + 1}`,
          `${scope.scopeStatus || "status not recorded"}${scope.evidence ? ` · Evidence: ${displayValue(scope.evidence)}` : ""}`,
          { evidenceClass: "candidate-not-confirmed" }
        )
      )));
    } else if (taskResult?.understood?.taskId === "scope-assessment") {
      sections.push(section("Scope interpretation candidates", [
        item(
          "Assessment result",
          "No scope candidates were returned. This does not establish that the project scope is complete.",
          { evidenceClass: "task-assessment" }
        ),
      ]));
    }
  } else if (selectedType.id === "risk-summary") {
    sections.push(...taskReportSections(taskResult, conversationContext, documents));
    if (
      riskItems.length === 0 &&
      taskResult?.understood?.taskId === "commercial-cost-risk-review"
    ) {
      sections.push(section("Risk review result", [
        item(
          "Assessment result",
          "No risk records were returned by this supported review. This does not establish that the project has no risks.",
          { evidenceClass: "task-assessment" }
        ),
      ]));
    }
  } else if (selectedType.id === "boq-summary") {
    sections.push(...boqSections(existingItems, projectContext.currency || ""));
  } else if (["rate-analysis-report", "boq-review-report", "boq-pricing-report"].includes(selectedType.id)) {
    sections.push(...specialistReportSections(selectedType.id, taskResult, existingItems, existingSections, projectContext.currency || "", projectContext, workflowContextId));
  } else if (taskResult) {
    sections.push(...taskReportSections(taskResult, conversationContext, documents));
  }

  const hasProjectContext = projectItems.length > 0 ||
    documentRegister.length > 0 ||
    existingItems.length > 0 ||
    Boolean(taskResult);
  const readinessMet = reportType
    ? reportReadiness(selectedType, {
        projectItems,
        documents,
        existingItems,
        taskResult,
        documentReview,
        informationItems,
        riskItems,
        scopeItems,
        workflowContextId,
      })
    : false;
  const available = readinessMet &&
    hasRequiredReportContent(selectedType.id, sections);
  const followUp = available
    ? null
    : selectedType.id === "document-review"
      ? "Upload and extract a PDF or DOCX before requesting a document review report."
      : selectedType.id === "information-gaps"
        ? "Run or identify a QS task first so the report can list task-specific information gaps."
        : selectedType.id === "scope-review"
          ? "Run a scope assessment with the available project information before exporting this report."
          : selectedType.id === "risk-summary"
            ? "Run a risk review first so the report is based on an actual assessment."
            : selectedType.id === "boq-summary"
              ? "Add or generate BOQ items before requesting a BOQ summary."
              : selectedType.id === "rate-analysis-report"
                ? "Complete a supported rate build-up with supplied components before requesting this report."
                : ["boq-review-report", "boq-pricing-report"].includes(selectedType.id)
                  ? "Run the requested review or pricing assessment against the selected BOQ, which must contain at least one row."
              : hasProjectContext
                ? "Provide a supported report type and the task or project information it should cover."
                : "Provide project details, extracted documents, a QS assessment, or BOQ items before requesting an export.";

  const limitations = [
    "This draft is assembled from the project and QS information currently available in this browser session; it is not saved as project history.",
    "Project inputs are user-supplied and are not independently verified.",
    ...(documents.length > 0
      ? [
          "Extracted document statements and rule-based review cues are unverified. This report does not reproduce the complete source documents or determine which conflicting source is authoritative.",
        ]
      : []),
    ...(taskResult
      ? [
          "QS task outputs are deterministic decision support, not an approved, certified, or independently reviewed professional conclusion.",
        ]
      : []),
    ...(hasValue(projectContext.currency)
      ? [
          "The currency value reflects the current project form; the application does not record whether its default value was explicitly confirmed.",
        ]
      : []),
    ...(selectedType.id === "boq-summary"
      ? [
          "BOQ totals and row classifications use the existing BOQ export calculation; provisional, incomplete, invalid, and outstanding rows remain identified.",
        ]
      : []),
    ...(documentReview?.limitations || []),
  ];

  if (!available) {
    sections.push(section("Information needed before export", [
      item("Next step", followUp, { evidenceClass: "missing-information" }),
    ]));
  }

  const report = {
    type: selectedType.id,
    title: selectedType.title,
    filenameBase: selectedType.filenameBase,
    projectName: hasValue(projectContext.projectName)
      ? String(projectContext.projectName)
      : "",
    summary: available
      ? `${selectedType.title} preview assembled from the information currently available. Review its evidence labels, unresolved items, and limitations before generating a file.`
      : followUp,
    available,
    followUp,
    sections,
    limitations: [...new Set(limitations.filter(Boolean))],
    documentReviewStatus: documentReview?.summary?.assessmentStatus || "not-assessed",
  };
  freezeReport(report);
  if (hasValidReportShape(report)) exportableReports.add(report);
  return report;
}
