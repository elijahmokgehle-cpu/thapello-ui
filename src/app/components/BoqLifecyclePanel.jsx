"use client";

import { useState } from "react";
import { compareBoqVersions } from "../lib/boq/boqLifecycle";

function formatTime(value) {
  if (!value) return "Not recorded";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString() : "Invalid date";
}

function versionLabel(version) {
  return `Version ${version.number} · ${version.status.replaceAll("-", " ")}`;
}

function actorLabel(actorId) {
  return actorId || "Not recorded";
}

function findingLabel(finding) {
  if (finding.type === "project-information-conflict") {
    const values = finding.values
      .map(({ value, sourceReference }) =>
        `${value}${sourceReference ? ` (${sourceReference})` : ""}`
      )
      .join(" / ");
    return `${finding.field}: ${finding.message}${values ? ` Values: ${values}` : ""}`;
  }
  const row = Number.isSafeInteger(finding.index)
    ? `Row ${finding.index + 1}${finding.name ? ` (${finding.name})` : ""}: `
    : "";
  return `${row}${finding.field}: ${finding.message}`;
}

export default function BoqLifecyclePanel({
  workflow,
  items,
  sections,
  currency = "R",
  review,
  unresolvedProjectConflicts,
  selectedVersionId,
  onSelectVersion,
  onStartDraft,
  onSubmitForReview,
  onMarkReviewed,
  onApprove,
  onIssue,
  onReturnToDraft,
  onCreateRevision,
  onAddSection,
  isSaving,
  projectSaved,
  canEdit,
  feedback,
}) {
  const [newSectionLabel, setNewSectionLabel] = useState("");
  const currentVersion = workflow?.currentVersion || null;
  const issuedVersions = workflow?.issuedVersions || [];
  const versions = [...issuedVersions].sort((a, b) => b.number - a.number);
  const selectedVersion = selectedVersionId === "current"
    ? issuedVersions.find(({ id }) => id === currentVersion?.id) || null
    : issuedVersions.find(({ id }) => id === selectedVersionId) || null;
  const orderedVersions = [...issuedVersions].sort((a, b) => a.number - b.number);
  const selectedVersionIndex = selectedVersion
    ? orderedVersions.findIndex(({ id }) => id === selectedVersion.id)
    : -1;
  const previousVersion = selectedVersionIndex > 0
    ? orderedVersions[selectedVersionIndex - 1]
    : null;
  const comparison = selectedVersion
    ? compareBoqVersions(previousVersion?.items || [], selectedVersion.items)
    : null;
  const isHistoricalView = selectedVersionId !== "current";
  const canRunLifecycleAction =
    Boolean(projectSaved) && !isSaving && !isHistoricalView;
  const status = currentVersion?.status || "not-started";

  const submitSection = (event) => {
    event.preventDefault();
    const label = newSectionLabel.trim();
    if (!label) return;
    onAddSection(label);
    setNewSectionLabel("");
  };

  return (
    <section className="boq-lifecycle-panel" aria-labelledby="boq-lifecycle-title">
      <div className="boq-lifecycle-panel__heading">
        <div>
          <span className="section-kicker">Controlled BOQ record</span>
          <h2 id="boq-lifecycle-title">Review and issue</h2>
        </div>
        <span className={`boq-lifecycle-status boq-lifecycle-status--${status}`}>
          {status.replaceAll("-", " ")}
        </span>
      </div>
      <p className="boq-lifecycle-panel__intro">
        Keep a working draft, record review and approval actions, then issue an
        immutable version. A later change must start a new revision.
      </p>

      {workflow && (
        <div className="boq-version-controls">
          <div>
            <span>BOQ record</span>
            <strong>{workflow.boqId}</strong>
          </div>
          <div>
            <span>Current version</span>
            <strong>{currentVersion ? versionLabel(currentVersion) : "Not started"}</strong>
          </div>
          {versions.length > 0 && (
            <label>
              Inspect version
              <select
                aria-label="Inspect BOQ version"
                value={selectedVersionId}
                onChange={(event) => onSelectVersion(event.target.value)}
              >
                <option value="current">
                  Current {currentVersion ? `version ${currentVersion.number}` : "draft"}
                </option>
                {versions.map((version) => (
                  <option value={version.id} key={version.id}>
                    Issued version {version.number}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {isHistoricalView && (
        <p className="boq-workflow-notice" role="status">
          You are inspecting an immutable issued version. Select the current
          version to continue the active workflow.
        </p>
      )}
      {!projectSaved && workflow && (
        <p className="boq-workflow-notice" role="status">
          Save this project before submitting, reviewing, approving, or issuing
          a version.
        </p>
      )}
      {unresolvedProjectConflicts.length > 0 && (
        <div className="boq-conflict-notice" role="status">
          <strong>Unresolved project information</strong>
          <ul>
            {unresolvedProjectConflicts.map((conflict) => (
              <li key={conflict.field}>
                <strong>{conflict.field}:</strong>{" "}
                {conflict.values.map(({ value, sourceReference }, index) => (
                  <span key={`${conflict.field}-${index}`}>
                    {index > 0 ? " / " : ""}
                    {value}
                    {sourceReference ? ` (${sourceReference})` : ""}
                  </span>
                ))}
              </li>
            ))}
          </ul>
          <p>Neither disputed value is treated as established project information.</p>
        </div>
      )}

      <div className="boq-lifecycle-actions">
        {!workflow && (
          <button type="button" className="button-primary" onClick={onStartDraft}>
            Start BOQ draft
          </button>
        )}
        {workflow && status === "draft" && !isHistoricalView && (
          <button
            type="button"
            className="button-primary"
            disabled={!canRunLifecycleAction || items.length === 0}
            onClick={onSubmitForReview}
          >
            Submit for review
          </button>
        )}
        {workflow && status === "ready-for-review" && !isHistoricalView && (
          <>
            <button
              type="button"
              className="button-primary"
              disabled={!canRunLifecycleAction}
              onClick={onMarkReviewed}
            >
              Mark reviewed
            </button>
            <button
              type="button"
              className="button-quiet"
              disabled={!canRunLifecycleAction}
              onClick={onReturnToDraft}
            >
              Return to draft
            </button>
          </>
        )}
        {workflow && status === "reviewed" && !isHistoricalView && (
          <>
            <button
              type="button"
              className="button-primary"
              disabled={!canRunLifecycleAction || !review.canApprove}
              onClick={onApprove}
            >
              Approve as current user
            </button>
            <button
              type="button"
              className="button-quiet"
              disabled={!canRunLifecycleAction}
              onClick={onReturnToDraft}
            >
              Return to draft
            </button>
          </>
        )}
        {workflow && status === "approved" && !isHistoricalView && (
          <>
            <button
              type="button"
              className="button-primary"
              disabled={!canRunLifecycleAction || !review.canApprove}
              onClick={onIssue}
            >
              Issue BOQ version
            </button>
            <button
              type="button"
              className="button-quiet"
              disabled={!canRunLifecycleAction}
              onClick={onReturnToDraft}
            >
              Return to draft
            </button>
          </>
        )}
        {workflow && status === "issued" && !isHistoricalView && (
          <button
            type="button"
            className="button-primary"
            disabled={!canRunLifecycleAction}
            onClick={onCreateRevision}
          >
            Create revision from issued version
          </button>
        )}
        {!canEdit && !isHistoricalView && status !== "issued" && (
          <p className="boq-workflow-notice">
            Return this version to draft before changing BOQ inputs.
          </p>
        )}
        {status === "reviewed" && !review.canApprove && (
          <p className="boq-workflow-notice" role="status">
            Approval is blocked until validation findings and essential project
            conflicts are resolved.
          </p>
        )}
      </div>

      {canEdit && workflow && (
        <form className="boq-section-form" onSubmit={submitSection}>
          <label>
            Add section
            <input
              value={newSectionLabel}
              onChange={(event) => setNewSectionLabel(event.target.value)}
              maxLength={100}
              placeholder="e.g. External works"
            />
          </label>
          <button
            type="submit"
            className="button-secondary"
            disabled={!newSectionLabel.trim()}
          >
            Add section
          </button>
        </form>
      )}

      {feedback && (
        <p className="boq-lifecycle-feedback" role="status">
          {feedback}
        </p>
      )}

      <div className="boq-review-summary">
        <div>
          <h3>Review findings</h3>
          <span>
            {review.findings.length === 0
              ? "No current findings"
              : `${review.findings.length} finding${review.findings.length === 1 ? "" : "s"}`}
          </span>
        </div>
        {review.findings.length > 0 ? (
          <ul>
            {review.findings.map((finding, index) => (
              <li
                className={`boq-review-finding boq-review-finding--${finding.severity}`}
                key={`${finding.type}-${finding.field}-${index}`}
              >
                {findingLabel(finding)}
              </li>
            ))}
          </ul>
        ) : (
          <p>
            BOQ item validation is clear. Inputs are still not independently
            verified by this review action.
          </p>
        )}
      </div>

      {review.sectionTotals.length > 0 && (
        <div className="boq-section-totals">
          <h3>Section summaries</h3>
          <ul>
            {review.sectionTotals.map((section) => (
              <li key={section.id}>
                <span>
                  <strong>{section.label}</strong> · {section.itemCount} item
                  {section.itemCount === 1 ? "" : "s"} · {section.classification}
                </span>
                <strong>
                  {section.confirmedGrandTotal !== null
                    ? `Confirmed subtotal: ${currency}${section.confirmedGrandTotal.toFixed(2)}`
                    : section.provisionalSubtotal !== null
                      ? `Provisional subtotal: ${currency}${section.provisionalSubtotal.toFixed(2)}`
                      : "Subtotal unavailable"}
                </strong>
              </li>
            ))}
          </ul>
        </div>
      )}

      {versions.length > 0 && (
        <details className="boq-version-history">
          <summary>Issued version history · {versions.length}</summary>
          <ol>
            {versions.map((version) => {
              const previous = orderedVersions.find(
                ({ number }) => number === version.number - 1
              );
              const changes = compareBoqVersions(
                previous?.items || [],
                version.items
              );
              return (
                <li key={version.id}>
                  <details>
                    <summary>
                      Version {version.number} · issued {formatTime(version.issuedAt)}
                    </summary>
                    <dl>
                      <div><dt>Created by</dt><dd>{actorLabel(version.createdBy)}</dd></div>
                      <div><dt>Reviewed by</dt><dd>{actorLabel(version.reviewedBy)}</dd></div>
                      <div><dt>Approved by</dt><dd>{actorLabel(version.approvedBy)}</dd></div>
                      <div><dt>Issued by</dt><dd>{actorLabel(version.issuedBy)}</dd></div>
                      <div><dt>Previous version</dt><dd>{version.previousVersionId || "Initial issue"}</dd></div>
                    </dl>
                    <p>
                      Compared with the prior issue: {changes.added.length} added,
                      {" "}{changes.removed.length} removed,{" "}
                      {changes.changed.length} changed.
                    </p>
                    <ul>
                      {version.items.map((item, index) => (
                        <li key={item.id || `${version.id}-${index}`}>
                          {index + 1}. {item.name || "Unnamed item"} —{" "}
                          {item.qty ?? "Quantity unavailable"} {item.unit || ""}
                          {item.notes || item.customNote
                            ? ` · ${item.notes || item.customNote}`
                            : ""}
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              );
            })}
          </ol>
        </details>
      )}

      {workflow?.events?.length > 0 && (
        <details className="boq-version-events">
          <summary>Lifecycle history · {workflow.events.length} actions</summary>
          <ol>
            {workflow.events.map((event) => (
              <li key={event.id}>
                <strong>{event.action.replaceAll("-", " ")}</strong>
                {" "}· {formatTime(event.timestamp)} · {actorLabel(event.actorId)}
              </li>
            ))}
          </ol>
        </details>
      )}

      <p className="boq-lifecycle-panel__limitations">
        Single-user workflow: the currently authenticated user records review,
        approval, and issue actions; Thapello does not assign roles or verify
        delegated authority. Approval does not verify sources or rates. Version
        history is stored with project data and is not tamper-proof audit evidence.
      </p>
      {sections.length === 0 && workflow && (
        <p className="boq-workflow-notice">No BOQ sections are registered yet.</p>
      )}
    </section>
  );
}
