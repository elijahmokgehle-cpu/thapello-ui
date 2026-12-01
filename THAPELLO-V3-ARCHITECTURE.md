# Thapello Rates Intelligence V3 - Architecture Blueprint

**Assessment date:** 2026-12-01
**Scope:** Prompt 1 of the existing eight-prompt programme; architecture and preservation only.
**Repository baseline:** `main` at `6af7a81f5340e3db7a0acafb1edafeea04890718`.

This is a proposal based on the code currently in the repository. It does not
implement V3, select a paid AI provider, approve external data sharing, change
Firebase, migrate data, or establish that deployed Firebase rules are secure.

## Executive direction

Build V3 as a conversation-first product over explicit QS capabilities, not as
a language model that owns calculations or project state. The conversational
layer may interpret a request, ask for missing information, and invoke
approved specialist operations. Deterministic, validated domain services
remain authoritative for quantities, rates, BOQ totals, and persisted changes.
Any future model-generated change to a project must be a validated proposal
that a user reviews and accepts.

Retain the current Next.js App Router, Firebase Authentication/Firestore, BOQ
contracts, and tested calculation modules as the starting point. First confirm
the production data-security boundary and agree on conversation/document
retention and any external AI provider. Do not select infrastructure or change
existing data until those decisions are approved.

## A. Existing V2 architecture

### Runtime and application structure

- The application uses Next.js 16.4.6 App Router, React 19, JavaScript/JSX, and
  global CSS. `package.json` defines `dev`, `build`, and `lint`; it has no test
  script. Tests use Node's built-in test runner.
- The main route is a client-rendered workspace in
  [`src/app/page.js`](./src/app/page.js). It owns authentication state, project
  and BOQ state, Firestore calls, calculations, export callbacks, and renders
  most feature workspaces as sections on one page. The sign-in route is
  [`src/app/login/page.js`](./src/app/login/page.js), and
  [`src/app/api/boq/route.js`](./src/app/api/boq/route.js) is the BOQ-generation
  route handler.
- Components separate visible concerns, but most state and orchestration are
  still composed in `page.js`. The current page exposes the conversational
  area and the project, document, catalogue, pricing, BOQ, export, and saved
  project sections together. The page still contains legacy workspace
  presentation; it is not yet the fully conversation-first V3 experience.
- Styling is primarily global CSS with theme variables and a theme toggle.
  Tailwind is installed, but the existing product's appearance is defined
  substantially by its own CSS and component patterns.

### Authentication, persistence, and project data

- Firebase client configuration is read from `NEXT_PUBLIC_FIREBASE_*`
  environment variables in [`src/app/lib/firebase.js`](./src/app/lib/firebase.js).
  Email/password and Google sign-in are implemented in
  [`src/app/lib/auth.js`](./src/app/lib/auth.js); [`src/app/lib/useAuth.js`](./src/app/lib/useAuth.js)
  subscribes to Firebase Auth state.
- The main page redirects unauthenticated users in a client-side effect.
  Project loading queries the Firestore `projects` collection using the
  current user's `userId`; saving writes a project record directly from the
  browser. A save uses `addDoc`, so the visible workflow creates a record
  rather than updating an existing saved record.
- [`src/app/lib/boq/projectPersistence.js`](./src/app/lib/boq/projectPersistence.js)
  defines schema version 2. It persists canonical inputs and recalculates
  derived row values when restoring a project. Project records include user
  ownership metadata and a timestamp; the UI validates BOQ items and can save
  with validation issues reported to the user.
- Conversation turns and conversation context are React component state and
  are not persisted. Document bytes and extracted text are browser-session
  state and are not saved to a project.
- No Firebase deployment configuration, Firestore rules, or Storage rules
  files were found in the repository. Deployed rules and their enforcement
  therefore cannot be verified from this checkout.

### Conversation and QS task processing

- [`src/app/components/ConversationalQsWorkspace.jsx`](./src/app/components/ConversationalQsWorkspace.jsx)
  presents a conversation UI. [`src/app/lib/intelligence/conversationQsService.js`](./src/app/lib/intelligence/conversationQsService.js)
  combines user text, current project context, BOQ rows, document context, and
  local conversation context before calling `processQsTask`.
