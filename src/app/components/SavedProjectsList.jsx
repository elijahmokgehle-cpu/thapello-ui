"use client";

import { buildSavedProjectSummary } from "../lib/boq/buildSavedProjectSummary";

export default function SavedProjectsList({ projects, openProject, activeProjectId = null }) {
  return (
    <div className="saved-projects-list">
      {projects.length === 0 ? (
        <div className="empty-state">
          <span className="empty-state__icon">↳</span>
          <strong>No saved projects yet</strong>
          <p>Save a project workspace to return to its BOQ and pricing context.</p>
        </div>
      ) : (
        <div className="saved-projects-list__grid">
          {projects.map((project) => {
            const summary = buildSavedProjectSummary(project);
            return (
              <article className={`saved-project-card${project.id === activeProjectId ? " saved-project-card--active" : ""}`} key={project.id}>
                <h3>{project.projectName}</h3>
                <div className="saved-project-card__meta"><span>{project.area || "Area not set"}</span><span>{project.location || "Location not set"}</span></div>
                <div className="saved-project-card__footer">
                  <strong>
                    {summary.label}:{" "}
                    {summary.amount === null
                      ? "Not available"
                      : `${project.currency || "R"}${summary.amount.toFixed(2)}`}
                  </strong>
                  <button className="button-quiet" onClick={() => openProject(project)}>Open project <span aria-hidden="true">→</span></button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
