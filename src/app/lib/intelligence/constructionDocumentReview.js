const CATEGORY_RULES = [
  {
    id: "scope-qualifications-and-exclusions",
    label: "Scope qualifications and exclusions",
    pattern:
      /\b(exclu(?:de|ded|sion|sions)|not included|by others|provided by (?:the )?client|client[- ]supplied|provisional sum|prime cost sum|allowance)\b/i,
  },
  {
    id: "materials-and-specifications",
    label: "Materials and specifications",
    pattern:
      /\b(specif(?:ication|ied)|grade|strength|material|concrete|cement|steel|timber|brick|finish|workmanship|mpa)\b/i,
  },
  {
    id: "construction-scope",
    label: "Scope and construction activities",
    pattern:
      /\b(construct(?:ion)?|demolit(?:ion|e)|excavat(?:ion|e)|earthworks?|concrete|masonry|brickwork|roof(?:ing)?|drainage|plumbing|electrical|external works?|site works?)\b/i,
  },
  {
    id: "dimensions",
    label: "Dimensions and levels",
    pattern:
      /\b(dimension|width|height|depth|thickness|length|level|diameter|mm\b|millimet(?:re|er)s?\b|metres?\b|meters?\b)\b/i,
  },
  {
    id: "quantities-and-measurement",
    label: "Quantities, units, and measurement",
    pattern:
      /\b(quantity|qty|unit|measure(?:ment)?|m[²3]|m2|m3|number|no\.?|item|rate)\b/i,
  },
  {
    id: "commercial-information",
    label: "Commercial information",
    pattern:
      /\b(rate|price|amount|total|tender|quotation|quote|currency|cost|payment)\b/i,
  },
];

const AMBIGUITY_PATTERN =
  /\b(tbc|tbd|to be confirmed|confirm(?:ation)? required|as required|typ(?:ical)?\.?|approx(?:imate(?:ly)?)?\.?|by others|where required|subject to|not specified|unspecified|provisional)\b/i;
const SCOPE_QUALIFICATION_PATTERN =
  /\b(exclu(?:de|ded|sion|sions)|not included|by others|provided by (?:the )?client|client[- ]supplied|provisional sum|prime cost sum|allowance)\b/i;
const TECHNICAL_REFERENCE_PATTERN =
  /\b(?:(?:SANS|SABS|BS(?:\s+EN)?|EN|ISO|ASTM)\s*\d{2,5}(?:[-/.]\d+)*(?:\s*:\s*\d{4})?|(?:CESMM|NRM|SMM)\s*\d+)\b/gi;
const DIMENSION_PATTERN =
  /\b(slab|wall|beam|column|foundation|footing)\s+(thickness|depth|width|height)\s*(?:of|:)?\s*(\d+(?:\.\d+)?)\s*(mm|m)\b/gi;

function documentPurpose(document) {
  const fileAndMetadata = [
    document.originalFilename,
    document.metadata?.title,
    document.metadata?.subject,
  ]
    .filter(Boolean)
    .join(" ");
  const content = document.fileFormat === "xlsx"
    ? ""
    : (document.extractedContent || [])
        .map(({ text }) => text)
        .join(" ");
  const cues = [
    ["bill-of-quantities", /\b(boq|bill of quantities|schedule of quantities)\b/i],
    ["project-specification", /\b(project )?specifications?\b/i],
    ["scope-document", /\b(scope of work|scope description|work scope)\b/i],
    ["drawing-or-design-record", /\b(architectural|structural|drawing|design|revision)\b/i],
    ["schedule-or-register", /\b(schedule|register|quantity schedule)\b/i],
    ["commercial-record", /\b(tender|quotation|quote|pricing|commercial)\b/i],
  ];
  const match = cues.find(([purpose, pattern]) =>
    pattern.test(fileAndMetadata) || pattern.test(content)
  );
  return {
    apparentPurpose: match?.[0] || "construction-document-purpose-undetermined",
    basis: match
      ? "Filename, available metadata, or extracted wording matched a review cue."
      : "No document-purpose cue was confidently identified.",
    confidence: "heuristic",
  };
}

function blockCategories(text) {
  const categories = CATEGORY_RULES.filter(({ pattern }) => pattern.test(text));
  return categories.length > 0
    ? categories
    : [{ id: "general-document-content", label: "Other extracted content" }];
}

