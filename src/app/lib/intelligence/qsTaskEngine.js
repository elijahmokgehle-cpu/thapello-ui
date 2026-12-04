import { assessConstructionIntelligence } from "./constructionIntelligence.js";
import { calculateBoqTotals } from "../boq/calculateBoqTotals.js";
import { validateBoqItems } from "../boq/boqItemContract.js";
import {
  calculateMeasuredQuantity,
  getMeasurementRule,
} from "../boq/measureBoqQuantity.js";
import { calculateRateBuildUp } from "./calculateRateBuildUp.js";
import { buildGenerationContext } from "../boq/buildGenerationContext.js";
import { buildBoqDocument } from "../boq/buildBoqDocument.js";
import { generateBoqItems } from "../boq/generateBoqItems.js";
import { selectBoqStructure } from "../boq/selectBoqStructure.js";
import { assessBoqReview } from "../boq/boqReview.js";

export const QS_TASK_ENGINE_VERSION = "1.0.0";

const TASKS = [
  {
    id: "scope-assessment",
    label: "Construction scope assessment",
    informationTaskId: "scope-assessment",
    aliases: ["construction-scope-assessment"],
    intent: /\b(scope assessment|assess(?:ing)? (?:the )?scope|scope review)\b/i,
    coverage: "partial",
    operations: ["Rule-based activity candidates", "Conditional scope-gap review"],
    limitations: [
      "Catalogue matches are candidates and do not establish complete or contractually included scope.",
      "Trade-specific measurement and professional scope conclusions are not performed.",
    ],
  },
  {
    id: "boq-preparation",
    label: "BOQ preparation and generation",
    informationTaskId: "boq-preparation",
    aliases: ["boq-preparation-and-generation", "bill-of-quantities"],
    intent: /\b(?:prepare|create|generate|build|draft)\b.{0,60}\b(?:boq|bill of quantities|schedule of quantities)\b/i,
    coverage: "partial",
    operations: [
      "Scope-based catalogue suggestions",
      "Generation from explicitly approved definitions when a structure is selected",
      "BOQ item and arithmetic validation",
    ],
    limitations: [
      "Drawings are not measured automatically.",
      "The current starter catalogue is provisional, so it cannot produce automatic preset items.",
    ],
  },
  {
    id: "boq-review",
    label: "BOQ quality and pricing review",
    informationTaskId: "boq-preparation",
    aliases: [],
    intent: /\b(review|check|inspect|audit)\b.{0,50}\b(?:the )?(?:boq|bill of quantities)\b|\b(?:boq|bill of quantities)\b.{0,40}\b(?:review|quality check|completeness)\b/i,
    coverage: "partial",
    operations: ["BOQ contract validation", "Possible duplicate and pricing-status checks"],
    limitations: ["Automated findings are prompts for QS review, not certification or proof of omitted scope."],
  },
  {
    id: "boq-pricing",
    label: "BOQ pricing status and totals",
    informationTaskId: "boq-preparation",
    aliases: [],
    intent: /\b(?:price|pricing|rates?|unpriced)\b.{0,60}\b(?:the )?(?:boq|bill of quantities|items?)\b|\b(?:boq|bill of quantities)\b.{0,60}\b(?:price|pricing|unpriced|rates?)\b/i,
    coverage: "partial",
    operations: ["Existing BOQ pricing classification", "Existing BOQ total calculation"],
    limitations: ["No missing rate is inferred or written to the BOQ."],
  },
  {
    id: "quantity-measurement",
    label: "Quantity measurement and assessment",
    informationTaskId: "quantity-measurement",
    aliases: [],
    intent: /\b(quantity measurement|quantity take[- ]?off|measure quantities)\b/i,
    coverage: "partial",
    operations: [
      "Explicit manual quantity validation",
      "Length, area, and volume calculations from supplied metre dimensions",
    ],
    limitations: [
      "No trade-specific measurement rules, drawing take-off, unit conversion, or schedule-derived mass calculation is implemented.",
    ],
  },
  {
    id: "cost-estimating",
    label: "Construction cost estimating",
    informationTaskId: "cost-estimating",
    aliases: ["construction-cost-estimating"],
    intent: /\b(cost estimate|cost estimating|estimate (?:the )?cost|prepare an estimate)\b/i,
    coverage: "partial",
    operations: ["Calculation of supplied BOQ quantities and rates"],
    limitations: [
      "No market rates, allowances, escalation, risk contingency, or estimate adjustments are invented.",
      "A calculated BOQ subtotal is not a complete project estimate.",
    ],
  },
  {
    id: "rate-analysis",
    label: "Rate analysis and benchmarking",
    informationTaskId: "rate-analysis",
    aliases: ["rate-analysis-and-benchmarking", "rate-analysis-benchmarking"],
    intent: /\b(rate analysis|benchmark(?:ing)?|compare (?:rates|pricing)|market rate)\b/i,
    coverage: "partial",
    operations: [
      "Assessment of supplied, unit-compatible reference evidence",
      "Calculation of explicitly supplied component rates with context validation",
    ],
    limitations: [
      "No live market feed, supplier query, or automatic pricing inputs are connected; build-up components must be supplied.",
      "Reference rates remain evidence only and never populate BOQ pricing.",
      "Supplied build-up inputs and references are not independently verified market benchmarks.",
    ],
  },
  {
    id: "tender-analysis",
    label: "Tender analysis",
    informationTaskId: "tender-analysis",
    aliases: [],
    intent: /\b(tender analysis|analyse (?:the )?tender|analyze (?:the )?tender|bid comparison|compare tenders)\b/i,
    coverage: "unsupported",
    operations: [],
    limitations: [
      "Tender normalization, qualifications analysis, arithmetic reconciliation, and recommendation are not implemented.",
    ],
  },
  {
    id: "cost-planning-control",
    label: "Cost planning and cost control",
    informationTaskId: "cost-planning-control",
    aliases: ["cost-planning-and-cost-control"],
    intent: /\b(cost planning|cost plan|cost control|cost report|budget (?:monitoring|control)|forecast project cost)\b/i,
    coverage: "partial",
    operations: ["Validation and arithmetic total of explicitly supplied BOQ items"],
    limitations: [
      "Approved baseline comparison, commitments, variations, cash flow, and forecast-at-completion analysis are not implemented.",
    ],
  },
  {
    id: "commercial-cost-risk-review",
    label: "Commercial risk and scope-gap assessment",
    informationTaskId: "commercial-cost-risk-review",
    aliases: ["commercial-risk-and-scope-gap-assessment"],
    intent: /\b(commercial risk|scope gaps?|risk assessment|risk review)\b/i,
    coverage: "partial",
    operations: [
      "Conditional construction-scope candidates",
      "Rule-based document ambiguity and conflict flags",
      "Task information-gap assessment",
    ],
    limitations: [
      "No contract interpretation, probability/impact scoring, liability allocation, or professional risk conclusion is performed.",
    ],
  },
  {
    id: "construction-document-review",
    label: "Construction document review",
    informationTaskId: "construction-document-review",
    aliases: ["document-review"],
    intent: /\b(document review|review (?:the )?(?:(?:project|tender|contract|construction) )?documents?|drawing review|specification review)\b/i,
    coverage: "partial",
    operations: [
      "Review of supported extracted text cues",
      "Possible conflict and ambiguity flags with source references",
    ],
    limitations: [
      "No OCR, visual drawing interpretation, document-authority decision, or verification against the original is performed.",
    ],
  },
];

