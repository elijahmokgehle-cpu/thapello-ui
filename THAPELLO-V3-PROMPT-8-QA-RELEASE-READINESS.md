# Thapello Rates Intelligence V3 — Prompt 8 QA and Release Readiness

**Assessment date:** 2026-12-02<br>
**Overall status: READY FOR CONTROLLED FURTHER TESTING**<br>
**Scope:** Source, automated tests and build in the current checkout. No browser or deployed-environment access was available.

## Evidence and validation

- The full Node suite passed **392/392**. Focused conversation service, assistant and continuity tests passed **73/73**; focused QS calculations, BOQ, reports, exports, document ingestion and evaluation tests passed **191/191**.
- The standalone QS evaluation passed **62/62** checks: 59 deterministic scenarios and three framework/retrieval checks. The 59 scenarios span conversation, BOQ, rates, quantities, evidence/source limits, documents, reports, project context, commercial risk and unsupported capabilities. **38 are explicitly marked for professional review; 21 cover automated boundaries.** These are software behavior checks, not QS quality certification.
- Targeted ESLint passed for the modified Prompt 7 files other than `page.js`. Full lint reports four existing React Hooks errors in `src/app/page.js`: three `react-hooks/refs` diagnostics at line 131 and one `react-hooks/set-state-in-effect` diagnostic at line 370. Linting the accepted baseline produces the same four diagnostics.
- `git diff --check` passed. The production build passed after network access allowed Next.js to fetch the configured Geist fonts. The initial sandboxed attempt failed only on those font requests.
- No browser end-to-end test was run: no browser automation tool or project-level Playwright/Puppeteer/Cypress setup is available in this environment. UI journeys below are supported by source tracing and service/module tests, not browser proof.

## What works reliably in the tested code paths

- The conversation service routes supported QS requests into deterministic task workflows, carries project facts and unresolved conflicts, avoids treating educational questions as clarification answers, and refuses to reuse rate/BOQ results when the selected workflow context changes. The final stale-result regression now asserts the user-facing explanation as well as cleared result state.
- Existing rate and BOQ calculations remain authoritative. Supplied component inputs are calculated with qualifications; manual and component pricing preserve incomplete/provisional classifications; unsupported market rates and quantities are not inferred. BOQ preparation, review, pricing, measurement, validation and version lifecycle have automated coverage.
- Reports and PDF/XLSX generation use assessed data, include relevant project/BOQ context and qualifications, and retain export acknowledgement and version safeguards. Tests inspect generated artifacts. An in-memory check confirmed user strings passed through the current `aoa_to_sheet` path remain string cells.
- PDF/DOCX extraction is performed in the browser session with file, archive and expansion limits. Extracted content is labelled unverified and is not persisted by document intake. XLSX document intake is rejected before workbook bytes are read because the parser risk remains unresolved.
- Project and scope conflicts remain visible; confirmation and extracted text are not represented as independent verification. Source retrieval currently returns local terminology and source-family metadata, not verified standards or legislation.

## Professional evaluation and limitations

The evaluation suite tests deterministic routing, missing-information behavior, provenance and evidence boundaries. It does not compare construction answers with an expert answer key, verify measured scope against drawings, validate rates against current South African market evidence, or certify professional judgment. An experienced QS should review the 38 flagged scenarios and representative residential and small-commercial BOQs, component build-ups, provisional cases, reports and exports before any professional reliance.

Current boundaries include no live supplier/market feed, independent current market-rate benchmarking, comprehensive SANS/legislation retrieval, legal or contractual compliance certification, drawing take-off/OCR, comprehensive tender adjudication, or full QS approval. The conversation layer is deterministic and rule-based; it is not an external LLM or research provider.

## Security and data integrity

| Severity | Finding and evidence | Required action |
|---|---|---|
| **High — pilot gate, unverified control** | Project documents are queried and written through the client Firebase SDK. The UI filters reads by `userId`, and `saveProjectRecord` checks ownership client-side, but no `firebase.json`, Firestore rules or Storage rules are present in this checkout. Deployed authorization cannot be verified; this is not evidence that deployed rules are absent or exploitable. | Before a limited pilot or real project data, independently inspect deployed Firestore rules and test cross-user reads/writes. Do not rely on client checks as the access boundary. |
| **Medium — deployment control unverified** | `src/app/api/boq/route.js` accepts unauthenticated POST requests and has no source-level payload-size or rate limit. It generates from the local registered BOQ structure and does not read or write project records; hosting protections are unknown. | Confirm hosting request limits/rate controls before public exposure; add application limits only if the deployed boundary does not provide them. |
| **No confirmed critical/high application-code exploit found** | Inspected UI renders user text through React rather than HTML injection sinks. Project data is stored in Firestore; document files/text stay in browser-session state. Export acknowledgement is a UI safeguard, not a server authorization boundary. | Maintain the stated data boundary and repeat security checks against deployed configuration. |

No credentials or secret values were inspected or included in this report. No production infrastructure, Firebase rules, environment settings or database structures were changed.

## Readiness decision and next steps

The deterministic application foundation is suitable for **controlled further testing with synthetic or non-sensitive data**. It is not ready for a limited pilot with real project data until deployed Firestore access rules are verified, and it is not production/public-release ready on this evidence. Technical build/test success is distinct from browser workflow validation, independent QS review, security verification of deployed services, and public/commercial release approval.

Recommended next steps:

1. Verify deployed Firestore rules and cross-user access boundaries in the intended Firebase project.
2. Run browser end-to-end checks for sign-in, project create/save/reopen, BOQ edits/version changes, local document intake, report preview and acknowledged PDF/XLSX export.
3. Obtain independent QS review of flagged scenarios and representative calculations, scope assessments and deliverables.
4. Decide and document public API request limits/rate controls before public exposure.

## Changes in this Prompt 8 milestone

- Added the stale-result user-facing response assertion in `src/app/lib/intelligence/conversationQsService.test.mjs`; the focused service suite passed afterward. No production implementation change was needed.
- Added this QA and release-readiness report. Existing Prompt 7 work remains in its original working-tree state. Nothing was staged, committed or pushed.