function userConfirmationForBlock(document, block) {
  return (document.userConfirmedBlocks || []).some(
    (confirmation) =>
      confirmation.blockId === block.id &&
      confirmation.sourceReference === block.sourceReference &&
      confirmation.userConfirmationStatus === "confirmed-by-user"
  )
    ? "confirmed-by-user"
    : "unconfirmed";
}

function dimensionValues(text) {
  return [...text.matchAll(DIMENSION_PATTERN)].map((match) => {
    const amount = Number(match[3]);
    const unit = match[4].toLowerCase();
    const valueInMillimetres = Number(
      (amount * (unit === "m" ? 1000 : 1)).toFixed(6)
    );
    return {
      key: `${match[1].toLowerCase()}-${match[2].toLowerCase()}`,
      label: `${match[1]} ${match[2]}`,
      value: `${match[3]} ${match[4]}`,
      comparisonValue: `${valueInMillimetres} mm`,
      unit,
    };
  });
}

function extractComparableValues(documents) {
  const values = [];
  for (const document of documents) {
    if (document.fileFormat === "xlsx") continue;
    for (const block of document.extractedContent || []) {
      const text = block.text || "";
      const concrete = text.matchAll(
        /\bconcrete(?:\s+(?:grade|strength))?\s*(?::|\bof\b|\bis\b)?\s*(\d{2,3})\s*mpa\b/gi
      );
      for (const match of concrete) {
        values.push({
          key: "concrete-compressive-strength",
          label: "Concrete strength",
          value: `${match[1]} MPa`,
          documentId: document.documentId,
          filename: document.originalFilename,
          userConfirmationStatus: userConfirmationForBlock(document, block),
          sourceReference: block.sourceReference,
          comparisonValue: `${match[1]} MPa`,
        });
      }
      for (const dimension of dimensionValues(text)) {
        values.push({
          ...dimension,
          documentId: document.documentId,
          filename: document.originalFilename,
          userConfirmationStatus: userConfirmationForBlock(document, block),
          sourceReference: block.sourceReference,
        });
      }
    }
  }
  return values;
}

function possibleConflicts(documents) {
  const byKey = new Map();
  for (const value of extractComparableValues(documents)) {
    if (!byKey.has(value.key)) byKey.set(value.key, new Map());
    const values = byKey.get(value.key);
    if (!values.has(value.value)) values.set(value.value, []);
    values.get(value.value).push(value);
  }
  const findings = [];
  for (const [key, values] of byKey) {
    const sources = [...values.values()].flat();
    const comparisonValues = new Set(
      sources.map(({ comparisonValue, value }) => comparisonValue || value)
    );
    if (comparisonValues.size < 2) continue;
    if (new Set(sources.map(({ documentId, sourceReference }) =>
      `${documentId}:${sourceReference}`
    )).size < 2) continue;
    findings.push({
      id: `possible-conflict:${key}`,
      kind: "possible-conflict",
      category: "conflicting-information",
      title: `Different extracted values for ${sources[0].label.toLowerCase()}`,
      values: [...new Set(sources.map(({ value }) => value))],
      comparisonValues: [...comparisonValues],
      sourceReferences: sources.map((source) => ({
        documentId: source.documentId,
        filename: source.filename,
        sourceReference: source.sourceReference,
        userConfirmationStatus: source.userConfirmationStatus,
      })),
      evidenceStatus: "extracted-unverified",
      interpretation:
        "Different values were found in source text. This rule cannot determine which value is current or authoritative.",
      nextStep:
        "Compare the cited locations with current, approved project records and obtain confirmation from the responsible project professional.",
    });
  }
  return findings;
}