const TASK_BY_ID = new Map(
  TASKS.flatMap((task) =>
    [task.id, ...task.aliases].map((id) => [id, task])
  )
);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requestText(request, userRequest) {
  if (typeof request === "string") return request.trim();
  if (isObject(request)) {
    const text = request.text ?? request.description ?? userRequest;
    return typeof text === "string" ? text.trim() : "";
  }
  return typeof userRequest === "string" ? userRequest.trim() : "";
}

function availableTasks() {
  return TASKS.map(({ id, label }) => ({ id, label }));
}

function taskSelectionResult({ status, text, taskId = null, candidates = [] }) {
  const isAmbiguous = status === "clarification-required";
  return {
    schemaVersion: QS_TASK_ENGINE_VERSION,
    status,
    requested: { text, taskId },
    understood: {
      taskId: null,
      label: null,
      resolution: "unresolved",
      candidateTasks: candidates,
    },
    capability: {
      coverage: "unavailable",
      operations: [],
      limitations: [
        isAmbiguous
          ? "More than one task interpretation matched the request."
          : "No supported task was selected or confidently identified.",
      ],
    },
    workPerformed: [],
    results: {},
    informationAssessment: null,
    evidence: {
      userProvided: [],
      extractedDocuments: [],
      scopeActivities: [],
      calculations: [],
      referenceRates: [],
    },
    assumptions: [],
    limitations: [
      isAmbiguous
        ? "The request was not processed because its intended QS task is ambiguous."
        : "The request was not processed because its intended QS task is unknown.",
    ],
    missingInformation: [],
    risks: [],
    nextActions: [
      isAmbiguous
        ? "Select one of the candidate QS tasks and clarify the requested output."
        : "Select a supported QS task or describe one clearly.",
    ],
    availableTasks: availableTasks(),
  };
}

function resolveTask(input, text) {
  const explicitTaskId =
    input.taskId ??
    (isObject(input.request) ? input.request.taskId : undefined);

  if (explicitTaskId !== undefined && explicitTaskId !== null) {
    const task = typeof explicitTaskId === "string"
      ? TASK_BY_ID.get(explicitTaskId.trim())
      : null;
    return task
      ? { task, resolution: "explicit-task-selection" }
      : { unknownTaskId: explicitTaskId };
  }

  const matches = TASKS.filter(({ intent }) => intent.test(text));
  if (matches.length === 1) {
    return { task: matches[0], resolution: "deterministic-request-match" };
  }
  return {
    matches,
    needsClarification: true,
  };
}

export function deriveConstructionRelevanceSignals({
  taskId,
  projectInformation = {},
  informationRecords = [],
  documents = [],
  providedSignals = [],
  requestText = "",
} = {}) {
  const projectData = isObject(projectInformation) ? projectInformation : {};
  const documentList = Array.isArray(documents) ? documents : [];
  const documentText = documentList
    .flatMap((document) =>
      Array.isArray(document?.extractedContent)
        ? document.extractedContent.map((block) => block?.text || "")
        : []
    )
    .join(" ");
  const projectText = [
    projectData.scopeDescription,
    projectData.projectType,
    projectData.buildingCategory,
    projectData.constructionMethod,
    requestText,
  ]
    .filter((value) => typeof value === "string")
    .join(" ");
  const combinedText = `${projectText} ${documentText}`;
  const signals = new Set(
    Array.isArray(providedSignals) ? providedSignals : []
  );

  if (/\b(residential|commercial|house|home|building|garage)\b/i.test(projectText)) {
    signals.add("building-project");
  }
  if (/\b(?:from|using|based on|measure(?:ment)? from)\b.{0,40}\b(?:architectural )?(?:drawings?|plans?)\b/i.test(requestText)) {
    signals.add("drawing-based-preparation-requested");
  }
  if (
    /\b(structural|concrete|foundation|frame|load[- ]bearing)\b/i.test(combinedText) ||
    (Array.isArray(informationRecords) ? informationRecords : []).some(
      (record) => isObject(record) && record.fieldId === "structuralDrawings"
    )
  ) {
    signals.add("structural-scope");
  }
  if (/\b(specification|specified|system|finish)\b/i.test(combinedText)) {
    signals.add("specified-systems");
  }
  if (
    documentList.length > 0 &&
    ["boq-preparation", "scope-assessment", "construction-document-review"]
      .includes(taskId)
  ) {
    signals.add("document-review-requested");
  }
  if (/\b(boundary|external works|by others|scope gap)\b/i.test(combinedText)) {
    signals.add("scope-boundary-review");
  }
  if (taskId === "construction-document-review") {
    signals.add("document-revision-check");
  }
  if (
    taskId === "rate-analysis" &&
    /\b(benchmark|external reference)\b/i.test(requestText)
  ) {
    signals.add("external-benchmarking-requested");
  }
  return [...signals];
}

function sourceItems(input) {
  return Array.isArray(input.items) ? input.items : [];
}

function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function validIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}

