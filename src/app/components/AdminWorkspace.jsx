"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import useAuth from "../lib/useAuth";
import { logoutUser } from "../lib/auth";
import { PLATFORM_ROLES } from "../lib/admin/platformRoles.js";
import styles from "../admin/admin.module.css";

function formatDate(value) {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? "Not recorded" : parsed.toLocaleString();
}

function formatRole(role) {
  return role === PLATFORM_ROLES.SUPER_ADMIN ? "Platform super admin"
    : role === PLATFORM_ROLES.ADMIN ? "Platform admin"
      : "Customer";
}

function AdminProjectRecords({ inspection }) {
  const { project, records, truncated } = inspection;
  const boqItems = Array.isArray(project.boq) ? project.boq : [];
  return (
    <div className={styles.inspection}>
      <header className={styles.inspectionHeader}>
        <div>
          <p className={styles.eyebrow}>Read-only customer oversight</p>
          <h3>{project.projectName || "Unnamed project"}</h3>
          <p>{[project.location, project.projectType, project.currency].filter(Boolean).join(" · ") || "Project details not supplied"}</p>
        </div>
        <span className={styles.status}>{project.archivedAt ? "Archived" : "Active"}</span>
      </header>
      <h4>Bill of quantities <span>{boqItems.length} saved lines</span></h4>
      {boqItems.length ? (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Description</th><th>Unit</th><th>Quantity</th><th>Rate</th><th>Stored amount</th></tr></thead>
            <tbody>{boqItems.map((item, index) => (
              <tr key={item.id || `boq-line-${index}`}>
                <td>{item.name || item.description || "Unnamed line"}</td>
                <td>{item.unit || "—"}</td>
                <td>{item.qty ?? item.quantity ?? "—"}</td>
                <td>{item.rate ?? item.unitRate ?? "—"}</td>
                <td>{item.amount ?? item.total ?? "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : <p className={styles.empty}>No BOQ lines are stored on this project.</p>}

      <div className={styles.recordGroups}>
        {Object.entries(records || {}).map(([collection, entries]) => (
          <details className={styles.recordGroup} key={collection}>
            <summary>{collection} <span>{entries.length}{truncated?.[collection] ? "+" : ""}</span></summary>
            {truncated?.[collection] && <p className={styles.notice}>Showing the first 500 records in this category.</p>}
            {entries.length ? entries.map((entry) => (
              <details className={styles.record} key={entry.id}>
                <summary>{entry.kind || entry.action || entry.entryType || collection} · {entry.number || entry.entryId || entry.id} · {entry.status || "recorded"}</summary>
                <pre>{JSON.stringify(entry, null, 2)}</pre>
              </details>
            )) : <p className={styles.empty}>No saved records in this category.</p>}
          </details>
        ))}
      </div>
    </div>
  );
}

export default function AdminWorkspace() {
  const { user, loading, platformRole, roleLoading, roleError, refreshRole } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [workspaceActorKey, setWorkspaceActorKey] = useState("");
  const [nextPageToken, setNextPageToken] = useState(null);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [settings, setSettings] = useState({ supportContactEmail: "" });
  const [settingsReason, setSettingsReason] = useState("");
  const [settingsReasonActorKey, setSettingsReasonActorKey] = useState("");
  const [accountReason, setAccountReason] = useState("");
  const [accountReasonActorKey, setAccountReasonActorKey] = useState("");
  const [auditEntries, setAuditEntries] = useState([]);
  const [customerId, setCustomerId] = useState("");
  const [oversightActorKey, setOversightActorKey] = useState("");
  const [projects, setProjects] = useState([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [projectsTruncated, setProjectsTruncated] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [inspectionReason, setInspectionReason] = useState("");
  const [inspection, setInspection] = useState(null);
  const [inspectionLoading, setInspectionLoading] = useState(false);
  const [busyAccountId, setBusyAccountId] = useState("");
  const [busySettings, setBusySettings] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const actorKey = `${user?.uid || ""}:${platformRole || ""}`;
  const hasWorkspaceForActor = workspaceActorKey === actorKey;
  const hasOversightForActor = oversightActorKey === actorKey;
  const activeAccountReason = accountReasonActorKey === actorKey ? accountReason : "";
  const activeSettingsReason = settingsReasonActorKey === actorKey ? settingsReason : "";

  const apiRequest = useCallback(async (path, { method = "GET", body, reason } = {}) => {
    if (!user) throw new Error("Sign in to continue.");
    const token = await user.getIdToken();
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (reason) headers["X-Admin-Reason"] = reason;
    const response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.ok) {
      throw new Error(payload?.message || "The administrative request could not be completed.");
    }
    return payload;
  }, [user]);

  const fetchWorkspace = useCallback(async () => {
    const [accountResponse, settingsResponse, auditResponse] = await Promise.all([
      apiRequest("/api/admin/accounts"),
      apiRequest("/api/admin/settings"),
      apiRequest("/api/admin/audit"),
    ]);
    return { accountResponse, settingsResponse, auditResponse };
  }, [apiRequest]);

  const applyWorkspace = useCallback(({ accountResponse, settingsResponse, auditResponse }) => {
    setAccounts(accountResponse.accounts || []);
    setWorkspaceActorKey(actorKey);
    setNextPageToken(accountResponse.nextPageToken || null);
    setSettings(settingsResponse.settings || { supportContactEmail: "" });
    setAuditEntries(auditResponse.entries || []);
    setWorkspaceLoaded(true);
    setError("");
  }, [actorKey]);

  useEffect(() => {
    if (!loading && user && !roleLoading &&
        (platformRole === PLATFORM_ROLES.ADMIN || platformRole === PLATFORM_ROLES.SUPER_ADMIN)) {
      let active = true;
      fetchWorkspace()
        .then((data) => {
          if (active) applyWorkspace(data);
        })
        .catch((requestError) => {
          if (active) {
            setWorkspaceLoaded(true);
            setError(requestError.message);
          }
        });
      return () => { active = false; };
    }
    return undefined;
  }, [loading, user, roleLoading, platformRole, fetchWorkspace, applyWorkspace]);

  const visibleAccounts = useMemo(
    () => hasWorkspaceForActor ? accounts : [],
    [hasWorkspaceForActor, accounts]
  );
  const visibleAuditEntries = hasWorkspaceForActor ? auditEntries : [];
  const visibleProjects = hasOversightForActor ? projects : [];
  const customerAccounts = useMemo(
    () => visibleAccounts.filter((account) => account.platformRole === PLATFORM_ROLES.CUSTOMER),
    [visibleAccounts]
  );

  const loadMoreAccounts = async () => {
    if (!nextPageToken) return;
    setAccountsLoading(true);
    setError("");
    try {
      const response = await apiRequest(`/api/admin/accounts?pageToken=${encodeURIComponent(nextPageToken)}`);
      setAccounts((current) => [...current, ...(response.accounts || [])]);
      setNextPageToken(response.nextPageToken || null);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setAccountsLoading(false);
    }
  };

  const refreshWorkspace = async () => {
    setAccountsLoading(true);
    setError("");
    try {
      applyWorkspace(await fetchWorkspace());
    } catch (requestError) {
      setWorkspaceLoaded(true);
      setError(requestError.message);
    } finally {
      setAccountsLoading(false);
    }
  };

  const changeAccountStatus = async (account) => {
    setBusyAccountId(account.uid);
    setError("");
    setNotice("");
    try {
      const response = await apiRequest("/api/admin/accounts", {
        method: "PATCH",
        body: { uid: account.uid, disabled: !account.disabled, reason: activeAccountReason },
      });
      setAccounts((current) => current.map((entry) => entry.uid === account.uid ? response.account : entry));
      setNotice(`Account ${response.changed ? "updated" : "already had the requested status"}.`);
      setAccountReason("");
      setAccountReasonActorKey(actorKey);
      const audit = await apiRequest("/api/admin/audit");
      setAuditEntries(audit.entries || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusyAccountId("");
    }
  };

  const saveSettings = async (event) => {
    event.preventDefault();
    setBusySettings(true);
    setError("");
    setNotice("");
    try {
      const response = await apiRequest("/api/admin/settings", {
        method: "PATCH",
        body: { supportContactEmail: settings.supportContactEmail, reason: activeSettingsReason },
      });
      setSettings((current) => ({ ...current, ...response.settings }));
      setSettingsReason("");
      setSettingsReasonActorKey(actorKey);
      setNotice("Platform settings saved.");
      const audit = await apiRequest("/api/admin/audit");
      setAuditEntries(audit.entries || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setBusySettings(false);
    }
  };

  const loadCustomerProjects = async (event) => {
    event.preventDefault();
    setProjects([]);
    setProjectsLoaded(false);
    setProjectsTruncated(false);
    setProjectId("");
    setInspection(null);
    setInspectionLoading(true);
    setError("");
    try {
      const response = await apiRequest(`/api/admin/customer-data?customerId=${encodeURIComponent(customerId)}`, {
        reason: inspectionReason,
      });
      setProjects(response.projects || []);
      setProjectsLoaded(true);
      setProjectsTruncated(Boolean(response.truncated));
      setOversightActorKey(actorKey);
      const audit = await apiRequest("/api/admin/audit");
      setAuditEntries(audit.entries || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setInspectionLoading(false);
    }
  };

  const inspectProject = async () => {
    if (!customerId || !projectId) return;
    setInspection(null);
    setInspectionLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ customerId, projectId });
      const response = await apiRequest(`/api/admin/customer-data?${query}`, { reason: inspectionReason });
      setInspection(response);
      setOversightActorKey(actorKey);
      const audit = await apiRequest("/api/admin/audit");
      setAuditEntries(audit.entries || []);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setInspectionLoading(false);
    }
  };

  const signOut = async () => {
    try {
      await logoutUser();
    } catch {
      setError("Sign out could not be completed. Try again.");
    }
  };

  if (loading || roleLoading) return <main className={styles.page}><p role="status">Checking administrative access…</p></main>;
  if (!user) return <main className={styles.page}><p role="status">Sign in to continue.</p><Link href="/">Return to Thapello</Link></main>;
  if (roleError) {
    return (
      <main className={styles.page}>
        <p className={styles.error} role="alert">{roleError} If you were just assigned a role, sign out and sign in again.</p>
        <button type="button" className={styles.secondaryButton} onClick={() => void refreshRole()}>Refresh access</button>
      </main>
    );
  }
  if (platformRole !== PLATFORM_ROLES.ADMIN && platformRole !== PLATFORM_ROLES.SUPER_ADMIN) {
    return <main className={styles.page}><p className={styles.error} role="alert">This workspace is restricted to platform administrators.</p><Link href="/">Return to Thapello</Link></main>;
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Thapello Rates Intelligence V3</p>
          <h1>Platform administration</h1>
          <p>Signed in as {user.email || user.uid} · {formatRole(platformRole)}</p>
        </div>
        <div className={styles.headerActions}>
          <Link href="/" className={styles.secondaryButton}>Customer workspace</Link>
          <button type="button" className={styles.secondaryButton} onClick={signOut}>Sign out</button>
        </div>
      </header>

      {error && <p className={styles.error} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}

      <section className={styles.panel} aria-labelledby="accounts-heading">
        <div className={styles.sectionHeading}>
          <div><p className={styles.eyebrow}>Account administration</p><h2 id="accounts-heading">Customer accounts</h2></div>
          <button type="button" className={styles.secondaryButton} onClick={() => void refreshWorkspace()} disabled={accountsLoading}>Refresh data</button>
        </div>
        <p className={styles.muted}>Accounts and status are retrieved from Firebase Authentication. Role changes are only available through the protected operator bootstrap procedure.</p>
        <label className={styles.field}>
          <span>Reason for account status changes (required)</span>
          <input value={activeAccountReason} onChange={(event) => { setAccountReason(event.target.value); setAccountReasonActorKey(actorKey); }} maxLength={500} placeholder="Describe the support or security reason" />
        </label>
        {(!workspaceLoaded || !hasWorkspaceForActor || accountsLoading) && visibleAccounts.length === 0 ? <p role="status">Loading accounts…</p> : null}
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead><tr><th>Account</th><th>Role</th><th>Status</th><th>Last sign-in</th><th>Action</th></tr></thead>
            <tbody>{visibleAccounts.map((account) => {
              const canManage = account.platformRole === PLATFORM_ROLES.CUSTOMER ||
                (platformRole === PLATFORM_ROLES.SUPER_ADMIN && account.uid !== user.uid);
              return (
                <tr key={account.uid}>
                  <td><strong>{account.displayName || account.email || account.uid}</strong><small>{account.email || account.uid}</small></td>
                  <td>{formatRole(account.platformRole)}</td>
                  <td>{account.disabled ? "Disabled" : "Enabled"}<small>Created {formatDate(account.createdAt)}</small></td>
                  <td>{formatDate(account.lastSignInAt)}</td>
                  <td>{canManage ? (
                    <button
                      type="button"
                      className={styles.actionButton}
                      disabled={Boolean(busyAccountId) || activeAccountReason.trim().length < 10}
                      onClick={() => void changeAccountStatus(account)}
                    >
                      {busyAccountId === account.uid ? "Saving…" : account.disabled ? "Enable" : "Disable"}
                    </button>
                  ) : <span className={styles.muted}>Restricted</span>}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
        {visibleAccounts.length === 0 && workspaceLoaded && hasWorkspaceForActor && !accountsLoading && !error && <p className={styles.empty}>No accounts were returned by Firebase Authentication.</p>}
        {nextPageToken && <button type="button" className={styles.secondaryButton} onClick={() => void loadMoreAccounts()} disabled={accountsLoading}>Load more accounts</button>}
      </section>

      <section className={styles.panel} aria-labelledby="settings-heading">
        <div className={styles.sectionHeading}>
          <div><p className={styles.eyebrow}>Platform configuration</p><h2 id="settings-heading">Platform settings</h2></div>
        </div>
        <form className={styles.settingsForm} onSubmit={saveSettings}>
          <label className={styles.field}>
            <span>Customer-support contact email</span>
            <input type="email" value={settings.supportContactEmail || ""} maxLength={254} onChange={(event) => setSettings({ ...settings, supportContactEmail: event.target.value })} />
          </label>
          <label className={styles.field}>
            <span>Reason for change (required)</span>
            <input value={activeSettingsReason} maxLength={500} onChange={(event) => { setSettingsReason(event.target.value); setSettingsReasonActorKey(actorKey); }} placeholder="Describe why this setting is changing" />
          </label>
          <button type="submit" className={styles.actionButton} disabled={busySettings || activeSettingsReason.trim().length < 10}>{busySettings ? "Saving…" : "Save settings"}</button>
        </form>
        <p className={styles.muted}>Only this supported setting is exposed here. Secrets and deployment configuration are not displayed.</p>
      </section>

      <section className={styles.panel} aria-labelledby="support-heading">
        <p className={styles.eyebrow}>Operational support</p>
        <h2 id="support-heading">Support overview</h2>
        <p className={styles.muted}>No support-case data source is configured in this application, so no case count or customer issue list is shown.</p>
      </section>

      {platformRole === PLATFORM_ROLES.SUPER_ADMIN && (
        <section className={styles.panel} aria-labelledby="oversight-heading">
          <p className={styles.eyebrow}>Super-admin only</p>
          <h2 id="oversight-heading">Customer project oversight</h2>
          <p className={styles.muted}>Project and commercial records are read-only here. Each request requires a reason and is written to the administrative audit history. Customer ownership and source records are not changed.</p>
          <form className={styles.inspectionForm} onSubmit={loadCustomerProjects}>
            <label className={styles.field}>
              <span>Customer account</span>
              <select value={hasOversightForActor ? customerId : ""} onChange={(event) => { setCustomerId(event.target.value); setProjects([]); setProjectsLoaded(false); setProjectsTruncated(false); setProjectId(""); setInspection(null); setInspectionReason(""); setOversightActorKey(actorKey); }}>
                <option value="">Select a customer account</option>
                {customerAccounts.map((account) => <option value={account.uid} key={account.uid}>{account.displayName || account.email || account.uid} · {account.uid}</option>)}
              </select>
            </label>
            <label className={styles.field}>
              <span>Reason for access (required)</span>
              <input value={hasOversightForActor ? inspectionReason : ""} maxLength={500} minLength={10} onChange={(event) => setInspectionReason(event.target.value)} placeholder="Describe the customer support or investigation need" />
            </label>
            <button type="submit" className={styles.actionButton} disabled={!(hasOversightForActor ? customerId : "") || inspectionReason.trim().length < 10 || inspectionLoading}>Load customer projects</button>
          </form>
          {visibleProjects.length > 0 && (
            <label className={styles.field}>
              <span>Customer project</span>
              <select value={hasOversightForActor ? projectId : ""} onChange={(event) => { setProjectId(event.target.value); setInspection(null); }}>
                <option value="">Select a project to inspect</option>
                {visibleProjects.map((project) => <option value={project.id} key={project.id}>{project.projectName} · {project.location || project.id}</option>)}
              </select>
            </label>
          )}
          {hasOversightForActor && projectsTruncated && <p className={styles.notice}>Showing the first 500 projects. Remaining projects are not available in this view.</p>}
          {hasOversightForActor && projectsLoaded && visibleProjects.length === 0 && !inspectionLoading && <p className={styles.empty}>No projects are stored for this customer.</p>}
          {hasOversightForActor && projectId && <button type="button" className={styles.secondaryButton} onClick={() => void inspectProject()} disabled={inspectionLoading || inspectionReason.trim().length < 10}>Inspect selected project</button>}
          {inspectionLoading && <p role="status">Loading authorized customer records…</p>}
          {hasOversightForActor && inspection && <AdminProjectRecords inspection={inspection} />}
        </section>
      )}

      <section className={styles.panel} aria-labelledby="audit-heading">
        <div className={styles.sectionHeading}>
          <div><p className={styles.eyebrow}>Server-recorded history</p><h2 id="audit-heading">Administrative activity</h2></div>
          <button type="button" className={styles.secondaryButton} onClick={async () => {
            try {
              const response = await apiRequest("/api/admin/audit");
              setAuditEntries(response.entries || []);
            } catch (requestError) {
              setError(requestError.message);
            }
          }}>Refresh history</button>
        </div>
        {visibleAuditEntries.length ? (
          <div className={styles.auditList}>
            {visibleAuditEntries.map((entry) => (
              <article className={styles.auditEntry} key={entry.id}>
                <div><strong>{entry.action}</strong><span>{entry.outcome}</span></div>
                <p>{entry.actorRole} · {entry.actorUid}{entry.customerId ? ` · customer ${entry.customerId}` : ""}{entry.projectId ? ` · project ${entry.projectId}` : ""}</p>
                <small>{formatDate(entry.createdAt)}{entry.reason ? ` · Reason: ${entry.reason}` : ""}</small>
              </article>
            ))}
          </div>
        ) : <p className={styles.empty}>No administrative activity has been recorded yet.</p>}
      </section>
    </main>
  );
}
