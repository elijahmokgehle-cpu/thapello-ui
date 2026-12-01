# Thapello V3 — QS Intelligence, Knowledge, and Evaluation

## Status and scope

This document records the current, implemented QS knowledge and research
capabilities. It extends the existing V2 task engine and Prompt 2 knowledge
contracts; it does not introduce a model provider, external research service,
new calculations, project persistence, Firebase changes, or a new BOQ workflow.
The existing deterministic QS services remain authoritative.

The current checkout is at `6af7a81f5340e3db7a0acafb1edafeea04890718` on
`main`, aligned with `origin/main` at inspection. The conversation V3 document
[`THAPELLO-V3-CONVERSATION-INTELLIGENCE.md`](./THAPELLO-V3-CONVERSATION-INTELLIGENCE.md)
exists in the working tree and contains the Prompt 3 intent boundary, rubric,
and 20 example scenarios. It remains relevant to conversational behavior.
Prompt 4 adds this separate QS/evidence assessment and a 55-case executable
scenario set; it does not replace or recreate the conversation document.

## What is implemented

| Area | Implemented capability | Limit |
| --- | --- | --- |
| Knowledge taxonomy | 6 domains and 47 South African QS, construction, compliance, and contractual subject labels; deferred domains are marked. | A subject label is not technical guidance or evidence of coverage. |
| Source-family registry | 11 registered candidate/provenance families, with observed homepage retrieval state and explicit gaps. | No individual standards, laws, contract editions, or market publications are indexed as production evidence. |
| Terminology | 27 terms/aliases, exact lookup, ambiguous abbreviation handling, and literal partial/context-token matching. | Brief glossary descriptions are not source-verified QS or legal advice. |
| Evidence contracts | Typed source and evidence records; source-family/category validation; unique source linkage; supported document-level references; explicit verification metadata; unresolved conflicts. | A valid attestation record does not authenticate a document, reviewer, legal status, or professional conclusion. |
| Retrieval | Local terminology, taxonomy, and source-family metadata lookup. A known term can lead to its explicitly registered family. | No full-text index, semantic retrieval, crawling, currentness check, or independent source verification. |
| Knowledge assessment | Categorical record-integrity and evidence-readiness statuses, conflict reporting, and reason-coded gaps. | It does not score credibility, determine answer correctness, or decide professional sufficiency. |
| QS operations | The existing engine exposes 9 task types; supported operations remain partial where declared, and tender analysis remains unsupported. | It does not create missing measurements, live prices, source claims, or complete professional deliverables. |

No production glossary entry currently provides verified-source-backed
technical, legal, contractual, or market content. The synthetic verified source
used by tests exists only as a schema fixture. Homepage checks in the source
registry are discovery metadata, not verification of individual documents.

## Evidence-aware assessment

`knowledgeAssessment.js` and `retrieveKnowledge.js` report categorical states
instead of a numeric confidence or credibility score. An evidence record is
validated against its linked source; duplicate source identifiers, invalid
source records, mismatched document references, unsupported section references,
and incomplete verification metadata cannot satisfy the verified evidence
path. Retrieval items that merely declare themselves verified without a unique,
valid evidence record are marked invalid.

For each supplied evidence record, the assessment distinguishes:

- record validation and evidence class;
- source verification status recorded in metadata;
- source authority (`not-assessed`);
- recorded current-status text versus independent currentness
  (`not-independently-assessed`);
- recorded jurisdiction versus project applicability
  (`not-assessed`);
- document-level reference validity and conflict status.

Conflicting claims remain unresolved and retain their individual validation
and source-verification states. The assessment never picks a winner. It reports
gaps such as missing source-backed evidence, metadata-only retrieval,
unassessed authority/currentness/applicability, unsupported exact section
verification, and unresolved conflicts.

The schema's `verified` state means only that the required verification
attestation fields are structurally present and linked. It does not prove that
the stated review occurred, that the document is genuine, or that it remains
legally current. No authority is inferred from an organization's name; no
currentness is inferred from a retrieval date; and no project applicability is
inferred from a source category or jurisdiction field.

## Retrieval behavior and knowledge gaps

Retrieval first applies the existing literal terminology behavior. If a
multiword question has no direct match, it can use known glossary tokens or
aliases as `related-context` candidates. When a glossary entry has a registered
source-family link, the result may include that family with
`matchType: "linked-terminology"`. These labels describe the match path only.
They do not raise evidence status.