function buildTaskInformationRecords({ input, task, text }) {
  const records = Array.isArray(input.informationRecords)
    ? [...input.informationRecords]
    : [];
  const addRecord = (record) => records.push(record);
  const items = sourceItems(input);
  if (task.id === "rate-analysis") {
    const request = input.rateRequest ||
      (isObject(input.request) ? input.request : {});
    const projectContext = isObject(request.projectContext)
      ? request.projectContext
      : {};
    const buildUp = isObject(input.rateBuildUp) ? input.rateBuildUp : {};
    const currency =
      request.currency ?? projectContext.currency ?? buildUp.currency;
    const pricingDate =
      request.pricingDate ??
      projectContext.pricingDate ??
      buildUp.pricingDate;
    const location =
      projectContext.location ?? request.location ?? buildUp.location;
    const hasStructuredLocation =
      isObject(location) &&
      ["country", "region", "province", "city"].some((field) =>
        typeof location[field] === "string" && location[field].trim()
      );
    if (
      typeof currency === "string" &&
      currency.trim() &&
      validIsoDate(pricingDate) &&
      hasStructuredLocation
    ) {
      addRecord({
        id: `qs-task:${task.id}:pricing-context`,
        fieldId: "pricingDateLocation",
        description: "Pricing context supplied for rate assessment",
        value: { currency, pricingDate, location: { ...location } },
        sourceCategory: "user-provided",
        sourceReference: input.rateRequest
          ? "request.rateRequest"
          : "request.rateBuildUp",
        verificationStatus: "not-verified",
        evidenceClass: "user-supplied",
      });
    }
  }

  if (
    items.some(
      (item) =>
        isObject(item) &&
        (hasValue(item.qty) || item.quantitySource === "dimensions")
    )
  ) {
    addRecord({
      id: `qs-task:${task.id}:quantities`,
      fieldId: task.id === "quantity-measurement" ? "measurementItem" : "quantities",
      description: "Quantities supplied with this QS request",
      value: items
        .filter(
          (item) =>
            isObject(item) &&
            (hasValue(item.qty) || item.quantitySource === "dimensions")
        )
        .map(({ name, qty, unit, quantitySource, measurement }) => ({
          name,
          quantity: qty ?? null,
          unit,
          quantitySource: quantitySource || "manual",
          dimensions: measurement?.dimensions || null,
        })),
      sourceCategory: "user-provided",
      sourceReference: "request.items",
      verificationStatus: "not-verified",
      evidenceClass: "user-supplied",
    });
  }

  if (
    items.some((item) =>
      isObject(item) &&
      ["manualRate", "materialRate", "labourRate", "otherCost"].some(
        (field) => hasValue(item[field])
      )
    )
  ) {
    addRecord({
      id: `qs-task:${task.id}:supplied-rates`,
      fieldId: task.id === "rate-analysis" ? "rateEvidence" : "rateEvidence",
      description: "Pricing inputs supplied with BOQ items",
      value: items
        .filter((item) => isObject(item))
        .map((item) => ({
          name: item.name || "",
          unit: item.unit || "",
          manualRate: item.manualRate,
          materialRate: item.materialRate,
          labourRate: item.labourRate,
          otherCost: item.otherCost,
          currency: item.currency,
          pricingDate: item.pricingDate,
          sourceReference: item.sourceReference,
        }))
        .filter((item) =>
          ["manualRate", "materialRate", "labourRate", "otherCost"].some(
            (field) => hasValue(item[field])
          )
        ),
      sourceCategory: "commercial-information",
      sourceReference: "request.items",
      verificationStatus: "not-verified",
      evidenceClass: "user-supplied",
      limitations: [
        "Supplied pricing inputs have not been independently checked against their original commercial source.",
      ],
    });
  }

  if (
    task.id === "rate-analysis" &&
    Array.isArray(input.benchmarks) &&
    input.benchmarks.length > 0
  ) {
    input.benchmarks.forEach((benchmark, index) => {
      if (!isObject(benchmark)) return;
      addRecord({
        id: `qs-task:${task.id}:reference:${benchmark.id || index}`,
        fieldId: "rateEvidence",
        description: benchmark.description || "Supplied reference-rate record",
        value: {
          id: benchmark.id || null,
          description: benchmark.description || "",
          unit: benchmark.unit || "",
          rate: benchmark.rate,
          rateRange: benchmark.rateRange || null,
          currency: benchmark.currency || null,
          effectiveDate: benchmark.effectiveDate || null,
          sourceName: benchmark.sourceName || null,
          sourceReference: benchmark.sourceReference || null,
          country: benchmark.country || null,
          region: benchmark.region || null,
          province: benchmark.province || null,
          city: benchmark.city || null,
        },
        sourceCategory: "commercial-information",
        sourceReference: benchmark.sourceReference,
        verificationStatus: "not-verified",
        evidenceClass: "user-supplied",
        limitations: [
          "The supplied record is not represented as a verified market source; reference validation and applicability checks remain separate.",
        ],
      });
    });
  }

  if (task.id === "rate-analysis" && isObject(input.rateBuildUp)) {
    addRecord({
      id: `qs-task:${task.id}:rate-build-up`,
      fieldId: "rateEvidence",
      description: "Detailed rate build-up supplied with this QS request",
      value: input.rateBuildUp,
      sourceCategory: "commercial-information",
      sourceReference: "request.rateBuildUp",
      verificationStatus: "not-verified",
      evidenceClass: "user-supplied",
      limitations: [
        "Component inputs and source references are supplied data and have not been independently verified.",
      ],
    });
  }

  const rateRequest =
    input.rateRequest ||
    (task.id === "rate-analysis" && isObject(input.request)
      ? input.request
      : null);
  if (task.id === "rate-analysis" && rateRequest?.description) {
    addRecord({
      id: `qs-task:${task.id}:rate-item`,
      fieldId: "rateItem",
      description: "Item requested for rate assessment",
      value: {
        description: rateRequest.description,
        unit: rateRequest.unit || null,
        specification: rateRequest.specification || null,
        currency: rateRequest.currency || rateRequest.projectContext?.currency || null,
        pricingDate:
          rateRequest.pricingDate ||
          rateRequest.projectContext?.pricingDate ||
          null,
        location:
          rateRequest.projectContext?.location ||
          rateRequest.location ||
          null,
      },
      sourceCategory: "user-provided",
      sourceReference: "request.rateRequest",
      verificationStatus: "not-verified",
      evidenceClass: "user-supplied",
    });
  }

  if (task.id === "construction-document-review") {
    (Array.isArray(input.documents) ? input.documents : []).forEach(
      (document, index) => {
        if (!isObject(document)) return;
        addRecord({
          id: `qs-task:${task.id}:document:${document.documentId || index}`,
          fieldId: "reviewDocuments",
          description: document.originalFilename || "Selected project document",
          value: {
            documentId: document.documentId || null,
            filename: document.originalFilename || "",
            format: document.fileFormat || null,
            revision:
              document.metadata?.revision ||
              document.metadata?.modified ||
              null,
          },
          sourceCategory: "project-document",
          documentId: document.documentId || null,
          verificationStatus: "not-verified",
          evidenceClass: "document-retrieved",
          limitations: [
            "The file was selected for review; its completeness, current revision, and authority are not established.",
          ],
        });
      }
    );
    if (text) {
      addRecord({
        id: `qs-task:${task.id}:review-instructions`,
        fieldId: "documentReviewInstructions",
        description: "User's document review request",
        value: text,
        sourceCategory: "user-provided",
        sourceReference: "request.text",
        verificationStatus: "not-verified",
        evidenceClass: "user-supplied",
      });
    }
  }

  return records;
}

