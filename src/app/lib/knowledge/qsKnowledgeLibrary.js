export const QS_KNOWLEDGE_LIBRARY_VERSION = "1.0.0";
export const QS_KNOWLEDGE_LIBRARY_LAST_UPDATED = "2026-12-02";
export const QS_KNOWLEDGE_VERIFICATION_STATUS = "not-independently-verified";

const SOURCE_NOTE =
  "Foundational editorial guidance. No named standard, contract edition, legislation, or external publication was used to verify this entry.";

function defineEntry({
  id,
  category,
  topic,
  aliases,
  keywords,
  definition,
  application,
  example = null,
  considerations,
  relatedConcepts,
}) {
  return {
    id,
    category,
    topic,
    aliases,
    keywords,
    definition,
    application,
    example,
    considerations,
    relatedConcepts,
    jurisdiction: "general-practice",
    source: {
      id: "thapello-qs-editorial-library",
      type: "curated-editorial",
      name: "Thapello local QS knowledge library",
      reference: null,
      note: SOURCE_NOTE,
    },
    verificationStatus: QS_KNOWLEDGE_VERIFICATION_STATUS,
    professionalReviewStatus: "awaiting-professional-review",
    lastUpdated: QS_KNOWLEDGE_LIBRARY_LAST_UPDATED,
  };
}

