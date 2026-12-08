"use client";

import SavedProjectsList from "./SavedProjectsList";

export default function WorkspaceSidebar({
  conversations = [],
  activeConversationId = null,
  conversationLoadError = "",
  projects = [],
  archivedProjects = [],
  activeProjectId,
  projectLoadError = "",
  projectsLoading = false,
  onSelectConversation,
  onNewConversation,
  onDeleteConversation,
  onRetryConversations,
  onOpenProject,
  onArchiveProject,
  onRestoreProject,
  onRetryProjects,
  onLogout,
  logoutError = "",
}) {
  return (
    <aside className="workspace-sidebar" aria-label="Workspace navigation">
      <section className="workspace-sidebar__section" aria-labelledby="sidebar-conversations-title">
        <div className="workspace-sidebar__heading">
          <h2 id="sidebar-conversations-title">Conversations</h2>
          <button className="button-quiet" type="button" onClick={onNewConversation}>New conversation</button>
        </div>
        {conversationLoadError ? (
          <div className="workspace-sidebar__error" role="alert">
            <p>{conversationLoadError}</p>
            <button className="button-quiet" type="button" onClick={onRetryConversations}>Retry conversation history</button>
          </div>
        ) : null}
        <nav aria-label="Saved conversations">
          {conversations.length === 0 ? (
            <p className="workspace-sidebar__empty">Saved conversations will appear here.</p>
          ) : (
            <ul className="workspace-sidebar__conversation-list">
              {conversations.map((conversation) => (
                <li key={conversation.id} className="workspace-sidebar__conversation-item">
                  <button type="button" aria-current={conversation.id === activeConversationId ? "page" : undefined} onClick={() => onSelectConversation?.(conversation.id)}>
                    {conversation.title || conversation.label || "Untitled conversation"}
                  </button>
                  <button className="button-quiet" type="button" aria-label={`Delete conversation ${conversation.title || "Untitled conversation"}`} onClick={() => onDeleteConversation?.(conversation.id)}>Delete</button>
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
            <SavedProjectsList projects={projects} archivedProjects={archivedProjects} openProject={onOpenProject} archiveProject={onArchiveProject} restoreProject={onRestoreProject} activeProjectId={activeProjectId} />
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
