"use client";

import { useState } from "react";
import {
  documentExtractionToInformationRecords,
  listInformationTaskRequirements,
} from "../lib/intelligence/informationIntelligence";
import { applyIfProjectSessionCurrent } from "../lib/projectSession";
import { extractProjectDocument } from "../lib/intelligence/documentIngestion";
import {
  listQsTaskCapabilities,
  processQsTask,
} from "../lib/intelligence/qsTaskEngine";
import { normalizeDocumentContext } from "../lib/intelligence/conversationDocumentContext";

const MAX_SESSION_DOCUMENTS = 20;
const MAX_SESSION_FILE_BYTES = 60 * 1024 * 1024;
const BLOCKS_PER_PAGE = 50;

export default function ProjectDocumentIntake({
  projectId = null,
  projectInformation = {},
  sessionKey = 0,
  projectSessionIdentity,
  getCurrentProjectSessionIdentity,
  onDocumentContextChange,
}) {
  const [documents, setDocuments] = useState([]);
  const [mappings, setMappings] = useState({});
  const [confirmedBlockIds, setConfirmedBlockIds] = useState([]);
  const [taskId, setTaskId] = useState("boq-preparation");
  const [visibleBlocks, setVisibleBlocks] = useState({});
  const [assessment, setAssessment] = useState(null);
  const [documentReview, setDocumentReview] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [message, setMessage] = useState("");
  const supportedTaskIds = new Set(
    listQsTaskCapabilities()
      .filter(({ coverage }) => coverage !== "unsupported")
      .map(({ id }) => id)
  );
  const tasks = listInformationTaskRequirements().filter(
    ({ id }) => supportedTaskIds.has(id)
  );
  const selectedTask = tasks.find(({ id }) => id === taskId);
  const documentBytes = documents.reduce(
    (total, document) => total + document.fileSize,
    0
  );

  const publishDocumentContext = (
    nextDocuments,
    status,
    nextMappings = mappings,
    nextConfirmedBlockIds = confirmedBlockIds
  ) => {
    if (getCurrentProjectSessionIdentity() !== projectSessionIdentity) return;
    if (typeof onDocumentContextChange === "function") {
      const confirmedIds = new Set(nextConfirmedBlockIds);
      onDocumentContextChange({
        sessionKey,
        projectSessionIdentity,
        status,
        documents: nextDocuments.map((document) => ({
          ...document,
          userConfirmedBlocks: document.extractedContent
            .filter((block) =>
              confirmedIds.has(block.id) && Boolean(nextMappings[block.id])
            )
            .map((block) => ({
              blockId: block.id,
              fieldId: nextMappings[block.id],
              sourceReference: block.sourceReference,
              userConfirmationStatus: "confirmed-by-user",
            })),
        })),
      });
    }
  };

  const processFiles = async (files) => {
    if (getCurrentProjectSessionIdentity() !== projectSessionIdentity) return;
    const remainingSlots = MAX_SESSION_DOCUMENTS - documents.length;
    if (files.length > remainingSlots) {
      setMessage(`Only ${remainingSlots} additional documents fit in this session.`);
      return;
    }
    const selectedBytes = files.reduce((total, file) => total + file.size, 0);
    if (documentBytes + selectedBytes > MAX_SESSION_FILE_BYTES) {
      setMessage("The session document selection exceeds the 60 MB total limit.");
      return;
    }

    setIsProcessing(true);
    setMessage("");
    publishDocumentContext(documents, "processing");
    try {
      const applied = await applyIfProjectSessionCurrent(
        projectSessionIdentity,
        getCurrentProjectSessionIdentity,
        async () => {
          const results = [];
          for (const file of files) {
            results.push(await extractProjectDocument(file));
          }
          return results;
        },
        (results) => {
          const next = [...documents, ...results];
          const status = results.every(({ extractionStatus }) =>
            extractionStatus.startsWith("processed")
          )
            ? "available"
            : "partially-extracted";
          setDocuments(next);
          publishDocumentContext(next, status);
          setVisibleBlocks((current) => ({
            ...current,
            ...Object.fromEntries(results.map(({ documentId }) => [documentId, BLOCKS_PER_PAGE])),
          }));
          setAssessment(null);
          setDocumentReview(null);
          const processedCount = results.filter(({ extractionStatus }) =>
            extractionStatus.startsWith("processed")
          ).length;
          const notProcessedCount = results.length - processedCount;
          setMessage(
            `${processedCount} document${processedCount === 1 ? "" : "s"} processed; ${notProcessedCount} could not be processed. Contents remain in this browser session only.`
          );
        }
      );
      if (!applied) return;
    } catch (error) {
      if (getCurrentProjectSessionIdentity() !== projectSessionIdentity) return;
      setMessage(
        `Document intake failed: ${
          error instanceof Error ? error.message : "Unknown processing error."
        }`
      );
      publishDocumentContext(documents, "failed");
    } finally {
      if (getCurrentProjectSessionIdentity() === projectSessionIdentity) {
        setIsProcessing(false);
      }
    }
  };

  const removeDocument = (documentId) => {
    const next = documents.filter(
      (document) => document.documentId !== documentId
    );
    const nextMappings = Object.fromEntries(
      Object.entries(mappings).filter(
        ([blockId]) => !blockId.startsWith(`${documentId}:block:`)
      )
    );
    const nextConfirmedBlockIds = confirmedBlockIds.filter(
      (blockId) => !blockId.startsWith(`${documentId}:block:`)
    );
    setDocuments(next);
    setMappings(nextMappings);
    setConfirmedBlockIds(nextConfirmedBlockIds);
    publishDocumentContext(next, normalizeDocumentContext({ documents: next }).status,
      nextMappings, nextConfirmedBlockIds);
    setVisibleBlocks((current) => {
      const next = { ...current };
      delete next[documentId];
      return next;
    });
    setAssessment(null);
    setDocumentReview(null);
  };

  const clearDocuments = () => {
    setDocuments([]);
    setMappings({});
    setConfirmedBlockIds([]);
    setVisibleBlocks({});
    setAssessment(null);
    setDocumentReview(null);
    publishDocumentContext([], "not-supplied");
    setMessage("Session documents and extracted content were cleared.");
  };

  const runAssessment = () => {
    const informationRecords = documents.flatMap((document) =>
      documentExtractionToInformationRecords(document, {
        fieldMappings: mappings,
        projectId,
        relatedTasks: [taskId],
        confirmedBlockIds,
      })
    );
    const result = processQsTask({
      taskId,
      request: {
        taskId,
        text: projectInformation.scopeDescription || "",
      },
      projectId,
      projectInformation,
      informationRecords,
      documents,
    });
    setAssessment({
      ...result.informationAssessment,
      constructionScope: result.results.scope,
    });
    setDocumentReview(result.documentReview);
  };

  return (
    <section
      className="document-intake"
      aria-labelledby="document-intake-title"
    >
      <div className="section-heading">
        <div>
          <div className="section-kicker">Project evidence / Local document review</div>
          <h2 id="document-intake-title">Add project documents</h2>
        </div>
        <span className="section-heading__hint">No cloud upload or storage</span>
      </div>
      <p className="document-intake__notice">
        PDF and DOCX files are processed in this browser. XLSX intake is
        temporarily disabled because the current parser has unresolved security
        advisories; workbook files are not read. Files and extracted text are not
        saved to the project or sent to a service. Extracted text is unreviewed
        and unverified until checked against its source.
      </p>
      <div className="document-intake__controls">
        <label>
          Assessment task
          <select
            value={taskId}
            onChange={(event) => {
              setTaskId(event.target.value);
              setAssessment(null);
              setDocumentReview(null);
            }}
          >
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.label}
              </option>
            ))}
          </select>
        </label>
        <label className="document-intake__file-label">
          Select documents
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            multiple
            disabled={isProcessing || documents.length >= MAX_SESSION_DOCUMENTS}
            onChange={(event) => {
              const files = [...(event.target.files || [])];
              event.target.value = "";
              if (files.length > 0) void processFiles(files);
            }}
          />
        </label>
        <button
          type="button"
          className="button-primary"
          onClick={runAssessment}
          disabled={isProcessing}
        >
          Assess available information
        </button>
        {documents.length > 0 && (
          <button
            type="button"
            className="button-quiet"
            onClick={clearDocuments}
            disabled={isProcessing}
          >
            Clear session documents
          </button>
        )}
      </div>
      {isProcessing && <p role="status">Reading selected documents locally…</p>}
      {message && <p className="document-intake__feedback" role="status">{message}</p>}

      {documents.map((document) => (
        <article className="document-intake__document" key={document.documentId}>
          <div className="document-intake__document-header">
            <div>
              <h3>{document.originalFilename}</h3>
              <span>
                {document.fileFormat?.toUpperCase() || "Unknown format"} ·{" "}
                {(document.fileSize / (1024 * 1024)).toFixed(2)} MB ·{" "}
                {document.extractionStatus}
              </span>
            </div>
            <button
              type="button"
              className="button-quiet"
              onClick={() => removeDocument(document.documentId)}
            >
              Remove
            </button>
          </div>
          {document.error && (
            <p className="document-intake__error" role="alert">
              {document.error.code}: {document.error.message}
            </p>
          )}
          {document.metadata &&
            Object.entries(document.metadata)
              .filter(([, value]) => value !== null && value !== undefined && value !== "")
              .map(([key, value]) => (
                <span className="document-intake__metadata" key={key}>
                  {key}: {Array.isArray(value) ? value.join(", ") : String(value)}
                </span>
              ))}
          {document.warnings.map((warning, index) => (
            <p className="document-intake__warning" key={`${warning.code}-${index}`}>
              {warning.message}
            </p>
          ))}
          {document.unsupportedContent.map((unsupported, index) => (
            <p className="document-intake__warning" key={`${unsupported.kind}-${index}`}>
              {unsupported.reason}
            </p>
          ))}
          {document.extractedContent.length > 0 && (
            <details className="document-intake__content">
              <summary>
                {document.extractedContent.length} extracted content blocks · map
                reviewed blocks to task information
              </summary>
              {document.extractedContent
                .slice(0, visibleBlocks[document.documentId] || BLOCKS_PER_PAGE)
                .map((block) => (
                  <div className="document-intake__block" key={block.id}>
                    <div className="document-intake__block-text">
                      <strong>{block.kind}</strong>
                      <small>{block.sourceReference}</small>
                      <p>{block.text}</p>
                      {block.formulaStatus && block.formulaStatus !== "not-applicable" && (
                        <small>
                          Formula: {block.formulaStatus}; cached value:{" "}
                          {block.cachedValueStatus}
                        </small>
                      )}
                      {block.blankCellReferences?.length > 0 && (
                        <small>
                          Blank cells in this schedule row:{" "}
                          {block.blankCellReferences.join(", ")}
                        </small>
                      )}
                    </div>
                    <label>
                      Map to information requirement
                      <select
                        value={mappings[block.id] || ""}
                        onChange={(event) => {
                          const nextMappings = {
                            ...mappings,
                            [block.id]: event.target.value,
                          };
                          const nextConfirmedBlockIds = confirmedBlockIds.filter(
                            (blockId) => blockId !== block.id
                          );
                          setMappings(nextMappings);
                          setConfirmedBlockIds(nextConfirmedBlockIds);
                          publishDocumentContext(
                            documents,
                            normalizeDocumentContext({ documents }).status,
                            nextMappings,
                            nextConfirmedBlockIds
                          );
                          setAssessment(null);
                        }}
                      >
                        <option value="">Do not map</option>
                        {selectedTask.requirements.map((requirement) => (
                          <option key={requirement.id} value={requirement.field}>
                            {requirement.label} ({requirement.importance})
                          </option>
                        ))}
                      </select>
                    </label>
                    {mappings[block.id] && (
                      <label className="document-intake__confirmation">
                        <input
                          type="checkbox"
                          checked={confirmedBlockIds.includes(block.id)}
                          onChange={(event) => {
                            const nextConfirmedBlockIds = event.target.checked
                              ? [...confirmedBlockIds, block.id]
                              : confirmedBlockIds.filter(
                                  (blockId) => blockId !== block.id
                                );
                            setConfirmedBlockIds(nextConfirmedBlockIds);
                            publishDocumentContext(
                              documents,
                              normalizeDocumentContext({ documents }).status,
                              mappings,
                              nextConfirmedBlockIds
                            );
                            setAssessment(null);
                          }}
                        />
                        I confirm this extracted value for the selected requirement
                      </label>
                    )}
                  </div>
                ))}
              {document.extractedContent.length >
                (visibleBlocks[document.documentId] || BLOCKS_PER_PAGE) && (
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() =>
                    setVisibleBlocks((current) => ({
                      ...current,
                      [document.documentId]:
                        (current[document.documentId] || BLOCKS_PER_PAGE) +
                        BLOCKS_PER_PAGE,
                    }))
                  }
                >
                  Show more extracted content
                </button>
              )}
            </details>
          )}
          <p className="document-intake__verification">
            Uploaded: yes · Extracted:{" "}
            {document.extractionStatus.startsWith("processed") ? "yes" : "no"} ·
            Reviewed: no · Verified: no
          </p>
        </article>
      ))}

      {assessment && (
        <section className="document-intake__assessment" aria-live="polite">
          <h3>
            Information assessment:{" "}
            {assessment.status.replaceAll("-", " ")}
          </h3>
          <p>{assessment.decision.explanation}</p>
          {assessment.constructionScope && (
            <p>
              Scope interpretation:{" "}
              {
                assessment.constructionScope.knowledgeAssessment.activities
                  .filter(
                    ({ scopeStatus }) =>
                      scopeStatus ===
                      "explicitly-mentioned-not-externally-verified"
                  ).length
              }{" "}
              explicitly mentioned and{" "}
              {
                assessment.constructionScope.knowledgeAssessment
                  .potentialScopeGaps.length
              }{" "}
              conditional candidates. These rule matches use the supplied scope
              and profile only; extracted documents do not establish confirmed
              work or quantities.
            </p>
          )}
          {assessment.documents.map((document) => (
            <p key={document.documentId}>
              {document.originalFilename}: {document.extractionStatus};{" "}
              {document.extractedBlockCount} blocks;{" "}
              {document.mappedInformationCount} mapped;{" "}
              {document.reviewStatus}; {document.verificationStatus}.
            </p>
          ))}
          {assessment.questions.length > 0 && (
            <>
              <strong>Questions and next information needed</strong>
              <ul>
                {assessment.questions.map((question) => (
                  <li key={question.requirementId}>
                    {question.question} {question.consequence}
                  </li>
                ))}
              </ul>
            </>
          )}
          {assessment.userConfirmedInformation?.length > 0 && (
            <>
              <strong>Values confirmed by you for project use</strong>
              <ul>
                {assessment.userConfirmedInformation.map((record) => (
                  <li key={record.id}>
                    {record.description}: {String(record.value)} · confirmed by
                    you; source remains not independently verified
                  </li>
                ))}
              </ul>
            </>
          )}
          {assessment.missingInformation.length === 0 &&
            assessment.questions.length === 0 && (
              <p>No applicable information questions were produced for this task.</p>
            )}
          <p className="document-intake__notice">
            Extracted content is evidence for review only. It does not update BOQ
            quantities, approve rates, or verify project requirements.
          </p>
        </section>
      )}
      {documentReview && (
        <section
          className="document-intake__review"
          aria-labelledby="document-review-title"
          aria-live="polite"
        >
          <h3 id="document-review-title">Document review findings</h3>
          <p>
            {documentReview.summary.documentCount} documents ·{" "}
            {documentReview.summary.extractedStatementCount} extracted statements ·{" "}
            {documentReview.summary.ambiguousFindingCount} wording flags ·{" "}
            {documentReview.summary.possibleConflictCount} possible conflicts ·{" "}
            {documentReview.summary.scopeQualificationCount} possible exclusions/qualifications ·{" "}
            {documentReview.summary.measurementCandidateCount} dimension candidates ·{" "}
            {documentReview.summary.technicalReferenceCount} named references (not verified)
          </p>
          {documentReview.documents.map((document) => (
            <div className="document-intake__review-document" key={document.documentId}>
              <strong>{document.filename}</strong>
              <span>
                Apparent purpose: {document.apparentPurpose.replaceAll("-", " ")}{" "}
                ({document.confidence})
              </span>
              {document.limitations.map((limitation, index) => (
                <small key={`${document.documentId}-limitation-${index}`}>
                  Limitation: {limitation}
                </small>
              ))}
            </div>
          ))}
          {documentReview.categories.map((category) => (
            <details className="document-intake__review-category" key={category.id}>
              <summary>
                {category.label} · {category.statements.length} extracted
              </summary>
              <ul>
                {category.statements.slice(0, 20).map((statement, index) => (
                  <li key={`${statement.documentId}-${statement.sourceReference}-${index}`}>
                    <strong>{statement.filename}</strong>: {statement.text}
                    <small>
                      {statement.sourceReference || "Source location unavailable"} ·
                      {" "}extracted, not verified
                    </small>
                  </li>
                ))}
              </ul>
              {category.statements.length > 20 && (
                <p>
                  Showing 20 of {category.statements.length} statements. Review the
                  original document for the complete extracted content.
                </p>
              )}
            </details>
          ))}
          {documentReview.findings.map((finding) => (
            <article
              className="document-intake__review-finding"
              key={finding.id}
            >
              <strong>{finding.title}</strong>
              {finding.excerpt && <p>{finding.excerpt}</p>}
              {finding.values && <p>Extracted values: {finding.values.join(" / ")}</p>}
              <p>{finding.interpretation}</p>
              <p>Next step: {finding.nextStep}</p>
              {finding.sourceReference && (
                <small>
                  {finding.filename}: {finding.sourceReference}
                </small>
              )}
              {finding.sourceReferences?.map((source, index) => (
                <small key={`${source.sourceReference}-${index}`}>
                  {source.filename}: {source.sourceReference}
                </small>
              ))}
            </article>
          ))}
          {documentReview.taskInformationGaps.length > 0 && (
            <div className="document-intake__review-gaps">
              <strong>Task-specific information still needed</strong>
              <ul>
                {documentReview.taskInformationGaps.map((gap) => (
                  <li key={gap.requirementId}>
                    {gap.question} {gap.consequence}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <strong>Recommended next review steps</strong>
          <ul>
            {documentReview.nextSteps.map((step) => <li key={step}>{step}</li>)}
          </ul>
          <p className="document-intake__notice">
            These rule-based findings are review aids only. Confirm all statements
            against current source documents and apply professional QS judgement.
          </p>
        </section>
      )}
    </section>
  );
}
