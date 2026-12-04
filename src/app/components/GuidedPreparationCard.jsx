function displayValue(value) {
  if (Array.isArray(value)) return value.join(", ");
  if (value && typeof value === "object") return Object.keys(value).length ? `${Object.keys(value).length} categories reviewed` : "No categories reviewed yet";
  if (value === null || value === undefined || value === "") return "Not supplied";
  return String(value);
}

function optionParts(option) {
  return typeof option === "object" && option !== null
    ? { value: option.value, label: option.label ?? String(option.value) }
    : { value: option, label: String(option) };
}

function QuestionControl({ question, disabled, onAction, cardId, sessionId }) {
  const action = (type, value) => onAction({
    type,
    sessionId,
    cardId,
    questionId: question.id,
    value,
  });
  const options = question.options.map(optionParts);
  const value = question.value ?? "";

  if (question.type === "category-review") {
    const categoryChoices = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    return (
      <fieldset className="guided-preparation__question" disabled={disabled}>
        <legend>{question.label} (optional)</legend>
        {question.helpText && <p>{question.helpText}</p>}
        <div className="guided-preparation__categories">
          {question.categories.map((category) => {
            const selected = categoryChoices[category.id] || "not-yet-reviewed";
            return (
              <article className="guided-preparation__category" key={category.id}>
                <div>
                  <strong>{category.label}</strong>
                  <p>{category.explanation}</p>
                  {category.catalogueSupport === "gap" ? (
                    <small>Catalogue gap: detailed selectable options are not available yet.</small>
                  ) : (
                    <small>Provisional catalogue guidance: {category.catalogueItems.map(({ subsection }) => subsection).join(", ")}.</small>
                  )}
                </div>
                <div className="guided-preparation__category-actions" aria-label={`${category.label} status`}>
                  {[
                    ["included", "Include"],
                    ["excluded", "Exclude"],
                    ["deliberately-skipped", "Skip for now"],
                  ].map(([status, label]) => (
                    <button
                      type="button"
                      key={status}
                      className={selected === status ? "button-secondary" : "button-quiet"}
                      aria-pressed={selected === status}
                      onClick={() => action("answer", { ...categoryChoices, [category.id]: status })}
                    >
                      {label}
                    </button>
                  ))}
                  <span>{selected.replaceAll("-", " ")}</span>
                </div>
              </article>
            );
          })}
        </div>
        {question.status === "answered-by-user" || question.status === "requires-confirmation" ? (
          <button type="button" className="button-quiet" onClick={() => action("confirm-answer")}>
            Confirm these category choices
          </button>
        ) : null}
        <button type="button" className="button-quiet" onClick={() => action("skip")}>
          Skip category review for now
        </button>
      </fieldset>
    );
  }
  return (
    <fieldset className="guided-preparation__question" disabled={disabled}>
      <legend>
        {question.label}
        {question.required ? " (required)" : " (optional)"}
      </legend>
      {question.helpText && <p>{question.helpText}</p>}
      {question.summary && (
        <div className="guided-preparation__boq-summary">
          <h5>Project information</h5>
          <dl>
            {question.summary.projectFields.map(({ label, status, value }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value === null || value === "" || value === undefined ? "Not supplied" : displayValue(value)}</dd>
                <small>{status}</small>
              </div>
            ))}
          </dl>
          <div className="guided-preparation__boq-summary-groups">
            {[
              ["Selected", question.summary.selectedCategories],
              ["Excluded", question.summary.excludedCategories],
              ["Skipped", question.summary.skippedCategories],
              ["Not yet reviewed", question.summary.unreviewedCategories],
            ].map(([label, values]) => (
              <p key={label}><strong>{label}:</strong> {values.length ? values.join(", ") : "None"}</p>
            ))}
          </div>
          <h5>Preliminary specifications</h5>
          {question.summary.specifications.length > 0 ? (
            <ul>
              {question.summary.specifications.map((specification) => (
                <li key={specification.category}>
                  <strong>{specification.category}:</strong> {specification.value || specification.status.replaceAll("-", " ")}
                  {specification.value && ` · ${specification.status.replaceAll("-", " ")}`}
                  {specification.catalogueSupport === "gap" && " · catalogue definition unavailable"}
                  {specification.requiresProfessionalConfirmation && " · professional design confirmation may be needed"}
                </li>
              ))}
            </ul>
          ) : <p>No category specifications have been confirmed.</p>}
          {question.summary.catalogueGaps.length > 0 && (
            <p><strong>Catalogue gaps:</strong> {question.summary.catalogueGaps.join(", ")}</p>
          )}
          <h5>Important qualifications</h5>
          <ul>{question.summary.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
          <p>A generated BOQ remains a preliminary working document. Further measurement, specification confirmation, pricing review, and qualified professional assessment may be required.</p>
        </div>
      )}
      {question.status === "suggested-unconfirmed" && (
        <p className="guided-preparation__suggestion">
          Suggested value: <strong>{displayValue(question.suggestedValue)}</strong>
          {question.suggestionQualification && ` — ${question.suggestionQualification}`}
        </p>
      )}
      {question.type === "text" && (
        <textarea
          value={typeof value === "string" ? value : ""}
          rows={question.rows || 3}
          maxLength={question.maxLength}
          onChange={(event) => action("answer", event.target.value)}
        />
      )}
      {question.type === "number" && (
        <input
          type="number"
          value={value === "" ? "" : value}
          min={question.minimum}
          max={question.maximum}
          step={question.step || "any"}
          onChange={(event) => action("answer", event.target.value)}
        />
      )}
      {question.type === "select" && (
        <select
          value={typeof value === "string" ? value : ""}
          onChange={(event) => action("answer", event.target.value)}
        >
          <option value="">Choose an option</option>
          {options.map(({ value: optionValue, label }) => (
            <option key={String(optionValue)} value={optionValue}>{label}</option>
          ))}
        </select>
      )}
      {question.type === "single-choice" && (
        <div className="guided-preparation__choices">
          {options.map(({ value: optionValue, label }) => (
            <label key={String(optionValue)}>
              <input
                type="radio"
                name={`${cardId}-${question.id}`}
                checked={value === optionValue}
                onChange={() => action("answer", optionValue)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      )}
      {question.type === "multiple-choice" && (
        <div className="guided-preparation__choices">
          {options.map(({ value: optionValue, label }) => {
            const selected = Array.isArray(value) && value.includes(optionValue);
            return (
              <label key={String(optionValue)}>
                <input
                  type="checkbox"
                  checked={selected}
                  onChange={() => action("answer", selected
                    ? value.filter((entry) => entry !== optionValue)
                    : [...(Array.isArray(value) ? value : []), optionValue]
                  )}
                />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
      )}
      {question.status === "suggested-unconfirmed" && (
        <button
          type="button"
          className="button-quiet"
          onClick={() => action("confirm-suggestion")}
        >
          Use this suggestion
        </button>
      )}
      {question.status === "existing-project-unconfirmed" && (
        <>
          <p className="guided-preparation__answer-status">
            Current project value: <strong>{displayValue(question.existingValue)}</strong> · review before using
          </p>
          <button
            type="button"
            className="button-quiet"
            onClick={() => action("confirm-existing")}
          >
            Keep this project value
          </button>
        </>
      )}
      {["answered-by-user", "requires-confirmation"].includes(question.status) && (
        <button
          type="button"
          className="button-quiet"
          onClick={() => action("confirm-answer")}
        >
          Confirm this answer
        </button>
      )}
      {!question.required && question.status !== "deliberately-skipped" && (
        <div className="guided-preparation__question-actions">
          <button type="button" className="button-quiet" onClick={() => action("skip")}>
            Skip this question
          </button>
          <button type="button" className="button-quiet" onClick={() => action("not-applicable")}>
            Not applicable
          </button>
        </div>
      )}
      {question.status === "deliberately-skipped" && (
        <p className="guided-preparation__answer-status">Deliberately skipped</p>
      )}
      {question.status === "not-applicable" && (
        <p className="guided-preparation__answer-status">Marked not applicable</p>
      )}
      {question.status === "requires-confirmation" && (
        <p className="guided-preparation__answer-status">Previously supplied answer — review and confirm</p>
      )}
      {question.status === "confirmed-by-user" && (
        <p className="guided-preparation__answer-status">
          Confirmed by you{question.source === "suggested" ? " (suggested value)" : ""}
        </p>
      )}
      {question.allowUnknown && !question.required && (
        <button type="button" className="button-quiet" onClick={() => action("unknown")}>
          {question.unknownLabel || "Not sure yet"}
        </button>
      )}
      {question.allowNotApplicable && !question.required && (
        <button type="button" className="button-quiet" onClick={() => action("not-applicable")}>
          Not applicable
        </button>
      )}
      {question.status === "unknown" && (
        <p className="guided-preparation__answer-status">Not sure yet · remains unknown and unconfirmed</p>
      )}
    </fieldset>
  );
}

export default function GuidedPreparationCard({ session, onAction }) {
  if (!session) return null;
  const stageList = Object.values(session.stages);
  const completedCount = stageList.filter(({ status }) => status === "complete").length;
  const contextChanged = session.status === "context-changed";
  const latestCompleteCards = new Map();
  for (const card of session.cards) {
    if (card.status === "complete") latestCompleteCards.set(card.stageId, card);
  }
  const profileComplete = session.stages["project-profile"].status === "complete";

  const summaryValue = (question) => {
    if (!question) return "Not supplied";
    if (question.status === "unknown") return "Not sure yet";
    if (question.status === "deliberately-skipped") {
      return question.source === "existing-project" && question.value
        ? `Not reviewed; existing value retained: ${displayValue(question.value)}`
        : "Not supplied (skipped)";
    }
    if (!question.userConfirmed) return "Not confirmed";
    return displayValue(question.value);
  };

  return (
    <section
      className={`guided-preparation${contextChanged ? " guided-preparation--stale" : ""}`}
      aria-label="Guided BOQ preparation"
    >
      <header className="guided-preparation__header">
        <div>
          <span className="guided-preparation__eyebrow">Guided BOQ preparation</span>
          <h3>Step-by-step preparation</h3>
        </div>
        <span className="guided-preparation__progress" aria-live="polite">
          {completedCount} of {stageList.length} stages complete
        </span>
      </header>
      <p className="guided-preparation__intro">
        We’ll work through the preparation together. You can skip optional questions, revise earlier answers, and leave unknown information unconfirmed.
      </p>
      <ol className="guided-preparation__stage-list" aria-label="Preparation stages">
        {stageList.map((stage) => (
          <li key={stage.id} data-status={stage.status}>
            <span>{stage.label}</span>
            <small>{stage.implementationStatus === "planned" ? "Planned" : stage.status.replaceAll("-", " ")}</small>
          </li>
        ))}
      </ol>
      {session.cards.map((card) => {
        const active = !contextChanged && session.activeCardId === card.cardId && card.status === "active";
        const stageState = session.stages[card.stageId];
        const stagePosition = stageList.findIndex(({ id }) => id === card.stageId);
        const activeCard = session.cards.find(({ cardId }) => cardId === session.activeCardId);
        const activeStagePosition = activeCard
          ? stageList.findIndex(({ id }) => id === activeCard.stageId)
          : -1;
        const canRevise = card.status === "complete" && !contextChanged &&
          (!activeCard || stagePosition < activeStagePosition);
        return (
          <article
            className={`guided-preparation__card guided-preparation__card--${card.status}`}
            key={card.cardId}
            aria-label={`${card.title}, ${card.status.replaceAll("-", " ")}`}
          >
            <div className="guided-preparation__card-heading">
              <div>
                <span>{session.stages[card.stageId]?.label || "Preparation"}</span>
                <h4>{card.title}</h4>
              </div>
              <strong>{stageState?.reviewRequired ? "Needs review" : card.status === "complete" ? "Completed" : card.status.replaceAll("-", " ")}</strong>
            </div>
            {stageState?.reviewRequired && (
              <p className="guided-preparation__review-warning" role="status">
                This earlier confirmation needs review after a change to a preceding stage. Reconfirm it before relying on the later information.
              </p>
            )}
            {card.introduction && <p>{card.introduction}</p>}
            {card.questions.map((question) => active ? (
              <QuestionControl
                key={question.id}
                question={question}
                disabled={!active}
                onAction={onAction}
                cardId={card.cardId}
                sessionId={session.sessionId}
              />
            ) : (
              <div className="guided-preparation__historical-answer" key={question.id}>
                <span>{question.label}</span>
                {question.type === "category-review" ? (
                  <ul>
                    {question.categories.map((category) => (
                      <li key={category.id}>
                        {category.label}: {(question.status === "deliberately-skipped"
                          ? "deliberately skipped"
                          : question.value?.[category.id] || "not yet reviewed").replaceAll("-", " ")}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <strong>{question.status === "unknown" ? "Not sure yet" : displayValue(question.status === "suggested-unconfirmed" ? question.suggestedValue : question.value)}</strong>
                )}
                <small>{question.status.replaceAll("-", " ")}{question.source === "suggested" && !question.userConfirmed ? " · unconfirmed suggestion" : ""}</small>
              </div>
            ))}
            {active && (
              <div className="guided-preparation__actions">
                <button
                  type="button"
                  className="button-primary"
                  onClick={() => onAction({ type: "confirm-stage", sessionId: session.sessionId, cardId: card.cardId })}
                >
                  Confirm this stage
                </button>
              </div>
            )}
            {canRevise && (
              <div className="guided-preparation__actions">
                <button
                  type="button"
                  className="button-quiet"
                  onClick={() => onAction({ type: "revise-stage", sessionId: session.sessionId, stageId: card.stageId })}
                >
                  Back / revise this stage
                </button>
                <small>Earlier answers are retained. Later completed stages will be marked for review if they depend on a change here.</small>
              </div>
            )}
          </article>
        );
      })}
      {profileComplete && (
        <section className="guided-preparation__summary" aria-label="Confirmed project summary">
          <h4>Project information so far</h4>
          <dl>
            {["project-details", "project-profile"].flatMap((stageId) =>
              (latestCompleteCards.get(stageId)?.questions || []).map((question) => (
                <div key={question.id}>
                  <dt>{question.label.replace(/ \(required for a new project\)/, "")}</dt>
                  <dd>{session.stages[stageId]?.reviewRequired ? "Needs review" : summaryValue(question)}</dd>
                </div>
              ))
            )}
          </dl>
          <p>These details are user supplied or explicitly marked unknown. They do not verify a technical specification or measured quantity.</p>
        </section>
      )}
      {session.stages["construction-specifications"]?.status === "complete" && session.context.constructionSelections && (
        <section className="guided-preparation__summary" aria-label="Construction category review summary">
          <h4>Construction categories and preliminary information</h4>
          <ul>
            {session.context.constructionSelections.categories.map((category) => (
              <li key={category.id}>
                <strong>{category.label}:</strong> {category.status.replaceAll("-", " ")}
                {category.status === "included" && ` · specification ${category.specificationStatus.replaceAll("-", " ")}`}
                {category.specification && ` — “${category.specification}” (user supplied; not independently verified)`}
                {category.catalogueSupport === "gap" && " · catalogue definition unavailable"}
                {category.requiresProfessionalConfirmation && category.status === "included" && " · professional design confirmation may be required"}
              </li>
            ))}
          </ul>
          <p>These selections are preliminary conversation information. They do not establish complete scope, technical suitability, measured quantities, or BOQ readiness.</p>
        </section>
      )}
      {session.feedback && <p className="guided-preparation__feedback" role="status">{session.feedback}</p>}
      {contextChanged && (
        <p className="guided-preparation__feedback" role="alert">
          This card belongs to an earlier project or BOQ version and is read-only. Start a new guided request for the current context.
        </p>
      )}
      {session.currentStageId === "welcome" && session.stages.welcome.status === "complete" && !contextChanged && (
        <p className="guided-preparation__deferred" role="status">
          The introduction is saved in this conversation. Project details and later stages will appear as they are implemented; this step has not changed project or BOQ data.
        </p>
      )}
    </section>
  );
}
