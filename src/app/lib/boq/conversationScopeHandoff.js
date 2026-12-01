export function getConfirmedBoqScopeHandoff(turn) {
  const result = turn?.result;
  if (
    result?.understood?.taskId !== "boq-preparation" ||
    result.status !== "qualified" ||
    result.blockedByProjectConflicts
  ) {
    return null;
  }

  const fact =
    turn.projectFactLedger?.scopeDescription ||
    result.conversationContext?.projectFactLedger?.scopeDescription;
  const scopeDescription =
    result.conversationContext?.projectInformation?.scopeDescription;
  const scopeRequirement = result.informationAssessment?.requirements?.find(
    ({ field }) => field === "scopeDescription"
  );
  if (
    !fact ||
    fact.status === "conflicting-user-statement" ||
    fact.userConfirmationStatus !== "confirmed-by-user" ||
    typeof scopeDescription !== "string" ||
    !scopeDescription.trim() ||
    scopeDescription.trim() !== String(fact.value ?? "").trim() ||
    scopeRequirement?.status !== "supplied"
  ) {
    return null;
  }
  return { scopeDescription: scopeDescription.trim(), fact };
}