- [`src/app/lib/intelligence/conversationContinuity.js`](./src/app/lib/intelligence/conversationContinuity.js)
  carries task context, outstanding questions, and a small set of
  rule-extracted answers such as area, location, project type, and construction
  method. This is deterministic continuity logic, not a language model or
  durable conversation store.
- [`src/app/lib/intelligence/qsTaskEngine.js`](./src/app/lib/intelligence/qsTaskEngine.js)
  resolves requests with task definitions and rules, then composes
  [`constructionIntelligence.js`](./src/app/lib/intelligence/constructionIntelligence.js),
  information assessment, scope interpretation, document review, and
  calculations. The output includes status, capability, work performed,
  evidence, assumptions, limitations, missing information, risks, and next
  actions.
- The current task catalogue covers scope assessment, BOQ preparation,
  quantity measurement, cost estimating, rate analysis, tender analysis, cost
  planning/control, commercial-risk review, and construction-document review.
  These have different capability levels. For example, tender comparison is
  explicitly unsupported; a supplied BOQ total is not a full cost forecast.
- There is no model SDK, model API route, external research client, or
  provider-independent AI orchestrator in the dependency manifest or current
  processing path. The current conversation is a rule-driven interface to
  deterministic capabilities. It must not be described as LLM-powered.

### BOQ, catalogue, measurements, and rate calculations

- [`src/app/lib/boq/boqItemContract.js`](./src/app/lib/boq/boqItemContract.js)
  normalizes, serializes, and validates canonical BOQ items.
  [`calculateBoqTotals.js`](./src/app/lib/boq/calculateBoqTotals.js) classifies
  pricing as complete, incomplete, provisional, or invalid, guards arithmetic
  errors, and distinguishes confirmed totals from known provisional subtotals.
- [`measureBoqQuantity.js`](./src/app/lib/boq/measureBoqQuantity.js) supports
  explicit length, area, and volume calculations from user-supplied metric
  dimensions. It does not measure drawings or implement general trade
  measurement rules.
- [`calculateRateBuildUp.js`](./src/app/lib/intelligence/calculateRateBuildUp.js)
  can calculate explicitly supplied component inputs with context and source
  checks. The BOQ item editor also supports manual or component pricing using
  material, labour, and other-cost fields. Inputs and evidence are not
  independently verified.
- [`interpretConstructionScope.js`](./src/app/lib/boq/interpretConstructionScope.js)
  and [`constructionKnowledge.js`](./src/app/lib/boq/constructionKnowledge.js)
  use explicit text patterns and conditional catalogue relationships to
  propose candidate scope items. The UI requires review before adding
  suggestions. This is deterministic rule matching, not an AI model or
  complete QS scope classification.
- [`boqStructureRegistry.js`](./src/app/lib/boq/boqStructureRegistry.js)
  currently registers one South African general-building structure for manual
  selection. Its catalogue definitions are provisional; the generator does
  not invent items or automatically generate provisional definitions.
- Reference-rate contracts, matching, ranking, and assessment exist in
  intelligence modules, but the page currently passes an empty benchmark list
  to the BOQ editor. There is no connected live market feed, supplier query,
  or research-source retrieval. A reference is evidence and does not
  automatically populate the authoritative BOQ rate.

### Documents and deliverables

- [`ProjectDocumentIntake.jsx`](./src/app/components/ProjectDocumentIntake.jsx)
  processes supported PDF and DOCX text locally in the browser through
  [`documentIngestion.js`](./src/app/lib/intelligence/documentIngestion.js).
  The current UI caps a session at 20 documents and 60 MB total. PDF page
  references and DOCX paragraph/table references are retained where
  supported.
- Extraction is not verification. Scanned-PDF OCR, visual drawing
  interpretation, and several DOCX content areas are unsupported. XLSX intake
  is disabled due to unresolved parser security advisories. The README
  documents these limits.
- PDF and BOQ Excel reports are generated in the browser using jsPDF,
  `jspdf-autotable`, and `xlsx`. They reuse
  [`buildBoqExportData.js`](./src/app/lib/boq/buildBoqExportData.js), which
  labels provisional values and outstanding items. These are current-project
  BOQ reports, not a general research report, tender comparison, or detailed
  rate-build-up export.