function calculateMeasurements(items) {
  if (items.length === 0) {
    return {
      status: "request-information",
      items: [],
      missingInformation: [{
        id: "measurement-items",
        field: "items",
        status: "missing",
        reason: "Provide identified items, units, and measured quantities or supported dimensions.",
      }],
      validation: { valid: false, errors: ["No measurement items were supplied."] },
    };
  }

  const results = items.map((item, index) => {
    if (!isObject(item)) {
      return {
        index,
        status: "invalid",
        errors: ["Measurement item must be an object."],
        evidenceClass: "unresolved",
      };
    }

    if (item.quantitySource === "dimensions") {
      const measurement = calculateMeasuredQuantity({
        unit: item.unit,
        dimensions: item.measurement?.dimensions,
      });
      return {
        index,
        id: item.id ?? null,
        description: item.name || "",
        unit: item.unit || null,
        status: measurement.status,
        quantity: measurement.status === "complete" ? measurement.quantity : null,
        evidenceClass:
          measurement.status === "complete" ? "calculated" : "unresolved",
        quantityBasis:
          measurement.status === "complete"
            ? "calculated-from-supplied-dimensions"
            : "unresolved-dimensions",
        inputEvidenceClass: "user-supplied",
        dimensions: { ...(item.measurement?.dimensions || {}) },
        calculation: measurement.status === "complete"
          ? {
              methodId: getMeasurementRule(item.unit)?.id || null,
              expression:
                getMeasurementRule(item.unit)?.dimensions.join(" × ") || null,
              inputUnit: "m",
              outputUnit: item.unit,
            }
          : null,
        errors: measurement.errors,
        missingDimensions: measurement.missingFields,
        sourceReference: item.sourceReference || null,
      };
    }

    const quantity =
      typeof item.qty === "number"
        ? item.qty
        : typeof item.qty === "string" && item.qty.trim() !== ""
          ? Number(item.qty)
          : NaN;
    const validQuantity = Number.isFinite(quantity) && quantity >= 0;
    const validUnit = typeof item.unit === "string" && item.unit.trim() !== "";
    return {
      index,
      id: item.id ?? null,
      description: item.name || "",
      unit: validUnit ? item.unit : null,
      status: validQuantity && validUnit ? "provided-unverified" : "incomplete",
      quantity: validQuantity ? quantity : null,
      evidenceClass: validQuantity && validUnit ? "user-supplied" : "unresolved",
      quantityBasis: validQuantity && validUnit ? "user-entered" : "missing-or-invalid",
      inputEvidenceClass: "user-supplied",
      errors: validQuantity
        ? validUnit ? [] : ["A measurement unit is required."]
        : ["A finite, non-negative quantity is required."],
      missingDimensions: [],
      sourceReference: item.sourceReference || null,
    };
  });
  const invalid = results.some(({ status }) => status === "invalid");
  const valid = results.every(({ status }) =>
    ["complete", "provided-unverified"].includes(status)
  );
  const missingInformation = results
    .filter(({ status }) => ["incomplete", "invalid"].includes(status))
    .map(({ index, errors, missingDimensions }) => ({
      id: `measurement-item-${index + 1}`,
      field: `items[${index}]`,
      status: "incomplete",
      reason: [...errors, ...missingDimensions.map((field) => `${field} dimension is required.`)].join(" "),
    }));

  return {
    status: invalid ? "invalid" : valid ? "assessed" : "request-information",
    items: results,
    missingInformation,
    validation: {
      valid,
      errors: results.flatMap(({ index, errors }) =>
        errors.map((error) => `items[${index}]: ${error}`)
      ),
    },
  };
}

function calculateBoq(items) {
  if (items.length === 0) {
    return {
      status: "request-information",
      calculation: null,
      validation: validateBoqItems(items),
      missingInformation: [{
        id: "boq-items",
        field: "items",
        status: "missing",
        reason: "Provide the BOQ items and their supported quantity and pricing inputs.",
      }],
    };
  }

  const calculation = calculateBoqTotals(items);
  const validation = validateBoqItems(items);
  const hasKnownAmounts = calculation.items.some(
    ({ total, provisionalTotal }) =>
      hasValue(total) || hasValue(provisionalTotal)
  );
  return {
    status:
      !calculation.arithmeticValid || validation.classification === "invalid"
        ? "invalid"
        : validation.classification === "complete"
          ? "calculated"
          : "qualified",
    calculation: {
      items: calculation.items,
      confirmedGrandTotal: calculation.confirmedGrandTotal,
      provisionalSubtotal: hasKnownAmounts
        ? calculation.provisionalSubtotal
        : null,
      classification: calculation.classification,
      arithmeticValid: calculation.arithmeticValid,
      arithmeticError: calculation.arithmeticError,
      outstandingItems: calculation.outstandingItems,
    },
    validation,
    missingInformation: validation.issues
      .filter(({ index }) => Number.isInteger(index))
      .map((issue) => ({
        id: `estimate-item-${issue.index + 1}-${issue.field}`,
        field: `items[${issue.index}].${issue.field}`,
        status:
          calculation.items[issue.index]?.pricingStatus === "invalid"
            ? "invalid"
            : "missing",
        reason: issue.message,
      })),
  };
}

