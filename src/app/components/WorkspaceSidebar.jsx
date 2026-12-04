"use client";

import SavedProjectsList from "./SavedProjectsList";

export default function WorkspaceSidebar({
  conversations = [],
  projects = [],
  activeProjectId,
  projectLoadError = "",
  projectsLoading = false,
  onSelectConversation,
  onOpenProject,
  onRetryProjects,
  onLogout,
  logoutError = "",
}) {
  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <section className="workspace-sidebar__section" aria-labelledby="sidebar-conversations-title">
        <div className="workspace-sidebar__heading">
          <h2 id="sidebar-conversations-title">Conversations</h2>
          <span>Current session</span>
        </div>
        <nav aria-label="Conversations in this session">
          {conversations.length === 0 ? (
            <p className="workspace-sidebar__empty">Conversation entries from this session will appear here.</p>
          ) : (
            <ul className="workspace-sidebar__conversation-list">
              {conversations.map((conversation) => (
                <li key={conversation.id}>
                  <button type="button" onClick={() => onSelectConversation?.(conversation.id)}>
                    {conversation.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
      </section>

      <section className="workspace-sidebar__section" aria-labelledby="sidebar-projects-title">
        <div className="workspace-sidebar__heading">
          <h2 id="sidebar-projects-title">Projects Created</h2>
          <span>Saved workspaces</span>
        </div>
        {projectsLoading ? <p className="workspace-sidebar__empty" role="status">Loading saved projects…</p> : null}
        {projectLoadError ? (
          <div className="workspace-sidebar__error" role="alert">
            <p>{projectLoadError}</p>
            <button className="button-quiet" type="button" onClick={onRetryProjects}>Retry loading projects</button>
          </div>
        ) : !projectsLoading ? (
          <div className="workspace-sidebar__projects">
            <SavedProjectsList projects={projects} openProject={onOpenProject} activeProjectId={activeProjectId} />
          </div>
        ) : null}
      </section>

      <div className="workspace-sidebar__footer">
        {logoutError && <p role="alert" className="workspace-sidebar__error">{logoutError}</p>}
        <button className="button-secondary" type="button" onClick={onLogout}>Log out</button>
      </div>
    </aside>
  );
}