### Implementation and verification state

The domain modules are relatively well separated from UI code and have focused
Node tests. The last recorded V2 refinement verification ran 191 tests
successfully and passed a production build and targeted ESLint. Full lint
reported one existing `react-hooks/set-state-in-effect` diagnostic in
`src/app/page.js:163`; it was not introduced by the conversation refinements.
The browser harness verified real PDF/XLSX Blob contents, but did not capture a
browser download event. These are the latest recorded checks, not checks run
as part of this documentation-only assessment.

## B. V3 target architecture

Retain Next.js and Firebase for the initial architecture unless evidence or an
approved requirement justifies changing them. Separate responsibilities by
stable contracts rather than introducing a distributed-services architecture
prematurely.

```text
Conversation-first UI and specialist workspaces
                     |
Authenticated application/API boundary
                     |
Conversation context and task orchestration
       |             |                 |
Rates / QS / Project / Research specialist capabilities
                     |
Validated deterministic QS services and evidence retrieval
                     |
Project, conversation, document, calculation, and audit data
```

### System layers

1. **Presentation and workspace shell.** Keep branding and accessible,
   responsive interactions. Make conversation the initial workspace; open
   BOQ, project, documents, and specialist tools only when needed. The shell
   owns navigation and current project selection, not QS calculations.
2. **Identity and application API.** Protect project operations on the server
   by verifying Firebase identity and checking ownership on every operation.
   Validate all request and response shapes. Keep provider credentials and
   privileged database access server-side. Do not rely on hidden controls or
   client-side filtering as authorization.
3. **Conversation/session service.** Give conversations durable IDs only after
   retention and privacy decisions are approved. Represent turns, project
   context references, task state, and user confirmations explicitly. Preserve
   conversation context across workspaces without silently making old or
   untrusted document text authoritative.
4. **Orchestration and routing.** Use a typed task registry that declares each
   specialist's supported operations, required inputs, side effects, and
   limitations. A language model may be added behind a replaceable server-side
   provider adapter after approval. Its role is request interpretation,
   clarification, and selecting allow-listed tools. It must not calculate
   authoritative QS values, fabricate evidence, or write project state
   directly. No multi-provider framework is justified yet.
5. **Specialist capability services.**
   - **Rates Intelligence:** supplied-input rate build-ups, references,
     benchmarking, assumptions, and commercial cautions. Live rate evidence
     remains unavailable until reliable sources and terms are approved.
   - **QS Knowledge and Learning:** explain concepts and measurement methods
     with source attribution, versioned knowledge, and clear educational
     qualification. Do not treat unsourced model text as a standard.
   - **Research Intelligence:** search only approved sources; retain source,
     edition/date, status, relevant section, retrieval time, and permitted-use
     metadata. Distinguish retrieval from verification.
   - **Project Intelligence:** gather requirements, interpret scope as
     candidates, identify missing information, and produce structured
     deliverables with assumptions and provenance.
   - **Value Engineering:** a future, separate adapter only. First perform a
     separate read-only assessment of that project and obtain explicit
     approval. No codebase merge or workflow replacement is proposed.
6. **Deterministic QS domain services.** Retain and extend the current pure
   validation, calculation, measurement, and export-data modules. Define
   versioned input/output contracts. Each calculation result should identify
   its engine/version, inputs, units, classification, warnings, and evidence
   references. The conversational layer can explain a result but cannot
   change it.
7. **Evidence and document services.** Normalize user-provided, extracted,
   retrieved, calculated, and professionally reviewed information into
   distinct evidence classes. Keep source references attached through
   calculations and exports. Treat document text as untrusted input; any
   future external model context requires explicit data handling, prompt
   injection controls, and user approval.
8. **Persistence, deliverables, and audit.** Store project and conversation
   entities under verified ownership. Keep BOQ inputs and derived calculation
   snapshots distinguishable. Make exports reproducible from a selected
   project/BOQ version, and record which inputs, warnings, and source
   references were included.
