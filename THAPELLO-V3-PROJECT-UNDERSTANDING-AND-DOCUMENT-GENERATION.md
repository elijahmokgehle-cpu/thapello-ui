# Thapello V3 — Project Understanding and Document Generation

## Status and boundaries

This milestone adds deterministic project-context reporting to the existing
conversation and QS task workflows. It does not add an AI provider, external
research, persistent conversation storage, a new project database, or a new BOQ
calculation path.

Conversation state and uploaded document contents remain in the current browser
session. Opening a saved project, including reopening the same project, or
starting a new conversation clears the relevant local context and temporary
document URLs. Existing project persistence continues to save project inputs
and canonical BOQ inputs only; this feature does not change that contract.
This is client-side state isolation, not server-side authorization or access
control.

## Project facts and continuity

The conversation can retain explicitly stated project name and scope details,
as well as the existing supported area, location, project type, and construction
method facts. Facts are recorded with their source and are not independently
verified. Explicit corrections retain their prior value in conversation
history. Conflicting statements are shown together as unresolved; neither
value is silently preferred.

The user can explicitly confirm a non-conflicting conversation fact for
project use. A mapped document extract can also be explicitly confirmed by the
user. Both actions are recorded separately from source verification: they do
not authenticate a document, independently verify a claim, or establish that a
source is legally current. Repeated statements alone do not mark a fact
confirmed, and unresolved conflicting values cannot be confirmed.

The project brief may also include values from the current project form,
existing BOQ export classifications, current QS task results, and available
document-review output. A project-form currency value reflects the current
form, but the application cannot establish whether the default was explicitly
confirmed.

## Document evidence

The report builder reuses the existing browser-session PDF and DOCX extraction
and document-review functions. Extracted statements keep their existing source
references and are labelled unverified. Rule-based findings, including
possible conflicts, remain review cues; they do not establish which document
is current or authoritative.

Reports include the applicable source references, review limitations, and
next steps. They do not reproduce the complete source documents, infer missing
pages, resolve conflicts, or claim professional approval. Scanned-PDF OCR,
visual drawing interpretation, and XLSX intake remain unsupported.

## Report previews and exports

Supported conversation report previews include:

- Project briefs from supplied project inputs, document-review material, task
  outputs, and/or an existing BOQ.
- Document-review summaries when extracted PDF or DOCX evidence is available.
- Task-specific information-gap, scope, and risk summaries when the
  corresponding assessment output exists.
- BOQ summaries using the existing `buildBoqExportData` classification and
  totals.
- A general QS task report when an export is requested for an available task
  result.

An unrecognized or unsupported request does not produce a success-shaped empty
report. The conversation asks for the missing task or source information, and
export remains unavailable until there is relevant content.

The preview displays section contents, evidence labels, source references,
unresolved items, and limitations before offering PDF or Excel actions. The
preview itself does not create a file. The user must then accept the existing
export acknowledgement. PDF and XLSX files are generated from the same
report-model snapshot as the preview. Only report objects produced by the
report builder and meeting the report-shape/readiness checks are exportable;
an `available` flag alone is insufficient. A download must also return a
non-empty Blob with the expected MIME type and filename extension. An
attachment is shown only after the actual generator succeeds and that file is
validated. Cancelling the acknowledgement invokes neither generator nor
download. The existing standalone BOQ export remains available through the
same acknowledgement component and existing BOQ generation utilities.

Excel output contains an overview sheet and separate sheets for report
sections. PDF output uses the existing jsPDF and autoTable dependencies. The
BOQ portion uses the existing BOQ export builder, preserving provisional,
incomplete, invalid, and outstanding classifications.

## Verification and limitations

The report generator is deterministic and uses only information already
available to the application. It does not:

- Retrieve current legislation, market rates, supplier quotations, or
  authoritative source editions.
- Promote extracted text, assumptions, estimates, or calculated values to
  independently verified facts.
- Select an authoritative value when sources conflict.
- Claim that a missing-information list proves project completeness.
- Update project fields, BOQ items, prices, or saved records.

The in-chat preview may show only the first five entries of a long section for
readability; it states the displayed count, while generated files include the
complete report-model section and its limitations.

## Tests

Focused Node tests cover explicit user confirmation versus independent
verification, project-session identity changes, conflict preservation,
document source references, missing-information qualification, task evidence
and assumptions, and provisional BOQ report classification. Export tests
exercise PDF and Excel generation through the existing jsPDF, autoTable, and
XLSX packages, reject forged or malformed report objects and invalid files,
and verify acknowledgement cancellation, acceptance, and combined PDF/Excel
delivery. These software tests do not replace professional QS review or
server-side project access controls.