function suppliedRateInputs(items) {
  const calculatedItems = calculateBoqTotals(items).items;
  return calculatedItems.flatMap((calculated, index) => {
    const source = items[index];
    if (!isObject(source)) return [];
    const hasPricingInput =
      ["manualRate", "materialRate", "labourRate", "otherCost", "rate"]
        .some((field) => hasValue(source[field])) ||
      ["manual", "components"].includes(source.pricingBasis);
    if (!hasPricingInput) return [];

    return [{
      id: source.id ?? null,
      description: source.name || "",
      specification: source.specification || null,
      unit: source.unit || null,
      pricingBasis: source.pricingBasis || "unresolved",
      pricingStatus: calculated.pricingStatus,
      baseRate: calculated.baseRate ?? null,
      userSuppliedManualRate: source.manualRate ?? source.rate ?? null,
      calculatedRate: calculated.rate ?? null,
      provisionalRate: calculated.provisionalRate ?? null,
      marginPercent: source.marginPercent ?? null,
      marginAmount: calculated.marginAmount ?? null,
      componentInputs: {
        materialRate: source.materialRate ?? null,
        labourRate: source.labourRate ?? null,
        otherCost: source.otherCost ?? null,
        componentApplicability: source.componentApplicability
          ? { ...source.componentApplicability }
          : null,
      },
      currency: source.currency || null,
      pricingDate: source.pricingDate || null,
      sourceName: source.sourceName || null,
      sourceReference: source.sourceReference || null,
      evidenceClass:
        source.pricingBasis === "components" ? "calculated" : "user-supplied",
      inputEvidenceClass: "user-supplied",
      verificationStatus: "not independently verified",
    }];
  });
}

function generateBoq(input, projectInformation) {
  if (!input.structureId) {
    return {
      status: "structure-selection-required",
      items: [],
      message: "Select a registered BOQ structure before generating items.",
      missingInformation: [{
        id: "boq-structure-selection",
        field: "structureId",
        status: "missing",
        reason: "A BOQ structure must be selected explicitly; it is not inferred from project type.",
      }],
    };
  }

  const context = buildGenerationContext(projectInformation);
  const selection = selectBoqStructure(context, input.structureId);
  if (!selection.valid) {
    return {
      status: "invalid-structure",
      items: [],
      message: selection.error,
      missingInformation: [],
    };
  }

  context.selectedStructure = selection.structure;
  const generation = generateBoqItems(context);
  const totals = calculateBoqTotals(generation.items);
  const document = buildBoqDocument({
    sections: selection.structure.sections,
    items: totals.items,
    structure: selection.structure,
  });
  if (generation.status !== "generated") {
    return {
      status: generation.status,
      items: [],
      message: generation.message,
      missingInformation: [],
      generationContext: context,
      document,
      confirmedGrandTotal: null,
    };
  }

  const validation = validateBoqItems(totals.items);
  if (
    !validation.valid ||
    !totals.arithmeticValid ||
    totals.items.some(({ pricingStatus }) => pricingStatus === "invalid")
  ) {
    return {
      status: "invalid-generated-items",
      items: [],
      message: "Generated BOQ items failed existing contract validation.",
      validation,
      missingInformation: [],
      generationContext: context,
      document,
      confirmedGrandTotal: null,
    };
  }

  return {
    status: "generated",
    items: totals.items,
    validation,
    document,
    generationContext: context,
    confirmedGrandTotal:
      totals.items.length > 0 ? totals.confirmedGrandTotal : null,
    message: generation.message,
    missingInformation: [],
  };
}