// Add and review entries here. Keep guidance general unless a named, checked
// source and its exact scope are recorded with the entry.
const ENTRIES = [
  defineEntry({
    id: "quantity-surveying",
    category: "quantity-surveying-fundamentals",
    topic: "Quantity surveying and the quantity surveyor's role",
    aliases: ["quantity surveying", "quantity surveyor", "QS role", "what does a QS do"],
    keywords: ["cost management", "commercial", "measurement", "procurement", "construction project"],
    definition: "Quantity surveying is the professional practice of measuring, describing, estimating, managing, and reporting construction costs and commercial information across a project.",
    application: "A quantity surveyor may help define cost information, prepare or review quantities, analyse prices, assess changes, monitor commitments, and explain cost movement. The appointed scope and authority depend on the project and appointment.",
    example: "For a building project, a QS can organise measured work into a BOQ and compare returned prices against the same described scope.",
    considerations: "A QS assessment depends on the information supplied and the agreed professional scope. It does not automatically certify design, quantities, rates, or legal compliance.",
    relatedConcepts: ["bill-of-quantities", "measurement-and-taking-off", "cost-planning"],
  }),
  defineEntry({
    id: "bill-of-quantities",
    category: "quantity-surveying-fundamentals",
    topic: "Bill of Quantities (BOQ): purpose and structure",
    aliases: ["BOQ", "bill of quantities", "bills of quantities", "schedule of quantities"],
    keywords: ["tender", "pricing document", "work items", "description", "unit", "quantity", "rate", "amount", "cost tracking"],
    definition: "A Bill of Quantities is an organised schedule of construction work items, described with units and quantities, intended to be priced or used for another defined project purpose.",
    application: "A BOQ gives parties a common structure for pricing, tender review and cost tracking when its scope, measurement basis, and contractual use are clear.",
    example: "A masonry item can state the wall type and measured unit alongside its quantity so tenderers price a comparable item.",
    considerations: "A BOQ does not prove that its scope is complete, quantities are correct, or rates are reasonable. Its contractual effect and measurement rules depend on the procurement documents and applicable agreement.",
    relatedConcepts: ["boq-preparation-process", "work-sections", "item-descriptions", "measurement-principles"],
  }),
  defineEntry({
    id: "preliminaries",
    category: "quantity-surveying-fundamentals",
    topic: "Preliminaries",
    aliases: ["preliminaries", "preliminary items", "site preliminaries"],
    keywords: ["site establishment", "temporary facilities", "project-wide costs", "time-related", "general requirements"],
    definition: "Preliminaries describe project-wide requirements and resources that support the works but are not normally measured as a discrete permanent work item in the same way as a trade item.",
    application: "A QS reviews the project documents to identify applicable management, access, temporary facilities, protection, and other general obligations, then describes and allocates them in a way tenderers can price consistently.",
    example: "If the documents require a site office, the BOQ may identify the facility and the pricing basis or duration stated by the project documents.",
    considerations: "Do not assume a standard list, duration, or pricing allocation. Requirements vary by project, procurement documents, and contract; avoid duplicating costs included elsewhere.",
    relatedConcepts: ["scope-of-work", "boq-preparation-process", "overheads"],
  }),
  defineEntry({
    id: "specifications",
    category: "quantity-surveying-fundamentals",
    topic: "Construction specifications",
    aliases: ["specification", "specifications", "project specification", "technical specification"],
    keywords: ["materials", "quality", "workmanship", "performance", "standard", "design"],
    definition: "A construction specification records required materials, performance, quality, workmanship, or other technical requirements for identified work.",
    application: "A QS uses applicable specification information to describe and classify work for pricing, and to identify gaps that could make tender prices incomparable.",
    example: "A finish description may need the product or performance requirement, substrate, preparation, location, and extent identified by the project documents.",
    considerations: "Do not infer a material grade, test, standard, or acceptance criterion from a generic trade name. Confirm the controlling drawing, specification, revision, and contract documents.",
    relatedConcepts: ["scope-of-work", "item-descriptions", "tender-analysis"],
  }),
  defineEntry({
    id: "scope-of-work",
    category: "quantity-surveying-fundamentals",
    topic: "Scope of work",
    aliases: ["scope of work", "scope", "work scope", "scope boundaries"],
    keywords: ["inclusions", "exclusions", "interfaces", "responsibilities", "deliverables", "gaps"],
    definition: "Scope of work describes the work, services, responsibilities, boundaries, and interfaces included in a defined package or project.",
    application: "A QS assesses scope by comparing the brief, drawings, specifications, schedules, and commercial documents; listing inclusions, exclusions, assumptions, interfaces, and unresolved gaps; and checking that BOQ descriptions reflect the agreed information.",
    example: "For a wall finish, clarify who provides the substrate, preparation, finish material, access, and making good rather than pricing an undefined label alone.",
    considerations: "A scope review identifies possible gaps; it does not resolve design responsibility or contractual interpretation without the relevant project documents and authority.",
    relatedConcepts: ["specifications", "boq-preparation-process", "common-boq-errors", "commercial-risks"],
  }),
  defineEntry({
    id: "measurement-and-taking-off",
    category: "quantity-surveying-fundamentals",
    topic: "Measurement, quantification, and taking-off",
    aliases: ["measurement", "quantification", "taking off", "take-off", "quantity takeoff", "quantity take-off"],
    keywords: ["dimensions", "quantity", "measure", "drawings", "record", "deductions", "unit"],
    definition: "Measurement and quantification turn defined project information into recorded quantities. Taking-off is the process of extracting and organising dimensions or counts for those quantities.",
    application: "A QS identifies the applicable measurement basis, checks drawing revisions and scope, records dimensions with references, applies only supported rules, and reconciles quantities to the BOQ description and unit.",
    example: "A measured wall area needs the relevant wall dimensions and a confirmed approach to openings; the rule for deductions must come from the applicable measurement basis.",
    considerations: "Do not invent dimensions, infer unseen work, or apply a trade rule without confirming the project's measurement standard or specification.",
    relatedConcepts: ["measurement-principles", "units-of-measurement", "provisional-quantities"],
  }),
  defineEntry({
    id: "cost-planning",
    category: "quantity-surveying-fundamentals",
    topic: "Cost planning",
    aliases: ["cost planning", "cost plan", "project cost plan"],
    keywords: ["budget", "design development", "forecast", "cost limit", "elemental", "risk allowance"],
    definition: "Cost planning is the progressive development and monitoring of an agreed project cost framework as design, scope, procurement, and risk information develops.",
    application: "A QS records the basis and date of estimates, allocates cost targets to defined scope or elements, compares design changes with those targets, and reports forecast movement and uncertainty.",
    example: "If a design change increases the measured area of a finish, the QS can show its estimated cost effect against the current cost plan and identify the rate basis used.",
    considerations: "A cost plan is not a fixed market price. State its scope, information maturity, assumptions, exclusions, risk treatment, price level, and update date.",
    relatedConcepts: ["rate-analysis", "cost-reporting-and-control", "commercial-risks"],
  }),
  defineEntry({
    id: "boq-preparation-process",
    category: "boq-and-measurement",
    topic: "BOQ preparation process",
    aliases: ["prepare a BOQ", "BOQ preparation", "how to prepare a bill of quantities"],
    keywords: ["documents", "scope", "measure", "classify", "describe", "check", "review"],
    definition: "BOQ preparation is a controlled process of establishing the measurement basis, reviewing project information, measuring defined work, organising it into sections, writing descriptions, checking quantities, and recording unresolved assumptions.",
    application: "A practical sequence is to confirm the document set and revisions, map scope and interfaces, identify applicable measurement rules, take off quantities, classify and describe items, then independently check the schedule and qualifications.",
    example: "Before measuring blockwork, confirm the wall locations and type, drawing revision, openings, unit, and applicable deduction rules.",
    considerations: "The sequence does not replace project-specific measurement standards, specification review, or professional sign-off. Missing information should remain a visible query or provisional basis.",
    relatedConcepts: ["scope-of-work", "measurement-and-taking-off", "work-sections", "common-boq-errors"],
  }),
  defineEntry({
    id: "work-sections",
    category: "boq-and-measurement",
    topic: "BOQ work sections and trade classifications",
    aliases: ["work sections", "trade sections", "trade classification", "BOQ sections"],
    keywords: ["classification", "ordering", "trade", "package", "schedule"],
    definition: "Work sections group related BOQ items into a logical sequence or trade classification for review, pricing, and administration.",
    application: "A QS uses the project's required structure or a stated classification approach and keeps similar work together while preserving clear boundaries between trades and packages.",
    example: "Concrete placement, formwork, and reinforcement may be separated where the chosen BOQ structure and procurement scope treat them as distinct work.",
    considerations: "Section names and allocation rules vary by measurement system, client, and contract. A familiar section heading does not verify that an item belongs there.",
    relatedConcepts: ["bill-of-quantities", "item-descriptions", "scope-of-work"],
  }),
  defineEntry({
    id: "item-descriptions",
    category: "boq-and-measurement",
    topic: "BOQ item descriptions",
    aliases: ["item description", "BOQ description", "bill item description", "description writing"],
    keywords: ["clear", "measurable", "material", "location", "quality", "workmanship", "include", "exclude"],
    definition: "A BOQ item description identifies the work and the characteristics needed to distinguish it for measurement and pricing.",
    application: "Describe the work using the available design and specification information, identify relevant material, dimensions, quality, location, and interfaces, and align the description with its unit and quantity basis.",
    example: "Instead of only writing 'walling', identify the specified wall type and thickness when those are shown in the project documents.",
    considerations: "Do not fill missing fields with assumptions. Avoid vague descriptions, duplicated inclusions, contradictory references, or wording that shifts design responsibility without authority.",
    relatedConcepts: ["specifications", "units-of-measurement", "common-boq-errors"],
  }),
  defineEntry({
    id: "units-of-measurement",
    category: "boq-and-measurement",
    topic: "Units of measurement",
    aliases: ["unit of measurement", "units of measurement", "BOQ units", "measurement unit"],
    keywords: ["m", "square metre", "cubic metre", "number", "quantity", "item"],
    definition: "A unit of measurement states how a BOQ quantity is expressed, such as length, area, volume, mass, number, or a defined item.",
    application: "Select a unit that matches the described work and the applicable measurement basis, then ensure quantities and rates use that same unit basis.",
    example: "An area-based finish may be measured in square metres if the project measurement basis defines that treatment.",
    considerations: "Do not convert or substitute units without checking the specification and measurement rules. A unit alone does not establish a measurement method.",
    relatedConcepts: ["measurement-principles", "item-descriptions", "rate-analysis"],
  }),
  defineEntry({
    id: "measurement-principles",
    category: "boq-and-measurement",
    topic: "Quantity measurement principles",
    aliases: ["measurement principles", "quantity measurement rules", "measurement standard"],
    keywords: ["net", "gross", "deduction", "classification", "record", "consistency"],
    definition: "Measurement principles define how work is classified, dimensioned, described, and quantified for a particular measurement basis.",
    application: "A QS identifies the measurement rules that govern the project, applies them consistently, and records references and qualifications where the information is incomplete.",
    example: "Whether and how an opening is deducted from a wall area is determined by the applicable measurement rules, not by a universal assumption.",
    considerations: "Rules vary between standards, contract documents, and project specifications. Thapello's general library does not verify or apply a named measurement standard.",
    relatedConcepts: ["measurement-and-taking-off", "units-of-measurement", "provisional-quantities"],
  }),
  defineEntry({
    id: "provisional-quantities",
    category: "boq-and-measurement",
    topic: "Provisional quantities",
    aliases: ["provisional quantity", "provisional quantities", "estimated BOQ quantity"],
    keywords: ["quantity uncertain", "remeasure", "indicative", "design incomplete", "measure later"],
    definition: "A provisional quantity is a quantity identified as uncertain or subject to later confirmation under the project's stated BOQ and contract arrangements.",
    application: "Label the quantity and explain its basis, outstanding information, and intended review or remeasurement process so users do not mistake it for a verified measurement.",
    example: "A quantity derived from an incomplete layout may be shown as provisional pending a coordinated drawing revision and measurement check.",
    considerations: "The contractual treatment of provisional quantities is document-specific. Do not assume adjustment rights, valuation methods, or risk allocation.",
    relatedConcepts: ["measurement-and-taking-off", "provisional-sums", "contract-administration-and-commercial-risks"],
  }),
  defineEntry({
    id: "provisional-sums",
    category: "boq-and-measurement",
    topic: "Provisional sums",
    aliases: ["provisional sum", "provisional sums", "PS amount"],
    keywords: ["allowance", "undefined work", "work not fully designed", "contract", "defined", "undefined"],
    definition: "A provisional sum is a stated allowance for work or an obligation whose extent or basis is not fully settled when the BOQ or contract is prepared. Its meaning and treatment depend on the governing documents.",
    application: "Identify the work or uncertainty covered, state the allowance basis and exclusions, and check how the contract requires instruction, valuation, and adjustment.",
    example: "An allowance may be identified for a specialist package whose final scope is still being developed, with the unresolved design and pricing basis stated.",
    considerations: "Do not treat a provisional sum as a measured quantity, a confirmed quotation, or a standard contingency. Do not infer its adjustment procedure without the applicable contract wording.",
    relatedConcepts: ["prime-cost-sums", "provisional-quantities", "dayworks", "variations"],
  }),
  defineEntry({
    id: "prime-cost-sums",
    category: "boq-and-measurement",
    topic: "Prime cost sums",
    aliases: ["prime cost sum", "prime cost sums", "PC sum", "PC amount"],
    keywords: ["supply", "selected goods", "materials", "allowance", "contract definition"],
    definition: "A prime cost sum is commonly used as an allowance associated with the supply of selected goods or materials not finally chosen or priced at the time of preparation; exact scope and treatment depend on the contract.",
    application: "State what the allowance covers, what it excludes, and how attendance, installation, changes, and adjustment are to be treated under the project documents.",
    example: "A project may carry an identified allowance for a client-selected finish while its final product and supplier quotation are pending.",
    considerations: "The term and its pricing consequences are contract-specific. Do not assume it includes installation, attendance, overhead, profit, tax, or final supplier cost.",
    relatedConcepts: ["provisional-sums", "tender-analysis", "contract-administration-and-commercial-risks"],
  }),
  defineEntry({
    id: "dayworks",
    category: "boq-and-measurement",
    topic: "Dayworks",
    aliases: ["daywork", "dayworks", "day works"],
    keywords: ["labour time", "plant time", "materials", "records", "instruction", "valuation"],
    definition: "Dayworks are a method of recording and valuing instructed work using agreed or contract-defined resources and rates when another measurement or pricing basis is unsuitable or unavailable.",
    application: "Keep contemporaneous records of the instruction, labour, materials, plant, quantities, time, and supporting approvals required by the project documents.",
    example: "A small instructed repair may be recorded by resource and time if the contract permits daywork valuation and the authorised representative accepts the records.",
    considerations: "Do not assume daywork is authorised, reimbursable, or valued using a universal schedule. Follow the contract's approval, record, rate, and mark-up provisions.",
    relatedConcepts: ["variations", "rate-analysis", "contract-administration-and-commercial-risks"],
  }),
  defineEntry({
    id: "common-boq-errors",
    category: "boq-and-measurement",
    topic: "Common BOQ preparation errors",
    aliases: ["BOQ errors", "BOQ mistakes", "common bill of quantities errors"],
    keywords: ["omission", "duplication", "wrong unit", "quantity", "scope gap", "description", "revision"],
    definition: "Common BOQ errors include omitted or duplicated scope, unclear descriptions, mismatched units, unsupported quantities, inconsistent measurement, and failure to coordinate revisions or interfaces.",
    application: "Use a documented review that checks the source drawing set, scope boundaries, item descriptions, units, arithmetic, cross-references, section allocation, and unresolved queries.",
    example: "Compare wall schedules and plans to identify whether a wall is omitted or counted twice before relying on the masonry quantity.",
    considerations: "A checklist reduces risk but does not establish completeness or professional certification. Record review scope and residual uncertainty.",
    relatedConcepts: ["boq-preparation-process", "scope-of-work", "measurement-principles"],
  }),
  defineEntry({
    id: "rate-analysis",
    category: "rate-analysis",
    topic: "Rate analysis",
    aliases: ["rate analysis", "rate build-up", "rate build up", "unit rate analysis"],
    keywords: ["cost components", "unit cost", "materials", "labour", "plant", "quantity", "price date"],
    definition: "Rate analysis develops a unit rate from identified resource quantities, costs, and stated pricing assumptions for a clearly specified item and unit.",
    application: "Define the item, output unit, specification, location, and price date; identify applicable materials, labour, plant, transport, and other costs; calculate a base rate; then show overhead, profit, tax, and other adjustments only as required and supported.",
    example: "For a unit of walling, the analysis may list block, mortar, labour, and applicable plant inputs per square metre, with each source and quantity visible.",
    considerations: "A methodology is not a market quotation. Thapello does not provide live supplier prices; unsupported quantities, productivity, wastage, and adjustments must remain open or user-supplied.",
    relatedConcepts: ["rate-build-up-methodology", "material-cost", "labour-cost", "markup-and-margin"],
  }),
  defineEntry({
    id: "rate-build-up-methodology",
    category: "rate-analysis",
    topic: "Rate build-up methodology",
    aliases: ["rate build up methodology", "prepare a rate build-up", "rate analysis steps"],
    keywords: ["output unit", "resource quantities", "resource rates", "base rate", "wastage", "productivity", "overhead", "profit"],
    definition: "A rate build-up relates the inputs needed to deliver one stated unit of work to their corresponding unit costs and transparent adjustments.",
    application: "First define the work and output unit. Establish material quantities and prices, labour and plant resources with productivity assumptions, delivery and other direct costs, then calculate and label the base rate and any separate overhead or profit treatment.",
    example: "For one square metre of plaster, record the required material consumption and labour time per square metre, then multiply each by its stated cost basis before adding supported adjustments.",
    considerations: "Every resource quantity, rate, location, date, specification, and source should be traceable. Avoid using a rate build-up to imply a verified market price when inputs are estimates.",
    relatedConcepts: ["rate-analysis", "productivity", "material-wastage", "markup-and-margin"],
  }),
  defineEntry({
    id: "material-cost",
    category: "rate-analysis",
    topic: "Material cost in a rate build-up",
    aliases: ["material cost", "material rate", "materials cost"],
    keywords: ["consumption", "quantity", "supplier quotation", "delivery", "wastage", "specification"],
    definition: "Material cost is the cost assigned to the materials required for a stated unit of completed work, using an identified quantity and price basis.",
    application: "Record the specified material, consumption per output unit, price source and date, delivery treatment, and any separately justified allowance for waste or handling.",
    example: "A walling rate might use a measured number of specified blocks per square metre multiplied by a dated supplier price, with mortar treated separately if applicable.",
    considerations: "Do not assume supplier prices, material grades, pack sizes, delivery charges, or wastage. Confirm that material cost is not also embedded in another composite rate.",
    relatedConcepts: ["rate-analysis", "material-wastage", "transport-and-delivery"],
  }),
  defineEntry({
    id: "labour-cost",
    category: "rate-analysis",
    topic: "Labour cost in a rate build-up",
    aliases: ["labour cost", "labor cost", "labour rate", "labour component"],
    keywords: ["hours", "crew", "productivity", "wage", "output", "unit"],
    definition: "Labour cost is the cost of the labour resources required to produce a stated unit of work under stated productivity and working conditions.",
    application: "Identify the relevant labour categories or crew, time required per output unit, cost basis, and the conditions that materially affect output.",
    example: "If a documented crew requires six hours to complete a defined quantity, allocate that time to the output unit using the stated crew cost basis.",
    considerations: "Productivity varies with access, complexity, supervision, weather, sequencing, and site conditions. Do not claim a generic output rate is verified for a particular project.",
    relatedConcepts: ["productivity", "rate-build-up-methodology", "overheads-and-profit"],
  }),
  defineEntry({
    id: "plant-and-equipment",
    category: "rate-analysis",
    topic: "Plant and equipment cost",
    aliases: ["plant cost", "equipment cost", "plant and equipment"],
    keywords: ["hire", "ownership", "operating", "fuel", "operator", "output"],
    definition: "Plant and equipment cost represents the equipment resources needed for an identified work output, including the applicable hire or ownership and operating cost basis.",
    application: "State the equipment, operating time or allocation per unit, output assumption, operator treatment, and whether fuel, maintenance, mobilisation, or standby is included.",
    example: "A concrete placement build-up may identify pump time per pour and how that time is allocated to the measured output.",
    considerations: "Do not count operator labour or fuel twice if already included in a composite plant rate. Project access and utilisation can materially change cost.",
    relatedConcepts: ["rate-analysis", "productivity", "transport-and-delivery"],
  }),
  defineEntry({
    id: "material-wastage",
    category: "rate-analysis",
    topic: "Material wastage",
    aliases: ["wastage", "material wastage", "material waste allowance"],
    keywords: ["cutting", "breakage", "loss", "handling", "yield", "consumption"],
    definition: "Material wastage is a justified difference between the quantity purchased or consumed and the quantity incorporated into measured work.",
    application: "Identify the material-specific cause and the basis for any allowance, such as cutting, breakage, handling loss, or package constraints, then show it separately or within the stated consumption assumption.",
    example: "A tile layout may create documented cutting offcuts; the allowance should reflect the layout and procurement basis rather than an unlabelled generic percentage.",
    considerations: "Avoid double-counting waste in both material consumption and an added percentage. Rates vary by material, design, method, and site handling.",
    relatedConcepts: ["material-cost", "rate-build-up-methodology", "productivity"],
  }),
  defineEntry({
    id: "productivity",
    category: "rate-analysis",
    topic: "Productivity in rate analysis",
    aliases: ["productivity", "labour productivity", "production rate"],
    keywords: ["output", "time", "crew", "conditions", "work rate", "unit"],
    definition: "Productivity relates the work output achieved to the resources or time used under defined conditions.",
    application: "Use a traceable output or time assumption for the specified work, then adjust only where documented project conditions justify a change.",
    example: "A labour allowance can be expressed as crew-hours per square metre for a defined wall type and working condition.",
    considerations: "Productivity is not universal; access, repetition, supervision, weather, congestion, learning, and sequencing can affect it. Record the source and uncertainty.",
    relatedConcepts: ["labour-cost", "plant-and-equipment", "rate-analysis"],
  }),
  defineEntry({
    id: "transport-and-delivery",
    category: "rate-analysis",
    topic: "Transport and delivery cost",
    aliases: ["transport cost", "delivery cost", "cartage", "haulage"],
    keywords: ["distance", "load", "offloading", "access", "supplier", "material"],
    definition: "Transport and delivery cost covers the movement of resources to or within the project where it is not already included in the underlying supply or plant price.",
    application: "Check supplier quotation inclusions, destination, load size, delivery frequency, offloading, site access, and any separately priced haulage before adding a cost.",
    example: "A material quotation may be ex-works; a separate supported delivery cost could then be allocated to the project quantity.",
    considerations: "Confirm whether delivery is already included. Do not add a second transport allowance or infer a haulage rate without distance and load information.",
    relatedConcepts: ["material-cost", "plant-and-equipment", "rate-analysis"],
  }),
  defineEntry({
    id: "overheads-and-profit",
    category: "rate-analysis",
    topic: "Overheads and profit",
    aliases: ["overheads", "overhead cost", "profit", "contractor overhead", "overheads and profit"],
    keywords: ["business costs", "site costs", "indirect", "margin", "markup", "pricing"],
    definition: "Overheads are indirect business or project costs not assigned directly to a single measured resource input; profit is the commercial return sought after costs under a stated pricing basis.",
    application: "Identify which overheads are already included in preliminaries, site costs, or resource rates, then state any separate allowance and whether profit is applied as markup or margin.",
    example: "If a rate already includes a contractor's overhead allowance, adding the same overhead again as a separate percentage would double count it.",
    considerations: "Allocation and pricing approach are commercial decisions and may be governed by a contract or tender instruction. Do not assume a standard percentage.",
    relatedConcepts: ["markup-and-margin", "preliminaries", "rate-analysis"],
  }),
  defineEntry({
    id: "markup-and-margin",
    category: "rate-analysis",
    topic: "Markup, margin, and profit",
    aliases: ["markup vs margin", "markup versus margin", "mark-up and margin", "difference between markup and margin", "gross margin"],
    keywords: ["profit", "selling price", "cost", "percentage", "pricing formula"],
    definition: "Markup expresses profit as a percentage of cost; margin expresses profit as a percentage of the selling price. They use different denominators and are not interchangeable.",
    application: "State which basis the percentage uses before calculating a selling price. For cost C and markup u, price is C × (1 + u). For gross margin m, price is C ÷ (1 − m), where the percentage is expressed as a fraction.",
    example: "A cost of 100 with a 20% markup gives a price of 120 and a 16.67% margin. A 20% margin on the same cost gives a price of 125.",
    considerations: "Confirm the project's pricing convention and which costs are inside the base. Tax, overhead, and profit treatment must not be inferred or counted twice.",
    relatedConcepts: ["overheads-and-profit", "rate-analysis", "cost-control-and-reporting"],
  }),
  defineEntry({
    id: "building-materials-and-methods",
    category: "construction-knowledge",
    topic: "Common building materials and construction methods",
    aliases: ["building materials", "construction methods", "common construction materials", "how buildings are constructed"],
    keywords: ["masonry", "concrete", "steel", "timber", "roofing", "finishes", "sequence"],
    definition: "Building work combines specified materials and construction methods into assemblies that must satisfy the design, performance, and project requirements.",
    application: "A QS identifies the selected system and its interfaces before classifying, describing, measuring, or pricing work. Common materials include masonry units, concrete, reinforcement, structural steel, timber, roofing products, and finishes.",
    example: "A roof scope may include structural support, covering, weathering details, insulation, and drainage; the actual components depend on the approved design.",
    considerations: "A material name alone does not establish grade, compatibility, detailing, performance, or installation method. Confirm drawings and specifications.",
    relatedConcepts: ["brickwork-and-blockwork", "concrete-work", "roofing-fundamentals", "specifications"],
  }),
  defineEntry({
    id: "brickwork-and-blockwork",
    category: "construction-knowledge",
    topic: "Brickwork and blockwork",
    aliases: ["brickwork", "blockwork", "masonry", "brick wall", "block wall"],
    keywords: ["unit type", "thickness", "bond", "mortar", "openings", "wall", "measurement"],
    definition: "Brickwork and blockwork are masonry assemblies formed from individual units joined with mortar or another specified system, with construction details determined by the design and specification.",
    application: "Before describing or measuring, identify the unit material and size, wall thickness, bond or laying pattern, mortar, location, openings, supports, and relevant drawings.",
    example: "A BOQ description for a wall may need the specified unit and thickness rather than the generic word 'masonry'.",
    considerations: "Do not infer structural role, strength, fire rating, reinforcement, opening deductions, or measurement rules from the term alone. Check design and applicable measurement basis.",
    relatedConcepts: ["item-descriptions", "measurement-principles", "rate-analysis"],
  }),
  defineEntry({
    id: "concrete-work",
    category: "construction-knowledge",
    topic: "Concrete work",
    aliases: ["concrete work", "concrete placement", "in-situ concrete", "concrete construction"],
    keywords: ["mix", "strength", "formwork", "reinforcement", "placing", "curing", "volume"],
    definition: "Concrete work includes specified concrete materials and operations such as supply, placing, compaction, finishing, and curing for a designed element.",
    application: "Identify the element, design and specification requirements, supply and placement method, access, finish, joints, testing, and interfaces with reinforcement and formwork.",
    example: "A slab description may need its location, dimensions from drawings, specified concrete requirements, finish, and whether reinforcement is measured separately.",
    considerations: "Do not invent mix properties, strength class, test requirements, volume, placing method, or measurement treatment. Coordinate drawings and specifications.",
    relatedConcepts: ["reinforcement", "formwork", "measurement-and-taking-off"],
  }),
  defineEntry({
    id: "reinforcement",
    category: "construction-knowledge",
    topic: "Reinforcement",
    aliases: ["reinforcement", "reinforcing steel", "rebar", "steel reinforcement"],
    keywords: ["bar", "mesh", "schedule", "diameter", "length", "laps", "cover"],
    definition: "Reinforcement is material placed in or connected to a designed element to provide the structural action specified by the engineer.",
    application: "Use structural drawings, bar bending schedules, specifications, and the measurement basis to identify type, grade, size, shape, length, laps, supports, and whether fixing or accessories are included.",
    example: "A reinforcement schedule can provide bar marks and quantities for review against the relevant structural drawings.",
    considerations: "Do not infer bar sizes, laps, cutting waste, mass, cover, or measurement rules. Structural design and applicable measurement treatment require competent project information.",
    relatedConcepts: ["concrete-work", "formwork", "measurement-principles"],
  }),
  defineEntry({
    id: "formwork",
    category: "construction-knowledge",
    topic: "Formwork",
    aliases: ["formwork", "shuttering", "concrete formwork"],
    keywords: ["mould", "support", "falsework", "soffit", "sides", "striking", "concrete"],
    definition: "Formwork is the temporary mould and supporting system used to shape and support fresh concrete until the element can sustain the required condition.",
    application: "Review the concrete geometry, access, height, finish, support needs, reuse assumptions, striking sequence, and the project's measurement and pricing basis.",
    example: "A beam may require formwork to sides and soffit, but the measured surfaces and treatment depend on the design and measurement rules.",
    considerations: "Do not assume reuse cycles, temporary works design, support height, finish class, or measurement deductions. Coordinate with the structural and temporary-works information.",
    relatedConcepts: ["concrete-work", "reinforcement", "rate-analysis"],
  }),
  defineEntry({
    id: "plastering-and-finishes",
    category: "construction-knowledge",
    topic: "Plastering and finishes",
    aliases: ["plastering", "finishes", "wall finishes", "floor finishes", "surface finishes"],
    keywords: ["substrate", "preparation", "coats", "thickness", "texture", "colour", "finish schedule"],
    definition: "Plastering and finishes are specified treatments applied to substrates to provide defined appearance, protection, or performance.",
    application: "Confirm the substrate, preparation, product or finish, thickness or coat system where specified, locations, junctions, edges, and finish schedule before writing items or measuring.",
    example: "A plastering item may need the substrate and finish quality identified so that different surface preparations are not priced as though identical.",
    considerations: "Do not infer product, colour, performance, number of coats, preparation, or opening deductions. Refer to the approved specification and applicable measurement basis.",
    relatedConcepts: ["specifications", "item-descriptions", "measurement-principles"],
  }),
  defineEntry({
    id: "roofing-fundamentals",
    category: "construction-knowledge",
    topic: "Roofing fundamentals",
    aliases: ["roofing", "roof covering", "roof construction", "roofing fundamentals"],
    keywords: ["covering", "pitch", "framing", "waterproofing", "flashings", "drainage", "wind"],
    definition: "A roof is an assembly that may include a structural support system, covering, weathering details, insulation, drainage, and related interfaces.",
    application: "Review roof plans, sections, schedules, and specifications to separate the support system, coverings, accessories, flashings, insulation, and rainwater goods as the project scope requires.",
    example: "A roof-covering item may need the profile and material, pitch or application range, support, fixing, and referenced schedule clarified.",
    considerations: "Do not infer roof geometry, structural design, product performance, fixing pattern, waterproofing detail, or measurement rule. Confirm interfaces with walls and drainage.",
    relatedConcepts: ["scope-of-work", "specifications", "measurement-and-taking-off"],
  }),
  defineEntry({
    id: "tender-analysis",
    category: "commercial-and-contract-management",
    topic: "Tender analysis and contractor quotations",
    aliases: ["tender analysis", "quotation analysis", "compare contractor quotations", "evaluate tenders"],
    keywords: ["scope alignment", "inclusions", "exclusions", "clarifications", "comparison", "commercial terms"],
    definition: "Tender analysis compares submitted offers against a defined procurement scope and stated evaluation basis; contractor quotation review checks price and commercial content for comparability.",
    application: "Align scope, specifications, quantities, exclusions, qualifications, programme, taxes, alternatives, and commercial terms before comparing totals. Record clarifications and unresolved differences.",
    example: "A lower quotation may exclude delivery or omit a specified finish, so compare the scope and qualifications before treating prices as equivalent.",
    considerations: "A comparison table is not an award recommendation unless the evaluation criteria, authority, and evidence support that conclusion. Do not assume omitted items are included.",
    relatedConcepts: ["bill-of-quantities", "scope-of-work", "commercial-risks"],
  }),
  defineEntry({
    id: "variations",
    category: "commercial-and-contract-management",
    topic: "Variations and change control",
    aliases: ["variation", "variations", "change control", "scope change", "change order"],
    keywords: ["instruction", "design change", "valuation", "time", "cost impact", "record"],
    definition: "A variation is a change to work or obligations handled under the change provisions of the applicable contract or project process.",
    application: "Record the change description, authority or instruction, affected scope, quantity and price basis, programme effect, supporting evidence, and status of agreement.",
    example: "A revised door schedule may change counts or specifications; the QS can identify the affected BOQ items and document the valuation basis.",
    considerations: "Do not assume a change is authorised, compensable, or time-entitling without checking the contract, instruction, notice, and approval requirements.",
    relatedConcepts: ["contract-administration-and-commercial-risks", "interim-valuations", "dayworks"],
  }),
  defineEntry({
    id: "interim-valuations",
    category: "commercial-and-contract-management",
    topic: "Interim valuations and payment certificates",
    aliases: ["interim valuation", "interim valuations", "payment certificate", "interim payment certificate"],
    keywords: ["progress", "measured work", "application", "deductions", "retention", "certification"],
    definition: "An interim valuation assesses an amount for work or other entitlements up to a stated date under the applicable contract; a payment certificate is a formal document issued by the authorised party where the contract requires it.",
    application: "Reconcile the application to measured or otherwise valued work, prior certified amounts, changes, materials, deductions, and required supporting evidence.",
    example: "A progress valuation may compare the claimed quantity for an item with site records and the contract's valuation basis before determining an amount.",
    considerations: "Valuation rules, certification authority, payment dates, retention, and deductions are contract-specific. Thapello's explanation is not a certificate or legal determination.",
    relatedConcepts: ["variations", "contract-administration-and-commercial-risks", "cost-control-and-reporting"],
  }),
  defineEntry({
    id: "cost-control-and-reporting",
    category: "commercial-and-contract-management",
    topic: "Cost reporting and cost control",
    aliases: ["cost reporting", "cost report", "cost control", "forecast final cost"],
    keywords: ["budget", "commitments", "actual cost", "forecast", "variance", "risk", "change"],
    definition: "Cost control monitors project cost against an agreed baseline; cost reporting communicates actuals, commitments, forecast outcomes, changes, and uncertainty to decision-makers.",
    application: "Use a consistent cost breakdown and reporting date, reconcile commitments and actuals, forecast remaining work, explain variance drivers, and record assumptions and risks.",
    example: "A report can separate the approved budget, certified cost to date, committed orders, forecast remaining cost, and known change exposure.",
    considerations: "Distinguish actual, committed, forecast, and allowance values. A forecast is not a guaranteed final cost; explain its basis and exclusions.",
    relatedConcepts: ["cost-planning", "variations", "commercial-risks"],
  }),
  defineEntry({
    id: "contract-administration-and-commercial-risks",
    category: "commercial-and-contract-management",
    topic: "Contract administration and commercial risks",
    aliases: ["contract administration", "contract management", "commercial risks", "commercial risk management"],
    keywords: ["notices", "instructions", "records", "payment", "time", "responsibilities", "risk allocation"],
    definition: "Contract administration is the organised handling of instructions, submissions, notices, records, valuations, and decisions required by a particular contract. Commercial risk is uncertainty that can affect scope, cost, time, payment, or responsibility.",
    application: "Identify the governing contract and edition, delegated authority, required communications, dates, supporting records, risk owner, and action needed; maintain an audit trail.",
    example: "A late design decision may create cost and programme exposure; record the decision needed, affected work, responsible party, and potential effect without asserting entitlement.",
    considerations: "Contract clauses, notice periods, risk allocation, and legal consequences depend on the executed agreement and applicable law. Seek qualified advice for interpretation or disputes.",
    relatedConcepts: ["variations", "interim-valuations", "provisional-sums", "tender-analysis"],
  }),
];

