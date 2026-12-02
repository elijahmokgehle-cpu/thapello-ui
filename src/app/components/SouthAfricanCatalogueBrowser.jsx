"use client";

import { useState } from "react";
import {
  listSouthAfricanBuildingSections,
  searchSouthAfricanBuildingItems,
} from "../lib/boq/southAfricanBuildingCatalogue";

export default function SouthAfricanCatalogueBrowser({ onAddItem, maxItemsReached = false }) {
  const [query, setQuery] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [selectedItemId, setSelectedItemId] = useState("");
  const [feedback, setFeedback] = useState("");
  const sections = listSouthAfricanBuildingSections();
  const items = searchSouthAfricanBuildingItems(query, sectionId);
  const selectedItem = items.find(({ id }) => id === selectedItemId) || null;

  const addSelectedItem = () => {
    if (!selectedItem) return;
    const added = onAddItem(selectedItem.id);
    setFeedback(
      added === "limit"
        ? "This document has reached its 50-line-item limit. Create a separate document or work package for additional items."
        : added
        ? `${selectedItem.id} added to the BOQ. Enter its quantity and complete the bracketed description details.`
        : `${selectedItem.id} is already in the BOQ with the same catalogue description. Edit that row or its description before adding another instance.`
    );
  };

  return (
    <section
      className="catalogue-browser"
      aria-labelledby="catalogue-browser-title"
    >
      <div className="section-heading">
        <div>
          <div className="section-kicker">Browse catalogue manually</div>
          <h2 id="catalogue-browser-title">Select a construction item</h2>
        </div>
        <span className="section-heading__hint">
          Eight sections · 24 provisional definitions
        </span>
      </div>
      <p className="catalogue-browser__intro">
        Search and review a definition, then add it as an editable BOQ row.
        Catalogue items contain no assumed quantity, specification or rate.
      </p>
      <div className="catalogue-browser__filters">
        <label>
          Search catalogue
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setSelectedItemId("");
              setFeedback("");
            }}
            placeholder="Search item, section or catalogue ID"
          />
        </label>
        <label>
          Work section
          <select
            value={sectionId}
            onChange={(event) => {
              setSectionId(event.target.value);
              setSelectedItemId("");
              setFeedback("");
            }}
          >
            <option value="">All eight sections</option>
            {sections.map((section) => (
              <option key={section.id} value={section.id}>
                {section.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="catalogue-browser__results" aria-live="polite">
        <span>
          {items.length} {items.length === 1 ? "definition" : "definitions"}
        </span>
        {items.length > 0 ? (
          <ul>
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={
                    selectedItemId === item.id
                      ? "catalogue-browser__item catalogue-browser__item--selected"
                      : "catalogue-browser__item"
                  }
                  aria-pressed={selectedItemId === item.id}
                  onClick={() => {
                    setSelectedItemId(item.id);
                    setFeedback("");
                  }}
                >
                  <span>
                    <strong>{item.subsection}</strong>
                    <small>{item.section} · {item.id}</small>
                  </span>
                  <span>{item.unit}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>No catalogue definitions match this search.</p>
        )}
      </div>
      {selectedItem && (
        <article className="catalogue-browser__detail">
          <div className="catalogue-browser__detail-heading">
            <div>
              <span className="catalogue-browser__status">
                Provisional catalogue definition · editable
              </span>
              <h3>{selectedItem.subsection}</h3>
            </div>
            <span>{selectedItem.id} · v{selectedItem.catalogueVersion}</span>
          </div>
          <p>{selectedItem.description}</p>
          <p className="catalogue-browser__selection-note" role="note">
            You can add and edit this item now. Its specification, measured quantity, and rate remain unverified until supported by project information and reviewed.
          </p>
          <dl>
            <div>
              <dt>Section and unit</dt>
              <dd>{selectedItem.section} · {selectedItem.unit}</dd>
            </div>
            <div>
              <dt>Measurement method</dt>
              <dd>
                {selectedItem.measurement.label}
                {selectedItem.measurement.engineSupport === "not-implemented" &&
                  " — specialized calculation unavailable; enter a QS-measured quantity directly"}
              </dd>
            </div>
            <div>
              <dt>Required inputs</dt>
              <dd>{selectedItem.measurement.requiredInputs.join(", ")}</dd>
            </div>
            <div>
              <dt>Not assumed</dt>
              <dd>{selectedItem.exclusions.join(" ") || "No additional exclusions recorded."}</dd>
            </div>
            <div>
              <dt>Source</dt>
              <dd>
                <a href={selectedItem.source.pdfUrl} target="_blank" rel="noreferrer">
                  {selectedItem.source.title} ({selectedItem.source.edition})
                </a>
                {selectedItem.source.locator
                  ? ` · ${selectedItem.source.locator}`
                  : " · No item-specific page reference verified"}
                {` — ${selectedItem.source.scopeNote}`}
              </dd>
            </div>
          </dl>
          <div className="catalogue-browser__actions">
            <button type="button" className="button-primary" onClick={addSelectedItem} disabled={maxItemsReached}>
              {maxItemsReached ? "50-item document limit reached" : "Add selected item to BOQ"}
            </button>
            <span>{maxItemsReached ? "Create another document or work package for additional items." : "Quantity and pricing remain unentered until you provide them."}</span>
          </div>
          {feedback && <p role="status">{feedback}</p>}
        </article>
      )}
    </section>
  );
}
