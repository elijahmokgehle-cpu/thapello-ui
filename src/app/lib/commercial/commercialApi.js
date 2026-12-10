async function authenticatedRequest(user, path, { method = "GET", body } = {}) {
  if (!user?.uid || typeof user.getIdToken !== "function") {
    throw new Error("Sign in again before accessing commercial records.");
  }
  const token = await user.getIdToken();
  const response = await fetch(path, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) {
    throw new Error(result?.message || "Commercial records could not be saved or loaded. Retry in a moment.");
  }
  return result;
}

export async function loadCommercialRecords(user, projectId = "") {
  const query = projectId ? `?projectId=${encodeURIComponent(projectId)}` : "";
  const result = await authenticatedRequest(user, `/api/commercial/records${query}`);
  if (!Array.isArray(result.records)) throw new Error("The commercial records response was incomplete. Retry in a moment.");
  return result.records;
}

export async function saveCommercialRecord(user, record) {
  return authenticatedRequest(user, "/api/commercial/records", { method: "POST", body: record });
}

export async function applyVariationToProject(user, variationId) {
  return authenticatedRequest(user, "/api/commercial/variations/apply", {
    method: "POST",
    body: { variationId },
  });
}
