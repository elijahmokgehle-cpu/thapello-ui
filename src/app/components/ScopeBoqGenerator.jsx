"use client";

import { useState } from "react";
import { listSouthAfricanBuildingSections } from "../lib/boq/southAfricanBuildingCatalogue";

export default function ScopeBoqGenerator({
  existingItems = [],
  projectContext = {},
  onAddSuggestions,
  onScopeChange,
  scopeDescription = "",
  scopeProvenance = null,
  suggestionsResult,
  onAnalyzeScope,
  isAnalyzing = false,
  maxItemsReached = false,
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [descriptionEdits, setDescriptionEdits] = useState({});
  const [feedback, setFeedback] = useState("");
  const sections = listSouthAfricanBuildingSections();
  const suggestions = suggestionsResult?.suggestions || [];
  const existingCount = suggestionsResult?.skippedExisting?.length || 0;
  const groupedSuggestions = sections
    .map((section) => ({
      ...section,
      suggestions: suggestions.filter(
        ({ item }) => item.sectionId === section.id
      ),
    }))
    .filter(({ suggestions: sectionItems }) => sectionItems.length > 0);
  const projectContextChanged = Boolean(
    suggestionsResult &&
      [
        "projectName",
        "area",
        "location",
        "projectType",
        "buildingCategory",
        "constructionMethod",
      ].some(
        (field) =>
          (suggestionsResult.projectContextUsed[field] || "") !==
          (projectContext[field] || "")
      )
  );
  const selectedDescriptionsValid = suggestions
    .filter(({ item }) => selectedIds.includes(item.id))
    .every(
      ({ item }) =>
        (descriptionEdits[item.id] ?? item.description).trim().length > 0
    );

  const toggleItem = (itemId) => {
    setSelectedIds((current) =>
      current.includes(itemId)
        ? current.filter((id) => id !== itemId)
        : [...current, itemId]
    );
    setFeedback("");
  };

  const runAnalysis = () => {
    const result = onAnalyzeScope({
      scopeDescription,
      projectContext,
      existingItems,
    });
    setSelectedIds([]);
    setDescriptionEdits({});
    setFeedback("");
    return result;
  };

  const addSelected = () => {
    const chosen = suggestions.filter(({ item }) =>
      selectedIds.includes(item.id)
    );
    if (chosen.length === 0) return;
    const outcome = onAddSuggestions(
      chosen.map((suggestion) => ({
        ...suggestion,
        description:
          descriptionEdits[suggestion.item.id] ?? suggestion.item.description,
      }))
    );
    setFeedback(
      `${outcome.added} item${outcome.added === 1 ? "" : "s"} added to the BOQ.` +
        (outcome.limitReached
          ? " The 50-line-item document limit would be exceeded, so no suggested items were added. Create another document or work package."
          : "") +
        (!outcome.limitReached && outcome.skipped > 0
          ? ` ${outcome.skipped} duplicate item${outcome.skipped === 1 ? " was" : "s were"} already present.`
          : "") +
        " Quantities were only carried across when explicitly stated and unambiguous."
    );
    setSelectedIds([]);
  };

  return (
    <section className="scope-generator" aria-labelledby="scope-generator-title">
      <div className="section-heading">
        <div>
          <div className="section-kicker">02 / Describe the scope</div>
          <h2 id="scope-generator-title">Develop a draft BOQ from the work</h2>
        </div>
        <span className="section-heading__hint">Review every suggestion before adding</span>
      </div>
      <p className="scope-generator__intro">
        Describe the work in your own words. Thapello applies transparent local
        catalogue rules—not an AI model—to identify possible items. Suggestions
        are provisional and require your review.
      </p>
      <label className="scope-generator__scope-label" htmlFor="construction-scope">
        Construction scope
      </label>
      <textarea
        id="construction-scope"
        value={scopeDescription}
        onChange={(event) => {
          onScopeChange(event.target.value);
          setSelectedIds([]);
          setFeedback("");
        }}
        rows={4}
        placeholder="For example: Construct a three-bedroom residential house, including a reinforced concrete frame. Or: Renovate the house with new floor tiling, plastering and painting."
      />
      {scopeProvenance?.value === scopeDescription && (
        <div className="scope-generator__provenance" role="note">
          <p>
            This scope was confirmed by you in the conversation. It has not been
            independently verified.
            {scopeProvenance.sourceReference && (
              <> Source reference: {scopeProvenance.sourceReference}.</>
            )}
          </p>
          {scopeProvenance.message && (
            <details>
              <summary>View the original conversation statement</summary>
              <p>{scopeProvenance.message}</p>
            </details>
          )}
        </div>
      )}
      <div className="scope-generator__actions">
        <button
          type="button"
          className="button-primary"
          onClick={runAnalysis}
          disabled={isAnalyzing || !scopeDescription.trim()}
        >
          {isAnalyzing ? "Reviewing scope..." : "Suggest BOQ items"}
        </button>
        {suggestionsResult && (
          <span>
            {suggestions.length} suggestions
            {existingCount > 0 ? ` · ${existingCount} existing item${existingCount === 1 ? "" : "s"} skipped` : ""}
          </span>
        )}
      </div>
      {suggestionsResult && (
        <div className="scope-generator__results" aria-live="polite">
        {projectContextChanged && (
          <p className="scope-generator__stale" role="status">
            Project profile changed since these suggestions were prepared.
            Review the scope again before adding items.
          </p>
        )}
          <div className="scope-generator__result-note">
            <strong>
              {suggestionsResult.scopeClassification === "unclear"
                ? "More scope detail needed"
                : `${suggestionsResult.scopeClassification.replaceAll("-", " ")} · rule-based suggestions`}
            </strong>
            <span>
              Project context used:{" "}
              {[
                suggestionsResult.projectContextUsed.projectName,
                suggestionsResult.projectContextUsed.area
                  ? `${suggestionsResult.projectContextUsed.area} m² project area`
                  : "",
                suggestionsResult.projectContextUsed.location,
                suggestionsResult.projectContextUsed.projectType,
                suggestionsResult.projectContextUsed.buildingCategory,
                suggestionsResult.projectContextUsed.constructionMethod,
              ]
                .filter(Boolean)
                .join(" · ") || "none supplied"}
            </span>
          </div>

          {suggestionsResult.clarificationQuestions.length > 0 && (
            <aside className="scope-generator__clarifications">
              <strong>Confirm these scope details</strong>
              <ul>
                {suggestionsResult.clarificationQuestions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            </aside>
          )}

          {groupedSuggestions.length > 0 ? (
            <>
              {groupedSuggestions.map((section) => (
                <section
                  className="scope-generator__section"
                  key={section.id}
                  aria-label={`${section.label} suggestions`}
                >
                  <h3>{section.label}</h3>
                  <div className="scope-generator__cards">
                    {section.suggestions.map((suggestion) => {
                      const { item } = suggestion;
                      const selected = selectedIds.includes(item.id);
                      return (
                        <article
                          className="scope-generator__card"
                          key={item.id}
                        >
                          <label className="scope-generator__select">
                            <input
                              type="checkbox"
                              checked={selected}
                              onChange={() => toggleItem(item.id)}
                            />
                            <span>
                              <strong>{item.subsection}</strong>
                              <small>
                                {item.id} · {item.unit} · provisional
                              </small>
                            </span>
                          </label>
                          <label className="scope-generator__description">
                            Proposed BOQ description
                            <textarea
                              rows={2}
                              value={
                                descriptionEdits[item.id] ?? item.description
                              }
                              onChange={(event) =>
                                setDescriptionEdits((current) => ({
                                  ...current,
                                  [item.id]: event.target.value,
                                }))
                              }
                            />
                          </label>
                          <p>
                            <strong>Why suggested:</strong> {suggestion.reason}
                          </p>
                          <p>
                            <strong>Quantity:</strong>{" "}
                            {suggestion.quantitySource === "explicit-user-input"
                              ? `${suggestion.quantity} ${item.unit} (stated by you)`
                              : "Not provided; no quantity calculated"}
                          </p>
                          {suggestion.clarifications.length > 0 && (
                            <details>
                              <summary>
                                {suggestion.clarifications.length} clarification
                                {suggestion.clarifications.length === 1
                                  ? ""
                                  : "s"}{" "}
                                required
                              </summary>
                              <ul>
                                {suggestion.clarifications.map((question) => (
                                  <li key={question}>{question}</li>
                                ))}
                              </ul>
                            </details>
                          )}
                          <small className="scope-generator__method">
                            {item.measurement.label}
                            {item.measurement.engineSupport !== "supported" &&
                              " · Direct QS-measured quantity only; no automatic measurement rule"}
                          </small>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
              <button
                type="button"
                className="button-primary"
                onClick={addSelected}
                disabled={
                  selectedIds.length === 0 ||
                  maxItemsReached ||
                  projectContextChanged ||
                  !selectedDescriptionsValid
                }
              >
                {maxItemsReached ? "50-item document limit reached" : `Add selected items to BOQ (${selectedIds.length})`}
              </button>
              {maxItemsReached && <p role="status">Create another document or work package before adding more line items.</p>}
              {selectedIds.length > 0 && !selectedDescriptionsValid && (
                <p role="alert">Each selected item needs a description before it can be added.</p>
              )}
            </>
          ) : suggestionsResult.skippedExisting.length === 0 ? (
            <p>No catalogue items can be suggested from this description yet. Add specific work details or browse the catalogue below.</p>
          ) : null}
          {feedback && <p className="scope-generator__feedback" role="status">{feedback}</p>}
        </div>
      )}
    </section>
  );
}