function extractDocumentIndicators(documents) {
  const findings = [];
  const measurementCandidates = [];
  const technicalReferences = [];

  for (const document of documents) {
    if (document.fileFormat === "xlsx") continue;
    for (const block of document.extractedContent || []) {
      if (!block.text?.trim()) continue;
      const source = {
        documentId: document.documentId || null,
        filename: document.originalFilename || "Unnamed document",
        sourceReference: block.sourceReference || null,
        evidenceStatus: "extracted-unverified",
      };

      const qualification = block.text.match(SCOPE_QUALIFICATION_PATTERN);
      if (qualification) {
        findings.push({
          id: `qualification:${block.id || block.sourceReference || findings.length}`,
          kind: "scope-qualification",
          category: "scope-qualifications-and-exclusions",
          title: "Potential scope exclusion or commercial qualification",
          excerpt: block.text,
          indicator: qualification[0],
          ...source,
          interpretation:
            "A possible exclusion, responsibility boundary, allowance, or qualification was extracted; its contractual effect and project applicability have not been established.",
          nextStep:
            "Confirm the wording, responsible party, and treatment against the complete current tender and contract documents.",
        });
      }

      const dimensions = dimensionValues(block.text);
      dimensions.forEach((dimension, index) => {
        const candidate = {
          id: `measurement-candidate:${block.id || block.sourceReference || findings.length}:${index}`,
          kind: "dimension",
          label: dimension.label,
          value: dimension.value,
          comparisonValue: dimension.comparisonValue,
          quantity: null,
          status: "extracted-unverified",
          ...source,
        };
        measurementCandidates.push(candidate);
        findings.push({
          id: candidate.id,
          kind: "measurement-candidate",
          category: "dimensions",
          title: `Extracted ${dimension.label.toLowerCase()} requires QS review`,
          excerpt: block.text,
          values: [dimension.value],
          ...source,
          interpretation:
            "An explicit dimension was found in the document text. It has not been verified, interpreted as a complete measurement, or used to calculate a BOQ quantity.",
          nextStep:
            "Check the cited drawing or specification, confirm the applicable element and measurement rules, then enter approved dimensions for calculation.",
        });
      });

      for (const match of block.text.matchAll(TECHNICAL_REFERENCE_PATTERN)) {
        const reference = match[0].replace(/\s+/g, " ").trim();
        const entry = {
          id: `technical-reference:${block.id || block.sourceReference || findings.length}:${technicalReferences.length}`,
          reference,
          status: "identified-only",
          retrieved: false,
          interpreted: false,
          verified: false,
          ...source,
        };
        technicalReferences.push(entry);
        findings.push({
          id: entry.id,
          kind: "technical-reference-identified",
          category: "technical-references",
          title: "Technical reference named; not independently checked",
          excerpt: block.text,
          values: [reference],
          ...source,
          interpretation:
            "Only the reference name and number were identified. Its edition, accessibility, applicability, contents, and compliance implications have not been retrieved or verified.",
          nextStep:
            "Confirm the exact publication and edition, obtain the applicable text, and have a qualified professional assess its relevance.",
        });
      }
    }
  }

  return { findings, measurementCandidates, technicalReferences };
}

