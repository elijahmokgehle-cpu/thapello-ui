export function createProjectSessionKey(projectId, sessionKey) {
  if (projectId !== null && projectId !== undefined && typeof projectId !== "string") {
    throw new TypeError("projectId must be a string when provided.");
  }
  if (!Number.isSafeInteger(sessionKey) || sessionKey < 0) {
    throw new TypeError("sessionKey must be a non-negative safe integer.");
  }
  return JSON.stringify([projectId || "draft", sessionKey]);
}

export async function applyIfProjectSessionCurrent(
  expectedSessionIdentity,
  getCurrentSessionIdentity,
  operation,
  applyResult
) {
  if (typeof expectedSessionIdentity !== "string" || !expectedSessionIdentity) {
    throw new TypeError("expectedSessionIdentity must be a non-empty string.");
  }
  if (typeof getCurrentSessionIdentity !== "function") {
    throw new TypeError("getCurrentSessionIdentity must be a function.");
  }
  if (typeof operation !== "function") {
    throw new TypeError("operation must be a function.");
  }
  if (typeof applyResult !== "function") {
    throw new TypeError("applyResult must be a function.");
  }

  const result = await operation();
  if (getCurrentSessionIdentity() !== expectedSessionIdentity) return false;
  applyResult(result);
  return true;
}