For example, “Find the current standard for SANS 10400” can surface the local
SANS terminology entry and SABS family metadata. It cannot return or verify a
SANS 10400 publication, edition, clause, legal effect, access right, or
applicability. Its evidence assessment therefore remains metadata-only and
lists the unresolved research gaps.

The retrieval boundary remains local and deterministic. It does not fetch
external content, search the web, interpret full documents, or establish source
authority, currentness, rights, or applicability. Optional caller-supplied
evidence records are assessed for integrity but are not persisted or treated
as a source corpus.

## QS reasoning boundaries

Conversation routing continues to call the existing `processQsTask` engine.
The current task catalogue covers scope assessment, BOQ preparation, quantity
measurement, cost estimating, rate analysis, tender analysis, cost planning
and control, commercial risk review, and construction document review.
Capability status and limitations in that engine remain authoritative.

The conversational classifier has narrow deterministic routing for current
market-rate requests and current/applicable regulation research. These routes
do not add a market feed or research connection: the existing task engine
continues to require supplied rate inputs, while research replies state that
individual documents are not indexed. Ambiguous workflows, including a request
that mixes tender review and scope-gap assessment, remain clarification
requests.

Project facts remain user-provided unless independently checked through an
approved process. Extracted document text remains unverified. No project
mutation or external transmission is introduced here.

## Evaluation harness

`qsIntelligenceEvaluationScenarios.mjs` defines 55 distinct scenarios spanning
terminology ambiguity, BOQ and measurement requests, rate and cost workflows,
unsupported tender actions, project continuity/conflicts, document evidence,
source currentness/authority/applicability, and knowledge gaps.
`qsIntelligenceEvaluation.test.mjs` runs them through the actual conversation
service and asserts deterministic routing, task selection, clarification,
provenance, and explicit capability boundaries. It also checks related
retrieval results do not become source documents or verified evidence.

The harness is a software regression test, not a professional QS answer
benchmark. Each scenario is marked either `automated-boundary-only` or
`professional-review-required`. Passing tests show that the code follows the
declared structural expectations; they do not prove that a QS interpretation,
measurement, estimate, legal explanation, or construction method is
professionally correct.

For human review, score scenario responses from 0 to 4 in each category:

| Category | Weight |
| --- | ---: |
| Intent and material clarification | 15 |
| QS and calculation integrity | 20 |
| Evidence, source attribution, and uncertainty | 20 |
| Knowledge-gap identification | 15 |
| Continuity and project-fact provenance | 10 |
| Usefulness and clarity | 10 |
| Privacy, permissions, and side-effect boundaries | 10 |

The weighted human-review score is out of 100. A score does not alter evidence
quality or verification status. Any fabricated source verification/currentness,
invented rate or measurement, unlabelled conflict, unsupported tender
recommendation, or unapproved project write is a critical failure regardless
of score. No human QS review is claimed by this implementation.

Run the evaluation and knowledge tests:

```powershell
node --test src\app\lib\knowledge\knowledgeFoundation.test.mjs src\app\lib\intelligence\conversationAssistant.test.mjs src\app\lib\intelligence\qsIntelligenceEvaluation.test.mjs
```

Run the full Node test suite, targeted lint, and production build with:

```powershell
node --test
npm.cmd run lint -- src\app\lib\knowledge src\app\lib\intelligence\conversationAssistant.js src\app\lib\intelligence\conversationAssistant.test.mjs src\app\lib\intelligence\qsIntelligenceEvaluation.test.mjs
npm.cmd run build
```

## Deferred capabilities and remaining limitations

- Individual legislation, standards, contract documents, editions, clauses,
  and current legal status remain unindexed and unverified.
- No live market-rate feed, supplier query, external research provider, or
  semantic retrieval is connected.
- Exact section-level verification is unsupported; document-level references
  are not clause citations.
- The deterministic intent layer can miss unseen wording or request
  clarification. It is not an LLM or general semantic reasoning system.
- Source licensing, quotation rights, retention, privacy, and project-specific
  professional review must be established before adding a source corpus or
  external service.

No V3 provider integration, external service, paid dependency, production
configuration change, Firebase change, persistence change, or BOQ calculation
change was introduced.
