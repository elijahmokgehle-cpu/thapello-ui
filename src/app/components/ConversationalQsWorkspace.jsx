"use client";

import { useEffect, useRef, useState } from "react";
import { submitConversationRequest } from "../lib/intelligence/conversationQsService";
import { createAnalysedRateProposal, createConversationalBoqAction } from "../lib/boq/conversationalBoqAction";
import {
  adoptConfirmedProjectFacts,
  confirmProjectFact,
  createConversationContext,
} from "../lib/intelligence/conversationContinuity";
import { detectConversationExportFormats } from "../lib/intelligence/conversationExportFormats";
import { buildConversationReport } from "../lib/intelligence/conversationReportModel";
import {
  adoptGuidedPreparationContext,
  confirmGuidedPreparationStage,
  confirmGuidedPreparationAnswer,
  confirmGuidedPreparationSuggestion,
  createGuidedPreparationForIntent,
  confirmGuidedPreparationExistingValue,
  markGuidedPreparationNotApplicable,
  markGuidedPreparationUnknown,
  reconcileGuidedPreparationContext,
  reviseGuidedPreparationStage,
  skipGuidedPreparationQuestion,
  setGuidedPreparationFeedback,
  supersedeGuidedPreparationSession,
  updateGuidedPreparationAnswer,
} from "../lib/intelligence/guidedPreparation";
import {
  applyGuidedProjectStageToModel,
  confirmAndAdvanceProjectPreparation,
} from "../lib/intelligence/guidedProjectStages";
import { getConfirmedBoqScopeHandoff } from "../lib/boq/conversationScopeHandoff";
import GuidedPreparationCard from "./GuidedPreparationCard";
import { markGuidedConstructionForReview } from "../lib/intelligence/guidedConstruction.js";

const STARTERS = [
  "Help me prepare a BOQ for a residential building.",
  "Assess the scope of work for my construction project.",
  "Review the documents I uploaded.",
  "Review missing information in my project.",
  "Help me understand the requirements for a construction cost assessment.",
];

const NOOP = () => {};

function canonicalContext(value) {
  if (Array.isArray(value)) return value.map(canonicalContext);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value).sort().map((key) => [key, canonicalContext(value[key])])
    );
  }
  return value;
}

function modelContextForResult(result) {
  return {
    intent: {
      intentId: result.intent?.intentId,
      resolution: result.intent?.resolution,
    },
    conversationResponse: {
      message: result.conversationResponse?.message,
      followUp: result.conversationResponse?.followUp,
      evidenceClass: result.conversationResponse?.evidenceClass,
    },
    knowledgeRetrieval: result.internalKnowledge || result.knowledgeRetrieval,
    externalResearch: result.externalResearch,
    taskResult: result.taskResult ? {
      status: result.taskResult.status,
      understood: result.taskResult.understood,
      results: {
        rateAnalysis: result.taskResult.results?.rateAnalysis,
        boqPricing: result.taskResult.results?.boqPricing,
        boqReview: result.taskResult.results?.boqReview,
      },
    } : null,
  };
}

function guidedContextKey({ projectId, projectKey, workflowContextId, projectContext }) {
  return JSON.stringify(canonicalContext({
    projectId: projectId || null,
    projectKey: projectKey || null,
    workflowContextId: workflowContextId || null,
    projectContext: projectContext || {},
  }));
}

function guidedContext({ projectId, projectKey, workflowContextId, projectContext, projectValues }) {
  return {
    projectIdentity: projectId || null,
    projectSessionId: projectKey || null,
    boqVersionId: workflowContextId || null,
    projectValues: projectValues || {
      projectName: projectContext?.projectName ?? "",
      location: projectContext?.location ?? "",
      area: projectContext?.area ?? "",
      currency: projectContext?.currency ?? "",
      projectType: projectContext?.projectType ?? "",
      buildingCategory: projectContext?.buildingCategory ?? "",
      constructionMethod: projectContext?.constructionMethod ?? "",
      qualityLevel: projectContext?.qualityLevel ?? "",
      selectedBoqStructureId: projectContext?.selectedBoqStructureId ?? "",
      scopeDescription: projectContext?.scopeDescription ?? "",
    },
    projectContextKey: guidedContextKey({ projectId, projectKey, workflowContextId, projectContext }),
  };
}

function hasItems(value) {
  return Array.isArray(value) && value.length > 0;
}

