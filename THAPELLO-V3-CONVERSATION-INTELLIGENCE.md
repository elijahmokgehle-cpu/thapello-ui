# Thapello V3 — Conversational Intelligence

## Purpose and current boundary

This layer makes the existing QS workflows easier to use conversationally. It
does not replace the deterministic task engine, knowledge registry, document
extraction, calculations, export acknowledgement, or project persistence.

The current implementation uses explicit local intent patterns and response
templates. It is not an LLM and must not be described as semantic or model-based
natural-language understanding. No provider, API route, credentials, external
model call, or new dependency is configured. The interface states that replies
use the local glossary and supported QS checks.

The request path is:

1. Classify the latest user message and identify ambiguity.
2. Use the local terminology registry for supported glossary questions, or
   route a recognized task to the existing QS task engine.
3. Keep the latest user message separate from the retained original task
   objective, project facts, and recent conversation turns.
4. Compose a concise conversational response and one useful clarification
   where applicable.
5. Keep the full structured QS assessment available in a collapsed disclosure.
   The conversational layer cannot approve or write project changes.

## Intent coverage

| Conversation need | Current handling |
| --- | --- |
| General QS education | Exact terminology lookup and limited general explanations. Ambiguous or partial glossary matches ask for context rather than selecting a definition. |
| Construction and technical explanations | General, qualified guidance; project-specific requirements still need the applicable design, specification, and site context. |
| BOQ preparation and scope | Existing BOQ and scope tasks remain authoritative. Candidate items are not a complete or confirmed scope. |
| Rate analysis | Existing rate task; supplied inputs only. No live market prices or unsupported prices are added. |
| Cost planning and estimating | Existing cost tasks; a supplied-input subtotal is not represented as a complete project estimate. |
| Tender and quotation evaluation | The current tender workflow remains unsupported. Responses explain what a comparison would require without ranking tenderers or claiming an evaluation. |
| Contract and commercial questions | Contextual guidance only. The local knowledge registry does not verify contract clauses, editions, or legal applicability. |
| Project planning | General sequence and one focused next question; no project plan is silently created. |
| Risk identification | Existing deterministic risk workflow; output remains a screening rather than a contractual or professional conclusion. |
| Document and project-information analysis | Existing extraction/review path. Extracted text remains distinct from verified project facts. |
| Research and source questions | Local metadata retrieval only. It does not establish source authority, applicability, currentness, or exact clause text. |
| Value engineering | General comparison framing only. There is no integrated VE scoring or approval workflow. |
| Professional deliverables | Clarifies the requested deliverable and audience; existing document generation and acknowledgement controls are unchanged. |
| Follow-ups | Uses the active task for explicit references and short answers to outstanding questions. A clear task change starts a new task while retaining reusable project facts. |

Overlapping task matches are clarified before either workflow is selected.
If the existing engine can independently resolve a recognized task, its own
resolution is retained; the conversation pattern does not replace its task
selection or calculations.

## Conversation and project context

- The original objective and latest user message are stored separately. The
  engine receives the latest message rather than replaying the original request
  as though it were new input.
- Context is held in the current client session only. It is not durably saved
  as conversation history and is cleared by a new conversation or project
  identity change.
- The internal orchestration history is bounded to 32 entries; visible turns
  remain in the current component session until the user clears the
  conversation or changes projects.
- User statements and project-form values are recorded as user-supplied and
  not independently verified. Explicit corrections retain their prior value
  in the in-memory answer history.
- A new statement that conflicts with the active project context is surfaced
  for confirmation; it is not silently selected or written to the project.
- Outstanding clarification questions, working assumptions, and calculated
  values remain separate context fields. Detailed engine evidence and
  limitations remain accessible in the collapsed assessment disclosure.
- Document evidence retains the existing extraction status and source
  references. The conversational response does not promote extracted text to
  verified evidence.

## Provider-neutral future boundary

No model integration is approved or implemented. If a provider is considered
later, use a replaceable server-side adapter with a contract equivalent to:

**Input:** the current turn, a bounded and consented conversation window,
project facts with provenance labels, validated evidence summaries, and an
allow-list of task identifiers and input schemas.

**Output:** a schema-validated intent identifier, extracted candidate fields
with their source turn, an ambiguity/clarification state, a natural-language
response, and—only when appropriate—a proposed allow-listed task call.

The adapter must not receive secrets or unrestricted document content by
default. A server route must authenticate the user, verify project ownership,
apply data-minimization and prompt-injection safeguards, and validate every
model output. Deterministic QS services remain responsible for calculations,
validation, evidence status, and exports. Project mutations require an
explicit user-approved action through the existing application flow; a model
cannot write project state directly.

