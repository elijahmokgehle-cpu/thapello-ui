import { retrieveKnowledge } from "../knowledge/retrieveKnowledge.js";
import { calculateRateWithMargin } from "../boq/calculateBoqTotals.js";
import {
  getQsKnowledgeEntriesByIds,
  searchQsKnowledge,
} from "../knowledge/qsKnowledgeLibrary.js";
import {
  listTerminology,
  searchTerms,
} from "../knowledge/terminologyRegistry.js";
import { questionItems } from "./conversationContinuity.js";

export const CONVERSATION_ASSISTANT_VERSION = "1.0.0";
export const CONVERSATION_MODEL_PROVIDER_STATUS = "gemini-configurable";

export const CONVERSATION_INTENT_CATEGORIES = Object.freeze([
  "general-qs-education",
  "construction-technical-explanation",
  "boq-preparation",
  "scope-assessment",
  "rate-analysis",
  "cost-planning-estimating",
  "tender-quotation-evaluation",
  "contract-commercial-management",
  "project-planning",
  "risk-identification",
  "document-project-information-analysis",
  "research-source-questions",
  "value-engineering",
  "follow-up",
  "professional-deliverable",
]);

const TASK_RULES = [
  {
    intentId: "rate-analysis",
    taskId: "rate-analysis",
    pattern:
      /\b(?:rate analysis|analyse\b.{0,40}\brate|analyze\b.{0,40}\brate|review\b.{0,40}\brate|explain\b.{0,40}\brate|rate build[- ]?up|benchmark(?:ing)?|market rate|reasonable rate|price (?:this|that|it)|help me price|how much (?:should|would) i allow|what (?:cost )?components should i consider (?:for|in) this work|what goes into\b.{0,40}\brate|break down\b.{0,60}\b(?:cost|rate)|build up\b.{0,60}\brate|(?:calculate|prepare|develop|produce)\b.{0,50}\brate|(?:labou?r|material)\b.{0,50}\bcomponents?\b.{0,50}\brate)\b/i,
  },
  {
    intentId: "tender-quotation-evaluation",
    taskId: "tender-analysis",
    pattern:
      /\b(?:tender|bid|subcontractor quotation|quotation|quote)\b.{0,80}\b(?:review|assess|compare|evaluate|reasonable|analyse|analyze)\b|\b(?:review|assess|compare|evaluate|analyse|analyze)\b.{0,80}\b(?:tenders?|bids?|quotations?|quotes?)\b/i,
  },
  {
    intentId: "document-project-information-analysis",
    taskId: "construction-document-review",
    pattern:
      /\b(?:review|analyse|analyze|check|compare|summari[sz]e)\b.{0,80}\b(?:documents?|drawings?|specifications?|files?)\b|\b(?:document|drawing|specification) review\b/i,
  },
  {
    intentId: "quantity-measurement",
    taskId: "quantity-measurement",
    pattern:
      /\b(?:quantity take[- ]?off|measure quantities|measure the quantity|calculate (?:the )?quantity|quantity measurement)\b/i,
  },
  {
    intentId: "cost-planning-estimating",
    taskId: "cost-estimating",
    pattern:
      /\b(?:cost estimate|estimate (?:the )?(?:project )?cost|project cost estimate|estimate the total|budget estimate)\b/i,
  },
  {
    intentId: "cost-planning-estimating",
    taskId: "cost-planning-control",
    pattern:
      /\b(?:cost plan|cost planning|cost control|cost report|forecast project cost|budget monitoring)\b/i,
  },
  {
    intentId: "risk-identification",
    taskId: "commercial-cost-risk-review",
    pattern:
      /\b(?:commercial risks?|risk assessment|risk review|risk register|risk summary|identify (?:the )?risks?|scope gaps?|scope-gap review)\b/i,
  },
  {
    intentId: "scope-assessment",
    taskId: "scope-assessment",
    pattern:
      /\b(?:scope assessment|assess (?:the )?scope|review (?:the )?scope|scope review|scope summary|scope report)\b/i,
  },
];