function operationFor(task, input, foundation, projectInformation) {
  const items = sourceItems(input);
  const rateRequest =
    input.rateRequest ||
    (task.id === "rate-analysis" && isObject(input.request)
      ? input.request
      : null);
  switch (task.id) {
    case "scope-assessment":
      return {
        result: foundation.scope,
        performed: ["Interpreted the stated scope with deterministic catalogue rules."],
        missingInformation: [],
        calculations: [],
      };
    case "boq-preparation": {
      const generation = generateBoq(input, projectInformation);
      return {
        result: {
          scopeSuggestions: foundation.scope.suggestions,
          generation,
        },
        performed: [
          "Generated scope-based candidate items from the stated scope and project context.",
          ...(generation.status === "generated"
            ? ["Generated and validated items from the explicitly selected structure."]
            : ["Checked the selected BOQ structure; no unapproved definitions were generated."]),
        ],
        missingInformation: generation.missingInformation,
        calculations: [],
      };
    }
    case "quantity-measurement": {
      const measurement = calculateMeasurements(items);
      return {
        result: measurement,
        performed: ["Assessed only supplied quantities and supported metre-based dimensions."],
        missingInformation: measurement.missingInformation,
        calculations: measurement.items
          .filter(({ status }) => status === "complete")
          .map((item) => ({
            kind: "measured-quantity",
            value: item.quantity,
            unit: item.unit,
            method: item.calculation?.expression || "user-entered quantity",
            inputs: item.dimensions,
            evidenceClass: "calculated",
            inputEvidenceClass: item.inputEvidenceClass,
            sourceReference: item.sourceReference,
          })),
      };
    }
    case "cost-estimating": {
      const estimate = calculateBoq(items);
      return {
        result: estimate,
        performed: [
          "Calculated only supplied BOQ quantities and pricing inputs; no rates or estimate allowances were inferred.",
        ],
        missingInformation: estimate.missingInformation,
        calculations: estimate.calculation
          ? [{
              kind: "boq-cost-total",
              confirmedGrandTotal: estimate.calculation.confirmedGrandTotal,
              provisionalSubtotal: estimate.calculation.provisionalSubtotal,
              classification: estimate.calculation.classification,
              evidenceClass: "calculated",
              inputEvidenceClass: "user-supplied",
            }]
          : [],
      };
    }
    case "rate-analysis": {
      const rate = foundation.rate;
      const rateBuildUp = input.rateBuildUp
        ? calculateRateBuildUp({
            request: rateRequest || {},
            buildUp: input.rateBuildUp,
          })
        : null;
      const suppliedPricing = suppliedRateInputs(items);
      const rateMissingInformation = rate
        ? rate.context.missingFields
            .filter((field) =>
              ["Description", "Unit", "Currency", "Pricing Date", "Location", "Specification"]
                .includes(field)
            )
            .map((field) => ({
              id: `rate-context:${field.toLowerCase().replaceAll(" ", "-")}`,
              field,
              status: "missing",
              reason: `Rate comparison context is missing ${field.toLowerCase()}.`,
            }))
        : [{
            id: "rate-request",
            field: "rateRequest",
            status: "missing",
            reason: "A rate description and unit are required for comparison.",
          }];
      if (rateBuildUp) {
        rateMissingInformation.push(
          ...rateBuildUp.missingInformation.map((missing, index) => ({
            id: `rate-build-up:${missing.field || index}`,
            field: missing.field,
            status: "missing",
            reason: missing.reason,
          }))
        );
      }
      return {
        result: rate
          ? {
              context: rate.context,
              assessment: rate.assessment,
              decision: rate.decision,
              benchmarkMatches: rate.benchmarkMatches,
              suppliedPricing,
              rateBuildUp,
              liveMarketBenchmarking: "unsupported",
            }
          : {
              status: "request-information",
              assessment: null,
              decision: null,
              missingInformation: ["A rate description and unit are required."],
              suppliedPricing,
              rateBuildUp,
              liveMarketBenchmarking: "unsupported",
            },
        performed: [
          "Assessed supplied references without changing BOQ pricing.",
          ...(suppliedPricing.length > 0
            ? ["Reported manual and component-based BOQ rate inputs using the existing pricing calculator."]
            : []),
          ...(rateBuildUp
            ? ["Calculated the supplied resource build-up and preserved its pricing context and source references."]
            : []),
        ],
        missingInformation: rateMissingInformation,
        calculations: [],
      };
    }
    case "boq-review": {
      const review = assessBoqReview({
        items,
        sections: Array.isArray(input.sections) ? input.sections : [],
        unresolvedProjectConflicts: foundation.information.unresolvedProjectConflicts,
      });
      return {
        result: { ...review, status: review.valid ? "assessed" : "qualified" },
        performed: ["Validated supplied BOQ items and flagged possible duplicates and incomplete pricing for review."],
        missingInformation: [],
        calculations: [],
      };
    }
    case "boq-pricing": {
      const calculation = calculateBoq(items);
      const review = assessBoqReview({
        items,
        sections: Array.isArray(input.sections) ? input.sections : [],
        unresolvedProjectConflicts: foundation.information.unresolvedProjectConflicts,
      });
      return {
        result: {
          status: calculation.status,
          pricing: calculation.calculation,
          items: calculation.calculation?.items || [],
          findings: review.findings.filter(({ type }) =>
            ["unpriced-item", "provisional-pricing", "boq-validation"].includes(type)
          ),
          sectionTotals: review.sectionTotals,
          validation: review.validation,
        },
        performed: ["Classified supplied BOQ pricing and calculated totals with the existing BOQ pricing rules; no prices were changed."],
        missingInformation: calculation.missingInformation,
        calculations: calculation.calculation ? [{
          kind: "supplied-boq-pricing-total",
          ...calculation.calculation,
          evidenceClass: "calculated",
          inputEvidenceClass: "user-supplied",
        }] : [],
      };
    }
    case "tender-analysis":
      return {
        result: {
          status: "unsupported",
          comparisonPerformed: false,
          readiness: "information-assessment-only",
          requiredInputs: foundation.information.requirements.map(
            ({ field, label, status, why }) => ({
              field,
              label,
              status,
              reason: why,
            })
          ),
          reason:
            "Tender submissions, qualifications, and normalization bases can be assessed for completeness, but no fair tender comparison or recommendation is implemented.",
        },
        performed: ["Assessed tender-analysis information requirements only."],
        missingInformation: [],
        calculations: [],
      };
    case "cost-planning-control": {
      const costData = calculateBoq(items);
      return {
        result: {
          status: "partial",
          suppliedBoqCalculation: costData,
          costPlanComparison: "not-supported",
        },
        performed: [
          "Validated and totalled supplied BOQ inputs only; no cost-plan baseline or forecast was inferred.",
        ],
        missingInformation: costData.missingInformation,
        calculations: costData.calculation
          ? [{
              kind: "supplied-boq-total",
              confirmedGrandTotal: costData.calculation.confirmedGrandTotal,
              provisionalSubtotal: costData.calculation.provisionalSubtotal,
              classification: costData.calculation.classification,
              evidenceClass: "calculated",
              inputEvidenceClass: "user-supplied",
            }]
          : [],
      };
    }
    case "commercial-cost-risk-review":
      return {
        result: {
          conditionalScopeGaps: foundation.scope.knowledgeAssessment.potentialScopeGaps,
          documentFindings: foundation.documents.findings,
          informationIssues: foundation.information.requirements
            .filter(({ status }) => ["ambiguous", "conflicting"].includes(status)),
        },
        performed: [
          "Combined conditional scope candidates, document review cues, and task information issues.",
        ],
        missingInformation: [],
        calculations: [],
      };
    case "construction-document-review":
      return {
        result: foundation.documents,
        performed: ["Reviewed extracted text cues and supported cross-document conflicts."],
        missingInformation: [],
        calculations: [],
      };
    default:
      return {
        result: { status: "unsupported" },
        performed: [],
        missingInformation: [],
        calculations: [],
      };
  }
}

function uniqueByKey(entries, key) {
  const seen = new Set();
  return entries.filter((entry) => {
    const identity = entry?.[key];
    if (identity === undefined || seen.has(identity)) return false;
    seen.add(identity);
    return true;
  });
}

