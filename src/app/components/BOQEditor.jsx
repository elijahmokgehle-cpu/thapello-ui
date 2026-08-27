"use client";

import { useState } from "react";
import { getPricingRequestStatus, summarizePricingRequests } from "../lib/boq/buildPricingRequest";
import { buildRateIntelligenceContext } from "../lib/intelligence/buildRateIntelligenceContext";
import { findApplicableBenchmarks } from "../lib/intelligence/benchmarkRates";
import { assessReferenceRates } from "../lib/intelligence/assessReferenceRates";
import { buildReferencePricingDecision } from "../lib/intelligence/buildReferencePricingDecision";
import { summarizeReferenceRateIntelligence } from "../lib/intelligence/summarizeReferenceRateIntelligence";

export default function BOQEditor({
  boq,
  updateItem,
  addItem,
  deleteItem,
  currency,
  projectProfile,
  intelligenceProfile,
  benchmarks = [],
}) {
  const [activePricingIndex, setActivePricingIndex] = useState(null);
  const requestSummary = summarizePricingRequests(boq);
  const referenceSummary = summarizeReferenceRateIntelligence({
    boq,
    projectProfile,
    intelligenceProfile,
    benchmarks,
  });
  const requestIndexes = Array.isArray(boq)
    ? boq.reduce(
        (indexes, item, index) =>
          item.pricingRequest ? [...indexes, index] : indexes,
        []
      )
    : [];
  const activeRequestPosition = requestIndexes.indexOf(activePricingIndex);
  const units = [
    "m²",
    "m³",
    "m",
    "kg",
    "tons",
    "pcs",
    "item",
  ];

  if (!boq || boq.length === 0) return null;

  const activeItem =
    activePricingIndex === null ? null : boq[activePricingIndex];
  const activeStatus = activeItem
    ? getPricingRequestStatus(activeItem)
    : null;
  const activeContext = activeItem
    ? buildRateIntelligenceContext({
        request: activeItem.pricingRequest,
        projectProfile,
        intelligenceProfile,
      })
    : null;
  const benchmarkMatches = activeContext
    ? findApplicableBenchmarks({ context: activeContext, benchmarks })
    : [];
  const referenceAssessment = activeContext
    ? assessReferenceRates({ context: activeContext, benchmarks })
    : null;
  const referenceDecision = activeContext
    ? buildReferencePricingDecision({
        context: activeContext,
        assessment: referenceAssessment,
      })
    : null;
  const isDerivedRate = (item) =>
    item.pricingRequest ||
    ["materialRate", "labourRate", "otherCost"].some(
      (field) => item[field] !== undefined
    );
  const formatValue = (value) =>
    value === undefined ? "Incomplete" : `${currency}${Number(value).toFixed(2)}`;
  const selectRequest = (offset) => {
    const nextPosition = activeRequestPosition + offset;
    if (nextPosition >= 0 && nextPosition < requestIndexes.length) {
      setActivePricingIndex(requestIndexes[nextPosition]);
    }
  };

  return (
    <>
      {requestSummary.requested > 0 && (
        <div className="boq-request-summary" aria-live="polite">
          <strong className="boq-request-summary__label">Pricing queue</strong>
          <span>{requestSummary.requested} total</span>
          <span>{requestSummary.completed} priced</span>
          <span>{referenceSummary.referenceAvailable} reference available</span>
          <span>{referenceSummary.multipleReferences} multiple references</span>
          <span>{referenceSummary.noReference} no reference</span>
          <span>{referenceSummary.manualReviewRequired} manual review</span>
          {requestSummary.inProgress > 0 && (
            <span className="boq-request-summary__progress">
              {requestSummary.inProgress} in progress
            </span>
          )}
          {requestSummary.requiringPricing > 0 ? (
            <span className="boq-request-summary__pending">
              {requestSummary.requiringPricing} requiring pricing
            </span>
          ) : (
            <span className="boq-request-summary__complete">All requests priced</span>
          )}
        </div>
      )}
      {activeItem && activeItem.pricingRequest && (
        <section className="pricing-workspace" aria-labelledby="pricing-workspace-title">
          <div className="pricing-workspace__header">
            <div>
              <div className="pricing-workspace__eyebrow">Pricing Workspace</div>
              <h2 id="pricing-workspace-title">
                {activeItem.pricingRequest.description || activeItem.name}
              </h2>
              <p>
                Pricing Request · {activeItem.pricingRequest.quantity ?? activeItem.qty ?? "-"} {activeItem.pricingRequest.unit || activeItem.unit || ""}
              </p>
            </div>
            <span className={`pricing-status pricing-status--${activeStatus.toLowerCase().replaceAll(" ", "-")}`}>
              {activeStatus}
            </span>
            <span className="pricing-workspace__position">Request {activeRequestPosition + 1} of {requestIndexes.length}</span>
          </div>

          <div className="rate-intelligence-context">
            <div className="rate-intelligence-context__header">
              <div>
                <div className="pricing-workspace__eyebrow">Rate Intelligence Context</div>
                <h3>What we know</h3>
              </div>
              <span className={`context-status context-status--${activeContext.status.toLowerCase().replaceAll(" ", "-")}`}>
                {activeContext.status}
              </span>
            </div>
            <div className="rate-intelligence-context__grid">
              <div><span>Description</span><strong>{activeContext.request.description || "Unavailable"}</strong></div>
              <div><span>Quantity</span><strong>{activeContext.request.quantity ?? "Unavailable"}</strong></div>
              <div><span>Unit</span><strong>{activeContext.request.unit || "Unavailable"}</strong></div>
              {Object.entries(activeContext.projectProfile).map(([field, value]) => (
                <div key={field}><span>{field.replace(/([A-Z])/g, " $1")}</span><strong>{value || "Unavailable"}</strong></div>
              ))}
              <div><span>Construction Complexity</span><strong>{activeContext.intelligence.constructionComplexity || "Unavailable"}</strong></div>
              <div><span>Labour Intensity</span><strong>{activeContext.intelligence.labourIntensity || "Unavailable"}</strong></div>
              <div><span>Cost Level</span><strong>{activeContext.intelligence.costLevel || "Unavailable"}</strong></div>
              <div><span>Material Profile</span><strong>{activeContext.intelligence.materialProfile.length > 0 ? activeContext.intelligence.materialProfile.join(", ") : "Unavailable"}</strong></div>
            </div>
            {activeContext.intelligence.recommendations.length > 0 && (
              <div className="rate-intelligence-context__recommendations">
                <span>Existing recommendations</span>
                <ul>{activeContext.intelligence.recommendations.map((recommendation) => <li key={recommendation}>{recommendation}</li>)}</ul>
              </div>
            )}
            {activeContext.missingFields.length > 0 && (
              <p className="rate-intelligence-context__missing">
                Missing context: {activeContext.missingFields.join(", ")}
              </p>
            )}
          </div>

          <div className="benchmark-panel">
            <div className="benchmark-panel__header">
              <div>
                <div className="pricing-workspace__eyebrow">Rate Intelligence</div>
                <h3>QS Reference Decision</h3>
              </div>
              <span className="benchmark-panel__label">Reference only</span>
            </div>
            <div className="reference-assessment__summary">
              <div><span>Decision</span><strong className={`decision-status decision-status--${referenceDecision.status.toLowerCase().replaceAll(" ", "-")}`}>{referenceDecision.status}</strong></div>
              <div><span>References</span><strong>{referenceAssessment.candidateCount}</strong></div>
              <div><span>Independent sources</span><strong>{referenceAssessment.independentSourceCount}</strong></div>
              <div><span>Freshness</span><strong>{referenceAssessment.freshness}</strong></div>
              <div><span>Location relevance</span><strong>{referenceDecision.locationRelevance}</strong></div>
            </div>
            {referenceDecision.referenceIndication && referenceDecision.referenceIndication.type !== "conflicting_references" && (
              <p className="benchmark-panel__assessment">
                {referenceDecision.referenceIndication.type === "single_rate" ? "Reference indication" : "Evidence-supported range"}: {referenceDecision.referenceIndication.type === "single_rate"
                  ? `${referenceDecision.referenceIndication.currency || currency} ${Number(referenceDecision.referenceIndication.rate).toFixed(2)}`
                  : `${referenceDecision.referenceIndication.currency || currency} ${Number(referenceDecision.referenceIndication.low).toFixed(2)} - ${Number(referenceDecision.referenceIndication.high).toFixed(2)}`}
              </p>
            )}
            {referenceDecision.referenceIndication?.type === "conflicting_references" && (
              <p className="benchmark-panel__assessment">
                Disagreement: observed values span {currency}{Number(referenceDecision.referenceIndication.lowestObserved).toFixed(2)} - {currency}{Number(referenceDecision.referenceIndication.highestObserved).toFixed(2)} with no supported overlap.
              </p>
            )}
            {benchmarkMatches.length === 0 ? (
              <p>
                No reference rate available. Add or connect a trusted reference source to compare this item.
              </p>
            ) : (
              <div className="benchmark-panel__list">
                {benchmarkMatches.map(({ benchmark, matchScore, matchedFields, missingFields, status, explanation, sourceType, sourceName, effectiveDate, location, dateStatus }) => (
                  <article className="benchmark-card" key={benchmark.id}>
                    <div className="benchmark-card__header">
                      <strong>{benchmark.description}</strong>
                      <span>{status} · {matchScore}%</span>
                    </div>
                    <div className="benchmark-card__rate">
                      {benchmark.rate !== undefined
                        ? `${benchmark.currency} ${Number(benchmark.rate).toFixed(2)}`
                        : `${benchmark.currency} ${Number(benchmark.rateRange.low).toFixed(2)} - ${Number(benchmark.rateRange.high).toFixed(2)}`}
                      <small>/ {benchmark.unit}</small>
                    </div>
                    <div className="benchmark-card__meta">
                      <span>{benchmark.region || "Region unavailable"}</span>
                      <span>{sourceType} · {sourceName}</span>
                      <span>{effectiveDate || dateStatus}</span>
                      {location && Object.values(location).some(Boolean) && (
                        <span>{[location.city, location.province, location.region, location.country].filter(Boolean).join(", ")}</span>
                      )}
                    </div>
                    <small>Why it matched: {explanation}</small>
                    {missingFields.length > 0 && (
                      <small>Missing context: {missingFields.join(", ")}</small>
                    )}
                  </article>
                ))}
              </div>
            )}
            <p className="benchmark-panel__assessment">Why: {referenceDecision.explanation}</p>
            {referenceDecision.missingFields.length > 0 && (
              <p className="benchmark-panel__assessment">Missing context: {referenceDecision.missingFields.join(", ")}</p>
            )}
            {referenceDecision.limitations.map((limitation) => (
              <p className="benchmark-panel__assessment" key={limitation}>Limitation: {limitation}</p>
            ))}
            <p className="benchmark-panel__action">Next QS action: {referenceDecision.nextAction.label}</p>
            <p className="benchmark-panel__note">
              Benchmark references never change user pricing or calculated BOQ totals.
            </p>
          </div>

          <div className="pricing-workspace__section-label"><span className="section-marker section-marker--input" /> User input / manual pricing</div>
          <div className="pricing-workspace__inputs">
            <label>
              Material Cost
              <input
                type="number"
                min="0"
                value={activeItem.materialRate ?? ""}
                autoFocus
                onChange={(event) => updateItem(activePricingIndex, "materialRate", event.target.value)}
              />
            </label>
            <label>
              Labour Cost
              <input
                type="number"
                min="0"
                value={activeItem.labourRate ?? ""}
                onChange={(event) => updateItem(activePricingIndex, "labourRate", event.target.value)}
              />
            </label>
            <label>
              Other Cost
              <input
                type="number"
                min="0"
                value={activeItem.otherCost ?? ""}
                onChange={(event) => updateItem(activePricingIndex, "otherCost", event.target.value)}
              />
            </label>
            <label>
              Margin %
              <input
                type="number"
                min="0"
                value={activeItem.marginPercent ?? ""}
                onChange={(event) => updateItem(activePricingIndex, "marginPercent", event.target.value)}
              />
            </label>
            <label>
              Quantity
              <input
                type="number"
                min="0"
                value={activeItem.qty ?? ""}
                onChange={(event) => updateItem(activePricingIndex, "qty", event.target.value)}
              />
            </label>
            <label>
              Unit
              <select
                value={activeItem.unit ?? ""}
                onChange={(event) => updateItem(activePricingIndex, "unit", event.target.value)}
              >
                <option value="">Select unit</option>
                {units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              </select>
            </label>
          </div>

          <div className="pricing-workspace__section-label"><span className="section-marker section-marker--output" /> Calculated output</div>
          <div className="pricing-workspace__results">
            <div className="pricing-output"><span>Base Rate</span><strong>{formatValue(activeItem.baseRate)}</strong></div>
            <div className="pricing-output"><span>Margin Amount</span><strong>{formatValue(activeItem.marginAmount)}</strong></div>
            <div className="pricing-output pricing-output--emphasis"><span>Final Rate</span><strong>{formatValue(activeItem.rate)}</strong></div>
            <div className="pricing-output pricing-output--emphasis"><span>Total</span><strong>{activeItem.rate === undefined ? "Incomplete" : formatValue(activeItem.total)}</strong></div>
          </div>

          <div className="pricing-workspace__footer">
            <span>
              {activeStatus === "Priced"
                ? "Pricing complete. Values are calculated from the inputs above."
                : activeStatus === "Pricing In Progress"
                  ? "Complete all cost components to finish pricing."
                  : "Enter the cost components to begin pricing."}
            </span>
            <div>
              <button type="button" disabled={activeRequestPosition <= 0} onClick={() => selectRequest(-1)}>Previous</button>
              <span>Request {activeRequestPosition + 1} of {requestIndexes.length}</span>
              <button type="button" disabled={activeRequestPosition === requestIndexes.length - 1} onClick={() => selectRequest(1)}>Next</button>
            </div>
          </div>
        </section>
      )}
      <section className="boq-section" aria-labelledby="boq-title">
        <div className="section-heading">
          <div>
            <div className="section-kicker">Cost plan</div>
            <h2 id="boq-title">Bill of quantities</h2>
          </div>
          <span className="section-heading__hint">Edit inputs in place. Calculated values are read-only.</span>
        </div>
        <div className="boq-table-wrap">
      <table className="boq-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Unit</th>
            <th>Material Rate</th>
            <th>Labour Rate</th>
            <th>Other Cost</th>
            <th>Base Rate</th>
            <th>Proposed Margin %</th>
            <th>Margin Amount</th>
            <th>Selling Rate</th>
            <th>Total</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          {boq.map((item, index) => (
            <tr className={activePricingIndex === index ? "boq-table__row--selected" : undefined} key={index}>
              <td>
                {item.pricingRequest && (
                  <div style={{ marginBottom: "8px" }}>
                    <strong>Pricing Request</strong>
                    <span
                      className={`pricing-status pricing-status--${getPricingRequestStatus(item)
                        .toLowerCase()
                        .replaceAll(" ", "-")}`}
                    >
                      {getPricingRequestStatus(item)}
                    </span>
                    <div>{item.pricingRequest.description || item.name}</div>
                    <div>
                      {item.pricingRequest.quantity ?? item.qty ?? "-"} {item.pricingRequest.unit || item.unit || ""}
                    </div>
                  </div>
                )}
                <input
                  value={item.name}
                  onChange={(e) => updateItem(index, "name", e.target.value)}
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.qty ?? ""}
                  onChange={(e) => updateItem(index, "qty", e.target.value)}
                />
              </td>

              <td>
                <select
                  value={item.unit ?? ""}
                  onChange={(e) => updateItem(index, "unit", e.target.value)}
                >
                  <option value="">Select unit</option>
                  {units.map((unit) => (
                    <option key={unit} value={unit}>
                      {unit}
                    </option>
                  ))}
                </select>
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.materialRate ?? ""}
                  onChange={(e) =>
                    updateItem(index, "materialRate", e.target.value)
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.labourRate ?? ""}
                  onChange={(e) =>
                    updateItem(index, "labourRate", e.target.value)
                  }
                />
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.otherCost ?? ""}
                  onChange={(e) =>
                    updateItem(index, "otherCost", e.target.value)
                  }
                />
              </td>

              <td>
                {item.baseRate !== undefined && `${currency}${Number(item.baseRate).toFixed(2)}`}
                {item.pricingRequest && (
                  <button type="button" onClick={() => setActivePricingIndex(index)}>
                    {getPricingRequestStatus(item) === "Priced" ? "Review Pricing" : "Complete Pricing"}
                  </button>
                )}
                {item.baseRate === undefined && !item.pricingRequest && "Pricing Required"}
              </td>

              <td>
                <input
                  type="number"
                  min="0"
                  value={item.marginPercent ?? ""}
                  onChange={(e) =>
                    updateItem(index, "marginPercent", e.target.value)
                  }
                />
              </td>

              <td>
                {item.marginAmount !== undefined
                  ? Number(item.marginAmount).toFixed(2)
                  : "-"}
              </td>

              <td>
                {item.rate !== undefined ? (
                  isDerivedRate(item) ? `${currency}${Number(item.rate).toFixed(2)}` : (
                    <input
                      type="number"
                      min="0"
                      value={item.rate}
                      onChange={(e) => updateItem(index, "rate", e.target.value)}
                    />
                  )
                ) : (
                  "Pricing Required"
                )}
              </td>

              <td>
                {currency}
                {Number(item.total || 0).toFixed(2)}
              </td>

              <td>
                <button onClick={() => deleteItem(index)}>Delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
        </div>

        <div className="boq-section__footer">
          <button className="button-secondary" onClick={addItem}>Add BOQ item <span aria-hidden="true">+</span></button>
        </div>
      </section>
    </>
  );
}