function copyEntry(entry) {
  return {
    ...entry,
    aliases: [...entry.aliases],
    keywords: [...entry.keywords],
    considerations: Array.isArray(entry.considerations)
      ? [...entry.considerations]
      : entry.considerations,
    relatedConcepts: [...entry.relatedConcepts],
    source: { ...entry.source },
  };
}

function normalize(value) {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

const STOP_WORDS = new Set([
  "a", "about", "an", "and", "are", "as", "at", "be", "before", "can",
  "do", "does", "for", "from", "how", "i", "in", "is", "it", "me", "of",
  "on", "or", "please", "the", "this", "to", "what", "when", "where",
  "which", "who", "why", "with", "you",
]);

const QUERY_SYNONYMS = Object.freeze({
  "pc sum": "prime cost sums",
  "prime cost item": "prime cost sums",
  prelims: "preliminaries",
  bricklaying: "brickwork",
  masonry: "brickwork blockwork",
  "mark up": "markup",
  "work rate": "productivity",
  "output per day": "productivity",
  "crew output": "productivity",
  "subcontractor quote": "tender analysis quotation",
});

const RETRIEVAL_LIMITATIONS = Object.freeze([
  "Retrieval uses the curated local QS library and deterministic lexical ranking; it does not use embeddings or semantic search.",
  "Entries marked editorial or awaiting professional review are not verified standards, contract clauses, or current market evidence.",
]);

export function listQsKnowledgeEntries({ category } = {}) {
  return ENTRIES
    .filter((entry) => !category || entry.category === category)
    .map(copyEntry);
}

export function getQsKnowledgeEntriesByIds(ids = []) {
  if (!Array.isArray(ids)) throw new TypeError("ids must be an array");
  const selected = new Set(ids.filter((id) => typeof id === "string"));
  return ENTRIES.filter((entry) => selected.has(entry.id)).map(copyEntry);
}

export function searchQsKnowledge(query, { limit = 3, contextEntryIds = [] } = {}) {
  if (typeof query !== "string" || query.trim() === "") {
    throw new TypeError("query must be a non-empty string");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
    throw new RangeError("limit must be an integer between 1 and 10");
  }
  if (!Array.isArray(contextEntryIds)) {
    throw new TypeError("contextEntryIds must be an array");
  }

  const normalizedQuery = normalize(query);
  const synonymText = Object.entries(QUERY_SYNONYMS)
    .filter(([phrase]) => ` ${normalizedQuery} `.includes(` ${phrase} `))
    .map(([, expansion]) => expansion)
    .join(" ");
  const queryTokens = [...new Set(`${normalizedQuery} ${synonymText}`.split(" "))]
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
  const contextEntries = getQsKnowledgeEntriesByIds(contextEntryIds);
  const contextRelatedConcepts = new Set(
    contextEntries.flatMap((entry) => entry.relatedConcepts)
  );
  if (queryTokens.length === 0) {
    return {
      status: "no-results",
      query,
      intent: "internal-qs-knowledge-retrieval",
      topic: null,
      entries: [],
      rankedEntries: [],
      sourceIds: [],
      limitations: [...RETRIEVAL_LIMITATIONS],
      informationGaps: ["No searchable QS subject was identified in the question."],
    };
  }

  const ranked = ENTRIES.map((entry) => {
    const phrases = [entry.topic, entry.id.replaceAll("-", " "), ...entry.aliases]
      .map(normalize);
    const normalizedKeywords = entry.keywords.map(normalize);
    const phraseTokens = new Set(phrases.flatMap((phrase) => phrase.split(" ")));
    const keywordTokens = new Set(normalizedKeywords.flatMap((keyword) => keyword.split(" ")));
    const relatedTokens = new Set(entry.relatedConcepts.flatMap((concept) => concept.split("-")));
    const contentTokens = new Set(normalize(`${entry.definition} ${entry.application} ${entry.considerations}`).split(" "));
    let score = 0;
    let directMatch = false;
    let directMatchLength = 0;
    const matchedFields = new Set();
    for (const phrase of phrases) {
      if (phrase === normalizedQuery) {
        score = Math.max(score, 100 + phrase.split(" ").length * 2);
        directMatch = true;
        directMatchLength = Math.max(directMatchLength, phrase.length);
      } else if (normalizedQuery.includes(phrase)) {
        score = Math.max(score, 70 + phrase.split(" ").length * 2);
        directMatch = true;
        directMatchLength = Math.max(directMatchLength, phrase.length);
      } else if (phrase.includes(normalizedQuery) && normalizedQuery.length >= 5) {
        score = Math.max(score, 45);
        matchedFields.add("topic-or-alias");
      }
    }

    for (const token of queryTokens) {
      if (phraseTokens.has(token)) {
        score += 8;
        matchedFields.add("topic-or-alias");
      }
      if (keywordTokens.has(token)) {
        score += 5;
        matchedFields.add("keyword");
      }
      if (relatedTokens.has(token)) {
        score += 4;
        matchedFields.add("related-concept");
      }
      if (contextRelatedConcepts.has(entry.id) && phraseTokens.has(token)) {
        score += 3;
        matchedFields.add("conversation-context");
      }
      if (contentTokens.has(token)) {
        score += 1;
        matchedFields.add("definition-or-application");
      }
    }

    return { entry, score, directMatch, directMatchLength, matchedFields: [...matchedFields] };
  })
    .filter(({ score }) => score >= 6)
    .sort((left, right) =>
      right.score - left.score ||
      Number(right.directMatch) - Number(left.directMatch) ||
      right.directMatchLength - left.directMatchLength ||
      left.entry.id.localeCompare(right.entry.id)
    );

  const topScore = ranked[0]?.score ?? 0;
  const topMatches = ranked.filter(({ score }) => score === topScore);
  const ambiguous = !ranked[0]?.directMatch && topMatches.length > 1;
  const selected = (ambiguous ? topMatches : ranked).slice(0, limit).map((match, index) => ({
    ...copyEntry(match.entry),
    matchType: match.directMatch ? "direct-topic" : "ranked-relevance",
    rank: index + 1,
    relevanceScore: Number(match.score.toFixed(2)),
    matchedFields: match.matchedFields,
  }));
  const sourceIds = [...new Set(selected.map((entry) => entry.source.id))];

  return {
    status: selected.length === 0 ? "no-results" : ambiguous ? "ambiguous" : "found",
    query,
    intent: "internal-qs-knowledge-retrieval",
    topic: selected[0]?.id || null,
    entries: selected,
    rankedEntries: selected.map((entry) => ({
      entryId: entry.id,
      rank: entry.rank,
      relevanceScore: entry.relevanceScore,
      matchType: entry.matchType,
      matchedFields: entry.matchedFields,
      sourceIds: [entry.source.id],
      verificationStatus: entry.verificationStatus,
      professionalReviewStatus: entry.professionalReviewStatus,
    })),
    sourceIds,
    limitations: [...RETRIEVAL_LIMITATIONS],
    informationGaps: selected.length === 0
      ? ["The local QS knowledge library has no sufficiently relevant entry for this question."]
      : [],
  };
}
