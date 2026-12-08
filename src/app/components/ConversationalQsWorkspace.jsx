"use client";

import { useEffect, useRef, useState } from "react";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { db } from "../lib/firebase";
import {
  buildConversationTitle,
  restoreConversationTurns,
  serializeConversationContext,
} from "../lib/conversations/conversationPersistence.js";
import { submitConversationRequest } from "../lib/intelligence/conversationQsService";
import { hasUsableExternalResearchSources, shouldAttemptConversationResearch } from "../lib/intelligence/conversationAssistant.js";
import { createAnalysedRateProposal, createConversationalBoqAction } from "../lib/boq/conversationalBoqAction";
import {
  adoptConfirmedProjectFacts,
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
import { statusDescription } from "../lib/intelligence/conversationStatus.js";

const STARTERS = [
  "Help me prepare a BOQ for a residential building.",
  "Assess the scope of work for my construction project.",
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

function ConversationResponse({
  turn,
  onHandoffConfirmedScope,
  onGuidedPreparationAction,
  onApplyBoqProposal,
}) {
  const response = turn.conversationResponse;
  if (!response) return null;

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
  activeConversationId = null,
  onConversationSaved = NOOP,
  projectId,
  projectContext,
  existingItems,
  existingSections,
  workflowContextId,
  documentContext,
  projectKey,
  onRequestExport,
  onConversationContextChange = NOOP,
  onConversationEntriesChange = NOOP,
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
  const [isLoadingConversation, setIsLoadingConversation] = useState(false);
  const [conversationLoadAttempt, setConversationLoadAttempt] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [modelUnavailable, setModelUnavailable] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const historyRef = useRef(null);
  const shouldAutoScrollRef = useRef(false);
  const attachmentUrlsRef = useRef(new Set());
  const turnSequenceRef = useRef(0);
  const conversationIdRef = useRef(null);
  const selectedConversationIdRef = useRef(activeConversationId);
  selectedConversationIdRef.current = activeConversationId;
  const nextMessageSequenceRef = useRef(0);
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
    const id = conversationIdRef.current;
    const uid = authenticatedUser?.uid;
    if (!id || !uid || id !== activeConversationId) return;
    updateDoc(doc(db, "conversations", id), {
      updatedAt: serverTimestamp(),
      conversationContext: serializeConversationContext(conversationContext),
    }).then(() => onConversationSaved(id)).catch((saveError) => {
      console.error(saveError);
      setError("Conversation details could not be saved. Your current session is still available; retry after checking your connection.");
    });
  }, [conversationContext, activeConversationId, authenticatedUser?.uid, onConversationSaved]);

  useEffect(() => {
    onConversationEntriesChange(turns.map(({ id, request: turnRequest }) => ({
      id,
      label: turnRequest?.trim() || "Conversation request",
    })));
  }, [turns, onConversationEntriesChange]);

  useEffect(() => {
    if (!activeConversationId) {
      if (conversationIdRef.current) {
        conversationIdRef.current = null;
        nextMessageSequenceRef.current = 0;
        setTurns([]);
        setConversationContext(createConversationContext());
        setError("");
      }
      setIsLoadingConversation(false);
      return undefined;
    }
    if (conversationIdRef.current === activeConversationId) return undefined;
    conversationIdRef.current = null;
    let cancelled = false;
    const restore = async () => {
      setIsLoadingConversation(true);
      setTurns([]);
      setConversationContext(createConversationContext());
      setError("");
      try {
        const parent = await getDoc(doc(db, "conversations", activeConversationId));
        if (!parent.exists() || parent.data().userId !== authenticatedUser?.uid) {
          throw new Error("This conversation is unavailable for the signed-in account.");
        }
        const messagesQuery = query(
          collection(db, "conversations", activeConversationId, "messages"),
          orderBy("sequence", "asc")
        );
        const messagesSnapshot = await getDocs(messagesQuery);
        if (cancelled) return;
        const messages = messagesSnapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() }));
        setTurns(restoreConversationTurns(messages));
        nextMessageSequenceRef.current = messages.reduce(
          (next, message) => Math.max(next, Number(message.sequence) + 1 || 0),
          0
        );
        setConversationContext(parent.data().conversationContext || createConversationContext());
        conversationIdRef.current = activeConversationId;
      } catch (restoreError) {
        if (cancelled) return;
        console.error(restoreError);
        setError("This conversation could not be opened. Check the connection or conversation access, then retry.");
      } finally {
        if (!cancelled) setIsLoadingConversation(false);
      }
    };
    restore();
    return () => { cancelled = true; };
  }, [activeConversationId, authenticatedUser?.uid, conversationLoadAttempt]);

  const persistConversationMessage = async ({ turnId, role, sequence, content, response, context, displayDetails, conversationId, sourceConversationId }) => {
    const uid = authenticatedUser?.uid;
    if (!uid || typeof content !== "string") return;
    if (content.length > 20000) throw new Error("This message is too long to save in conversation history.");
    let id = conversationId;
    const parentRef = id
      ? doc(db, "conversations", id)
      : doc(collection(db, "conversations"));
    if (!id) {
      id = parentRef.id;
      await setDoc(parentRef, {
        conversationId: id,
        userId: uid,
        title: buildConversationTitle(content),
        projectId: projectId || null,
        schemaVersion: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        conversationContext: serializeConversationContext(context),
      });
      if (selectedConversationIdRef.current === sourceConversationId) conversationIdRef.current = id;
      onConversationSaved(id, selectedConversationIdRef.current === sourceConversationId);
    }
    const message = {
      userId: uid,
      turnId,
      role,
      sequence,
      content,
      createdAt: serverTimestamp(),
      ...(role === "assistant" ? {
        followUp: typeof response?.followUp === "string" ? response.followUp.slice(0, 1000) : null,
        evidenceClass: typeof response?.evidenceClass === "string" ? response.evidenceClass.slice(0, 120) : "restored-conversation",
        displayDetails: serializeConversationContext(displayDetails),
      } : {}),
    };
    await setDoc(doc(db, "conversations", id, "messages", `${turnId}-${role}`), message);
    await updateDoc(parentRef, {
      updatedAt: serverTimestamp(),
      conversationContext: serializeConversationContext(context),
    });
    onConversationSaved(id, selectedConversationIdRef.current === sourceConversationId);
    return id;
  };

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
    if (isLoadingConversation) {
      setError("Wait for the selected conversation to finish loading before sending a message.");
      return;
    }
    if (!trimmed) {
      setError("Describe the quantity surveying task you want to perform.");
      inputRef.current?.focus();
      return;
    }

    setError("");
    setRequest("");
    setIsProcessing(true);
    const id = globalThis.crypto?.randomUUID?.() || `turn-${Date.now()}-${turnSequenceRef.current++}`;
    const messageSequence = nextMessageSequenceRef.current;
    nextMessageSequenceRef.current += 2;
    const sourceConversationId = activeConversationId;
    let turnConversationId = sourceConversationId;
    let userMessagePersisted = false;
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
      turnConversationId = await persistConversationMessage({
        turnId: id,
        role: "user",
        sequence: messageSequence,
        content: trimmed,
        context: conversationContext,
        conversationId: sourceConversationId,
        sourceConversationId,
      });
      userMessagePersisted = Boolean(turnConversationId);
    } catch (saveError) {
      console.error(saveError);
      setError("This conversation could not be saved. Your current session is still available; retry after checking your connection.");
    }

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
      let researchUnavailable = false;
      if (shouldAttemptConversationResearch(result.intent, trimmed)) {
        if (!authenticatedUser) {
          researchUnavailable = true;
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
            const hasUsableSources = research.ok && hasUsableExternalResearchSources(research.sources);
            researchUnavailable = !hasUsableSources;
            result.conversationResponse = {
              ...result.conversationResponse,
              message: [
                research.message || result.conversationResponse?.message,
                (result.internalKnowledge?.entries?.length || result.knowledgeRetrieval?.entries?.length)
                  ? "I retrieved the internal QS guidance separately and labelled its editorial status below."
                  : null,
              ].filter(Boolean).join(" "),
              evidenceClass: hasUsableSources ? "external-source-research-unverified" : "external-research-unavailable",
            };
          } catch {
            researchUnavailable = true;
            result.conversationResponse = {
              ...result.conversationResponse,
              message: "External research could not be reached. No research findings were produced; please try again later.",
              evidenceClass: "external-research-unavailable",
            };
          }
        }
      }
      if (authenticatedUser && !modelUnavailable && !researchUnavailable) {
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
        if (userMessagePersisted) try {
          await persistConversationMessage({
            turnId: id,
            role: "assistant",
            sequence: messageSequence + 1,
            content: reportResponse.message,
            response: reportResponse,
            context: result.conversationContext || conversationContext,
            conversationId: turnConversationId,
            sourceConversationId,
          });
        } catch (saveError) {
          console.error(saveError);
          setError("The response is available, but this conversation update could not be saved.");
        }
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
        if (userMessagePersisted) try {
          await persistConversationMessage({
            turnId: id,
            role: "assistant",
            sequence: messageSequence + 1,
            content: result.conversationResponse?.message || "",
            response: result.conversationResponse,
            context: result.conversationContext || conversationContext,
            displayDetails: {
              externalResearch: result.externalResearch,
              internalKnowledge: result.internalKnowledge,
              knowledgeRetrieval: result.knowledgeRetrieval,
              guidedPreparation,
            },
            conversationId: turnConversationId,
            sourceConversationId,
          });
        } catch (saveError) {
          console.error(saveError);
          setError("The response is available, but this conversation update could not be saved.");
        }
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
      if (userMessagePersisted) try {
        await persistConversationMessage({
          turnId: id,
          role: "assistant",
          sequence: messageSequence + 1,
          content: message,
          response: { evidenceClass: "processing-error" },
          context: conversationContext,
          conversationId: turnConversationId,
          sourceConversationId,
        });
      } catch (saveError) {
        console.error(saveError);
      }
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
                disabled={isProcessing || isLoadingConversation}
              >
                {starter}
              </button>
            ))}
          </div>
        )}
        {turns.map((turn) => (
          <div className="conversation-turn" id={`conversation-turn-${turn.id}`} key={turn.id}>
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
                onHandoffConfirmedScope={onHandoffConfirmedScope}
                onGuidedPreparationAction={handleGuidedPreparationAction}
                onApplyBoqProposal={onApplyBoqProposal}
              />
            ) : turn.result ? (
              <ConversationResponse
                turn={turn}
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
      {activeConversationId && !conversationIdRef.current && !isLoadingConversation && (
        <button type="button" className="button-quiet" onClick={() => setConversationLoadAttempt((attempt) => attempt + 1)}>
          Retry opening conversation
        </button>
      )}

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
          disabled={isProcessing || isLoadingConversation}
        />
        <button
          type="submit"
          className="button-primary"
          disabled={isProcessing || isLoadingConversation || request.trim().length === 0}
        >
          {isLoadingConversation ? "Loading conversation..." : isProcessing ? "Processing..." : "Submit request"}
        </button>
      </form>
    </section>
  );
}