function ResultSection({ title, items, renderItem }) {
  if (!hasItems(items)) return null;
  return (
    <section className="conversation-result__section">
      <h4>{title}</h4>
      <ul>
        {items.map((item, index) => (
          <li key={`${title}-${index}`}>
            {renderItem ? renderItem(item) : String(item)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ResultDetails({ result }) {
  if (!result) return null;

  const coverage = result.capability?.coverage;
  const unsupported =
    result.status === "unsupported" || coverage === "unsupported";
  const statusLabel =
    result.status === "request-information"
      ? "Information required"
      : result.status === "qualified"
        ? "Qualified assessment"
        : unsupported
          ? "Unsupported request"
          : result.status === "invalid-input"
            ? "Invalid input"
            : "Response";

  const questions = result.informationAssessment?.questions;
  const evidenceEntries = [
    ...(result.evidence?.userProvided || []),
    ...(result.evidence?.extractedDocuments || []),
    ...(result.evidence?.calculations || []),
    ...(result.evidence?.referenceRates || []),
  ];
  const documentFindings = result.documentReview?.findings || [];
  const documentStatements = (result.documentReview?.categories || [])
    .flatMap((category) =>
      (category.statements || []).map((statement) => ({
        ...statement,
        category: category.label,
      }))
    );
  const boqReviewFindings = result.results?.boqReview?.findings || [];
  const boqPricing = result.results?.boqPricing;
  const rateBuildUp = result.results?.rateAnalysis?.rateBuildUp;
  const rateCalculation = rateBuildUp?.calculation;
  const rateComponents = Array.isArray(rateCalculation?.components)
    ? rateCalculation.components
    : [];

  return (
    <article className="conversation-turn__response">
      <div className="conversation-result__header">
        <div>
          <span className="conversation-result__status">{statusLabel}</span>
          {result.understood?.label && (
            <h3>{result.understood.label}</h3>
          )}
        </div>
        {coverage && coverage !== "unavailable" && (
          <span className={`conversation-result__coverage conversation-result__coverage--${coverage}`}>
            {coverage} capability
          </span>
        )}
      </div>

      {unsupported && (
        <p className="conversation-result__notice">
          Thapello cannot perform this request yet. The existing deterministic
          QS capabilities and their limits are shown below.
        </p>
      )}

      {result.status === "qualified" && (
        <p className="conversation-result__notice">
          This is a provisional or qualified assessment, not a confirmed QS conclusion.
        </p>
      )}

      <ResultSection
        title="Work performed"
        items={result.workPerformed}
        renderItem={(item) =>
          typeof item === "string"
            ? item
            : `${item.description || item.capability || "Task assessment"}${item.status ? ` — ${item.status}` : ""}`
        }
      />

      <ResultSection
        title="Evidence and source records"
        items={evidenceEntries}
        renderItem={(item) =>
          typeof item === "string"
            ? item
            : `${item.description || item.label || item.kind || "Evidence"}${item.sourceReference ? ` — ${item.sourceReference}` : ""}${item.evidenceClass ? ` (${item.evidenceClass})` : ""}`
        }
      />

      <ResultSection
        title="Document findings"
        items={documentFindings}
        renderItem={(item) => {
          const sourceList = Array.isArray(item.sourceReferences)
            ? item.sourceReferences
                .map((source) =>
                  `${source.filename || "Unnamed document"}${source.sourceReference ? `, ${source.sourceReference}` : ""}`
                )
                .join("; ")
            : `${item.filename || "Unnamed document"}${item.sourceReference ? `, ${item.sourceReference}` : ""}`;
          return `${item.title || item.kind || "Document finding"} — ${sourceList}${
            item.evidenceStatus ? ` (${item.evidenceStatus})` : ""
          }${item.interpretation ? `. ${item.interpretation}` : ""}`;
        }}
      />

      <ResultSection
        title="Document statements"
        items={documentStatements}
        renderItem={(item) =>
          `${item.category || "Document statement"} — ${item.filename || "Unnamed document"}${
            item.sourceReference ? `, ${item.sourceReference}` : ""
          } (${item.evidenceStatus || "extracted-unverified"}): ${item.text}`
        }
      />

      <ResultSection
        title="BOQ review findings"
        items={boqReviewFindings}
        renderItem={(finding) =>
          `${finding.severity || "review"}: ${finding.message || finding.type}${finding.index !== undefined ? ` (item ${finding.index + 1})` : ""}`
        }
      />

      {boqPricing?.pricing && (
        <ResultSection
          title="BOQ pricing summary"
          items={[boqPricing.pricing]}
          renderItem={(pricing) => pricing.classification === "complete"
            ? `Confirmed calculated total: ${pricing.currency || ""} ${pricing.confirmedGrandTotal}`
            : pricing.provisionalSubtotal !== null && pricing.provisionalSubtotal !== undefined
              ? `Known provisional subtotal: ${pricing.currency || ""} ${pricing.provisionalSubtotal}; outstanding items prevent a confirmed total.`
              : `Confirmed total unavailable (${pricing.classification || "incomplete pricing"}).`}
        />
      )}

      {rateBuildUp && (
        <ResultSection
          title={`Supplied rate build-up${rateBuildUp.status ? ` · ${rateBuildUp.status}` : ""}`}
          items={rateComponents}
          renderItem={(component) =>
            `${component.category || "Component"}: ${component.description || "Unlabelled input"} — ${component.extendedAmount === null ? "amount unavailable" : `${component.currency || rateCalculation?.currency || ""} ${component.extendedAmount}`} (${component.status}; supplied and not independently verified)${component.sourceReference ? ` · ${component.sourceReference}` : ""}`
          }
        />
      )}

      {rateCalculation?.componentTotals && (
        <ResultSection
          title="Rate build-up component totals"
          items={rateCalculation.componentTotals.filter(({ amount }) => amount !== null)}
          renderItem={(component) =>
            `${component.category}: ${component.currency || rateCalculation.currency || ""} ${component.amount}`
          }
        />
      )}

      <ResultSection
        title="Missing information"
        items={result.missingInformation}
        renderItem={(item) => item.label || item.reason || item.field || String(item)}
      />

      <ResultSection
        title="Clarification questions"
        items={questions}
        renderItem={(item) =>
          typeof item === "string"
            ? item
            : `${item.question || item.label || item.fieldId}${item.why ? ` — ${item.why}` : ""}`
        }
      />

      <ResultSection
        title="Risks and warnings"
        items={result.risks}
        renderItem={(item) =>
          typeof item === "string"
            ? item
            : `${item.explanation || item.kind || "Risk"}${item.sourceReferences?.length ? " — source reference retained" : ""}`
        }
      />

      <ResultSection
        title="Limitations"
        items={[
          ...(result.limitations || []),
          ...(result.capability?.limitations || []),
        ]}
      />

      <ResultSection
        title="Next actions"
        items={result.nextActions}
      />

      {result.assumptions?.length > 0 && (
        <ResultSection
          title="Assumptions"
          items={result.assumptions}
          renderItem={(item) =>
            typeof item === "string"
              ? item
              : `${item.description || item.label || item.kind || "Assumption"}${item.sourceReference ? ` — ${item.sourceReference}` : ""}`
          }
        />
      )}
    </article>
  );
}

function statusDescription(status) {
  const labels = {
    "request-information": "Waiting for project details",
    qualified: "Provisional review",
    unsupported: "Workflow not available",
    "invalid-input": "Input needs correction",
    "clarification-required": "Clarification needed",
    "conversational-response": "Conversation",
  };
  return labels[status] || "In progress";
}

function ConversationResponse({
  turn,
  onConfirmProjectFact,
  onHandoffConfirmedScope,
  onGuidedPreparationAction,
  onApplyBoqProposal,
}) {
  const response = turn.conversationResponse;
  if (!response) return null;

  const facts = Object.entries(turn.projectFactLedger || {});
  const scopeHandoff = getConfirmedBoqScopeHandoff(turn);
  const boqProposal = turn.boqProposal;
  return (
    <article className="conversation-turn__response conversation-assistant-message">
      <p className="conversation-assistant-message__text">{response.message}</p>
      {response.followUp && (
        <p className="conversation-assistant-message__follow-up">
          {response.followUp}
        </p>
      )}
      {Array.isArray(turn.result?.externalResearch?.sources) && (
        <section className="conversation-research-sources" aria-label="External research sources">
          <h3>Published web sources</h3>
          <ul>
            {turn.result.externalResearch.sources.map((source, index) => (
              <li key={`${source.url}-${index}`}>
                <a href={source.url} target="_blank" rel="noopener noreferrer">
                  {source.title || source.publisher || "Open source"}
                </a>
                {source.publisher && <span> · {source.publisher}</span>}
                {source.publishedDate && <span> · Published {source.publishedDate}</span>}
                <p>{source.snippet}</p>
                <small>Retrieved {source.retrievedAt}; search result, not independently verified.</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {Array.isArray(turn.result?.internalKnowledge?.entries) && (
        <section className="conversation-internal-knowledge" aria-label="Internal QS knowledge">
          <h3>Internal QS knowledge</h3>
          <p>Kept separate from the external web search above. These local entries are editorial guidance, not independently verified professional references.</p>
          <ul>
            {turn.result.internalKnowledge.entries.map((entry) => (
              <li key={entry.id}>
                <strong>{entry.topic}</strong>
                <p>{entry.definition}</p>
                {entry.application && <p><strong>Application:</strong> {entry.application}</p>}
                {entry.example && <p><strong>Example:</strong> {entry.example}</p>}
                <small>
                  Entry {entry.id}; source {entry.source?.id || entry.source?.name || "not recorded"}; {entry.verificationStatus || "verification status unavailable"}; {entry.professionalReviewStatus || "professional review status unavailable"}.
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!turn.result?.internalKnowledge && Array.isArray(turn.result?.knowledgeRetrieval?.entries) && (
        <details className="conversation-context-details">
          <summary>Internal QS knowledge and source status</summary>
          <ul>
            {turn.result.knowledgeRetrieval.entries.map((entry) => (
              <li key={entry.id}>
                <strong>{entry.topic}</strong> · {entry.verificationStatus || "verification status unavailable"} · {entry.professionalReviewStatus || "professional review status unavailable"}
                <small>Entry {entry.id}; source {entry.source?.id || entry.source?.name || "not recorded"}{entry.source?.reference ? `; reference ${entry.source.reference}` : "; no named professional reference is recorded."}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
      {scopeHandoff && onHandoffConfirmedScope && (
        <button
          type="button"
          className="button-secondary"
          onClick={() => onHandoffConfirmedScope(scopeHandoff)}
        >
          Use confirmed scope in the BOQ workspace
        </button>
      )}
      {boqProposal && onApplyBoqProposal && (
        <section className="conversation-action-proposal" aria-label="BOQ change proposal">
          <p>
            {boqProposal.kind === "analysed-rate"
              ? `Calculated rate for item ${boqProposal.position}: ${boqProposal.currency} ${boqProposal.rate} per ${boqProposal.unit}. This is a deterministic calculation from supplied inputs, which have not been independently verified.`
              : boqProposal.kind === "add-catalogue-item"
                ? `Add this existing catalogue item to the BOQ with quantity unresolved: ${boqProposal.description} (${boqProposal.unit}).`
              : boqProposal.kind === "delete"
                ? `Remove BOQ item ${boqProposal.position}: ${boqProposal.snapshot.name || "Unnamed item"}?`
                : `Change item ${boqProposal.position} ${boqProposal.field === "name" ? "description" : boqProposal.field === "qty" ? "quantity" : "unit"} to “${boqProposal.changes?.qty ?? boqProposal.value}${boqProposal.changes?.unit ? ` ${boqProposal.changes.unit}` : ""}”?`}
          </p>
          <button type="button" className="button-secondary" onClick={() => onApplyBoqProposal(boqProposal)}>
            Confirm and apply to current draft
          </button>
        </section>
      )}
      {facts.length > 0 && (
        <details className="conversation-context-details">
          <summary>Project details used in this conversation</summary>
          <ul>
            {facts.map(([field, fact]) => (
              <li key={field}>
                <strong>{field.replace(/([a-z])([A-Z])/g, "$1 $2")}:</strong>{" "}
                {String(fact.value ?? "")}
                <span>
                  {" "}· {fact.source === "project-context" ? "project details" : "conversation"}
                  {" "}· {fact.status === "user-corrected"
                    ? "corrected by you"
                    : fact.status === "conflicting-user-statement"
                      ? "conflicting; needs confirmation"
                      : fact.userConfirmationStatus === "confirmed-by-user"
                        ? "confirmed by you; not independently verified"
                        : "supplied by you; not yet confirmed"}
                </span>
                {fact.userConfirmationStatus !== "confirmed-by-user" &&
                  fact.status !== "conflicting-user-statement" && (
                    <button
                      type="button"
                      className="button-quiet"
                      onClick={() => onConfirmProjectFact(field)}
                    >
                      Confirm for project use
                    </button>
                  )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {turn.result?.taskResult && (
        <details className="conversation-assessment-details">
          <summary>QS assessment details</summary>
          <ResultDetails result={turn.result.taskResult} />
        </details>
      )}
      {turn.guidedPreparation && (
        <GuidedPreparationCard
          session={turn.guidedPreparation}
          onAction={(action) => onGuidedPreparationAction(turn.id, action)}
        />
      )}
    </article>
  );
}

function DocumentFormatIcon({ format }) {
  const label = format === "pdf" ? "PDF" : format === "excel" ? "XLSX" : "FILE";
  return (
    <svg
      className="conversation-document-card__icon"
      viewBox="0 0 48 56"
      role="img"
      aria-label={`${label} document`}
    >
      <path d="M8 2h21l11 11v39a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" />
      <path d="M29 2v11h11" />
      <rect x="7" y="31" width="34" height="14" rx="2" />
      <text x="24" y="41" textAnchor="middle">{label}</text>
    </svg>
  );
}

function DocumentAttachmentCard({ artifact }) {
  const label = artifact.format === "excel" ? "Excel" : "PDF";
  return (
    <article className="conversation-document-card">
      <DocumentFormatIcon format={artifact.format} />
      <div className="conversation-document-card__details">
        <strong>{artifact.filename}</strong>
        <span>{label} document</span>
        {artifact.projectName && (
          <span>Project: {artifact.projectName}</span>
        )}
        <span className="conversation-document-card__status">Ready to download</span>
      </div>
      <a
        className="button-secondary"
        href={artifact.url}
        download={artifact.filename}
        aria-label={`Download ${artifact.filename}`}
      >
        Download {label}
      </a>
    </article>
  );
}

function DocumentExportResponse({ turn, onRequestFormat }) {
  const statusLabels = {
    processing: "Preparing export",
    "awaiting-acknowledgement": "Acknowledgement required",
    preview: "Draft preview",
    "needs-information": "Information required",
    ready: "Documents ready",
    partial: "Partial export",
    failed: "Export failed",
    cancelled: "Export cancelled",
  };
  const errors = turn.exportErrors || [];
  const attachments = turn.attachments || [];
  const report = turn.reportModel;
  const requestedFormats = (turn.exportFormats || [])
    .map((format) => format === "excel" ? "Excel" : "PDF")
    .join(" and ");
  const isAcknowledging = turn.status === "awaiting-acknowledgement";
  const availableFormats = turn.exportFormats?.length
    ? turn.exportFormats
    : ["pdf", "excel"];

  return (
    <article className="conversation-turn__response conversation-document-response">
      <div className="conversation-result__header">
        <div>
          <span className="conversation-result__status">
            {statusLabels[turn.status] || "Document delivery"}
          </span>
          <h3>{report?.title || "Document delivery"}</h3>
        </div>
        <span className="conversation-result__coverage">
          {requestedFormats || "Review before export"}
        </span>
      </div>
      {turn.conversationResponse?.message && (
        <p role="status">{turn.conversationResponse.message}</p>
      )}
      {turn.status === "processing" && (
        <p role="status">Preparing a preview from the current project and QS information.</p>
      )}
      {isAcknowledging && (
        <p role="status">
          Review the preview and accept the export acknowledgement. A file will
          appear here only after generation succeeds.
        </p>
      )}
      {turn.status === "ready" && (
        <p role="status">
          The document was generated from this preview using Thapello&apos;s
          existing PDF or Excel utilities.
        </p>
      )}
      {turn.includeRateAnalysisNotice && (
        <p className="conversation-result__notice">
          The existing export is a BOQ report with item rates and totals; it
          does not create a separate detailed component rate-build-up report.
        </p>
      )}
      {turn.status === "partial" && (
        <p role="status">
          Available files are attached below. The failed format is identified
          with its reason.
        </p>
      )}
      {turn.status === "cancelled" && (
        <p role="status">No document was generated or downloaded.</p>
      )}
      {report?.sections?.map((reportSection) => (
        <details
          className="conversation-report-preview__section"
          key={reportSection.title}
        >
          <summary>
            {reportSection.title} · {reportSection.items.length}
          </summary>
          <ul>
            {reportSection.items.slice(0, 5).map((entry, index) => (
              <li key={`${reportSection.title}-${index}`}>
                <strong>{entry.label}</strong>: {entry.value}
                {(entry.evidenceClass || entry.verificationStatus || entry.sourceReference) && (
                  <small>
                    {[
                      entry.evidenceClass,
                      entry.userConfirmationStatus,
                      entry.verificationStatus,
                      entry.sourceReference,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                )}
              </li>
            ))}
          </ul>
          {reportSection.items.length > 5 && (
            <p>
              Preview shows 5 of {reportSection.items.length} entries. Exported
              files include the complete section.
            </p>
          )}
        </details>
      ))}
      {report?.limitations?.length > 0 && (
        <details className="conversation-report-preview__section">
          <summary>Limitations and review notes · {report.limitations.length}</summary>
          <ul>
            {report.limitations.map((limitation, index) => (
              <li key={`report-limitation-${index}`}>{limitation}</li>
            ))}
          </ul>
        </details>
      )}
      {report?.available &&
        !isAcknowledging &&
        ["preview", "cancelled", "failed", "partial"].includes(turn.status) && (
        <div className="conversation-report-preview__actions">
          {availableFormats.map((format) => {
            const label = format === "excel" ? "Excel" : "PDF";
            return (
              <button
                type="button"
                className="button-secondary"
                key={format}
                disabled={turn.status === "processing"}
                onClick={() => onRequestFormat(turn.id, [format])}
              >
                Review and export {label}
              </button>
            );
          })}
          {turn.exportFormats?.length > 1 && (
            <button
              type="button"
              className="button-primary"
              disabled={turn.status === "processing"}
              onClick={() => onRequestFormat(turn.id, turn.exportFormats)}
            >
              Review and export both
            </button>
          )}
        </div>
      )}
      {turn.error && <p className="conversation-workspace__error" role="alert">{turn.error}</p>}
      {errors.map((error, index) => (
        <p className="conversation-workspace__error" role="alert" key={`${error.format}-${index}`}>
          {error.format === "excel" ? "Excel" : error.format === "pdf" ? "PDF" : "Document"} export failed: {error.message}
        </p>
      ))}
      {attachments.length > 0 && (
        <div className="conversation-document-cards" aria-label="Generated documents">
          {attachments.map((artifact) => (
            <DocumentAttachmentCard
              key={`${artifact.format}-${artifact.filename}`}
              artifact={artifact}
            />
          ))}
        </div>
      )}
    </article>
  );
}

export default function ConversationalQsWorkspace({
  authenticatedUser,
  projectId,
  projectContext,
  existingItems,
  existingSections,
  workflowContextId,
  documentContext,
  projectKey,
  onRequestExport,
  onConversationContextChange = NOOP,
  onOpenBoqWorkspace,
  onHandoffConfirmedScope,
  onGuidedProjectStageConfirmed,
  onGuidedBoqHandoff,
  onApplyBoqProposal,
}) {
  const [request, setRequest] = useState("");
  const [turns, setTurns] = useState([]);
  const [conversationContext, setConversationContext] = useState(() =>
    createConversationContext()
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [modelUnavailable, setModelUnavailable] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const historyRef = useRef(null);
  const shouldAutoScrollRef = useRef(false);
  const attachmentUrlsRef = useRef(new Set());
  const turnSequenceRef = useRef(0);
  const previousProjectKey = useRef(projectKey);
  const preparationContext = guidedContext({
    projectId,
    projectKey,
    workflowContextId,
    projectContext,
  });
  const preparationContextKey = preparationContext.projectContextKey;

  useEffect(() => () => {
    for (const url of attachmentUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    attachmentUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    onConversationContextChange(conversationContext);
  }, [conversationContext, onConversationContextChange]);

  useEffect(() => {
    if (previousProjectKey.current !== projectKey) {
      previousProjectKey.current = projectKey;
      for (const url of attachmentUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      attachmentUrlsRef.current.clear();
      setTurns([]);
      setConversationContext(createConversationContext());
      setRequest("");
      setError("");
    }
  }, [projectKey]);

  useEffect(() => {
    setTurns((current) => current.map((turn) => {
      if (!turn.guidedPreparation) return turn;
      const nextPreparation = reconcileGuidedPreparationContext(
        turn.guidedPreparation,
        preparationContext
      );
      return nextPreparation === turn.guidedPreparation
        ? turn
        : { ...turn, guidedPreparation: nextPreparation };
    }));
  // The canonical key avoids invalidating a preparation on object identity alone.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preparationContextKey]);

  useEffect(() => {
    if (!shouldAutoScrollRef.current || turns.length === 0) return undefined;

    const newestTurn = turns[turns.length - 1];
    const frame = window.requestAnimationFrame(() => {
      if (!shouldAutoScrollRef.current || !historyRef.current) return;
      historyRef.current.scrollTo({
        top: historyRef.current.scrollHeight,
        behavior: "smooth",
      });
      if (
        !isProcessing &&
        newestTurn.status !== "processing" &&
        newestTurn.status !== "awaiting-acknowledgement"
      ) {
        shouldAutoScrollRef.current = false;
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [turns, isProcessing]);

  const submitRequest = async (text) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Describe the quantity surveying task you want to perform.");
      inputRef.current?.focus();
      return;
    }

    setError("");
    setRequest("");
    setIsProcessing(true);
    const id = `turn-${turnSequenceRef.current++}`;
    const exportFormats = detectConversationExportFormats(trimmed);
    shouldAutoScrollRef.current = true;
    setTurns((current) => [
      ...current,
      {
        id,
        request: trimmed,
        result: null,
        status: "processing",
        exportFormats,
        includeRateAnalysisNotice:
          /\b(?:rate analysis|rate build[- ]?up)\b/i.test(trimmed),
        exportErrors: [],
        attachments: [],
      },
    ]);

    try {
      await Promise.resolve();
      const result = submitConversationRequest({
        text: trimmed,
        projectContext,
        existingItems,
        existingSections,
        workflowContextId,
        documentContext,
        conversationContext,
      });
      const proposalContext = {
        projectSessionId: projectKey,
        projectId,
        workflowContextId,
      };
      const boqProposal = createConversationalBoqAction(trimmed, existingItems, proposalContext) ||
        createAnalysedRateProposal(result, proposalContext);
      if (result.intent?.intentId === "research-source-questions" &&
          result.intent?.resolution === "external-research-request") {
        if (!authenticatedUser) {
          result.conversationResponse = {
            ...result.conversationResponse,
            message: "External research requires a signed-in account. No external search was performed.",
            evidenceClass: "external-research-unavailable",
          };
        } else {
          try {
            const idToken = await authenticatedUser.getIdToken();
            const response = await fetch("/api/research", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${idToken}`,
              },
              body: JSON.stringify({
                query: trimmed,
                location: projectContext?.location || "",
              }),
            });
            const research = await response.json();
            result.externalResearch = research;
            result.conversationResponse = {
              ...result.conversationResponse,
              message: [
                research.message || result.conversationResponse?.message,
                result.internalKnowledge
                  ? "I retrieved the internal QS guidance separately and labelled its editorial status below."
                  : null,
              ].filter(Boolean).join(" "),
              evidenceClass: research.ok ? "external-source-research-unverified" : "external-research-unavailable",
            };
          } catch {
            result.conversationResponse = {
              ...result.conversationResponse,
              message: "External research could not be reached. No research findings were produced; please try again later.",
              evidenceClass: "external-research-unavailable",
            };
          }
        }
      }
      if (authenticatedUser && !modelUnavailable) {
        try {
          const idToken = await authenticatedUser.getIdToken();
          const modelResponse = await fetch("/api/intelligence", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({
              request: trimmed,
              localResult: modelContextForResult(result),
            }),
          });
          const modelPayload = await modelResponse.json();
          if (modelPayload?.code === "model-not-configured") setModelUnavailable(true);
          if (modelResponse.ok && modelPayload?.ok && modelPayload.assistantResponse?.message) {
            result.modelResponse = modelPayload.assistantResponse;
            result.conversationResponse = {
              ...result.conversationResponse,
              message: modelPayload.assistantResponse.message,
              followUp: modelPayload.assistantResponse.followUp || result.conversationResponse?.followUp,
            };
          }
        } catch {
          // Keep the validated local QS response when model configuration or access fails.
        }
      }
      const guidedPreparation = createGuidedPreparationForIntent(
        result.intent,
        preparationContext
      );
      if (result.conversationContext) {
        setConversationContext(result.conversationContext);
      }
      const reportModel = buildConversationReport({
        text: trimmed,
        projectContext,
        existingItems,
        existingSections,
        workflowContextId,
        documentContext,
        conversationContext: result.conversationContext || conversationContext,
        result,
        exportFormats,
      });
      if (reportModel) {
        const reportResponse = {
          message: reportModel.summary,
          followUp: reportModel.followUp,
          evidenceClass: reportModel.available
            ? "deterministic-project-report"
            : "missing-information",
          intentId: result.intent?.intentId || "professional-deliverable",
          generationMode: "deterministic",
        };
        setTurns((current) =>
          current.map((turn) =>
            turn.id === id
              ? {
                  ...turn,
                  result,
                  reportModel,
                  conversationResponse: reportResponse,
                  projectFactLedger:
                    result.conversationContext?.projectFactLedger || {},
                  status: reportModel.available ? "preview" : "needs-information",
                }
              : turn
          )
        );
        return;
      }

        setTurns((current) => current.map((turn) => {
          if (turn.id === id) {
            return {
              ...turn,
              result,
              conversationResponse: result.conversationResponse,
                  boqProposal,
              guidedPreparation,
              projectFactLedger: result.conversationContext?.projectFactLedger || {},
              status: "ready",
            };
          }
          const priorPreparation = turn.guidedPreparation;
          if (
            guidedPreparation &&
            ["in-progress", "complete"].includes(priorPreparation?.status)
          ) {
            return {
              ...turn,
              guidedPreparation: supersedeGuidedPreparationSession(priorPreparation),
            };
          }
          return turn;
        }));
    } catch (processingError) {
      const message =
        processingError instanceof Error
          ? `Unable to process the request: ${processingError.message}`
          : "Unable to process the request.";
      setTurns((current) =>
        current.map((turn) =>
          turn.id === id
            ? { ...turn, status: "failed", error: message }
            : turn
        )
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const requestReportExport = async (turnId, formats) => {
    const turn = turns.find((entry) => entry.id === turnId);
    if (!turn?.reportModel?.available || !Array.isArray(formats) || formats.length === 0) {
      return;
    }

    setTurns((current) =>
      current.map((entry) =>
        entry.id === turnId
          ? {
              ...entry,
              exportFormats: formats,
              exportErrors: [],
              status: "awaiting-acknowledgement",
            }
          : entry
      )
    );

    try {
      const exportResult = onRequestExport
        ? await onRequestExport(formats, turn.reportModel)
        : {
            artifacts: [],
            errors: [{
              format: "document",
              message: "Document export is unavailable in this workspace.",
            }],
            cancelled: false,
          };
      const exportErrors = Array.isArray(exportResult?.errors)
        ? exportResult.errors
        : [];
      const artifacts = Array.isArray(exportResult?.artifacts)
        ? exportResult.artifacts
        : [];
      const attachments = artifacts.map((artifact) => {
        if (!(artifact.blob instanceof Blob) || !artifact.filename) {
          throw new Error("The document generator returned an invalid attachment.");
        }
        const url = URL.createObjectURL(artifact.blob);
        attachmentUrlsRef.current.add(url);
        return { ...artifact, url };
      });
      const status = exportResult?.cancelled
        ? "cancelled"
        : attachments.length > 0 && exportErrors.length > 0
          ? "partial"
          : attachments.length > 0
            ? "ready"
            : "failed";
      setTurns((current) =>
        current.map((entry) =>
          entry.id === turnId
            ? {
                ...entry,
                status,
                exportErrors,
                attachments: [...(entry.attachments || []), ...attachments],
              }
            : entry
        )
      );
    } catch (exportError) {
      setTurns((current) =>
        current.map((entry) =>
          entry.id === turnId
            ? {
                ...entry,
                status: "failed",
                error:
                  exportError instanceof Error
                    ? exportError.message
                    : "The document could not be generated.",
              }
            : entry
        )
      );
    }
  };

  const clearConversation = () => {
    for (const url of attachmentUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    attachmentUrlsRef.current.clear();
    setTurns([]);
    setConversationContext(createConversationContext());
    setRequest("");
    setError("");
  };

  const handleConfirmProjectFact = (field) => {
    const updatedContext = confirmProjectFact(conversationContext, field);
    setConversationContext(updatedContext);
    setTurns((current) =>
      current.map((turn) => ({
        ...turn,
        projectFactLedger: {
          ...(turn.projectFactLedger || {}),
          [field]: updatedContext.projectFactLedger[field],
        },
      }))
    );
  };

  const handleGuidedPreparationAction = (turnId, action) => {
    const targetTurn = turns.find((turn) => turn.id === turnId);
    const targetSession = targetTurn?.guidedPreparation;
    if (!targetSession || targetSession.sessionId !== action.sessionId) return;
    const contextChecked = reconcileGuidedPreparationContext(targetSession, preparationContext);
    if (contextChecked !== targetSession) {
      setTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, guidedPreparation: contextChecked }
        : turn
      ));
      return;
    }

    if (action.type === "confirm-stage") {
      const stageId = targetSession.currentStageId;
      const parameters = { sessionId: action.sessionId, cardId: action.cardId };
      const validationState = confirmGuidedPreparationStage(targetSession, parameters);
      if (validationState.stages[stageId]?.status !== "complete") {
        setTurns((current) => current.map((turn) => turn.id === turnId
          ? { ...turn, guidedPreparation: validationState }
          : turn
        ));
        return;
      }

      let nextSession = targetSession;
      if (["project-details", "project-profile"].includes(stageId)) {
        const activeCard = targetSession.cards.find(({ cardId }) => cardId === action.cardId);
        const applyResult = onGuidedProjectStageConfirmed?.({
          sessionContext: targetSession.context,
          stageId,
          questions: activeCard?.questions || [],
        });
        if (!applyResult?.ok) {
          const message = applyResult?.message || "Project information was not changed. Review the current project and try again.";
          const rejected = {
            ...targetSession,
            feedback: message,
          };
          setTurns((current) => current.map((turn) => turn.id === turnId
            ? { ...turn, guidedPreparation: rejected }
            : turn
          ));
          return;
        }
        const updatedContext = guidedContext({
          projectId,
          projectKey,
          workflowContextId,
          projectContext: { ...projectContext, ...applyResult.projectValues },
          projectValues: applyResult.projectValues,
        });
        nextSession = adoptGuidedPreparationContext(targetSession, updatedContext);
        setConversationContext((current) => adoptConfirmedProjectFacts(current, {
          projectSnapshot: applyResult.projectValues,
          confirmedValues: applyResult.confirmedValues,
          sourceReference: `guided-preparation:${action.sessionId}:${action.cardId}`,
        }));
      }

      nextSession = confirmAndAdvanceProjectPreparation(nextSession, parameters);
      if (stageId === "boq-handoff" && nextSession.context.handoffConfirmed) {
        const handoffResult = onGuidedBoqHandoff?.({
          sessionContext: targetSession.context,
          constructionSelections: targetSession.context.constructionSelections,
          rateChoice: targetSession.context.rateChoice,
        });
        if (!handoffResult?.ok) {
          const retryable = {
            ...targetSession,
            feedback: handoffResult?.message || "The BOQ handoff could not be prepared. Review the active project and try again.",
          };
          setTurns((current) => current.map((turn) => turn.id === turnId
            ? { ...turn, guidedPreparation: retryable }
            : turn
          ));
          return;
        }
        nextSession = setGuidedPreparationFeedback(
          nextSession,
          handoffResult.message || "The BOQ workspace is ready for review."
        );
      }
      if (["construction-categories", "construction-specifications"].includes(stageId)) {
        setConversationContext((current) => ({
          ...current,
          guidedConstruction: nextSession.context.constructionSelections || current.guidedConstruction,
        }));
      }
      setTurns((current) => current.map((turn) => turn.id === turnId
        ? { ...turn, guidedPreparation: nextSession }
        : turn
      ));
      return;
    }

    if (action.type === "revise-stage") {
      const revised = reviseGuidedPreparationStage(targetSession, action.stageId);
      if (revised === targetSession) return;
      if (["project-details", "project-profile", "construction-categories"].includes(action.stageId)) {
        setConversationContext((current) => ({
          ...current,
          guidedConstruction: markGuidedConstructionForReview(
            current.guidedConstruction,
            `${action.stageId}-revised`
          ),
        }));
      }
      setTurns((current) => current.map((turn) =>
        turn.id === turnId && turn.guidedPreparation?.sessionId === action.sessionId
          ? { ...turn, guidedPreparation: revised }
          : turn
      ));
      return;
    }

    setTurns((current) => current.map((turn) => {
      const session = turn.guidedPreparation;
      if (!session || turn.id !== turnId || session.sessionId !== action.sessionId) return turn;
      const contextChecked = reconcileGuidedPreparationContext(session, preparationContext);
      if (contextChecked !== session) {
        return { ...turn, guidedPreparation: contextChecked };
      }
      const parameters = {
        sessionId: action.sessionId,
        cardId: action.cardId,
        questionId: action.questionId,
        value: action.value,
      };
      let nextSession = session;
      switch (action.type) {
        case "answer":
          nextSession = updateGuidedPreparationAnswer(session, parameters);
          break;
        case "skip":
          nextSession = skipGuidedPreparationQuestion(session, parameters);
          break;
        case "not-applicable":
          nextSession = markGuidedPreparationNotApplicable(session, parameters);
          break;
        case "confirm-suggestion":
          nextSession = confirmGuidedPreparationSuggestion(session, parameters);
          break;
        case "confirm-existing":
          nextSession = confirmGuidedPreparationExistingValue(session, parameters);
          break;
        case "unknown":
          nextSession = markGuidedPreparationUnknown(session, parameters);
          break;
        case "confirm-answer":
          nextSession = confirmGuidedPreparationAnswer(session, parameters);
          break;
        default:
          return turn;
      }
      return nextSession === session
        ? turn
        : { ...turn, guidedPreparation: nextSession };
    }));
  };

  return (
    <section className="conversation-workspace" aria-labelledby="conversation-title">
      <div className="conversation-workspace__heading">
        <div>
          <span className="section-kicker">Thapello / QS conversation</span>
          <h2 id="conversation-title">What would you like to do?</h2>
        </div>
        {turns.length > 0 && (
          <button type="button" className="button-quiet" onClick={clearConversation}>
            New conversation
          </button>
        )}
      </div>
      <p className="conversation-workspace__intro">
        Ask a QS question or describe a project task. Replies use available
        QS knowledge and checks; model-assisted responses are used when configured.
      </p>
      {conversationContext.taskId && (
        <div className="conversation-task-state" aria-live="polite">
          <div>
            <span>Active QS task</span>
            <strong>{conversationContext.taskLabel || conversationContext.taskId}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{statusDescription(conversationContext.latestStatus)}</strong>
          </div>
          {conversationContext.outstandingQuestions.length > 0 && (
            <div>
              <span>Outstanding clarifications</span>
              <strong>{conversationContext.outstandingQuestions.length}</strong>
            </div>
          )}
          {onOpenBoqWorkspace && (
            <button
              type="button"
              className="button-secondary"
              onClick={onOpenBoqWorkspace}
            >
              Open optional BOQ workspace
            </button>
          )}
        </div>
      )}
      {documentContext && (
        <p className="conversation-document-context" role="status">
          Document context: {({
            "not-supplied": "no documents supplied",
            processing: "documents still processing",
            available: "extracted evidence available for review",
            "partially-extracted": "partially extracted evidence available",
            "rejected-or-failed": "documents rejected or failed",
            "no-usable-evidence": "no usable document evidence",
            failed: "document processing failed",
          })[documentContext.status] || "document state unknown"}
          {Array.isArray(documentContext.documents) && documentContext.documents.length > 0
            ? ` (${documentContext.documents.length} document${documentContext.documents.length === 1 ? "" : "s"})`
            : ""}
        </p>
      )}

      <div
        className={`conversation-history${turns.length === 0 ? " conversation-history--empty" : ""}`}
        ref={historyRef}
        role={turns.length > 0 ? "log" : undefined}
        aria-label="Conversation history"
        aria-live={turns.length > 0 ? "polite" : "off"}
        aria-relevant="additions text"
        onWheel={(event) => {
          if (event.deltaY < 0) shouldAutoScrollRef.current = false;
        }}
        onTouchStart={() => {
          shouldAutoScrollRef.current = false;
        }}
        onPointerDown={() => {
          shouldAutoScrollRef.current = false;
        }}
        onKeyDown={(event) => {
          if (["ArrowUp", "Home", "PageUp"].includes(event.key)) {
            shouldAutoScrollRef.current = false;
          }
        }}
        tabIndex={turns.length > 0 ? 0 : undefined}
      >
        {turns.length === 0 && (
          <div className="conversation-starters" aria-label="Suggested requests">
            {STARTERS.map((starter) => (
              <button
                type="button"
                key={starter}
                onClick={() => void submitRequest(starter)}
                disabled={isProcessing}
              >
                {starter}
              </button>
            ))}
          </div>
        )}
        {turns.map((turn) => (
          <div className="conversation-turn" key={turn.id}>
            <article className="conversation-turn__user">
              <span>You</span>
              <p>{turn.request}</p>
            </article>
            {turn.reportModel || turn.exportFormats.length > 0 ? (
              <DocumentExportResponse
                turn={turn}
                onRequestFormat={requestReportExport}
              />
            ) : turn.error ? (
              <article className="conversation-turn__response" role="alert">
                <span className="conversation-result__status">Response unavailable</span>
                <p className="conversation-workspace__error">{turn.error}</p>
              </article>
            ) : turn.conversationResponse ? (
              <ConversationResponse
                turn={turn}
                onConfirmProjectFact={handleConfirmProjectFact}
                onHandoffConfirmedScope={onHandoffConfirmedScope}
                onGuidedPreparationAction={handleGuidedPreparationAction}
                onApplyBoqProposal={onApplyBoqProposal}
              />
            ) : turn.result ? (
              <ConversationResponse
                turn={turn}
                onConfirmProjectFact={handleConfirmProjectFact}
                onHandoffConfirmedScope={onHandoffConfirmedScope}
                onGuidedPreparationAction={handleGuidedPreparationAction}
                onApplyBoqProposal={onApplyBoqProposal}
              />
            ) : (
              <article className="conversation-turn__response" role="status">
                <span className="conversation-result__status">Preparing a response</span>
                <p className="conversation-workspace__loading">
                  Checking the request against this conversation and the available QS workflows…
                </p>
              </article>
            )}
          </div>
        ))}
      </div>

      {error && <p className="conversation-workspace__error" role="alert">{error}</p>}

      <form
        className="conversation-workspace__form"
        onSubmit={(event) => {
          event.preventDefault();
          void submitRequest(request);
        }}
      >
        <label htmlFor="conversation-request">Your QS request</label>
        <textarea
          ref={inputRef}
          id="conversation-request"
          value={request}
          onChange={(event) => setRequest(event.target.value)}
          placeholder="Example: Help me prepare a BOQ for a residential building."
          rows={3}
          disabled={isProcessing}
        />
        <button
          type="submit"
          className="button-primary"
          disabled={isProcessing || request.trim().length === 0}
        >
          {isProcessing ? "Processing..." : "Submit request"}
        </button>
      </form>
    </section>
  );
}
