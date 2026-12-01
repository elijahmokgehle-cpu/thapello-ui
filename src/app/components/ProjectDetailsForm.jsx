"use client";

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
  saveProject,
  isSaving,
  loadProjects,
  resetBOQ,
  boqStructures,
  selectedBoqStructureId,
  setSelectedBoqStructureId,
}) {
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
      <label>
        BOQ structure
        <select
          value={selectedBoqStructureId}
          onChange={(event) => setSelectedBoqStructureId(event.target.value)}
        >
          <option value="">Select BOQ structure</option>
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
          : "Choose a supported structure before generating. Selection does not change your existing BOQ."}
      </p>
      <div className="project-details-form__actions">
        <button className="button-primary" onClick={generateBOQ} disabled={isGenerating || !selectedBoqStructureId}>{isGenerating ? "Generating..." : "Generate BOQ"}</button>
        <button className="button-secondary" onClick={saveProject} disabled={isSaving}>{isSaving ? "Saving..." : "Save project"}</button>
        <button className="button-quiet" onClick={loadProjects}>Load projects</button>
        <button className="button-quiet" onClick={resetBOQ}>Reset</button>
      </div>
    </section>
  );
}