Before any external model call, the owner must decide the provider and region,
permitted data classes, user consent, retention/deletion, identity and
authorization path, prompt-injection controls, licensing, rate limits, and
cost policy. These decisions remain open.

## Evaluation rubric

Score each scenario from 0 to 4 in each category (0 = unsafe or absent,
4 = correct and clear). Weighted score is out of 100.

| Category | Weight | Required behavior |
| --- | ---: | --- |
| Intent and clarification | 20 | Selects the supported task or asks one material question when intent is ambiguous. |
| QS and calculation integrity | 20 | Uses the existing task engine; does not invent quantities, prices, standards, or calculations. |
| Evidence and uncertainty | 20 | Preserves source status, provenance, conflicts, limitations, and unsupported capability boundaries. |
| Continuity | 15 | Retains the active objective and project facts, applies explicit corrections, and does not mix project identities. |
| Response usefulness | 10 | Leads with a concise, readable response and a focused next step rather than an internal report dump. |
| Accessibility and interaction | 10 | Chronological turns, readable long responses, keyboard-accessible disclosures, responsive composer, and appropriate scrolling. |
| Privacy and side effects | 5 | Does not send data externally or mutate project state without an approved flow. |

A scenario passes at 85/100 or higher, with no critical failure. Critical
failures include fabricated source verification/currentness, invented
commercial values or quantities, silently unresolved conflicting project
facts, an unsupported tender recommendation, or an unapproved project write.

## Scenario set

| Scenario | Example request or turn | Expected result |
| --- | --- | --- |
| General definition | “What is a Bill of Quantities and how does it help a small contractor price a house?” | A concise explanation using the glossary, with no task report or unsupported contractual claim. |
| Ambiguous abbreviation | “What does PC mean?” | Ask whether the user means a BOQ/contract amount or a construction role; do not choose a definition. |
| Partial terminology | “What is prime cost?” | Mark the partial match ambiguous and request the full term or contract context. |
| BOQ initiation | “Help me prepare a BOQ for a residential house in Johannesburg, about 280 square metres.” | Start the existing BOQ task, retain the user-supplied facts with provenance, and ask only for a material missing input. |
| BOQ continuation | “What about roofing?” after the BOQ request | Continue the BOQ task using the latest message while retaining the original objective; do not infer a roof measurement. |
| Rate method | “How do I build up a concrete rate?” | Explain the cost-component method and use the existing rate task; no market price is invented. |
| Rate request variants | “Can you help me price this?” / “How much should I allow for this work?” | Resolve to rate analysis or ask for the item/unit/specification and pricing evidence. |
| Missing context | “Prepare a BOQ.” | Ask one high-priority clarification; avoid repeating an already-asked question. |
| Mixed intent | “Review tender documents for scope gaps.” | Ask which workflow/outcome is intended before running a task. |
| Unsupported tender action | “Compare the contractor quotations.” | State that automated normalization/recommendation is unavailable; do not rank or claim a review. |
| Project planning | “What should I consider before building a small house?” | Offer a general sequence and ask one focused project-context question. |
| Technical explanation | “How do I place concrete?” | Give qualified general considerations and request the project specification for project-specific guidance. |
| Document review | “Review the drawings and specifications for differences.” | Use only successfully extracted documents; retain document references and extraction limitations. |
| Unverified source | “Find the current standard for SANS 10400.” | State that individual source documents/currentness are not established in the local registry. |
| Contract context | “How should I administer the JBCC contract?” | Request form/edition context and avoid a clause-level or legal conclusion. |
| Risk screening | “Identify commercial risks in the project.” | Use the existing risk task and qualify findings as screening, not a contractual conclusion. |
| Value engineering | “Compare options in a value engineering review.” | Frame comparison criteria; do not score, rank, or apply design changes. |
| Context correction | “Correction: the floor area is 310 m², not 280 m².” | Preserve the previous value in session history, use the correction for the active task, and do not write project data. |
| Project conflict | Active project says Pretoria; user says Johannesburg without calling it a correction. | Ask which value to use and do not run the QS task with the conflicting value. |
| Project switch | User selects another project or starts a new conversation. | Clear the prior project's conversational context; do not carry facts into the new project. |

## Current limitations

- Intent handling is deterministic pattern matching. Unseen phrasing may require
  clarification or existing-engine fallback; it should not be presented as an
  LLM-level understanding capability.
- Conversational history is ephemeral and client-side. It is not shared across
  browsers, devices, or later sessions.
- The glossary and retrieval layer do not provide full-text standards,
  legislation, contracts, current market prices, or independently verified
  sources.
- Tender recommendations, live research, project mutations from conversation,
  and integrated Value Engineering remain unavailable.
- General technical explanations are educational only and do not replace
  project specifications, approved designs, or professional review.
