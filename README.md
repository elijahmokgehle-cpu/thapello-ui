This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Construction and QS intelligence

The local deterministic assessment entry point is
[`constructionIntelligence.js`](./src/app/lib/intelligence/constructionIntelligence.js).
It composes the existing project-profile, scope-knowledge, task-information,
document-review, and reference-rate assessments without persisting document
contents or changing BOQ prices.

Scope matches are candidates, not a complete scope; document extraction remains
unverified until checked against its source; and quantities or rates are not
inferred when inputs or evidence are missing. The bundled South African
building catalogue is provisional and requires project-specific QS review.
Trade-specific measurement methods beyond the explicitly supported dimension
calculations remain direct-entry only. Reference rates must be supplied with
their source and applicability context and are decision support only.

The central QS task processor is `processQsTask` in
[`qsTaskEngine.js`](./src/app/lib/intelligence/qsTaskEngine.js). Rate-analysis
requests may include `rateRequest` and an optional `rateBuildUp`. A build-up
must explicitly classify each cost category and supply its quantities, rates,
units, currency, pricing date, location, specification applicability, and
source references. It calculates only those supplied inputs; missing context,
unresolved components, incompatible currencies, and unverified evidence stay
qualified or incomplete. It does not retrieve live market prices or update BOQ
pricing.

## Construction document review

Document intake currently supports browser-session-only PDF and DOCX text
extraction. PDF page and DOCX paragraph/table references are retained; scanned
PDF OCR, visual drawing interpretation, and DOCX headers, footers, notes, and
embedded media are not supported. Extracted statements remain unverified.

The review flags possible scope exclusions and qualifications, surfaces explicit
dimension candidates without calculating quantities, and identifies named
technical references without retrieving or confirming their edition,
applicability, or compliance. Cross-document value differences are review cues;
the system does not select an authoritative source or update BOQ data.

XLSX document intake is temporarily disabled because the existing parser has
unresolved security advisories. Workbook bytes are rejected before being read.
Thapello's separate BOQ Excel export remains available; this does not enable
workbook ingestion.

## V3 knowledge foundation

The initial local knowledge taxonomy, source/evidence contracts, cautious
terminology registry, and metadata-only retrieval boundary are documented in
[`THAPELLO-V3-KNOWLEDGE-FOUNDATION.md`](./THAPELLO-V3-KNOWLEDGE-FOUNDATION.md).
The conversational assistant uses this local boundary for cautious terminology
and metadata lookup; it does not contain a retrieved corpus of standards,
legislation, contracts, or market data.

## AI request controls

The authenticated Gemini and Tavily routes reserve usage in the server-only
Firestore `aiUsageWindows` collection using transactions, so concurrent
instances share the same per-user limits. Client Firestore access remains
denied by the existing default-deny rule. Default rolling limits are 20 Gemini
requests per minute and 300 per day, and 10 Tavily searches per minute and 100
per day. Deployments can override them with the server-side variables
`AI_GEMINI_PER_MINUTE_LIMIT`, `AI_GEMINI_PER_DAY_LIMIT`,
`AI_TAVILY_PER_MINUTE_LIMIT`, and `AI_TAVILY_PER_DAY_LIMIT`; values are capped
at 1,000. The existing Firebase Admin credentials must permit Firestore
transactions. No Firebase rules or index change is required.

Project-context continuity, document evidence handling, report previews, and
acknowledged PDF/Excel delivery are documented in
[`THAPELLO-V3-PROJECT-UNDERSTANDING-AND-DOCUMENT-GENERATION.md`](./THAPELLO-V3-PROJECT-UNDERSTANDING-AND-DOCUMENT-GENERATION.md).

## Optional BOQ workspace

The conversation workspace can transfer a completed BOQ task's scope into the
optional BOQ workspace only after the scope is explicitly confirmed for project
use and has no unresolved conflict. This copies the scope and its conversation
provenance; it does not add BOQ items. Scope provenance is retained when the
project is saved and included in issued-version project snapshots. User
confirmation does not independently verify the scope source.

BOQ review, approval, issue, and event history provide a single-user workflow,
not tamper-proof audit evidence or delegated-authority controls. Export
acknowledgement is a user-interface safeguard, not a universal API security
boundary. Client-side project ownership checks do not prove deployed Firestore
security rules.

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.js`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