9. **Quality and evaluation.** Use domain unit tests, API authorization tests,
   conversation-routing evaluations, source-attribution checks, and
   end-to-end workflows. Version prompts, retrieval indexes, rules, and
   evaluation datasets separately. User feedback becomes an evaluation case
   only with an agreed review and data-use process; it is not automatic model
   training.

### Suggested logical data relationships

These are proposed entities, not a migration schema:

- `User` and, if collaboration is required, `Organization` own or are granted
  access to `Project`.
- `Project` has versioned `ProjectContext`, `BOQVersion`, `DocumentMetadata`,
  `EvidenceRecord`, `CalculationRecord`, and `ExportArtifact` relationships.
- `Conversation` belongs to an authorized user and optionally a project;
  ordered `Message` records reference task results, evidence, and explicit
  user-approved actions.
- `DocumentMetadata` identifies a private storage object and processing
  status. Extracted text, source locations, retention, and deletion state are
  separately governed.
- `AuditEvent` records security-relevant access and accepted mutations. It is
  distinct from conversational history and should not be used to store
  unnecessary sensitive content.

If Firestore is retained, these relationships can be represented with
project-scoped documents and subcollections, but the final layout must follow
access patterns and rule testing. Preserve schema-version compatibility with
V2; do not migrate or rewrite saved projects in Prompt 1.

### Stable orchestration result contract

Specialists should return structured results rather than UI-specific prose.
At minimum: `taskId`, `status`, `capabilityVersion`, `summary`, `inputsUsed`,
`calculations`, `evidence[]`, `assumptions[]`, `missingInformation[]`,
`warnings[]`, `limitations[]`, `nextActions[]`, and `proposedActions[]`.
Each proposed write must identify its target project/BOQ version, pass domain
validation, and await explicit user approval. Errors must remain explicit and
must not be converted into a success-shaped response.

## C. Conversation-first user experience

- Open into the conversation and current-project indicator. Keep the
  composer, conversation history, and context visible; specialist controls
  should not permanently consume the primary screen.
- Provide an optional responsive workspace switcher, drawer, or tabs for
  BOQ, project context, evidence/documents, and specialist tools. The exact
  control is a design decision for a later prompt; do not redesign the product
  here.
- Opening a BOQ workspace should show the same selected project and a clear
  version/status. Editing or approving a proposed change should return a
  confirmation to the conversation. Navigating away must not discard unsaved
  state without warning.
- Preserve conversation/project context by explicit references, not by
  copying stale project values into messages. Show when a project changes and
  which facts are user-supplied, extracted, calculated, or retrieved.
- Responses should use natural professional language, ask only material
  clarifications, explain calculations and evidence, and identify uncertainty.
  A concise conversational answer can link to structured details or a
  deliverable rather than repeating a whole report in every turn.
- Keep Thapello's existing identity, theme, and responsive patterns. This is
  not a request to reproduce another AI product's appearance.

## D. V2 preservation and controlled redesign

**Preserve and reuse:** Firebase sign-in, user/project association, schema
compatibility, BOQ item contracts, safe total classification, explicit
measurement rules, rate-build-up arithmetic, evidence qualification,
provisional South African catalogue handling, PDF/Excel export data, and
their regression tests.

**Extend behind contracts:** Conversation context, task routing, specialist
capability declarations, evidence provenance, export requests, and project
workspace navigation. Keep existing deterministic engines independently
callable and testable.

**Redesign only with a migration/compatibility plan:** The monolithic
client-side page composition, client-only route/data access boundaries,
ephemeral conversation state, and project save/update/version behavior. These
touch authentication, saved projects, and existing work; changes need a
separate implementation prompt, data compatibility plan, and approval.

**Defer:** Provider choice and model calls, live market-price integrations,
standards or legislation retrieval, OCR/visual drawing interpretation,
cloud document storage, automatic pricing, tender recommendations, model
fine-tuning, deployed Firebase rule changes, database migrations, and Value
Engineering integration. None is approved or implemented by this blueprint.

The current working tree contains five modified V2 files and two untracked V2
refinement files:

