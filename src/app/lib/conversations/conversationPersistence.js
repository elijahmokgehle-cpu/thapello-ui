export function buildConversationTitle(firstMessage) {
  const title = typeof firstMessage === "string"
    ? firstMessage.replace(/\s+/g, " ").trim()
    : "";
  if (!title) return "New conversation";
  return title.length > 80 ? `${title.slice(0, 77).trimEnd()}...` : title;
}

export function restoreConversationTurns(messages = []) {
  const turnsById = new Map();
  for (const message of messages) {
    if (!message || typeof message.turnId !== "string" || !message.turnId) continue;
    const turn = turnsById.get(message.turnId) || {
      id: message.turnId,
      request: "",
      result: null,
      status: "ready",
      exportFormats: [],
      includeRateAnalysisNotice: false,
      exportErrors: [],
      attachments: [],
    };
    if (message.role === "user" && typeof message.content === "string") {
      turn.request = message.content;
    } else if (message.role === "assistant" && typeof message.content === "string") {
      turn.conversationResponse = {
        message: message.content,
        followUp: typeof message.followUp === "string" ? message.followUp : null,
        evidenceClass: typeof message.evidenceClass === "string" ? message.evidenceClass : "restored-conversation",
        modelNotice: typeof message.displayDetails?.modelNotice === "string" ? message.displayDetails.modelNotice : "",
      };
      const details = message.displayDetails;
      if (details && typeof details === "object") {
        turn.result = {
          ...(details.externalResearch ? { externalResearch: details.externalResearch } : {}),
          ...(details.internalKnowledge ? { internalKnowledge: details.internalKnowledge } : {}),
          ...(details.knowledgeRetrieval ? { knowledgeRetrieval: details.knowledgeRetrieval } : {}),
          ...(Array.isArray(details.modelProvenance) ? { modelProvenance: details.modelProvenance } : {}),
        };
        if (details.guidedPreparation) turn.guidedPreparation = details.guidedPreparation;
      }
    }
    turnsById.set(message.turnId, turn);
  }
  return [...turnsById.values()].filter((turn) => turn.request);
}

export function serializeConversationContext(context) {
  try {
    return JSON.parse(JSON.stringify(context ?? {}));
  } catch {
    return {};
  }
}