function taskRelevantDocumentEvidence(review, taskId) {
  const categoryIdsByTask = {
    "scope-assessment": [
      "construction-scope",
      "materials-and-specifications",
      "dimensions",
      "scope-qualifications-and-exclusions",
    ],
    "boq-preparation": [
      "construction-scope",
      "materials-and-specifications",
      "dimensions",
      "quantities-and-measurement",
      "scope-qualifications-and-exclusions",
    ],
    "quantity-measurement": [
      "dimensions",
      "quantities-and-measurement",
      "materials-and-specifications",
    ],
    "cost-estimating": [
      "dimensions",
      "quantities-and-measurement",
      "materials-and-specifications",
      "commercial-information",
    ],
    "rate-analysis": [
      "materials-and-specifications",
      "commercial-information",
      "scope-qualifications-and-exclusions",
    ],
    "tender-analysis": [
      "commercial-information",
      "scope-qualifications-and-exclusions",
      "construction-scope",
    ],
    "cost-planning-control": [
      "quantities-and-measurement",
      "commercial-information",
      "scope-qualifications-and-exclusions",
    ],
    "commercial-cost-risk-review": [
      "construction-scope",
      "commercial-information",
      "scope-qualifications-and-exclusions",
    ],
    "construction-document-review": null,
  };
  const relevantCategoryIds = categoryIdsByTask[taskId] || [];
  const statements = review.categories
    .filter(({ id }) =>
      relevantCategoryIds === null || relevantCategoryIds.includes(id)
    )
    .flatMap(({ id, statements: categoryStatements }) =>
      categoryStatements.map((statement) => ({
        ...statement,
        categoryId: id,
      }))
    );
  const relevantFindings = review.findings.filter((finding) =>
    relevantCategoryIds === null ||
    relevantCategoryIds.includes(finding.category) ||
    finding.kind === "possible-conflict" ||
    (taskId === "quantity-measurement" &&
      ["measurement-candidate", "possible-conflict"].includes(finding.kind)) ||
    (taskId === "rate-analysis" &&
      ["technical-reference-identified", "possible-conflict"].includes(finding.kind))
  );
  const includesMeasurements = [
    "scope-assessment",
    "boq-preparation",
    "quantity-measurement",
    "cost-estimating",
  ].includes(taskId);
  const includesTechnicalReferences = [
    "scope-assessment",
    "boq-preparation",
    "rate-analysis",
    "quantity-measurement",
    "construction-document-review",
  ].includes(taskId);

  return {
    evidenceStatus: "extracted-unverified",
    statements,
    measurementCandidates: includesMeasurements
      ? review.measurementCandidates
      : [],
    technicalReferences: includesTechnicalReferences
      ? review.technicalReferences
      : [],
    findings: relevantFindings,
    limitation:
      "Document-derived information is review evidence only. It is not automatically applied to BOQ items, quantities, specifications, or rates.",
  };
}

function normalizeProjectInformation(input, task, text) {
  const projectInformation = isObject(input.projectInformation)
    ? { ...input.projectInformation }
    : {};
  if (
    !hasValue(projectInformation.scopeDescription) &&
    ["scope-assessment", "boq-preparation", "commercial-cost-risk-review"].includes(task.id) &&
    text
  ) {
    projectInformation.scopeDescription = text;
  }
  return projectInformation;
}

function invalidInputResult(text, errors) {
  return {
    ...taskSelectionResult({ status: "invalid-input", text }),
    capability: {
      coverage: "unavailable",
      operations: [],
      limitations: ["The request was not run because input validation failed."],
    },
    inputErrors: errors,
    nextActions: ["Correct the invalid input fields and retry."],
  };
}

export function listQsTaskCapabilities() {
  return TASKS.map(({ id, label, coverage, operations, limitations }) => ({
    id,
    label,
    coverage,
    operations: [...operations],
    limitations: [...limitations],
  }));
}

