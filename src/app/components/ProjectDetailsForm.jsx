"use client";

import { useState } from "react";

export default function ProjectDetailsForm({
  projectName,
  area,
  location,
  currency,
  setProjectName,
  setArea,
  setLocation,
  setCurrency,
  generateBOQ,
  isGenerating,
  canGenerateBoq = true,
  generationFeedback = "",
  saveProject,
  isSaving,
  isActiveProject = false,
  projectFeedback = "",
  loadProjects,
  resetBOQ,
  boqStructures,
  selectedBoqStructureId,
  setSelectedBoqStructureId,
  showBoqStructureControls = false,
}) {
  const [structureApproach, setStructureApproach] = useState("manual");

  return (
    <section className="project-details-form" aria-labelledby="project-details-title">
      <div className="subsection-heading">
        <h3 id="project-details-title">Project details</h3>
        <span>Working context</span>
      </div>
      <label>Project name<input placeholder="e.g. Riverside Office Fit-out" value={projectName} onChange={(e) => setProjectName(e.target.value)} /></label>
      <div className="project-details-form__row">
        <label>Area<input placeholder="m²" value={area} onChange={(e) => setArea(e.target.value)} /></label>
        <label>Currency<select value={currency} onChange={(e) => setCurrency(e.target.value)}>
        <option value="R">R</option>
        <option value="$">$</option>
        <option value="€">€</option>
        <option value="£">£</option>
        </select></label>
      </div>
      <label>Location<input placeholder="City or project location" value={location} onChange={(e) => setLocation(e.target.value)} /></label>
      {showBoqStructureControls && <fieldset className="boq-structure-approach">
        <legend>BOQ structure approach</legend>
        <label className="boq-structure-approach__option boq-structure-approach__option--unavailable">
          <input
            type="radio"
            name="boq-structure-approach"
            value="automatic"
            checked={structureApproach === "automatic"}
            disabled
            readOnly
          />
          <span>
            <strong>Automatic</strong>
            <small>
              Automatic recommendations are not available in V2. No supported
              project-based structure selector is registered.
            </small>
          </span>
        </label>
        <label className="boq-structure-approach__option">
          <input
            type="radio"
            name="boq-structure-approach"
            value="manual"
            checked={structureApproach === "manual"}
            onChange={() => setStructureApproach("manual")}
          />
          <span>
            <strong>Manual input</strong>
            <small>
              Choose a registered structure. Provisional catalogue items must
              be selected and added manually.
            </small>
          </span>
        </label>
      </fieldset>}
      {showBoqStructureControls && structureApproach === "manual" && (
        <>
          <label>
            BOQ structure
            <select
              value={selectedBoqStructureId}
              onChange={(event) => setSelectedBoqStructureId(event.target.value)}
            >
              <option value="" disabled>Choose a registered structure</option>
              {boqStructures.map((structure) => (
                <option key={structure.id} value={structure.id}>
                  {structure.label}
                </option>
              ))}
            </select>
          </label>
          <p role="note">
            {selectedBoqStructureId
              ? boqStructures.find(({ id }) => id === selectedBoqStructureId)
                  ?.description || "This BOQ structure is not supported."
              : "Select a supported structure before generating. Your existing BOQ will not be changed."}
          </p>
        </>
      )}
      <div className="project-details-form__actions">
        <button className="button-primary" onClick={generateBOQ} disabled={isGenerating || !canGenerateBoq}>{isGenerating ? "Generating..." : "Generate BOQ"}</button>
        <button className="button-secondary" onClick={saveProject} disabled={isSaving}>{isSaving ? "Saving..." : isActiveProject ? "Save changes" : "Save project"}</button>
        <button className="button-quiet" onClick={loadProjects}>Load projects</button>
        <button className="button-quiet" onClick={resetBOQ}>Reset</button>
      </div>
      {generationFeedback && (
        <p
          className="project-details-form__feedback"
          role={/failed|unable|clarify|blocked/i.test(generationFeedback) ? "alert" : "status"}
        >
          {generationFeedback}
        </p>
      )}
      {projectFeedback && (
        <p
          className="project-details-form__feedback"
          role={/failed|unable|sign in|enter a project/i.test(projectFeedback) ? "alert" : "status"}
        >
          {projectFeedback}
        </p>
      )}
    </section>
  );
}
