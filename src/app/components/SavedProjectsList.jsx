"use client";

import { buildSavedProjectSummary } from "../lib/boq/buildSavedProjectSummary";
import Link from "next/link";

export default function SavedProjectsList({ projects, archivedProjects = [], openProject, archiveProject, restoreProject, activeProjectId = null }) {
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
                  <Link className="button-quiet" href={`/projects/${encodeURIComponent(project.id)}/commercial`}>Commercial overview</Link>
                  <button className="button-quiet" type="button" onClick={() => archiveProject?.(project)}>Archive project</button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {archivedProjects.length > 0 && (
        <section className="saved-projects-list__archived" aria-labelledby="archived-projects-title">
          <h3 id="archived-projects-title">Archived projects</h3>
          <p>Archived projects keep their conversations and commercial records. Restore a project before editing its BOQ.</p>
          <div className="saved-projects-list__grid">
            {archivedProjects.map((project) => (
              <article className="saved-project-card" key={project.id}>
                <h3>{project.projectName}</h3>
                <p>Archived project</p>
                <button className="button-quiet" type="button" onClick={() => restoreProject?.(project)}>Restore project</button>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
