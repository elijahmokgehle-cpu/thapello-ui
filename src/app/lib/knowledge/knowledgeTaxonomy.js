export const KNOWLEDGE_TAXONOMY_VERSION = "1.0.0";

const DOMAINS = [
  {
    id: "qs-commercial-practice",
    label: "Quantity surveying and commercial practice",
    coverage: "initial",
  },
  {
    id: "construction-methods",
    label: "Building construction methods and technical subjects",
    coverage: "initial",
  },
  {
    id: "south-african-compliance",
    label: "South African regulatory and compliance subjects",
    coverage: "initial",
  },
  {
    id: "professional-contractual",
    label: "Professional and contractual practice",
    coverage: "initial",
  },
  {
    id: "civil-infrastructure",
    label: "Civil engineering and infrastructure",
    coverage: "deferred",
  },
  {
    id: "roads-water-specialist",
    label: "Roads, water infrastructure, and specialist construction",
    coverage: "deferred",
  },
];

const SUBJECTS = [
  ["bills-of-quantities", "Bills of Quantities", "qs-commercial-practice"],
  ["measurement-quantification", "Measurement and quantification", "qs-commercial-practice"],
  ["estimating-cost-planning", "Estimating and cost planning", "qs-commercial-practice"],
  ["rate-analysis", "Rate analysis and build-ups", "qs-commercial-practice"],
  ["tendering-procurement", "Tendering and procurement", "qs-commercial-practice"],
  ["valuations-certification", "Interim valuations and payment certification", "qs-commercial-practice"],
  ["variations-change-control", "Variations and change control", "qs-commercial-practice"],
  ["final-accounts", "Final accounts", "qs-commercial-practice"],
  ["contract-administration", "Contract administration", "qs-commercial-practice"],
  ["cost-reporting-forecasting", "Cost reporting and forecasting", "qs-commercial-practice"],
  ["commercial-risk", "Commercial risk management", "qs-commercial-practice"],
  ["value-engineering-principles", "Value engineering principles", "qs-commercial-practice"],
  ["site-establishment", "Site establishment", "construction-methods"],
  ["earthworks", "Earthworks", "construction-methods"],
  ["concrete", "Concrete works", "construction-methods"],
  ["formwork-reinforcement", "Formwork and reinforcement", "construction-methods"],
  ["brickwork-blockwork", "Brickwork and blockwork", "construction-methods"],
  ["roofing", "Roofing", "construction-methods"],
  ["waterproofing", "Waterproofing", "construction-methods"],
  ["plastering-finishes", "Plastering and finishes", "construction-methods"],
  ["flooring-tiling", "Flooring and tiling", "construction-methods"],
  ["painting", "Painting", "construction-methods"],
  ["plumbing-drainage", "Plumbing and drainage", "construction-methods"],
  ["electrical-installations", "Electrical installations", "construction-methods"],
  ["doors-windows-glazing", "Doors, windows, and glazing", "construction-methods"],
  ["external-works", "External works", "construction-methods"],
  ["building-services", "Building services", "construction-methods"],
  ["building-regulations", "Building regulations", "south-african-compliance"],
  ["national-building-regulations", "National Building Regulations and Building Standards Act", "south-african-compliance"],
  ["sans-standards", "South African National Standards", "south-african-compliance"],
  ["occupational-health-safety", "Occupational health and safety", "south-african-compliance"],
  ["construction-health-safety", "Construction health and safety regulations", "south-african-compliance"],
  ["nhbrc-requirements", "NHBRC requirements where applicable", "south-african-compliance"],
  ["municipal-requirements", "Municipal and local authority requirements", "south-african-compliance"],
  ["environmental-requirements", "Environmental requirements where applicable", "south-african-compliance"],
  ["public-sector-procurement", "Public-sector procurement requirements", "south-african-compliance"],
  ["jbcc-contracts", "JBCC documents and contract principles", "professional-contractual"],
  ["cidb-guidance", "CIDB requirements and guidance", "professional-contractual"],
  ["asaqs-guidance", "ASAQS professional guidance", "professional-contractual"],
  ["saice-guidance", "SAICE guidance", "professional-contractual"],
  ["contractual-risk-allocation", "Contractual risk allocation", "professional-contractual"],
  ["professional-roles", "Roles and responsibilities of construction professionals", "professional-contractual"],
  ["tender-procedures", "Tender and procurement procedures", "professional-contractual"],
  ["civil-engineering", "Civil engineering", "civil-infrastructure"],
  ["roads", "Roads", "roads-water-specialist"],
  ["water-infrastructure", "Water infrastructure", "roads-water-specialist"],
  ["specialist-construction", "Specialist construction", "roads-water-specialist"],
].map(([id, label, domainId]) => ({
  id,
  label,
  domainId,
  coverage: domainId === "civil-infrastructure" ||
    domainId === "roads-water-specialist"
    ? "deferred"
    : "taxonomy-only",
  jurisdiction: "South Africa",
}));

function copy(value) {
  if (Array.isArray(value)) return value.map(copy);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, copy(entry)])
    );
  }
  return value;
}

export function listKnowledgeDomains({ coverage } = {}) {
  return DOMAINS
    .filter((domain) => !coverage || domain.coverage === coverage)
    .map(copy);
}

export function listKnowledgeSubjects({ domainId, coverage } = {}) {
  return SUBJECTS
    .filter((subject) => !domainId || subject.domainId === domainId)
    .filter((subject) => !coverage || subject.coverage === coverage)
    .map(copy);
}