const GUIDANCE_RULES = [
  {
    intentId: "project-planning",
    pattern:
      /\b(?:what should i consider|considerations before|before building|plan(?:ning)? a .{0,30}(?:house|building|project)|project planning)\b/i,
  },
  {
    intentId: "value-engineering",
    pattern: /\bvalue engineering\b|\bvalue-engineering\b/i,
  },
  {
    intentId: "research-source-questions",
    pattern:
      /\b(?:research|find (?:a )?(?:source|standard|regulation)|current standard|legal requirement|applicable standard|source status|(?:current|latest)\b.{0,40}\b(?:law|legislation|regulation|standard|requirement)|\b(?:law|legislation|regulation|standard)\s+(?:is\s+)?in[- ]force|applicable\b.{0,40}\b(?:law|legislation|regulation|standard|requirement))\b/i,
  },
  {
    intentId: "contract-commercial-management",
    pattern:
      /\b(?:contract administration|administer (?:the )?(?:contract|jbcc)|contract clause|contractual|contract management|payment certificate|extension of time|prime cost sum|provisional sum|jbcc)\b/i,
  },
  {
    intentId: "construction-technical-explanation",
    pattern:
      /\b(?:construction method|how (?:do i|to) (?:build|install|construct|place)|concrete|brickwork|roofing|waterproofing|plumbing|reinforcement|formwork)\b/i,
  },
  {
    intentId: "professional-deliverable",
    pattern:
      /\b(?:draft|write|prepare|amend|explain)\b.{0,60}\b(?:report|letter|schedule|specification|minutes|submission|project brief|project summary|project overview)\b|\bproject brief\b|\bproject information summary\b/i,
  },
];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalize(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function isEducationQuestion(text) {
  return /^\s*(?:compare\b.*\bmarkup\b.*\bmargin\b|what(?:\s+is|\s+are|'s|\s+does)|what (?:information|info|details) do i need\b|define\b|explain\b|(?:can|could) you explain\b|tell me about\b|how does\b|how do i (?:prepare|measure|assess|identify|describe|classify)\b)/i.test(text);
}

function isExternalResearchRequest(text) {
  if (/\b(?:prepare|create|generate|build|draft)\b.{0,60}\b(?:boq|bill of quantities|schedule of quantities)\b/i.test(text)) {
    return false;
  }
  return /\b(?:research|search (?:the )?(?:web|internet)|find (?:current )?(?:prices?|suppliers?|products?|technical information|datasheets?|sources?)|compare published (?:prices?|supplier)|current prices?|latest prices?|supplier prices?|published (?:labou?r|construction cost) benchmarks?)\b/i.test(text) ||
    (/\b(?:price|prices|supplier|suppliers|manufacturer|datasheet|product specification)\b/i.test(text) &&
      /\b(?:current|latest|find|research|compare|published|available)\b/i.test(text) &&
      /\b(?:cement|brick|block|reinforcing|rebar|steel|roof|tile|concrete|construction|material|labou?r|product)\b/i.test(text)) ||
    /\b(?:find|research|search)\b.{0,80}\b(?:standard|regulation|law|legislation|requirement|construction method|technical information|specification|supplier|product|source)\b/i.test(text) ||
    /\b(?:current|latest|in[- ]force)\b.{0,60}\b(?:standard|regulation|law|legislation|requirement|construction method|technical information|specification)\b/i.test(text);
}

export function shouldAttemptConversationResearch(intent, text = "") {
  if (/^\s*(?:what is\s+)?-?\d+(?:\.\d+)?\s*[+*/×÷-]\s*-?\d+(?:\.\d+)?\s*\??\s*$/i.test(text)) return false;
  if (intent?.intentId === "research-source-questions" &&
      intent?.resolution === "external-research-request") return true;
  return intent?.route === "education" &&
    (["not-found", "definition-unavailable", "partial-match"].includes(intent?.resolution) ||
      (intent?.resolution === "ambiguous" && intent?.termResult?.entries?.length === 0));
}

export function hasUsableExternalResearchSources(sources) {
  return Array.isArray(sources) && sources.some((source) => {
    if (typeof source?.url !== "string") return false;
    try {
      const url = new URL(source.url);
      if (!["http:", "https:"].includes(url.protocol) || !url.hostname) return false;
    } catch {
      return false;
    }
    return typeof source.title === "string" && source.title.trim() !== "" &&
      source.title.trim().toLowerCase() !== "untitled source" &&
      typeof source.snippet === "string" && source.snippet.trim() !== "";
  });
}

export function preserveResponseWhenResearchUnavailable(response, notice) {
  const baseMessage = typeof response?.message === "string" ? response.message.trim() : "";
  return {
    ...(response || {}),
    message: baseMessage,
    researchNotice: typeof notice === "string" ? notice.trim() : "",
    evidenceClass: "external-research-unavailable",
  };
}

export function preserveResponseWhenModelUnavailable(response, notice) {
  const baseMessage = typeof response?.message === "string" ? response.message.trim() : "";
  const modelNotice = typeof notice === "string" && notice.trim()
    ? notice.trim()
    : "The model-assisted explanation could not be completed. The local QS response remains available, and any calculations shown come from Thapello's deterministic workflows.";
  return {
    ...(response || {}),
    message: baseMessage,
    modelNotice,
  };
}

function isPriorResultExplanation(text, conversationContext) {
  return Boolean(
    conversationContext?.taskId &&
    conversationContext?.latestResult?.understood?.taskId === conversationContext.taskId &&
    /^\s*(?:can you explain|explain|break down|show me)\b/i.test(text) &&
    /\b(?:this|that|the previous|my (?:boq|rate|calculation|item)|the (?:calculation|rate|item|result))\b/i.test(text)
  );
}

function educationTermResult(text, conversationContext = {}) {
  const normalizedText = ` ${normalize(text)} `;
  const mentions = listTerminology()
    .flatMap((entry) =>
      [entry.term, ...entry.aliases].map((candidate) => ({
        entry,
        candidate,
        normalizedCandidate: normalize(candidate),
      }))
    )
    .filter(({ normalizedCandidate }) =>
      normalizedText.includes(` ${normalizedCandidate} `)
    )
    .sort((left, right) =>
      right.normalizedCandidate.length - left.normalizedCandidate.length
    );

  if (mentions.length > 0) {
    const longestMatchLength = mentions[0].normalizedCandidate.length;
    const entries = [
      ...new Map(
        mentions
          .filter(({ normalizedCandidate }) =>
            normalizedCandidate.length === longestMatchLength
          )
          .map(({ entry }) => [entry.id, entry])
      ).values(),
    ];
    if (entries.length > 1) {
      return { status: "ambiguous", entries };
    }
    if (entries[0].definition) {
      const curated = searchQsKnowledge(text);
      if (curated.status === "found" && curated.entries[0]?.matchType === "direct-topic") {
        return { status: "curated-found", entries: curated.entries };
      }
      return { status: "found", entries };
    }
    if (entries.length > 1) return { status: "ambiguous", entries };
    const partialMatches = searchTerms(text.replace(/^\s*(?:what(?:\s+is|\s+are|'s)|define|explain)\s*/i, ""));
    if (partialMatches.length > 1) return { status: "ambiguous", entries: partialMatches };
    const curated = searchQsKnowledge(text);
    if (curated.status === "found") return { status: "curated-found", entries: curated.entries };
    return { status: "definition-unavailable", entries };
  }

  const query = text
    .replace(/^\s*(?:what(?:\s+is|\s+are|'s|\s+does)|define\b|explain\b)\s*/i, "")
    .replace(/^\s*(?:a|an|the)\s+/i, "")
    .replace(/\s+(?:mean|used for)\??\s*$/i, "")
    .replace(/[?.!]+$/g, "")
    .trim();
  if (/\bmarkup\b.*\bmargin\b/i.test(text)) {
    const curated = searchQsKnowledge("markup versus margin");
    if (curated.status === "found") return { status: "curated-found", entries: curated.entries };
  }
  const followUpIds = conversationContext?.latestAssistantResponse?.knowledgeEntryIds;
  const isKnowledgeFollowUp = Array.isArray(followUpIds) && followUpIds.length > 0 &&
    /^\s*(?:what about|and\b|also\b|give me an example|tell me more|how does that apply|how would that apply)\b/i.test(text);
  if (isKnowledgeFollowUp && /give me an example|tell me more|how does that apply|how would that apply/i.test(text)) {
    const priorEntries = getQsKnowledgeEntriesByIds(followUpIds.slice(0, 1));
    if (priorEntries.length > 0) return { status: "curated-found", entries: priorEntries };
  }
  if (isKnowledgeFollowUp) {
    const focusedFollowUp = searchQsKnowledge(query, { contextEntryIds: followUpIds });
    if (focusedFollowUp.entries[0]?.matchType === "direct-topic") {
      return { status: "curated-found", entries: focusedFollowUp.entries };
    }
  }
  const expandedQuery = isKnowledgeFollowUp
    ? `${getQsKnowledgeEntriesByIds(followUpIds).map(({ topic }) => topic).join(" ")} ${query}`
    : query;
  const partialMatches = searchTerms(query);
  if (partialMatches.length > 1) {
    return {
      status: "ambiguous",
      entries: partialMatches,
    };
  }
  if (partialMatches.length === 1) {
    const curated = searchQsKnowledge(expandedQuery);
    if (curated.status === "found") return { status: "curated-found", entries: curated.entries };
    return {
      status: "partial-match",
      entries: partialMatches,
    };
  }
  const curated = searchQsKnowledge(expandedQuery);
  if (curated.status === "found") return { status: "curated-found", entries: curated.entries };
  return { status: "not-found", entries: [], query };
}

function hasReferentialFollowUpCue(text, conversationContext) {
  return Boolean(
    conversationContext?.taskId &&
    (
      /^\s*(?:what about|and\b|also\b|continue\b|let'?s continue|add\b|include\b|change\b|update\b|increase\b|reduce\b|set\b|use\b|apply\b|remove\b|exclude\b|mark\b|that\b|it\b|this\b|the previous\b)/i.test(text) ||
      (conversationContext.taskId === "rate-analysis" &&
        /\b(?:component pricing|source reference|waste allowance|labou?r productivity|materials? cost|labou?r cost|plant cost|transport cost|not applicable)\b/i.test(text))
    )
  );
}

function isClarificationAnswer(text, conversationContext) {
  if (
    !conversationContext?.taskId ||
    !Array.isArray(conversationContext.outstandingQuestions) ||
    conversationContext.outstandingQuestions.length === 0 ||
    text.length > 120
  ) {
    return false;
  }
  return !/\b(?:what|why|how|explain|review|prepare|create|analyse|analyze|calculate|compare|find|draft|build|measure)\b/i.test(text);
}

export function understandConversationIntent({
  text,
  conversationContext,
} = {}) {
  if (typeof text !== "string" || text.trim() === "") {
    return {
      intentId: null,
      route: "clarification",
      resolution: "empty-request",
      candidates: [],
    };
  }

  const request = text.trim();
  const rateRule = TASK_RULES.find(({ intentId }) =>
    intentId === "rate-analysis"
  );
  if (
    rateRule?.pattern.test(request) &&
    /\b(?:calculate|prepare|develop|produce)\b/i.test(request) &&
    /\b(?:rate analysis|rate build[- ]?up|rate per|construction rate)\b/i.test(request)
  ) {
    return {
      ...rateRule,
      route: "qs-task",
      resolution: "deterministic-pattern",
    };
  }
  if (
    isEducationQuestion(request) &&
    (/\b(?:(?:current|market|reasonable|going)\s+rate|rate\s+for)\b/i.test(request) ||
      /\bwhat (?:cost )?components should i consider (?:for|in) this work\b/i.test(request)) &&
    rateRule?.pattern.test(request)
  ) {
    return {
      ...rateRule,
      route: "qs-task",
      resolution: "deterministic-pattern",
    };
  }
  if (isPriorResultExplanation(request, conversationContext)) {
    return {
      intentId: "follow-up",
      taskId: conversationContext.taskId,
      route: "follow-up",
      resolution: "active-conversation-context",
      followUpKind: "result-explanation",
    };
  }
  if (
    /\b(?:jbcc|joint building contracts committee)\b.{0,60}\b(?:clause|section)\s+\d+[a-z]?\b/i.test(request) ||
    /\b(?:clause|section)\s+\d+[a-z]?\b.{0,60}\b(?:jbcc|joint building contracts committee)\b/i.test(request)
  ) {
    return {
      intentId: null,
      route: "clarification",
      resolution: "ambiguous",
      clarificationKind: "contract-edition",
      candidates: [],
    };
  }
  if (isExternalResearchRequest(request)) {
    return {
      intentId: "research-source-questions",
      route: "guidance",
      resolution: "external-research-request",
    };
  }
  const knowledgeFollowUp = Array.isArray(conversationContext?.latestAssistantResponse?.knowledgeEntryIds) &&
    /^\s*(?:what about|and\b|also\b|give me an example|tell me more|how does that apply|how would that apply)\b/i.test(request);
  if (isEducationQuestion(request) || knowledgeFollowUp) {
    const termResult = educationTermResult(request, conversationContext);
    return {
      intentId: "general-qs-education",
      route: "education",
      resolution: termResult.status,
      termResult,
    };
  }

  const boqMention = /\b(?:boq|bill of quantities|schedule of quantities)\b/i.test(request);
  if (boqMention) {
    const explicitBoqReview = /\b(?:review|inspect|audit)\b.{0,60}\b(?:the )?(?:boq|bill of quantities)\b|\b(?:boq|bill of quantities)\b.{0,50}\b(?:review|quality check|completeness)\b/i.test(request);
    const explicitBoqPricing = /\b(?:price|pricing|rates?|unpriced)\b.{0,60}\b(?:the )?(?:boq|bill of quantities|items?)\b|\b(?:boq|bill of quantities)\b.{0,60}\b(?:price|pricing|unpriced|rates?)\b/i.test(request);
    const boqWorkflow = explicitBoqReview
      ? { intentId: "boq-review", taskId: "boq-review" }
      : explicitBoqPricing
        ? { intentId: "boq-pricing", taskId: "boq-pricing" }
        : /\bcheck\b.{0,60}\b(?:the )?(?:boq|bill of quantities)\b/i.test(request)
          ? { intentId: "boq-review", taskId: "boq-review" }
        : /\b(?:prepare|create|generate|build|draft)\b/i.test(request)
          ? { intentId: "boq-preparation", taskId: "boq-preparation" }
          : null;
    if (boqWorkflow) {
      return {
        ...boqWorkflow,
        route: "qs-task",
        resolution: "deterministic-pattern",
      };
    }
  }

  const taskMatches = TASK_RULES.filter(({ pattern }) => pattern.test(request));
  const uniqueTaskMatches = [
    ...new Map(taskMatches.map((match) => [match.taskId, match])).values(),
  ];
  if (uniqueTaskMatches.length > 1) {
    return {
      intentId: null,
      route: "clarification",
      resolution: "multiple-workflows",
      candidates: uniqueTaskMatches.map(({ intentId, taskId }) => ({
        intentId,
        taskId,
      })),
    };
  }
  if (uniqueTaskMatches.length === 1) {
    return {
      ...uniqueTaskMatches[0],
      route: "qs-task",
      resolution: "deterministic-pattern",
    };
  }

  // External lookup is reserved for explicit requests for current, supplier,
  // product, technical-source, or web evidence. Ordinary QS questions stay local.
  if (hasReferentialFollowUpCue(request, conversationContext)) {
    const referenceKind = /^\s*(?:what about|add\b|include\b)/i.test(request)
      ? "scope-reference"
      : /^\s*(?:change\b|update\b)/i.test(request)
        ? "change-request"
        : "task-reference";
    return {
      intentId: "follow-up",
      taskId: conversationContext.taskId,
      route: "follow-up",
      resolution: "active-conversation-context",
      followUpKind: referenceKind,
    };
  }

  const guidanceMatches = GUIDANCE_RULES.filter(({ pattern }) =>
    pattern.test(request)
  );
  const uniqueGuidanceMatches = [
    ...new Map(
      guidanceMatches.map((match) => [match.intentId, match])
    ).values(),
  ];
  if (uniqueGuidanceMatches.length > 1) {
    return {
      intentId: null,
      route: "clarification",
      resolution: "multiple-conversation-topics",
      candidates: uniqueGuidanceMatches.map(({ intentId }) => ({ intentId })),
    };
  }
  if (uniqueGuidanceMatches.length === 1) {
    return {
      intentId: uniqueGuidanceMatches[0].intentId,
      route: "guidance",
      resolution: "deterministic-pattern",
    };
  }

  if (isClarificationAnswer(request, conversationContext)) {
    return {
      intentId: "follow-up",
      taskId: conversationContext.taskId,
      route: "follow-up",
      resolution: "active-conversation-context",
      followUpKind: "clarification-answer",
    };
  }

  return {
    intentId: null,
    route: "engine-fallback",
    resolution: "no-conversation-pattern",
    candidates: [],
  };
}

function questionKey(question) {
  return question?.fieldId ||
    question?.field ||
    (typeof question?.question === "string"
      ? normalize(question.question)
      : null);
}

function nextQuestion(result, conversationContext) {
  const questions = questionItems(result)
    .map((question) =>
      typeof question === "string"
        ? { question, fieldId: null }
        : question
    );
  const asked = new Set(
    Array.isArray(conversationContext?.askedQuestionKeys)
      ? conversationContext.askedQuestionKeys
      : []
  );
  const selected = questions.find((question) => {
    const key = questionKey(question);
    return key && !asked.has(key);
  });
  if (!selected) return null;
  return {
    key: questionKey(selected),
    text: [
      selected.question || selected.label || selected.fieldId,
      selected.why,
    ].filter(Boolean).join(" "),
  };
}

function taskOpening(intentId, projectInformation = {}) {
  const projectType = projectInformation.projectType;
  const area = projectInformation.area;
  const location = projectInformation.location;
  const context = [
    projectType ? `project type: ${projectType}` : null,
    area ? `area: about ${area} m²` : null,
    location ? `location: ${location}` : null,
  ].filter(Boolean).join(", ");
  const prefix = context
    ? `I'm carrying forward the project details you provided (${context}). `
    : "";
  const openings = {
    "boq-preparation":
      "Absolutely, I can work through the BOQ with you. We can start with the scope you have and build it up step by step; I’ll keep quantities and assumptions clear and won’t invent measurements or details that haven’t been supplied.",
    "scope-assessment":
      "I can identify potential scope activities and gaps from the information provided; catalogue matches remain candidates rather than a confirmed scope.",
    "rate-analysis":
      "A defensible rate build-up starts with the item, unit and specification, then separates evidenced material, labour, plant and other applicable costs. I won't add live market prices or unprovided inputs.",
    "cost-planning-estimating":
      "I can work from supplied BOQ quantities and rates, while keeping a calculated subtotal distinct from a complete project estimate or cost plan.",
    "tender-quotation-evaluation":
      "A fair quotation review first aligns scope, specification, quantities, inclusions, exclusions and commercial terms; a conclusion needs comparable evidence.",
    "document-project-information-analysis":
      "I can review the extracted project information for relevant statements and possible gaps, while keeping extracted text distinct from verified project facts.",
    "risk-identification":
      "I can identify potential commercial and scope risks in the information provided, but won't treat a screening as a contractual or professional conclusion.",
    "quantity-measurement":
      "I can calculate supported quantities from explicit dimensions and a stated unit; I won't infer measurements or apply unstated trade rules.",
  };
  return `${prefix}${openings[intentId] || "I can help work through the QS task using the information and supported checks available."}`;
}

function educationResponse(intent, text) {
  const termResult = intent.termResult;
  if (termResult?.status === "curated-found") {
    const entry = termResult.entries[0];
    const markupComparison = text.match(/(\d+(?:\.\d+)?)\s*%\s*markup\b[\s\S]{0,50}?(\d+(?:\.\d+)?)\s*%\s*(?:profit\s+)?margin\b/i);
    if (markupComparison) {
      const markupPercent = Number(markupComparison[1]);
      const marginPercent = Number(markupComparison[2]);
      const marginResult = calculateRateWithMargin(100, marginPercent);
      if (Number.isFinite(markupPercent) && markupPercent >= 0 && marginResult.status === "calculated") {
        const markupPrice = 100 * (1 + markupPercent / 100);
        const equivalentMargin = markupPrice > 0 ? (markupPrice - 100) / markupPrice * 100 : 0;
        return {
          message: `Using a base cost of 100: a ${markupPercent}% markup gives a price of ${markupPrice.toFixed(2)} and a ${equivalentMargin.toFixed(2)}% gross margin. A ${marginPercent}% gross margin gives a price of ${marginResult.rate.toFixed(2)}. Markup is calculated on cost; margin is calculated as profit divided by selling price. This is an explanatory comparison and has not changed any rate-analysis inputs.\n\nSource: Thapello's local QS knowledge library; foundational editorial content, not independently verified against a named source.`,
          evidenceClass: "general-construction-knowledge",
          knowledgeEntryIds: [entry.id],
          knowledgeSource: "curated-local-library",
          verificationStatus: entry.verificationStatus,
          professionalReviewStatus: entry.professionalReviewStatus,
        };
      }
    }
    const details = [
      `**${entry.topic}**: ${entry.definition}`,
      `**Practical application**: ${entry.application}`,
      entry.example ? `**Example**: ${entry.example}` : null,
      entry.considerations
        ? `**Considerations**: ${Array.isArray(entry.considerations) ? entry.considerations.join(" ") : entry.considerations}`
        : null,
      `Source: Thapello's local QS knowledge library; foundational editorial content, not independently verified against a named source. Professional review is pending.`,
    ].filter(Boolean);
    return {
      message: details.join("\n\n"),
      evidenceClass: "general-construction-knowledge",
      knowledgeEntryIds: [entry.id],
      knowledgeSource: "curated-local-library",
      verificationStatus: entry.verificationStatus,
      professionalReviewStatus: entry.professionalReviewStatus,
    };
  }
  if (termResult?.status === "ambiguous") {
    const names = termResult.entries.map(({ term }) => term);
    return {
      message: `“${text.trim()}” could refer to ${names.join(" or ")}. Which meaning do you intend?`,
      followUp: "Is this about a BOQ/contract amount or a construction role?",
      evidenceClass: "ambiguous-terminology",
    };
  }

  if (termResult?.status === "partial-match") {
    return {
      message: `I found a possible glossary match, “${termResult.entries[0].term},” but the wording is not exact enough to choose it safely.`,
      followUp: "Could you give the full term or the project context?",
      evidenceClass: "ambiguous-terminology",
    };
  }

  const entry = termResult?.entries?.[0];
  if (!entry) {
    return {
      message:
        "I don't have a sufficiently specific local QS knowledge entry for that question, and I don't have live external research available here, so I won't guess.",
      followUp: "Could you name the QS term or provide the project context you want explained?",
      evidenceClass: "not-established",
    };
  }
  if (!entry.definition) {
    return {
      message: `I don't have a source-backed definition for “${entry.term}” in the local glossary. Its meaning or treatment may depend on the applicable contract, edition or project context.`,
      followUp:
        "Which contract or project context are you working with?",
      evidenceClass: entry.evidenceClass,
    };
  }

  if (entry.id === "bill-of-quantities") {
    return {
      message:
        `${entry.definition} In practice, a BOQ helps communicate the work to be priced and provides a structured basis for tender review and cost tracking. Entries commonly identify an item description, unit, quantity and pricing. For example, a masonry item can state the work description and measured unit so tenderers price the same scope. The measurement basis and contractual effect still depend on the project documents.`,
      evidenceClass: entry.evidenceClass,
    };
  }
  if (entry.id === "sans") {
    return {
      message: `${entry.definition} The local record contains no individual SANS publication, edition or clause, so it cannot establish a particular requirement or its applicability.`,
      evidenceClass: entry.evidenceClass,
    };
  }
  return {
    message: entry.definition,
    evidenceClass: entry.evidenceClass,
  };
}

function guidanceResponse(intentId, text, retrieval) {
  switch (intentId) {
    case "project-planning":
      return {
        message:
          "A useful starting sequence is to define the brief and site constraints, confirm the design and approval pathway, establish services and scope boundaries, then align procurement, programme and cost planning. The sequence should reflect the actual site and design rather than a generic house checklist.",
        followUp: "Do you have a current architectural plan for the project?",
        evidenceClass: "general-construction-knowledge",
      };
    case "construction-technical-explanation":
      return {
        message:
          "I can outline the general construction considerations, but the appropriate method depends on the element, specification, design and site conditions. For concrete work, for example, the review normally considers the specified mix/strength, formwork, reinforcement, access and placement, compaction, joints and curing; project requirements must come from the approved design and specification.",
        followUp: "Which element and project specification should I focus on?",
        evidenceClass: "general-construction-knowledge",
      };
    case "contract-commercial-management":
      return {
        message:
          "Contract administration depends on the specific form, edition, amendments and project particulars. I can help organize the question and identify what wording to review, but the local knowledge set does not verify contract clauses or establish a project-specific contractual conclusion.",
        followUp: "Which contract form and edition are involved?",
        evidenceClass: "not-source-verified",
      };
    case "value-engineering":
      return {
        message:
          "A value-engineering review can compare options against the project brief, required performance, whole-life considerations, programme and cost. Thapello does not yet have an integrated VE scoring or approval workflow, so I can help frame the comparison but won't rank or apply design changes.",
        followUp: "What project function or constraint should the options satisfy?",
        evidenceClass: "general-construction-knowledge",
      };
    case "research-source-questions": {
      const items = retrieval?.items || [];
      const families = items.filter((item) => item.type === "source-family");
      if (families.length > 0) {
        return {
          message:
            "The local registry identifies candidate source families only. It does not contain an indexed set of individual documents, verified editions or current legal requirements.",
          followUp: "Which specific document or requirement are you trying to check?",
          evidenceClass: "retrieved-unverified",
        };
      }
      return {
        message:
          "I can't confirm a current standard, regulation or contract clause from the local knowledge set because individual source documents are not indexed there.",
        followUp: "Which specific source or project requirement should I help you identify?",
        evidenceClass: "not-source-verified",
      };
    }
    case "professional-deliverable":
      return {
        message:
          "I can help draft a QS deliverable from the supplied project information and keep assumptions and evidence distinct. I won't represent a draft as approved or send it without the existing review and export controls.",
        followUp: "What deliverable and intended audience do you need?",
        evidenceClass: "user-supplied",
      };
    default:
      return {
        message:
          "I can help with QS explanations and supported project workflows, but I need to understand the outcome before choosing a task.",
        followUp: text.trim()
          ? "Are you looking for an explanation, a calculation, or a review of project information?"
          : "What outcome would you like to achieve?",
        evidenceClass: "not-established",
      };
  }
}

function taskResponse(intent, result, conversationContext, text) {
  if (!result) {
    return {
      message:
        "I couldn't select a supported QS workflow from that request, so I haven't assessed or changed project information.",
      followUp: "What specific outcome would you like help with?",
      evidenceClass: "not-established",
    };
  }

  if (result.status === "clarification-required") {
    if (intent?.clarificationKind === "contract-edition") {
      return {
        message: "I haven't searched for or interpreted a clause yet because its wording depends on the specific JBCC form and edition.",
        followUp: "Which JBCC contract form and edition/year should I use, and are there project amendments or particulars to consider?",
        evidenceClass: "intent-ambiguous",
      };
    }
    const candidates = result.understood?.candidateTasks || [];
    const labels = candidates.map(({ label }) => label).filter(Boolean);
    return {
      message: labels.length > 1
        ? `I can interpret this as ${labels.join(" or ")}. I haven't run either workflow yet.`
        : "I need to distinguish the outcome you want before choosing a QS workflow.",
      followUp: labels.length > 1
        ? `Which outcome do you want: ${labels.join(" or ")}?`
        : "Are you asking for an explanation, a project review, or a calculation?",
      evidenceClass: "intent-ambiguous",
    };
  }

  if (result.status === "unsupported" || result.capability?.coverage === "unsupported") {
    if (intent?.intentId === "tender-quotation-evaluation" ||
        result.understood?.taskId === "tender-analysis") {
      return {
        message:
          "I can outline a sound comparison approach, but the application does not yet normalize tender qualifications, reconcile tender arithmetic or make a recommendation. A defensible review would align scope, specification, quantities, inclusions/exclusions and commercial terms first.",
        followUp: "Do you want to organize the comparison inputs without ranking the tenderers?",
        evidenceClass: "not-established",
      };
    }
    return {
      message:
        "That operation is not available in the current QS workflows. I haven't performed it or changed the project.",
      followUp: "Would an explanation of the approach or a supported review help?",
      evidenceClass: "not-established",
    };
  }

  const taskId = result.understood?.taskId;
  if (intent?.followUpKind === "result-explanation") {
    if (taskId === "boq-pricing") {
      const pricing = result.results?.boqPricing?.pricing;
      return {
        message: pricing
          ? `The previous BOQ pricing assessment classified the supplied rows as ${pricing.classification}. It calculated ${pricing.confirmedGrandTotal !== null ? `a confirmed total of ${result.results.boqPricing.currency || ""} ${Number(pricing.confirmedGrandTotal).toFixed(2)}` : `a provisional subtotal of ${pricing.provisionalSubtotal ?? "not available"}`}. Outstanding rows and validation findings remain as reported; no rates were added.`
          : "The previous BOQ assessment did not contain a pricing calculation to explain.",
        evidenceClass: "calculated-or-assessed",
      };
    }
    if (taskId === "boq-review") {
      const findings = result.results?.boqReview?.findings || [];
      return {
        message: `The previous BOQ review returned ${findings.length} screening finding${findings.length === 1 ? "" : "s"}. These cover validation, possible exact duplicates and pricing status; they do not determine omitted scope and require QS review.`,
        evidenceClass: "task-assessment",
      };
    }
    const buildUp = result.results?.rateAnalysis?.rateBuildUp;
    const calculation = buildUp?.calculation;
    if (buildUp && calculation) {
      const componentLines = (calculation.components || []).map((component) =>
        `${component.description || component.category}: ${component.currency || calculation.currency || ""} ${Number(component.extendedAmount ?? component.extendedCost ?? component.total ?? 0).toFixed(2)}`
      );
      const hasFinalRate = typeof calculation.rate === "number" &&
        Number.isFinite(calculation.rate);
      const hasProvisionalRate = typeof calculation.provisionalRate === "number" &&
        Number.isFinite(calculation.provisionalRate);
      const total = hasFinalRate
        ? `${calculation.currency || ""} ${calculation.rate.toFixed(2)} per ${calculation.outputUnit || "unit not stated"}`
        : hasProvisionalRate
          ? `a provisional ${calculation.currency || ""} ${calculation.provisionalRate.toFixed(2)} per ${calculation.outputUnit || "unit not stated"}`
          : "no supported total rate is available";
      const qualification = hasFinalRate
        ? "The supplied inputs remain unverified."
        : hasProvisionalRate
          ? "This amount remains provisional and is not a confirmed rate; component applicability and pricing context remain qualified."
          : "Missing or unresolved inputs prevent a supported total; no value has been inferred.";
      return {
        message: `The previous build-up used these supplied components: ${componentLines.join("; ") || "no applicable component amounts were supplied"}. Its calculated result was ${total}. ${qualification}${buildUp.missingInformation?.length ? ` Outstanding information: ${buildUp.missingInformation.map(({ reason }) => reason).join("; ")}` : ""}`,
        evidenceClass: hasProvisionalRate && !hasFinalRate
          ? "provisional-calculation-from-user-supplied-inputs"
          : "calculated-from-user-supplied-inputs",
      };
    }
    return {
      message: "The previous rate assessment did not contain a supported component calculation to explain. No rate or component value has been inferred.",
      followUp: "Provide the item, unit, currency and component quantities and rates to prepare a supported build-up.",
      evidenceClass: "missing-information",
    };
  }
  if (
    intent?.followUpKind === "scope-reference" &&
    taskId === "boq-preparation"
  ) {
    const subject = text
      .replace(/^\s*(?:what about|add|include)\s+/i, "")
      .replace(/[?.!]+$/g, "")
      .trim();
    const key = `scope-reference:${normalize(subject)}`;
    const alreadyAsked = conversationContext.askedQuestionKeys?.includes(key);
    return {
      message: `Continuing the BOQ, I'll keep “${subject || "that item"}” as a candidate for scope review, not a confirmed item or measured quantity.`,
      followUp: alreadyAsked
        ? null
        : `Do you have current drawings or specifications for ${subject || "that item"}?`,
      followUpKey: alreadyAsked ? null : key,
      evidenceClass: "task-assessment",
    };
  }

  const taskIntentId = intent?.intentId === "follow-up"
    ? {
        "boq-preparation": "boq-preparation",
        "boq-review": "boq-review",
        "boq-pricing": "boq-pricing",
        "scope-assessment": "scope-assessment",
        "rate-analysis": "rate-analysis",
        "cost-estimating": "cost-planning-estimating",
        "cost-planning-control": "cost-planning-estimating",
        "tender-analysis": "tender-quotation-evaluation",
        "construction-document-review": "document-project-information-analysis",
        "quantity-measurement": "quantity-measurement",
        "commercial-cost-risk-review": "risk-identification",
      }[taskId]
    : intent?.intentId;
  const unavailable =
    intent?.followUpKind === "clarification-answer" &&
    /\b(?:don't have|do not have|not available|not sure|unknown)\b/i.test(text);
  const acknowledgement =
    intent?.followUpKind === "clarification-answer"
      ? unavailable
        ? "Thanks. I'll leave that detail unresolved and continue only with information already available."
        : "Thanks. I'll use the information you supplied for this conversation and keep any unconfirmed detail clearly qualified."
      : "";
  const taskOpeningText = taskOpening(
    taskIntentId || taskId,
    conversationContext?.projectInformation
  );
  const opening = [acknowledgement, taskOpeningText].filter(Boolean).join(" ");
  const next = nextQuestion(result, conversationContext);
  if (taskId === "scope-assessment") {
    const count = result.results?.scope?.suggestions?.length || 0;
    return {
      message:
        `${opening} The current review surfaced ${count} candidate scope item${count === 1 ? "" : "s"}. They are prompts for QS review, not a complete or contractually confirmed scope.`,
      evidenceClass: "task-assessment",
    };
  }

  if (taskId === "boq-review") {
    const findings = result.results?.boqReview?.findings || [];
    return {
      message: `${opening} I checked the supplied BOQ for contract validation issues, possible repeated items, and incomplete or provisional pricing. The findings are review cues; they do not certify the BOQ or establish omitted scope.`,
      ...(findings.length ? { followUp: `I found ${findings.length} item${findings.length === 1 ? "" : "s"} requiring attention; see the review details below.` } : {}),
      evidenceClass: "task-assessment",
    };
  }

  if (taskId === "boq-pricing") {
    const pricing = result.results?.boqPricing?.pricing;
    const totalLabel = pricing?.classification === "complete"
      ? `The supplied BOQ has a confirmed calculated total of ${pricing.currency || ""} ${Number(pricing.confirmedGrandTotal).toFixed(2)}.`
      : pricing?.provisionalSubtotal !== null && pricing?.provisionalSubtotal !== undefined
        ? `The known provisional subtotal is ${pricing.currency || ""} ${Number(pricing.provisionalSubtotal).toFixed(2)}; unresolved pricing remains outside a confirmed total.`
        : "A confirmed total is unavailable from the supplied BOQ pricing.";
    return {
      message: `${opening} ${totalLabel} No missing rates were inferred and no BOQ values were changed.`,
      evidenceClass: "task-assessment",
    };
  }

  if (taskId === "rate-analysis" && result.results?.rateAnalysis?.rateBuildUp) {
    const buildUp = result.results.rateAnalysis.rateBuildUp;
    const calculation = buildUp.calculation;
    const hasFinalRate = Number.isFinite(calculation?.rate);
    const hasProvisionalRate = Number.isFinite(calculation?.provisionalRate);
    const lineItems = (calculation?.components || []).map((component) =>
      `${component.description}: ${component.quantity ?? "?"} ${component.unit || "unit"}${component.baseQuantity !== null && component.baseQuantity !== component.quantity ? ` (base ${component.baseQuantity})` : ""} × ${component.currency || calculation.currency || "currency not supplied"} ${component.rate ?? "?"}/${component.rateUnit || "unit"} = ${component.extendedAmount === null ? "amount unavailable" : `${component.currency || calculation.currency || ""} ${component.extendedAmount.toFixed(2)}`}`
    );
    const categoryLines = (calculation?.componentTotals || [])
      .filter(({ amount }) => amount !== null)
      .map(({ category, currency, amount }) => `${category}: ${currency || calculation.currency || ""} ${amount.toFixed(2)}`);
    const rateLabel = hasFinalRate && calculation.currency
      ? `Calculated unit rate: ${calculation.currency} ${calculation.rate.toFixed(2)} per ${calculation.outputUnit || "unit not stated"}.`
      : hasProvisionalRate && calculation.currency
        ? `Provisional unit rate: ${calculation.currency} ${calculation.provisionalRate.toFixed(2)} per ${calculation.outputUnit || "unit not stated"}.`
        : "No total unit rate is available yet; I haven't inferred missing component amounts.";
    const marginDescription = buildUp.commercialBasis?.type === "markup-on-cost"
      ? `The stated ${buildUp.commercialBasis.percent}% markup is applied to cost; equivalent gross margin is ${Number(calculation.marginPercent || 0).toFixed(2)}% of selling price.`
      : calculation.marginProvided
        ? `Gross margin: ${calculation.marginPercent}% of selling price; selling rate uses base cost ÷ (1 − margin).`
        : "No overhead or profit percentage has been applied.";
    const unresolved = (calculation?.componentTotals || [])
      .filter(({ applicability }) => applicability === "unresolved")
      .map(({ category }) => category);
    const missing = buildUp.missingInformation?.map(({ reason }) => reason).filter(Boolean) || [];
    const followUpNeeds = [];
    if (!buildUp.context?.description) followUpNeeds.push("the work item description");
    if (!calculation?.outputUnit) followUpNeeds.push("the output measurement unit");
    if (!buildUp.context?.specification) followUpNeeds.push("the complete work specification");
    if (!(calculation?.components || []).length) {
      followUpNeeds.push(`component consumption and price for each applicable resource per 1 ${calculation?.outputUnit || "output unit"}`);
    }
    if (unresolved.length) followUpNeeds.push(`whether these categories apply or are not applicable: ${unresolved.join(", ")}`);
    if (!calculation?.currency) followUpNeeds.push("the component currency");
    if (!buildUp.context?.pricingDate || !buildUp.context?.location) {
      followUpNeeds.push("component price date and location, if you have them");
    }
    if (buildUp.context?.issues?.some((issue) => /source reference/i.test(issue))) {
      followUpNeeds.push("a source reference for the supplied prices, if available");
    }
    const followUp = hasFinalRate
      ? "Review the build-up and source inputs. What would you like to revise?"
      : `To continue, please provide ${followUpNeeds.length ? followUpNeeds.join("; ") : "any missing inputs identified above"}. Example material line: “50 bricks per m² at R3.50 each.” No default consumption or market price is assumed.`;
    return {
      message: [
        opening,
        `Work item: ${buildUp.context?.description || result.results.rateAnalysis.context?.description || "Rate analysis"}; output basis: 1 ${calculation?.outputUnit || "unit not yet supplied"}.`,
        lineItems.length ? `Component calculations: ${lineItems.join("; ")}.` : "No component inputs have been supplied yet.",
        categoryLines.length ? `Direct component subtotals: ${categoryLines.join("; ")}.` : null,
        Number.isFinite(calculation?.knownCostSubtotal)
          ? `Known direct cost subtotal: ${calculation.currency || "currency not supplied"} ${calculation.knownCostSubtotal.toFixed(2)} per ${calculation.outputQuantity} ${calculation.outputUnit || "output unit"}.`
          : null,
        marginDescription,
        rateLabel,
        unresolved.length ? `Applicability not yet confirmed for: ${unresolved.join(", ")}.` : null,
        buildUp.materialWastePercent !== null && buildUp.materialWastePercent !== undefined
          ? `User-specified material waste allowance: ${buildUp.materialWastePercent}%, applied to the stated material quantities.`
          : null,
        missing.length ? `Outstanding information: ${[...new Set(missing)].join("; ")}.` : null,
        buildUp.inputIssues?.length ? `Input issues: ${buildUp.inputIssues.join("; ")}.` : null,
        buildUp.errors?.length ? `Validation errors: ${buildUp.errors.join("; ")}.` : null,
        buildUp.assumptions?.length ? `Calculation basis: ${buildUp.assumptions.join(" ")}` : null,
        "Inputs and prices are user supplied and not independently verified; this is not a market benchmark.",
      ].filter(Boolean).join(" "),
      followUp,
      evidenceClass: hasFinalRate
        ? "calculated-from-user-supplied-inputs"
        : hasProvisionalRate
          ? "provisional-calculation-from-user-supplied-inputs"
          : "incomplete-user-supplied-rate-analysis",
    };
  }

  if (result.status === "request-information" && next) {
    return {
      message: opening,
      followUp: next.text,
      followUpKey: next.key,
      evidenceClass: "task-assessment",
    };
  }

  if (
    result.status === "request-information" &&
    !next &&
    Array.isArray(result.missingInformation) &&
    result.missingInformation.length > 0
  ) {
    return {
      message:
        `${opening} The remaining gaps have already been raised, so I'll keep them unresolved and proceed only with information you provide.`,
      evidenceClass: "task-assessment",
    };
  }

  if (result.status === "invalid-input") {
    return {
      message:
        "I couldn't continue the requested check because some supplied inputs did not meet the existing QS validation rules. No project values were changed.",
      evidenceClass: "task-assessment",
    };
  }

  return {
    message:
      `${opening} I’ve kept the detailed checks available below rather than turning every internal assessment field into the conversation.`,
    evidenceClass: "task-assessment",
  };
}

export function composeConversationalResponse({
  text,
  intent,
  result = null,
  conversationContext = {},
  retrieval,
} = {}) {
  if (!isObject(intent)) {
    throw new TypeError("intent must be an object");
  }
  if (typeof text !== "string") {
    throw new TypeError("text must be a string");
  }

  let response;
  if (intent.route === "education") {
    response = educationResponse(intent, text);
  } else if (intent.route === "guidance") {
    response = guidanceResponse(intent.intentId, text, retrieval);
  } else {
    response = taskResponse(intent, result, conversationContext, text);
  }

  return {
    ...response,
    intentId: intent.intentId || "unresolved",
    generationMode: "deterministic",
  };
}

export function retrieveConversationalKnowledge(text) {
  if (typeof text !== "string" || text.trim() === "") {
    throw new TypeError("text must be a non-empty string");
  }
  return {
    ...retrieveKnowledge({ query: text }),
    curatedQsKnowledge: searchQsKnowledge(text),
  };
}
