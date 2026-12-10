const ID_PATTERN = /^[A-Za-z0-9:_-]{1,128}$/;
const MAX_HISTORY_TURNS = 10;
const MAX_HISTORY_CHARS = 6000;

function compactFacts(ledger) {
  if (!ledger || typeof ledger !== "object" || Array.isArray(ledger)) return [];
  return Object.entries(ledger).flatMap(([field, fact]) => {
    if (!fact || typeof fact !== "object" || Array.isArray(fact) ||
        fact.userConfirmationStatus !== "confirmed-by-user" ||
        fact.status === "conflicting-user-statement" ||
        !["string", "number", "boolean"].includes(typeof fact.value)) return [];
    return [{
      field: field.slice(0, 80),
      value: String(fact.value).slice(0, 300),
      source: String(fact.source || "user-provided").slice(0, 80),
      userConfirmationStatus: fact.userConfirmationStatus,
      verificationStatus: String(fact.verificationStatus || "not-independently-verified").slice(0, 80),
    }];
  }).slice(0, 12);
}

function latestSequence(turn) {
  return Math.max(0, ...turn.map((entry) => Number(entry.sequence || 0)));
}

export async function loadPersistedConversationContext({ db, uid, conversationId, projectId, turnId } = {}) {
  if (!conversationId) return { history: [], projectFacts: [], associatedProjectId: null };
  if (typeof conversationId !== "string" || !ID_PATTERN.test(conversationId) || !db || !uid) {
    const error = new Error("The conversation context is unavailable.");
    error.status = 400;
    error.code = "invalid-conversation";
    throw error;
  }
  const parentSnapshot = await db.collection("conversations").doc(conversationId).get();
  if (!parentSnapshot.exists || parentSnapshot.data()?.userId !== uid) {
    const error = new Error("The conversation is unavailable to this account.");
    error.status = 404;
    error.code = "conversation-not-found";
    throw error;
  }
  const parent = parentSnapshot.data();
  const associatedProjectId = parent.projectId || null;
  if (associatedProjectId !== (projectId || null)) {
    return { history: [], projectFacts: [], associatedProjectId };
  }
  const snapshot = await db.collection("conversations").doc(conversationId).collection("messages")
    .orderBy("sequence", "desc")
    .limit((MAX_HISTORY_TURNS + 1) * 2)
    .get();
  const messages = snapshot.docs
    .map((entry) => ({ id: entry.id, ...entry.data() }))
    .filter((entry) => entry.turnId !== turnId && ["user", "assistant"].includes(entry.role) && typeof entry.content === "string")
  const groupedTurns = new Map();
  for (const message of messages) {
    const key = typeof message.turnId === "string" && message.turnId ? message.turnId : message.id;
    const turn = groupedTurns.get(key) || [];
    turn.push(message);
    groupedTurns.set(key, turn);
  }
  const recentTurns = [...groupedTurns.values()]
    .sort((left, right) => latestSequence(right) - latestSequence(left))
    .slice(0, MAX_HISTORY_TURNS)
    .sort((left, right) => latestSequence(left) - latestSequence(right))
    .flatMap((turn) => turn.sort((left, right) => Number(left.sequence || 0) - Number(right.sequence || 0)));
  let remaining = MAX_HISTORY_CHARS;
  const history = recentTurns.flatMap((entry) => {
    if (remaining <= 0) return [];
    const content = entry.content.slice(0, Math.min(1200, remaining));
    remaining -= content.length;
    return [{ role: entry.role, content, turnId: entry.turnId || entry.id }];
  });
  return {
    history,
    projectFacts: compactFacts(parent.conversationContext?.projectFactLedger),
    associatedProjectId,
  };
}