export function reviewConstructionDocuments({
  documents = [],
  taskId = null,
  assessment = null,
} = {}) {
  const findings = [];
  const categories = new Map();
  const reviewedDocuments = [];

  for (const document of Array.isArray(documents) ? documents : []) {
    const purpose = documentPurpose(document);
    reviewedDocuments.push({
      documentId: document.documentId || null,
      filename: document.originalFilename || "Unnamed document",
      format: document.fileFormat || null,
      extractionStatus:
        document.fileFormat === "xlsx"
          ? "ignored-security-restricted"
          : document.extractionStatus || "unknown",
      ...purpose,
      sourceReferences: (document.extractedContent || [])
        .map(({ sourceReference }) => sourceReference)
        .filter(Boolean),
      limitations: [
        ...(document.limitations || []),
        ...(document.warnings || []).map(({ message }) => message),
        ...(document.unsupportedContent || []).map(({ reason }) => reason),
        ...(document.fileFormat === "xlsx"
          ? ["Workbook text is not interpreted because XLSX intake is disabled."]
          : []),
      ],
    });
    if (document.fileFormat === "xlsx") continue;
    for (const block of document.extractedContent || []) {
      if (!block.text?.trim()) continue;
      const matchedCategories = blockCategories(block.text);
      matchedCategories.forEach((category) => {
        if (!categories.has(category.id)) {
          categories.set(category.id, {
            id: category.id,
            label: category.label,
            statements: [],
          });
        }
        categories.get(category.id).statements.push({
          documentId: document.documentId || null,
          filename: document.originalFilename || "Unnamed document",
          text: block.text,
          sourceReference: block.sourceReference || null,
          userConfirmationStatus: userConfirmationForBlock(document, block),
          evidenceStatus: "extracted-unverified",
          extractionKind: block.kind || "unknown",
        });
      });
      const category = matchedCategories[0];

      const qualification = block.text.match(SCOPE_QUALIFICATION_PATTERN);
      const ambiguity = qualification
        ? null
        : block.text.match(AMBIGUITY_PATTERN);
      if (ambiguity) {
        findings.push({
          id: `ambiguous:${block.id || block.sourceReference || findings.length}`,
          kind: "ambiguous-information",
          category: category.id,
          title: "Wording may require clarification",
          excerpt: block.text,
          indicator: ambiguity[0],
          filename: document.originalFilename || "Unnamed document",
          sourceReference: block.sourceReference || null,
          evidenceStatus: "extracted-unverified",
          interpretation:
            "A review cue for potentially incomplete or conditional wording was detected; context and project intent have not been verified.",
          nextStep:
            "Check the cited source and clarify the intended scope, specification, or responsibility before relying on it.",
        });
      }
    }
  }

  findings.push(...possibleConflicts(documents));
  const indicators = extractDocumentIndicators(documents);
  findings.push(...indicators.findings);
  const taskQuestions = Array.isArray(assessment?.questions)
    ? assessment.questions.map((question) => ({
        requirementId: question.requirementId,
        question: question.question,
        consequence: question.consequence,
        priority: question.priority,
        sourceReferences: question.evidenceRecordIds || [],
      }))
    : [];
  const categoriesList = [...categories.values()];

  return {
    version: "1.0.0",
    taskId,
    documents: reviewedDocuments,
    categories: categoriesList,
    findings,
    measurementCandidates: indicators.measurementCandidates,
    technicalReferences: indicators.technicalReferences,
    taskInformationGaps: taskQuestions,
    summary: {
      documentCount: reviewedDocuments.length,
      extractedStatementCount: new Set(
        categoriesList.flatMap(({ statements }) =>
          statements.map(({ documentId, sourceReference, text }) =>
            `${documentId}:${sourceReference || text}`
          )
        )
      ).size,
      ambiguousFindingCount: findings.filter(
        ({ kind }) => kind === "ambiguous-information"
      ).length,
      possibleConflictCount: findings.filter(
        ({ kind }) => kind === "possible-conflict"
      ).length,
      scopeQualificationCount: findings.filter(
        ({ kind }) => kind === "scope-qualification"
      ).length,
      measurementCandidateCount: indicators.measurementCandidates.length,
      technicalReferenceCount: indicators.technicalReferences.length,
      assessmentStatus: assessment?.status || "not-assessed",
    },
    limitations: [
      "Text categorisation, document-purpose labels, ambiguity cues, scope qualifications, dimensional candidates, named references, and possible conflicts are rule-based review aids, not verified project facts or professional conclusions.",
      "A category with no extracted statements is not proof that the corresponding work or information is absent from the project.",
      "Possible-conflict detection covers only supported text patterns, including selected concrete-strength and element-dimension values. It is not comprehensive cross-document reconciliation; unrecognised conflicts may remain.",
      "No uploaded document is assumed to be current, approved, contractually authoritative, or more authoritative because it was uploaded later. Conflicts remain unresolved.",
      "Document and task review does not calculate quantities, rates, or measured results.",
      ...(reviewedDocuments.some(({ format }) => format === "xlsx")
        ? ["XLSX content is not interpreted while the workbook parser security risk remains unresolved."]
        : []),
    ],
    nextSteps: [
      "Open each cited source location and confirm that the extracted wording matches the original document.",
      ...(findings.some(({ kind }) => kind === "possible-conflict")
        ? ["Resolve the cited differences against current, approved project information."]
        : []),
      ...(findings.some(({ kind }) => kind === "ambiguous-information")
        ? ["Clarify flagged conditional or incomplete wording with the relevant project source."]
        : []),
      ...(findings.some(({ kind }) => kind === "scope-qualification")
        ? ["Review cited exclusions and commercial qualifications against the complete tender and contract documents."]
        : []),
      ...(indicators.measurementCandidates.length > 0
        ? ["Verify extracted dimensions against current drawings before using them in measurement or BOQ calculations."]
        : []),
      ...(indicators.technicalReferences.length > 0
        ? ["Check the identity, edition, access, and applicability of each named technical reference; no compliance assessment was performed."]
        : []),
      ...(taskQuestions.length > 0
        ? ["Address the task-specific information questions before relying on an unqualified QS assessment."]
        : []),
    ],
  };
}
