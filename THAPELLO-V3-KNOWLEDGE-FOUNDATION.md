# Thapello V3 South African Knowledge Foundation

## Purpose and status

This is the metadata, evidence, terminology, and retrieval foundation for the
next V3 work. It does not replace the V2 QS task engine or change BOQ
generation, pricing, Firebase, or persistence. Source-research conversation
requests use local retrieval, which returns metadata and explicit knowledge
gaps rather than source-backed legal or technical answers.

The initial taxonomy identifies QS/commercial practice, building construction,
South African compliance, and professional/contractual practice. Civil
infrastructure, roads, water infrastructure, and specialist construction are
marked deferred. Subject entries are a coverage taxonomy, not validated
technical or legal guidance.

## Modules

- [`knowledgeTaxonomy.js`](./src/app/lib/knowledge/knowledgeTaxonomy.js)
  classifies domains and subjects, including their initial or deferred scope.
- [`sourceRegistry.js`](./src/app/lib/knowledge/sourceRegistry.js) separates
  source-family candidates from individual document records. Source-family IDs
  and candidate categories are checked against the controlled registry,
  including a user-document provenance category that is not an external
  publisher. A document record must state its category, jurisdiction, access,
  currentness, verification, copyright status, and typed document reference.
  A verified record requires structured verification metadata: an allowed
  method, a non-future date, reviewer identity and role, document-identity and
  content scope, a reference matching the document, and an explicit
  document-only reference limitation. Currentness assertions require a dated
  structured reference; stated permissions and public-domain status require a
  structured rights reference.
- [`evidenceModel.js`](./src/app/lib/knowledge/evidenceModel.js) distinguishes
  verified-source-backed evidence, retrieved-unverified content, user-supplied
  information, extracted project-document content, professional
  interpretation, general knowledge, assumptions, market information, and
  calculations. Verified evidence must reference a valid verified document
  record, and its document-level reference must match that record. Section and
  clause references are not supported or accepted. Conflicts remain unresolved
  and report each claim's evidence class and validation status; no value is
  selected. Professional interpretations identify a reviewer and basis;
  calculations identify their input evidence. Unqualified numeric confidence
  scores are rejected. A source identifier must resolve to exactly one record.
- [`knowledgeAssessment.js`](./src/app/lib/knowledge/knowledgeAssessment.js)
  reports categorical provenance, record validation, verification metadata,
  reference status, conflicts, and unresolved knowledge gaps. It does not
  assign credibility scores or determine professional sufficiency.
- [`terminologyRegistry.js`](./src/app/lib/knowledge/terminologyRegistry.js)
  supports exact aliases and literal lookup. It distinguishes cautious general
  explanations from terms that require source, contract, or project context.
  Exact and partial results mark multiple matches as ambiguous rather than
  selecting one; partial matches use token-aware prefixes and phrases.
- [`retrieveKnowledge.js`](./src/app/lib/knowledge/retrieveKnowledge.js)
  provides deterministic local lookup over taxonomy, glossary, and source
  family metadata. Exact/literal results and related-context matches are
  labelled separately; a context match can link a glossary term to its
  registered source family, but never to an unindexed publication. It
  explicitly labels unverified results, returns source authority and
  applicability as not assessed, and only exposes a term as verified when its
  evidence record, source, reference, family, and statement validate. Each
  result includes an evidence assessment and unresolved knowledge gaps.

Verification fields validate the integrity and completeness of the recorded
attestation. They do **not** independently prove that a document is genuine,
that a human performed the stated review, or that a document is legally current.
No individual document has been added as verified source content. The synthetic
verified record used in tests exists only to exercise the schema.

## Source inspection record

The following source-family landing pages were checked on **2026-12-01**.
These checks do not verify an individual publication, its legal effect,
edition, currentness, applicability, or permission to reproduce it.

| Candidate source family | Homepage observation | What remains unverified |
| --- | --- | --- |
| [South African Government documents portal](https://www.gov.za/documents) | Page retrieved; document categories were visible. | No Act, regulation, notice, commencement, amendment, or current legal status was inspected. |
| [South African Bureau of Standards](https://www.sabs.co.za/) | Homepage retrieved; standards services and South African National Standards were identified. | No SANS publication, edition, clause, access right, or licence was inspected. |
| [National Home Builders Registration Council](https://www.nhbrc.org.za/) | Homepage retrieved; home-building and consumer-protection role was described. | No specific requirement or legal instrument was inspected. |
| [Construction Industry Development Board](https://www.cidb.org.za/) | Homepage reachable. | No particular requirement, publication, or edition was inspected. |
| [Joint Building Contracts Committee](https://jbcc.co.za/) | Homepage retrieved; organization and construction-contract role were identified. | No contract, edition, clause, licence, or project incorporation was inspected. |
| [South African Institution of Civil Engineering](https://saice.org.za/) | Homepage retrieved; civil-engineering professional-body context was identified. | No publication or applicability to building QS work was assessed. |
| [Association of South African Quantity Surveyors](https://www.asaqs.co.za/) | Request returned HTTP 403; page content was not inspected. | The organization name follows the project brief; publications and access remain uninspected. |
| [Department of Employment and Labour](https://www.labour.gov.za/) | Request returned no useful readable page content in this inspection. | No legislation, regulation, or departmental publication was inspected. |
| [Department of Public Works and Infrastructure](https://www.publicworks.gov.za/) | Homepage banner content was retrieved. | No procurement or works publication was inspected. |
| Provincial and municipal authorities | No authority selected or checked. | Applicability depends on project location; no local instrument is identified. |

These are source-family discovery notes, not an indexed corpus. Homepage status
is deliberately separate from individual-document verification, access,
copyright, and currentness. The implementation contains no copied standards,
contracts, regulations, or other source text. It makes no claim that any
publication is open-license or public-domain.

## Retrieval and application boundaries

Retrieval is local and deterministic. It matches literal phrases and known
glossary tokens/aliases, and may follow an explicit glossary-to-source-family
relationship. A related-context match is a discovery hint, not a document
match, semantic conclusion, or verified citation. For example, a query about
SANS 10400 may identify the SANS glossary entry and SABS family metadata, but
no SANS 10400 publication is indexed or returned.

Retrieval does not crawl sources, download or index full text, perform
semantic search, check legal updates, or call an external model or provider.
Caller-supplied evidence records can be assessed for schema and provenance
integrity, but are not added to a persistent corpus. The glossary's brief
general explanations are explicitly unverified and carry limitations;
contract-specific meanings are left unavailable without the applicable source
and context.

The source and evidence contracts are foundations for later work, not an
authorization to answer legal, standards, contract, market-rate, or project
compliance questions as verified. Any future source ingestion must independently
establish document identity, relevant passage, jurisdiction, edition and
currentness, access and reuse rights, and project applicability before making
source-backed claims.

## Verification

Run the focused checks with:

```powershell
node --test src\app\lib\knowledge\knowledgeFoundation.test.mjs src\app\lib\intelligence\qsIntelligenceEvaluation.test.mjs
```

The tests cover taxonomy scope, source-family status, metadata validation,
evidence provenance, unresolved conflicts, ambiguous terminology, and retrieval
limitations. They do not establish that the source families contain or endorse
any particular legal, technical, contractual, or professional rule. The
broader QS scenario library and evaluation boundary are documented in
[`THAPELLO-V3-QS-INTELLIGENCE.md`](./THAPELLO-V3-QS-INTELLIGENCE.md).
