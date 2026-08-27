"use client";

export default function SavedProjectsList({ projects, openProject }) {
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
          {projects.map((project) => (
            <article className="saved-project-card" key={project.id}>
              <h3>{project.projectName}</h3>
              <div className="saved-project-card__meta"><span>{project.area || "Area not set"}</span><span>{project.location || "Location not set"}</span></div>
              <div className="saved-project-card__footer"><strong>{project.currency || "R"}{Number(project.grandTotal || 0).toFixed(2)}</strong><button className="button-quiet" onClick={() => openProject(project)}>Open project <span aria-hidden="true">→</span></button></div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
