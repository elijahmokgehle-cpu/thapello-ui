"use client";

import { useRef, useState } from "react";
import {
  COMPONENT_APPLICABILITY,
  RATE_COMPONENT_FIELDS,
} from "../lib/boq/calculateBoqTotals";
import { getMeasurementRule } from "../lib/boq/measureBoqQuantity";
import {
  getPricingRequest,
  getPricingRequestStatus,
  isPricingRequest,
  summarizePricingRequests,
} from "../lib/boq/buildPricingRequest";
import { assessRateEvidence } from "../lib/intelligence/constructionIntelligence";
import { summarizeReferenceRateIntelligence } from "../lib/intelligence/summarizeReferenceRateIntelligence";

const COMPONENT_LABELS = {
  materialRate: "Material",
  labourRate: "Labour",
  otherCost: "Other cost",
};

const PRICING_STATUS_LABELS = {
  complete: "Complete",
  incomplete: "Incomplete",
  provisional: "Needs clarification",
  invalid: "Invalid input",
};

export default function BOQEditor({
  boq,
  updateItem,
  addItem,
  deleteItem,
  moveItem,
  currency,
  sections = [],
  projectProfile,
  intelligenceProfile,
  projectContext = {},
  benchmarks = [],
  maxItemsReached = false,
  globalMarginPercent = "",
  onGlobalMarginChange,
  onApplyGlobalMargin,
  onSetHidden,
}) {
  const [activePricingIndex, setActivePricingIndex] = useState(null);
  const [showHiddenItems, setShowHiddenItems] = useState(false);
  const tableWrapRef = useRef(null);
  const moveTable = (axis, direction) => {
    const element = tableWrapRef.current;
    if (!element) return;
    if (axis === "horizontal") element.scrollBy({ left: direction * Math.max(260, element.clientWidth * 0.7), behavior: "smooth" });
    else element.scrollBy({ top: direction * Math.max(260, element.clientHeight * 0.7), behavior: "smooth" });
  };
  const requestSummary = summarizePricingRequests(boq);
  const referenceSummary = summarizeReferenceRateIntelligence({
    boq,
    projectProfile,
    intelligenceProfile,
    projectContext,
    benchmarks,
  });
  const requestIndexes = Array.isArray(boq)
    ? boq.reduce(
        (indexes, item, index) =>
          isPricingRequest(item) ? [...indexes, index] : indexes,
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
    "No.",
    "t",
    "item",
  ];
  const dimensionFields = [
    ["length", "Length"],
    ["width", "Width"],
    ["depth", "Depth"],
  ];

  if (!Array.isArray(boq)) return null;

  const activeItem =
    activePricingIndex === null ? null : boq[activePricingIndex];
  const activeStatus = activeItem
    ? getPricingRequestStatus(activeItem)
    : null;
  const activeRequest = activeItem
    ? getPricingRequest(activeItem, projectContext)
    : null;
  const activeRateEvidence = activeItem
    ? assessRateEvidence({
        request: activeRequest,
        projectProfile,
        intelligenceProfile,
        benchmarks,
      })
    : null;
  const activeContext = activeRateEvidence?.context || null;
  const benchmarkMatches = activeRateEvidence?.benchmarkMatches || [];
  const referenceAssessment = activeRateEvidence?.assessment || null;
  const referenceDecision = activeRateEvidence?.decision || null;
  const formatValue = (value) =>
    value === undefined || value === null || !Number.isFinite(Number(value))
      ? "Not available"
      : `${currency}${Number(value).toFixed(2)}`;
  const pricingExplanation = (item) => {
    if (item.pricingStatus === "provisional") {
      if (!item.pricingBasis || item.pricingBasis === "unresolved") {
        return "Choose a pricing basis to clarify this item.";
      }
      const unresolvedFields = RATE_COMPONENT_FIELDS.filter(
        (field) =>
          item.componentApplicability?.[field] === undefined ||
          item.componentApplicability[field] === "unresolved"
      );
      return unresolvedFields.length > 0
        ? `Decide whether ${unresolvedFields.map((field) => COMPONENT_LABELS[field]).join(", ")} applies.`
        : "Pricing needs clarification.";
    }
    if (item.pricingStatus === "incomplete") {
      const missingFields = [];
      if (typeof item.name !== "string" || item.name.trim() === "") {
        missingFields.push("description");
      }
      if (item.qty === undefined || item.qty === "") missingFields.push("quantity");
      if (!item.unit) missingFields.push("unit");
      if (item.pricingBasis === "manual" &&
        (item.manualRate === undefined || item.manualRate === "")) {
        missingFields.push("manual rate");
      }
      if (item.pricingBasis === "components") {
        RATE_COMPONENT_FIELDS.forEach((field) => {
          if (
            item.componentApplicability?.[field] === "applicable" &&
            (item[field] === undefined || item[field] === "")
          ) {
            missingFields.push(`${COMPONENT_LABELS[field].toLowerCase()} rate`);
          }
        });
      }
      return missingFields.length > 0
        ? `Required: ${missingFields.join(", ")}.`
        : "Complete the required pricing inputs.";
    }
    if (item.pricingStatus === "invalid") {
      return "Check pricing inputs, quantity, and margin for valid values.";
    }
    return "Pricing is complete.";
  };
  const selectRequest = (offset) => {
    const nextPosition = activeRequestPosition + offset;
    if (nextPosition >= 0 && nextPosition < requestIndexes.length) {
      setActivePricingIndex(requestIndexes[nextPosition]);
    }
  };
  const updateApplicability = (index, item, field, value) => {
    updateItem(index, "componentApplicability", {
      ...item.componentApplicability,
      [field]: value,
    });
  };
  const renderComponentControl = (item, index, field) => {
    const applicability = item.componentApplicability?.[field];
    return (
      <div>
        {item.pricingBasis === "components" && (
          <select
            aria-label={`${COMPONENT_LABELS[field]} applicability for ${item.name || `item ${index + 1}`}`}
            value={applicability ?? ""}
            onChange={(event) =>
              updateApplicability(index, item, field, event.target.value)
            }
          >
            <option value="">Choose applicability</option>
            {COMPONENT_APPLICABILITY.map((option) => (
              <option key={option} value={option}>
                {option === "not_applicable" ? "Not applicable" : option}
              </option>
            ))}
          </select>
        )}
        <input
          type="number"
          min="0"
          aria-label={`${COMPONENT_LABELS[field]} rate for ${item.name || `item ${index + 1}`}`}
          value={item[field] ?? ""}
          onChange={(event) => updateItem(index, field, event.target.value)}
        />
        {item.pricingBasis === "components" &&
          applicability === "not_applicable" &&
          item[field] !== undefined && (
            <small>Stored value excluded from this basis</small>
          )}
        {item.pricingBasis === "manual" && (
          <small>Inactive under manual pricing</small>
        )}
      </div>
    );
  };
  const renderQuantityControl = (item, index) => {
    const catalogueMeasurementMethod = item.catalogueMeasurementMethod;
    const catalogueAllowsDimensions = !item.catalogueItemId ||
      ["length", "area", "volume"].includes(catalogueMeasurementMethod);
    const rule = catalogueAllowsDimensions
      ? getMeasurementRule(item.unit)
      : null;
    const measurement = item.measurement || {};
    const dimensions = measurement.dimensions || {};
    const measurementStatus = item.measurementStatus || "incomplete";
    const measurementErrors = item.measurementErrors || [];

    return (
      <div className="boq-measurement">
        <select
          aria-label={`Quantity method for ${item.name || `item ${index + 1}`}`}
          value={item.quantitySource === "dimensions" ? "dimensions" : "manual"}
          onChange={(event) => {
            if (event.target.value === "dimensions") {
              updateItem(index, {
                quantitySource: "dimensions",
                measurement: {
                  ...measurement,
                  dimensions: { ...dimensions },
                },
              });
            } else {
              updateItem(index, { quantitySource: "manual" });
            }
          }}
        >
          <option value="manual">Enter quantity</option>
          <option value="dimensions" disabled={!rule}>
            {rule ? `Measure ${rule.label.toLowerCase()}` : "Dimensions unavailable for unit"}
          </option>
        </select>

        {item.quantitySource === "dimensions" ? (
          <>
            <div className="boq-measurement__dimensions">
              {(rule?.dimensions || dimensionFields.map(([field]) => field)).map(
                (field) => {
                  const label =
                    dimensionFields.find(([key]) => key === field)?.[1] ||
                    field;
                  return (
                    <label key={field}>
                      {label} (m)
                      <input
                        type="number"
                        min="0"
                        step="any"
                        aria-label={`${label} in metres for ${item.name || `item ${index + 1}`}`}
                        value={dimensions[field] ?? ""}
                        onChange={(event) =>
                          updateItem(index, {
                            measurement: {
                              ...measurement,
                              dimensions: {
                                ...dimensions,
                                [field]: event.target.value,
                              },
                            },
                          })
                        }
                      />
                    </label>
                  );
                }
              )}
            </div>
            <div
              className={`boq-measurement__result boq-measurement__result--${measurementStatus}`}
              role={measurementStatus === "invalid" ? "alert" : "status"}
            >
              {measurementStatus === "complete"
                ? `Calculated: ${item.qty} ${item.unit}`
                : measurementStatus === "invalid"
                  ? measurementErrors.join(" ")
                  : `Enter ${rule?.dimensions
                      .filter(
                        (field) =>
                          dimensions[field] === undefined ||
                          dimensions[field] === ""
                      )
                      .map(
                        (field) =>
                          dimensionFields.find(([key]) => key === field)?.[1] ||
                          field
                      )
                      .join(", ")} in metres.`}
            </div>
            {rule && (
              <small>
                {rule.label} rule:{" "}
                {rule.dimensions
                  .map(
                    (field) =>
                      dimensionFields.find(([key]) => key === field)?.[1] ||
                      field
                  )
                  .join(" × ")}
                . No unit conversion.
              </small>
            )}
            {!rule && (
              <small>
                No dimension rule supports this unit. Switch to direct quantity entry.
              </small>
            )}
          </>
        ) : (
          <>
            <input
              type="number"
              min="0"
              step="any"
              aria-label={`Quantity for ${item.name || `item ${index + 1}`}`}
              value={item.qty ?? ""}
              onChange={(event) => updateItem(index, "qty", event.target.value)}
            />
            <small>
              {item.catalogueItemId
                ? item.catalogueMeasurementEngineSupport === "not-implemented"
                  ? `${item.catalogueMeasurementLabel}. Use a directly measured quantity; no automatic rule is implemented.`
                  : `${item.catalogueMeasurementLabel}. Enter the measured quantity.`
                : "Manually entered quantity"}
            </small>
          </>
        )}
      </div>
    );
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
      {activeItem && isPricingRequest(activeItem) && (
        <section className="pricing-workspace" aria-labelledby="pricing-workspace-title">
          <div className="pricing-workspace__header">
            <div>
              <div className="pricing-workspace__eyebrow">Pricing Workspace</div>
              <h2 id="pricing-workspace-title">
                {activeItem.name || "Unnamed item"}
              </h2>
              <p>
                Pricing Request · {activeItem.qty ?? "-"} {activeItem.unit || ""}
              </p>
            </div>
            <span className={`pricing-status pricing-status--${activeStatus.toLowerCase().replaceAll(" ", "-")}`}>
              {activeStatus}
            </span>
            <span className="pricing-status">
              {PRICING_STATUS_LABELS[activeItem.pricingStatus]}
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
              <div><span>Project</span><strong>{activeRequest.projectContext?.projectName || "Unavailable"}</strong></div>
              <div><span>Project Area</span><strong>{activeRequest.projectContext?.area || "Unavailable"}</strong></div>
              <div><span>Project Location</span><strong>{activeRequest.projectContext?.location || "Unavailable"}</strong></div>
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

          <div className="pricing-workspace__section-label"><span className="section-marker section-marker--input" /> Pricing inputs</div>
          <div className="pricing-workspace__inputs">
            <label>
              Pricing basis
              <select
                value={activeItem.pricingBasis ?? "unresolved"}
                onChange={(event) =>
                  updateItem(activePricingIndex, "pricingBasis", event.target.value)
                }
              >
                <option value="unresolved">Needs clarification</option>
                <option value="manual">Manual rate</option>
                <option value="components">Cost components</option>
              </select>
            </label>
            {activeItem.pricingBasis === "manual" && (
              <label>
                Manual rate
                <input
                  type="number"
                  min="0"
                  value={activeItem.manualRate ?? ""}
                  onChange={(event) =>
                    updateItem(activePricingIndex, "manualRate", event.target.value)
                  }
                />
              </label>
            )}
            {activeItem.pricingBasis === "unresolved" &&
              activeItem.rate !== undefined && (
                <p role="note">
                  Legacy rate retained but not confirmed: {formatValue(activeItem.rate)}
                </p>
              )}
            {activeItem.pricingBasis === "components" &&
              RATE_COMPONENT_FIELDS.map((field) => (
                <label key={field}>
                  {COMPONENT_LABELS[field]} applicability
                  <select
                    value={activeItem.componentApplicability?.[field] ?? ""}
                    onChange={(event) =>
                      updateApplicability(
                        activePricingIndex,
                        activeItem,
                        field,
                        event.target.value
                      )
                    }
                  >
                    <option value="">Choose applicability</option>
                    {COMPONENT_APPLICABILITY.map((option) => (
                      <option key={option} value={option}>
                        {option === "not_applicable" ? "Not applicable" : option}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            {activeItem.pricingBasis === "components" &&
              RATE_COMPONENT_FIELDS.map((field) => (
                <label key={`${field}-value`}>
                  {COMPONENT_LABELS[field]} rate
                  <input
                    type="number"
                    min="0"
                    value={activeItem[field] ?? ""}
                    onChange={(event) =>
                      updateItem(activePricingIndex, field, event.target.value)
                    }
                  />
                </label>
              ))}
            <label>
              Margin %
              <input
                type="number"
                min="0"
                value={activeItem.marginPercent ?? ""}
                onChange={(event) => updateItem(activePricingIndex, "marginPercent", event.target.value)}
              />
            </label>
            <div className="pricing-workspace__scope-note">
              Quantity and unit are managed in the BOQ row above so each item has one source of truth.
            </div>
          </div>

          <div className="pricing-workspace__section-label"><span className="section-marker section-marker--output" /> Calculated output</div>
          <p role="status">{pricingExplanation(activeItem)}</p>
          <div className="pricing-workspace__results">
            <div className="pricing-output"><span>Base Rate</span><strong>{formatValue(activeItem.baseRate)}</strong></div>
            <div className="pricing-output"><span>Margin Amount</span><strong>{formatValue(activeItem.marginAmount)}</strong></div>
            <div className="pricing-output pricing-output--emphasis">
              <span>{activeItem.pricingStatus === "complete" ? "Final Rate" : "Rate candidate"}</span>
              <strong>
                {activeItem.pricingStatus === "complete"
                  ? formatValue(activeItem.rate)
                  : activeItem.provisionalRate !== undefined
                    ? `${formatValue(activeItem.provisionalRate)} · provisional`
                    : "Not available"}
              </strong>
            </div>
            <div className="pricing-output pricing-output--emphasis">
              <span>{activeItem.pricingStatus === "complete" ? "Line total" : "Provisional line total"}</span>
              <strong>
                {activeItem.pricingStatus === "complete"
                  ? formatValue(activeItem.total)
                  : activeItem.provisionalTotal !== undefined
                    ? formatValue(activeItem.provisionalTotal)
                    : "Not available"}
              </strong>
            </div>
          </div>

          <div className="pricing-workspace__footer">
            <span>
              {activeItem.pricingStatus === "complete"
                ? "Pricing complete. Values are calculated from the inputs above."
                : pricingExplanation(activeItem)}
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
            <div className="section-kicker">03 / Build and price BOQ</div>
            <h2 id="boq-title">Bill of quantities</h2>
          </div>
          <span className="section-heading__hint">Edit inputs in place. Calculated values are read-only.</span>
        </div>
        <nav className="boq-table-navigation" aria-label="BOQ table navigation">
          <span>Table navigation</span>
          <button type="button" aria-label="Scroll BOQ columns left" onClick={() => moveTable("horizontal", -1)}>← Columns</button>
          <button type="button" aria-label="Scroll BOQ columns right" onClick={() => moveTable("horizontal", 1)}>Columns →</button>
          <button type="button" aria-label="Scroll BOQ rows up" onClick={() => moveTable("vertical", -1)}>↑ Rows</button>
          <button type="button" aria-label="Scroll BOQ rows down" onClick={() => moveTable("vertical", 1)}>↓ Rows</button>
        </nav>
        <div
          className="boq-table-wrap"
          ref={tableWrapRef}
          role="region"
          aria-label="Scrollable BOQ table"
          tabIndex={0}
        >
      <table className="boq-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Qty</th>
            <th>Unit</th>
            <th>Pricing Basis</th>
            <th>Manual Rate</th>
            <th>Material</th>
            <th>Labour</th>
            <th>Other Cost</th>
            <th>Base Rate</th>
            <th>
              Proposed Margin %
              <div className="boq-global-margin">
                <label>
                  Global margin %
                  <input type="number" min="0" max="99.99" step="any" value={globalMarginPercent} onChange={(event) => onGlobalMarginChange?.(event.target.value)} />
                </label>
                <button type="button" onClick={() => onApplyGlobalMargin?.(false)}>Apply global margin</button>
                <button type="button" className="button-quiet" onClick={() => onApplyGlobalMargin?.(true)}>Reapply global margin</button>
              </div>
            </th>
            <th>Margin Amount</th>
            <th>Final Rate</th>
            <th>Line Total</th>
            <th>Action</th>
          </tr>
        </thead>

        <tbody>
          {boq.map((item, index) => ({ item, index }))
            .filter(({ item }) => !item.hidden)
            .map(({ item, index }) => (
            <tr
              className={activePricingIndex === index ? "boq-table__row--selected" : undefined}
              key={item.id ?? index}
            >
              <td>
                {item.variationNumber && (
                  <small className="boq-catalogue-provenance">
                    Additional item from variation {item.variationNumber}
                  </small>
                )}
                {isPricingRequest(item) && (
                  <div style={{ marginBottom: "8px" }}>
                    <strong>Pricing Request</strong>
                    <span
                      className={`pricing-status pricing-status--${getPricingRequestStatus(item)
                        .toLowerCase()
                        .replaceAll(" ", "-")}`}
                    >
                      {getPricingRequestStatus(item)}
                    </span>
                  </div>
                )}
                <span className="boq-row-number">Item {index + 1}</span>
                <input
                  aria-label={`Description for item ${index + 1}`}
                  value={item.name}
                  onChange={(e) => updateItem(index, "name", e.target.value)}
                />
                <label className="boq-row-field">
                  Section
                  <select
                    aria-label={`Section for ${item.name || `item ${index + 1}`}`}
                    value={item.sectionId ?? ""}
                    onChange={(event) =>
                      updateItem(index, "sectionId", event.target.value)
                    }
                  >
                    <option value="">Unassigned</option>
                    {item.sectionId &&
                      !sections.some(({ id }) => id === item.sectionId) && (
                        <option value={item.sectionId}>
                          Unregistered section ({item.sectionId})
                        </option>
                      )}
                    {sections.map((section) => (
                      <option key={section.id} value={section.id}>
                        {section.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="boq-row-field">
                  Notes / assumptions
                  <textarea
                    aria-label={`Notes and assumptions for ${item.name || `item ${index + 1}`}`}
                    rows={2}
                    value={item.notes ?? item.customNote ?? ""}
                    onChange={(event) =>
                      updateItem(index, "notes", event.target.value)
                    }
                  />
                </label>
                {item.catalogueItemId && (
                  <small className="boq-catalogue-provenance">
                    Catalogue {item.catalogueItemId} · v{item.catalogueVersion} ·{" "}
                    {item.catalogueStatus}
                    {item.catalogueDefinitionSnapshot?.source?.locator
                      ? ` · ${item.catalogueDefinitionSnapshot.source.locator}`
                      : " · source page not verified"}
                  </small>
                )}
                <span
                  className={`pricing-status pricing-status--${item.pricingStatus}`}
                  style={{
                    backgroundColor: item.pricingStatus === "complete"
                      ? "#dcefe1"
                      : item.pricingStatus === "invalid"
                        ? "#f6dddd"
                        : item.pricingStatus === "provisional"
                          ? "#e7e2f5"
                          : "#f6edc9",
                    color: item.pricingStatus === "complete"
                      ? "#28613c"
                      : item.pricingStatus === "invalid"
                        ? "#8a2929"
                        : item.pricingStatus === "provisional"
                          ? "#514078"
                          : "#765718",
                  }}
                  title={pricingExplanation(item)}
                >
                  {PRICING_STATUS_LABELS[item.pricingStatus] || "Invalid input"}
                </span>
                <small>{pricingExplanation(item)}</small>
              </td>

              <td>{renderQuantityControl(item, index)}</td>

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
                <select
                  aria-label={`Pricing basis for ${item.name || `item ${index + 1}`}`}
                  value={item.pricingBasis ?? "unresolved"}
                  onChange={(event) =>
                    updateItem(index, "pricingBasis", event.target.value)
                  }
                >
                  <option value="unresolved">Needs clarification</option>
                  <option value="manual">Manual rate</option>
                  <option value="components">Cost components</option>
                </select>
              </td>

              <td>
                {item.pricingBasis === "manual" ? (
                  <input
                    type="number"
                    min="0"
                    aria-label={`Manual rate for ${item.name || `item ${index + 1}`}`}
                    value={item.manualRate ?? ""}
                    onChange={(event) =>
                      updateItem(index, "manualRate", event.target.value)
                    }
                  />
                ) : item.manualRate !== undefined ? (
                  <small>Inactive: {formatValue(item.manualRate)}</small>
                ) : item.pricingBasis !== "components" &&
                  item.rate !== undefined ? (
                  <small>Legacy: {formatValue(item.rate)} (unconfirmed)</small>
                ) : (
                  "-"
                )}
              </td>

              {RATE_COMPONENT_FIELDS.map((field) => (
                <td key={field}>{renderComponentControl(item, index, field)}</td>
              ))}

              <td>
                {item.baseRate !== undefined
                  ? `${item.pricingStatus === "complete" ? "" : "Candidate: "}${formatValue(item.baseRate)}`
                  : "Not available"}
                {isPricingRequest(item) && (
                  <button type="button" onClick={() => setActivePricingIndex(index)}>
                    {getPricingRequestStatus(item) === "Priced" ? "Review Pricing" : "Complete Pricing"}
                  </button>
                )}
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
                  ? formatValue(item.marginAmount)
                  : "-"}
              </td>

              <td>
                {item.pricingStatus === "complete"
                  ? formatValue(item.rate)
                  : item.provisionalRate !== undefined
                    ? `${formatValue(item.provisionalRate)} (provisional)`
                    : "Not confirmed"}
              </td>

              <td>
                {item.pricingStatus === "complete"
                  ? formatValue(item.total)
                  : item.provisionalTotal !== undefined
                    ? `${formatValue(item.provisionalTotal)} (provisional)`
                    : "Not available"}
              </td>

              <td>
                <div className="boq-row-actions">
                  <button
                    type="button"
                    className="button-quiet"
                    aria-label={`Move item ${index + 1} up`}
                    disabled={index === 0}
                    onClick={() => moveItem(index, -1)}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    className="button-quiet"
                    aria-label={`Move item ${index + 1} down`}
                    disabled={index === boq.length - 1}
                    onClick={() => moveItem(index, 1)}
                  >
                    Move down
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const label = item.name?.trim() || `row ${index + 1}`;
                      if (
                        window.confirm(
                          `Remove "${label}" from the current BOQ draft?`
                        )
                      ) {
                        deleteItem(index);
                      }
                    }}
                  >
                    Delete
                  </button>
                  <button type="button" className="button-quiet" onClick={() => onSetHidden?.(index, true)}>Hide</button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
        </div>

        {boq.some((item) => item.hidden) && (
          <section className="boq-hidden-items" aria-label="Hidden BOQ items">
            <button type="button" className="button-quiet" aria-expanded={showHiddenItems} onClick={() => setShowHiddenItems((value) => !value)}>
              {showHiddenItems ? "Hide hidden items" : `Show Hidden Items (${boq.filter((item) => item.hidden).length})`}
            </button>
            {showHiddenItems && <ul>
              {boq.map((item, index) => item.hidden ? (
                <li key={item.id || `hidden-${index}`}>
                  <span>Hidden · {item.name || `Item ${index + 1}`} · {item.qty ?? "Quantity unavailable"} {item.unit || ""}</span>
                  <button type="button" className="button-secondary" onClick={() => onSetHidden?.(index, false)}>Restore</button>
                </li>
              ) : null)}
            </ul>}
          </section>
        )}

        <div className="boq-section__footer">
          <button type="button" className="button-secondary" onClick={addItem} disabled={maxItemsReached}>
            {maxItemsReached ? "50-item limit reached" : "Add BOQ item"} {!maxItemsReached && <span aria-hidden="true">+</span>}
          </button>
          {maxItemsReached && <p role="status">This document has reached 50 line items. Create a separate document or work package for additional items.</p>}
        </div>
      </section>
    </>
  );
}