export function processQsTask(input = {}) {
  if (!isObject(input)) {
    return invalidInputResult("", ["Request must be an object."]);
  }

  const text = requestText(input.request, input.userRequest);
  const resolution = resolveTask(input, text);
  if (resolution.unknownTaskId !== undefined) {
    return taskSelectionResult({
      status: "unsupported",
      text,
      taskId: resolution.unknownTaskId,
    });
  }
  if (!resolution.task) {
    return taskSelectionResult({
      status: "clarification-required",
      text,
      candidates: (resolution.matches || []).map(({ id, label }) => ({ id, label })),
    });
  }

  const task = resolution.task;
  const arrayErrors = [
    "documents",
    "informationRecords",
    "benchmarks",
    "existingItems",
    "relevanceSignals",
  ].filter(
    (field) => input[field] !== undefined && !Array.isArray(input[field])
  );
  if (input.items !== undefined && !Array.isArray(input.items)) {
    arrayErrors.push("items");
  }
  if (input.projectInformation !== undefined && !isObject(input.projectInformation)) {
    arrayErrors.push("projectInformation");
  }
  const invalidObjects = ["rateBuildUp", "rateRequest"].filter(
    (field) =>
      input[field] !== undefined &&
      input[field] !== null &&
      !isObject(input[field])
  );
  if (arrayErrors.length > 0 || invalidObjects.length > 0) {
    return invalidInputResult(text, [
      ...arrayErrors.map((field) => `${field} must have the expected object or array shape.`),
      ...invalidObjects.map((field) => `${field} must be an object.`),
    ]);
  }

  const projectFactLedger = isObject(input.projectFactLedger)
    ? input.projectFactLedger
    : {};
  const projectInformation = normalizeProjectInformation(input, task, text);
  for (const [field, fact] of Object.entries(projectFactLedger)) {
    if (fact?.status === "conflicting-user-statement") {
      delete projectInformation[field];
    }
  }
  const documents = Array.isArray(input.documents) ? input.documents : [];
  const informationRecords = buildTaskInformationRecords({
    input,
    task,
    text,
  });
  const rateRequest =
    input.rateRequest ||
    (task.id === "rate-analysis" && isObject(input.request)
      ? input.request
      : null);
  const relevanceSignals = deriveConstructionRelevanceSignals({
    taskId: task.informationTaskId,
    projectInformation,
    informationRecords,
    documents,
    providedSignals: input.relevanceSignals,
    requestText: text,
  });
  const foundation = assessConstructionIntelligence({
    taskId: task.informationTaskId,
    projectId: input.projectId || null,
    projectInformation,
    projectFactLedger,
    informationRecords,
    relevanceSignals,
    documents,
    existingItems: Array.isArray(input.existingItems) ? input.existingItems : [],
    rateRequest: task.id === "rate-analysis" ? rateRequest || {} : null,
    benchmarks: Array.isArray(input.benchmarks) ? input.benchmarks : [],
    asOfDate: input.asOfDate,
  });
  const essentialFields = new Set(
    foundation.information.requirements
      .filter(({ importance, status }) =>
        importance === "essential" && status === "conflicting"
      )
      .map(({ field }) => field)
  );
  const essentialProjectConflict =
    foundation.information.unresolvedProjectConflicts.some(({ field }) =>
      essentialFields.has(field)
    );
  const operation = essentialProjectConflict
    ? {
        result: {
          status: "blocked-conflicting-project-information",
          message:
            "The QS operation remains blocked until the conflicting essential project information is clarified.",
        },
        performed: [],
        missingInformation: [],
        calculations: [],
      }
    : operationFor(task, input, foundation, projectInformation);
  const missingInformation = uniqueByKey(
    [
      ...foundation.information.missingInformation.map((requirement) => ({
        id: requirement.id,
        field: requirement.field,
        label: requirement.label,
        status: requirement.status,
        importance: requirement.importance,
        reason: requirement.why,
        evidenceRecordIds: requirement.evidenceRecordIds,
      })),
      ...operation.missingInformation,
    ],
    "id"
  );
  const taskRisks = [
    ...foundation.scope.knowledgeAssessment.potentialScopeGaps.map((gap) => ({
      id: gap.activityId,
      kind: "conditional-scope-gap",
      status: gap.requirementStatus,
      explanation: gap.reason,
      evidenceClass: "suggested-or-estimated",
    })),
    ...foundation.documents.findings.map((finding) => ({
      id: finding.id,
      kind: finding.kind,
      status: finding.evidenceStatus,
      explanation: finding.interpretation,
      sourceReferences: finding.sourceReferences || [
        {
          filename: finding.filename,
          sourceReference: finding.sourceReference,
        },
      ],
    })),
    ...foundation.information.unresolvedProjectConflicts.map((conflict) => ({
        id: `project-conflict:${conflict.field}`,
        kind: "conflicting-information",
        status: "conflicting",
        field: conflict.field,
        values: conflict.values.map(({ value }) => value),
        explanation: `Unresolved project information affects ${conflict.field}. Neither value was selected or used as an established fact.`,
        evidenceRecordIds: conflict.evidenceRecordIds,
        sourceReferences: conflict.values
          .map(({ sourceReference }) => sourceReference)
          .filter(Boolean),
      })),
  ];

  const isUnsupported = task.coverage === "unsupported";
  const hasInvalidCalculation =
    operation.result?.status === "invalid" ||
    operation.result?.rateBuildUp?.status === "invalid" ||
    operation.result?.validation?.valid === false &&
      operation.result?.status === "invalid-generated-items";
  const status = isUnsupported
    ? "unsupported"
    : hasInvalidCalculation
      ? "invalid-input"
      : foundation.information.status === "request-information" ||
          missingInformation.some(({ status: itemStatus }) => itemStatus === "missing")
        ? "request-information"
        : foundation.information.status === "qualified-assessment"
          ? "qualified"
          : "qualified";

  const documentEvidence = foundation.documents.categories.flatMap(
    ({ statements }) => statements
  );
  const taskDocumentEvidence = taskRelevantDocumentEvidence(
    foundation.documents,
    task.id
  );
  const generatedCalculations = operation.calculations.map((calculation, index) => ({
    id: `calculation:${task.id}:${index + 1}`,
    ...calculation,
  }));
  const nextActions = [
    ...foundation.information.nextActions.map(({ action }) => action),
    ...operation.missingInformation.map(({ reason }) => reason),
    ...foundation.documents.nextSteps,
    ...(isUnsupported
      ? task.limitations
      : task.coverage === "partial"
        ? ["Treat this output as qualified decision support and complete the listed QS review steps."]
        : []),
  ];

  return {
    schemaVersion: QS_TASK_ENGINE_VERSION,
    status,
    requested: {
      text,
      taskId: task.id,
    },
    understood: {
      taskId: task.id,
      label: task.label,
      resolution: resolution.resolution,
      scopeClassification: foundation.scope.scopeClassification,
      activityCandidates: foundation.scope.knowledgeAssessment.activities.map(
        ({ activityId, catalogueItemId, term, scopeStatus, evidence }) => ({
          activityId,
          catalogueItemId,
          term,
          scopeStatus,
          evidence,
        })
      ),
    },
    capability: {
      coverage: task.coverage,
      operations: [...task.operations],
      limitations: [...task.limitations],
    },
    workPerformed: [
      {
        capability: "project-information",
        status: foundation.information.status,
        description: "Assessed task requirements and available evidence.",
      },
      {
        capability: "construction-scope",
        status: foundation.scope.scopeClassification,
        description: "Interpreted only the supplied scope and project context.",
      },
      {
        capability: "document-review",
        status: foundation.documents.summary.assessmentStatus,
        description: "Reviewed available extracted document content without verifying it.",
      },
      ...operation.performed.map((description) => ({
        capability: task.id,
        status: operation.result?.status || "assessed",
        description,
      })),
    ],
    results: {
      task: operation.result,
      scope: foundation.scope,
      boqPreparation:
        task.id === "boq-preparation" ? operation.result : null,
      quantityMeasurement:
        task.id === "quantity-measurement" ? operation.result : null,
      costEstimate:
        task.id === "cost-estimating" ? operation.result : null,
      rateAnalysis:
        task.id === "rate-analysis" ? operation.result : null,
      boqReview:
        task.id === "boq-review" ? operation.result : null,
      boqPricing:
        task.id === "boq-pricing" ? operation.result : null,
      tenderAnalysis:
        task.id === "tender-analysis" ? operation.result : null,
      costPlanningControl:
        task.id === "cost-planning-control" ? operation.result : null,
      commercialRisk:
        task.id === "commercial-cost-risk-review" ? operation.result : null,
      documentReview:
        task.id === "construction-document-review"
          ? foundation.documents
          : null,
    },
    projectIntelligence: foundation.intelligenceProfile,
    informationAssessment: foundation.information,
    blockedByProjectConflicts: essentialProjectConflict,
    documentReview: foundation.documents,
    rateAssessment: foundation.rate,
    evidence: {
      userProvided: foundation.information.evidenceRegister.filter(
        ({ evidenceClass }) => evidenceClass === "user-supplied"
      ),
      extractedDocuments: documentEvidence,
      taskRelevantDocuments: taskDocumentEvidence,
      scopeActivities: foundation.scope.knowledgeAssessment.activities,
      calculations: generatedCalculations,
      referenceRates: foundation.rate?.assessment?.candidates || [],
    },
    assumptions: [
      ...foundation.information.unresolvedAssumptions,
      ...foundation.scope.knowledgeAssessment.activities.flatMap(
        ({ activityId, assumptions }) =>
          assumptions.map((assumption) => ({
            activityId,
            evidenceClass: "unresolved",
            description: assumption,
          }))
      ),
    ],
    limitations: [
      ...task.limitations,
      ...foundation.information.limitations,
      ...foundation.scope.knowledgeAssessment.limitations,
      ...foundation.documents.limitations,
      ...(foundation.rate?.assessment?.limitations || []),
    ],
    missingInformation,
    risks: taskRisks,
    nextActions: [...new Set(nextActions.filter(Boolean))],
  };
}