- `src/app/components/ConversationalQsWorkspace.jsx`
- `src/app/components/ExportControls.jsx`
- `src/app/components/ProjectDetailsForm.jsx`
- `src/app/globals.css`
- `src/app/page.js`
- `src/app/lib/intelligence/conversationExportFormats.js`
- `src/app/lib/intelligence/conversationExportFormats.test.mjs`

These changes predate this architecture document and must be preserved. Only
this new document was added in the architecture task.

## E. Alignment with the existing eight-prompt programme

The supplied material defines Prompt 1 but does not include the contents of
Prompts 2 through 8. It would be speculative to assign feature scope or
implementation order to those prompts. This blueprint establishes shared
constraints for the existing programme: conversation and project context use
stable contracts; deterministic QS services remain authoritative; evidence
has provenance; user/project authorization is enforced server-side; and
changes are evaluated without silently changing V2 data.

Apply those constraints to the prompts in the user's established order.
When the remaining prompts are available, map each prompt's actual scope to
these layers and identify dependencies before implementing it. This document
does not add prompts or assume what Prompts 2-8 contain.

## F. Risks and decisions requiring approval

1. **Firebase enforcement:** no rules or deployment configuration are in this
   repository. Inspect the deployed Authentication, Firestore, and any
   Storage rules before relying on project isolation or adding persistence.
   Decide whether protected operations remain client-direct under strict
   rules or move behind server-verified API routes.
2. **AI provider and data sharing:** choose whether V3 will call a model, which
   data classes may be sent, what must be redacted, and which provider/region
   is acceptable. No provider or API has been selected.
3. **Conversation and document retention:** decide what is saved, who can
   access it, retention/deletion rules, user consent, and whether document
   contents may be stored or sent externally.
4. **Research rights and freshness:** approve source-by-source retrieval,
   licensing/quotation limits, refresh policy, and how source status is
   verified. Candidate South African organizations are not automatic
   authorization to copy their materials.
5. **Project ownership and collaboration:** decide whether a project is
   strictly single-user or may be shared by an organization, and define roles
   before designing authorization rules or schema.
6. **Controlled project mutations:** confirm that BOQ and project edits
   suggested in conversation require user review and acceptance. The proposed
   default is explicit approval.
7. **Document processing:** approve any future cloud storage, malware
   scanning, OCR, document-provider access, and retention before changing the
   current local-only workflow.
8. **Value Engineering:** provide the separate project for read-only
   assessment and explicitly approve any adapter or integration later.
9. **Remaining prompts:** supply Prompts 2-8 before their exact scope is mapped.

No deployed rules, database state, credentials, or Value Engineering code were
changed or inspected as part of this repository assessment.

## G. Recommended dependency sequence

This is an ordering of prerequisites, not an additional prompt roadmap:

1. Approve the security, provider, data-retention, and project-ownership
   decisions above; inspect deployed Firebase rules and record the result.
2. Define versioned project, BOQ, evidence, conversation, and specialist
   result contracts while retaining V2 reads and calculations.
3. Establish authenticated, ownership-checked application operations and
   authorization tests before persisting new conversations, documents, or
   generated state.
4. Separate conversation/session orchestration from the page component.
   Introduce any model adapter only after provider and data-boundary approval.
5. Integrate specialist capabilities as allow-listed operations around the
   existing deterministic domain services; require review for state changes.
6. Add approved evidence retrieval and document lifecycle controls with
   source provenance, permissions, and retention.
7. Build the conversation-first workspace shell and optional specialist
   workspaces on the stable contracts; preserve V2 theme and exports.
8. Gate each subsequent release on domain regression tests, authorization
   tests, evaluation scenarios, and review of generated deliverables.

## Assessment outcome

The V2 foundation is a client-heavy Next.js/Firebase workspace with useful
deterministic QS calculations, validation, provisional catalogue safeguards,
and focused tests. Its conversational layer is rule-routed, project and
conversation persistence is incomplete, research and live price retrieval
are absent, and deployed data-access rules are not verifiable from this
checkout. V3 should add intelligence around the existing trusted calculation
contracts rather than replace them.

No application code, dependencies, environment configuration, Firebase
settings, database, or Git history were changed. No commit or push was made.
