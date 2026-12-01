"use client";

import { useEffect, useRef, useState } from "react";
import { submitConversationRequest } from "../lib/intelligence/conversationQsService";
import { createConversationContext } from "../lib/intelligence/conversationContinuity";

const STARTERS = [
  "Help me prepare a BOQ for a residential building.",
  "Assess the scope of work for my construction project.",
  "Review the documents I uploaded.",
  "Review missing information in my project.",
  "Help me understand the requirements for a construction cost assessment.",
];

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

export default function ConversationalQsWorkspace({
  projectContext,
  existingItems,
  documentContext,
  projectKey,
}) {
  const [request, setRequest] = useState("");
  const [turns, setTurns] = useState([]);
  const [conversationContext, setConversationContext] = useState(() =>
    createConversationContext()
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const previousProjectKey = useRef(projectKey);

  useEffect(() => {
    if (previousProjectKey.current !== projectKey) {
      previousProjectKey.current = projectKey;
      setTurns([]);
      setConversationContext(createConversationContext());
      setRequest("");
      setError("");
    }
  }, [projectKey]);

  const submitRequest = async (text) => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Describe the quantity surveying task you want to perform.");
      inputRef.current?.focus();
      return;
    }

    setError("");
    setIsProcessing(true);
    try {
      await Promise.resolve();
      const result = submitConversationRequest({
        text: trimmed,
        projectContext,
        existingItems,
        documentContext,
        conversationContext,
      });
      if (result.conversationContext) {
        setConversationContext(result.conversationContext);
      }
      setTurns((current) => [
        ...current,
        { id: `${Date.now()}-${current.length}`, request: trimmed, result },
      ]);
      setRequest("");
    } catch (processingError) {
      setError(
        processingError instanceof Error
          ? `Unable to process the request: ${processingError.message}`
          : "Unable to process the request."
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const clearConversation = () => {
    setTurns([]);
    setConversationContext(createConversationContext());
    setRequest("");
    setError("");
  };

  return (
    <section className="conversation-workspace" aria-labelledby="conversation-title">
      <div className="conversation-workspace__heading">
        <div>
          <span className="section-kicker">Thapello assistant / Deterministic QS engine</span>
          <h2 id="conversation-title">What would you like to do?</h2>
        </div>
        {turns.length > 0 && (
          <button type="button" className="button-quiet" onClick={clearConversation}>
            New conversation
          </button>
        )}
      </div>
      <p className="conversation-workspace__intro">
        Describe a scope, BOQ, measurement, cost or document-review task.
        Results are based on the current project context and supported QS rules.
      </p>
      {conversationContext.taskId && (
        <div className="conversation-task-state" aria-live="polite">
          <div>
            <span>Active QS task</span>
            <strong>{conversationContext.taskLabel || conversationContext.taskId}</strong>
          </div>
          <div>
            <span>Status</span>
            <strong>{conversationContext.latestStatus || "In progress"}</strong>
          </div>
          {conversationContext.outstandingQuestions.length > 0 && (
            <div>
              <span>Outstanding clarifications</span>
              <strong>{conversationContext.outstandingQuestions.length}</strong>
            </div>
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

      {error && <p className="conversation-workspace__error" role="alert">{error}</p>}
      {isProcessing && <p className="conversation-workspace__loading" role="status">Assessing the request...</p>}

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

      {turns.length > 0 && (
        <div className="conversation-turns" aria-live="polite">
          {turns.map((turn) => (
            <div className="conversation-turn" key={turn.id}>
              <article className="conversation-turn__user">
                <span>You</span>
                <p>{turn.request}</p>
              </article>
              <ResultDetails result={turn.result} />
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
