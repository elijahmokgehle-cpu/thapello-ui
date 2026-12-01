"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import useAuth from "./lib/useAuth";
import { db } from "./lib/firebase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";

import {
  collection,
  addDoc,
  getDocs,
  query,
  where,
  orderBy,
} from "firebase/firestore";
import ProjectDetailsForm from "./components/ProjectDetailsForm";
import BOQEditor from "./components/BOQEditor";
import ExportControls from "./components/ExportControls";
import SavedProjectsList from "./components/SavedProjectsList";
import ProjectIntelligenceProfile from "./components/ProjectIntelligenceProfile";
import IntelligencePreviewPanel from "./components/IntelligencePreviewPanel";
import PricingRequestForm from "./components/PricingRequestForm";
import SouthAfricanCatalogueBrowser from "./components/SouthAfricanCatalogueBrowser";
import ScopeBoqGenerator from "./components/ScopeBoqGenerator";
import ProjectDocumentIntake from "./components/ProjectDocumentIntake";
import ThemeToggle from "./components/ThemeToggle";
import { analyzeProjectProfile } from "./lib/intelligence/rulesEngine";
import { calculateBoqTotals } from "./lib/boq/calculateBoqTotals";
import { buildBoqExportData } from "./lib/boq/buildBoqExportData";
import { listBoqStructures } from "./lib/boq/boqStructureRegistry";
import {
  mergeGeneratedBoqItems,
} from "./lib/boq/generateBoqItems";
import { processQsTask } from "./lib/intelligence/qsTaskEngine";
import { addSouthAfricanCatalogueItem } from "./lib/boq/southAfricanBuildingCatalogue";
import {
  createBoqItem,
  updateBoqItem,
  validateBoqItems,
} from "./lib/boq/boqItemContract";
import {
  buildProjectRecord,
  restoreProjectRecord,
} from "./lib/boq/projectPersistence";
import {
  buildPricingRequest,
  isPricingRequest,
  pricingRequestToBoqItem,
} from "./lib/boq/buildPricingRequest";
import ConversationalQsWorkspace from "./components/ConversationalQsWorkspace";
import {
  createEmptyDocumentContext,
  normalizeDocumentContext,
} from "./lib/intelligence/conversationDocumentContext";

export default function Page() {
  const router = useRouter();
  const { user, loading } = useAuth();

  const [authChecked, setAuthChecked] = useState(false);

  const [projectName, setProjectName] = useState("");
  const [area, setArea] = useState("");
  const [location, setLocation] = useState("");
  const [currency, setCurrency] = useState("R");

  const [boq, setBoq] = useState([]);
  const boqTotals = calculateBoqTotals(boq);
  const hasKnownLineAmounts = boqTotals.items.some((item) =>
    item.pricingStatus === "complete"
      ? item.total !== undefined
      : item.provisionalTotal !== undefined
  );

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const [projectType, setProjectType] = useState("");
  const [buildingCategory, setBuildingCategory] = useState("");
  const [constructionMethod, setConstructionMethod] = useState("");
  const [qualityLevel, setQualityLevel] = useState("");
  const [selectedBoqStructureId, setSelectedBoqStructureId] = useState("");
  const [generationFeedback, setGenerationFeedback] = useState("");
  const [scopeDescription, setScopeDescription] = useState("");
  const [scopeSuggestions, setScopeSuggestions] = useState(null);
  const [isAnalyzingScope, setIsAnalyzingScope] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [documentSessionKey, setDocumentSessionKey] = useState(0);
  const [documentContext, setDocumentContext] = useState(() =>
    createEmptyDocumentContext(0)
  );

  const [projects, setProjects] = useState([]);

  const [requestDescription, setRequestDescription] = useState("");
  const [requestQuantity, setRequestQuantity] = useState("");
  const [requestUnit, setRequestUnit] = useState("");
  const [requestFeedback, setRequestFeedback] = useState("");

  const units = [
    "m²",
    "m³",
    "m",
    "kg",
    "tons",
    "pcs",
    "No.",
    "t",
    "item",
  ];

  const loadProjects = useCallback(async () => {
    try {
      if (!user) return;

      const q = query(
        collection(db, "projects"),
        where("userId", "==", user.uid),
        orderBy("timestamp", "desc")
      );

      const snapshot = await getDocs(q);

      const loadedProjects = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data(),
      }));

      setProjects(loadedProjects);
    } catch (error) {
      console.error(error);
    }
  }, [user]);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push("/login");
      } else {
        setAuthChecked(true);
        loadProjects();
      }
    }
  }, [loading, user, router, loadProjects]);

  const generateBOQ = async () => {
    if (!selectedBoqStructureId) {
      setGenerationFeedback("Choose a BOQ structure before generating.");
      return;
    }

    try {
      setIsGenerating(true);
      setGenerationFeedback("");

      const analysis = analyzeProjectProfile({
        projectType,
        buildingCategory,
        constructionMethod,
        qualityLevel,
      });

      const response = await fetch("/api/boq", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          projectName,
          area,
          location,
          projectType,
          buildingCategory,
          constructionMethod,
          qualityLevel,
          intelligenceAnalysis: analysis,
          structureId: selectedBoqStructureId,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        setGenerationFeedback(
          data.error || "Unable to generate a BOQ for this selection."
        );
        return;
      }

      if (Array.isArray(data.items) && data.items.length > 0) {
        setBoq((current) => mergeGeneratedBoqItems(current, data.items));
      }
      setGenerationFeedback(data.message || "BOQ generation completed.");
    } catch (error) {
      console.error(error);
      setGenerationFeedback(
        "BOQ generation failed. Your existing BOQ was not changed; try again."
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const updateItem = (index, field, value) => {
    const updated = boq.map((item, itemIndex) =>
      itemIndex === index
        ? updateBoqItem(
            item,
            typeof field === "object" ? field : { [field]: value }
          )
        : item
    );

    setBoq(calculateBoqTotals(updated).items);
  };

  const addItem = () => {
    setBoq(calculateBoqTotals([
      ...boq,
      createBoqItem({
        name: "",
        qty: "",
        unit: "item",
        pricingBasis: "unresolved",
      }),
    ]).items);
  };

  const addCatalogueItem = (itemId) => {
    const result = addSouthAfricanCatalogueItem(boq, itemId);
    setBoq(result.items);
    return result.added;
  };

  const analyzeScope = (input) => {
    setIsAnalyzingScope(true);
    try {
      const engineResult = processQsTask({
        request: {
          taskId: "scope-assessment",
          text: input.scopeDescription,
        },
        projectInformation: {
          ...input.projectContext,
          scopeDescription: input.scopeDescription,
        },
        existingItems: input.existingItems,
      });
      const result = engineResult.results.scope;
      setScopeSuggestions(result);
      return result;
    } finally {
      setIsAnalyzingScope(false);
    }
  };

  const changeScopeDescription = (value) => {
    setScopeDescription(value);
    setScopeSuggestions(null);
  };

  const addScopeSuggestions = (suggestions) => {
    let items = boq;
    let added = 0;
    let skipped = 0;
    suggestions.forEach((suggestion) => {
      const result = addSouthAfricanCatalogueItem(
        items,
        suggestion.item.id,
        {
          description: suggestion.description,
          quantity: suggestion.quantity,
          quantitySource: suggestion.quantitySource,
          scopeSuggestion: suggestion,
        }
      );
      items = result.items;
      if (result.added) added += 1;
      else skipped += 1;
    });
    setBoq(items);
    return { added, skipped };
  };

  const addPricingRequest = () => {
    const request = buildPricingRequest({
      description: requestDescription,
      quantity: requestQuantity,
      unit: requestUnit,
      projectContext: { projectName, area, location },
    });
    const item = pricingRequestToBoqItem(request);

    setBoq(calculateBoqTotals([...boq, item]).items);
    setRequestFeedback(
      `Added "${request.description}" to the BOQ. Pricing is still required.`
    );
    setRequestDescription("");
    setRequestQuantity("");
    setRequestUnit("");
  };

  const deleteItem = (index) => {
    const updated = boq.filter((_, i) => i !== index);
    setBoq(updated);
  };

  const resetBOQ = () => {
    const nextDocumentSessionKey = documentSessionKey + 1;
    setActiveProjectId(null);
    setDocumentSessionKey(nextDocumentSessionKey);
    setDocumentContext(createEmptyDocumentContext(nextDocumentSessionKey));
    setProjectName("");
    setArea("");
    setLocation("");
    setCurrency("R");
    setProjectType("");
    setBuildingCategory("");
    setConstructionMethod("");
    setQualityLevel("");
    setBoq([]);
    setSelectedBoqStructureId("");
    setGenerationFeedback("");
    setScopeDescription("");
    setScopeSuggestions(null);
  };

  const exportPDF = () => {
    if (boq.length === 0) {
      alert("No BOQ data available.");
      return;
    }

    const doc = new jsPDF();

    doc.setFontSize(18);
    doc.text("Thapello AI - BOQ Report", 14, 20);

    doc.setFontSize(11);
    doc.text(`Project: ${projectName}`, 14, 35);
    doc.text(`Area: ${area}`, 14, 42);
    doc.text(`Location: ${location}`, 14, 49);
    doc.text(`Currency: ${currency}`, 14, 56);

    const exportData = buildBoqExportData(boq, currency);
    autoTable(doc, {
      startY: 65,
      head: [["Item", "Qty", "Unit", "Status", "Rate", "Total"]],
      body: exportData.rows,
    });

    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 5,
      body: [[exportData.summaryLabel, exportData.summaryValue]],
      theme: "plain",
      styles: { fontSize: 12, fontStyle: "bold" },
    });
    if (exportData.outstandingItems.length > 0) {
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 5,
        head: [["Row", "Item", "Status"]],
        body: exportData.outstandingItems.map((item) => [
          item.index + 1,
          item.name,
          item.classification,
        ]),
      });
    }

    doc.save("Thapello_AI_BOQ_Report.pdf");
  };

  const exportExcel = () => {
    if (boq.length === 0) {
      alert("No BOQ data available.");
      return;
    }

    const exportData = buildBoqExportData(boq, currency);
    const worksheetData = [
      ["Project Name", projectName],
      ["Area", area],
      ["Location", location],
      ["Currency", currency],
      [],
      ["Item", "Qty", "Unit", "Status", "Rate", "Total"],
      ...exportData.spreadsheetRows,
      [],
      [
        exportData.summaryLabel,
        exportData.summaryAmount ?? exportData.summaryValue,
      ],
      ...(exportData.outstandingItems.length > 0
        ? [
            [],
            ["Outstanding items"],
            ["Row", "Item", "Status"],
            ...exportData.outstandingItems.map((item) => [
              item.index + 1,
              item.name,
              item.classification,
            ]),
          ]
        : []),
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(worksheetData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "BOQ");
    XLSX.writeFile(workbook, "Thapello_AI_BOQ_Report.xlsx");
  };

  const saveProject = async () => {
    try {
      if (!projectName) {
        alert("Please enter a project name.");
        return;
      }

      setIsSaving(true);

      const analysis = analyzeProjectProfile({
        projectType,
        buildingCategory,
        constructionMethod,
        qualityLevel,
      });

      const validation = validateBoqItems(boq);
      const projectRecord = buildProjectRecord({
        projectName,
        area,
        location,
        currency,
        projectType,
        buildingCategory,
        constructionMethod,
        qualityLevel,
        selectedBoqStructureId,
        intelligenceAnalysis: analysis,
        boq,
        userId: user.uid,
        timestamp: new Date(),
      });
      await addDoc(collection(db, "projects"), projectRecord);

      const validationNotice = validation.issues.length > 0
        ? `\n\nSaved with ${validation.issues.length} item validation issue(s):\n${validation.issues
            .slice(0, 8)
            .map((issue) =>
              issue.index === null
                ? `${issue.field}: ${issue.message}`
                : `Row ${issue.index + 1} (${issue.name || "Unnamed item"}), ${issue.field}: ${issue.message}`
            )
            .join("\n")}${validation.issues.length > 8 ? "\nAdditional issues are available in the BOQ." : ""}`
        : "";
      alert(`Project saved successfully.${validationNotice}`);

      await loadProjects();
    } catch (error) {
      console.error(error);
      alert("Failed to save project.");
    } finally {
      setIsSaving(false);
    }
  };

  const openProject = (project) => {
    const restored = restoreProjectRecord(project);
    const nextDocumentSessionKey = documentSessionKey + 1;
    setActiveProjectId(project.id || null);
    setDocumentSessionKey(nextDocumentSessionKey);
    setDocumentContext(createEmptyDocumentContext(nextDocumentSessionKey));
    setProjectName(restored.projectName ?? "");
    setArea(restored.area ?? "");
    setLocation(restored.location ?? "");
    setCurrency(restored.currency ?? "R");
    setProjectType(restored.projectType ?? "");
    setBuildingCategory(restored.buildingCategory ?? "");
    setConstructionMethod(restored.constructionMethod ?? "");
    setQualityLevel(restored.qualityLevel ?? "");
    setSelectedBoqStructureId(restored.selectedBoqStructureId);
    setBoq(restored.boq);
    setScopeDescription("");
    setScopeSuggestions(null);
  };

  const intelligenceProfile = analyzeProjectProfile({
    projectType,
    buildingCategory,
    constructionMethod,
    qualityLevel,
  });

  if (!authChecked) {
    return (
      <div className="loading-screen">
        <span className="brand-mark">TH</span>
        <span>Loading workspace</span>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__brand">
          <span className="brand-mark">TH</span>
          <div>
            <strong>Thapello</strong>
            <span>Cost intelligence workspace</span>
          </div>
        </div>
        <div className="app-header__project">
          <span>Current project</span>
          <strong>{projectName || "Untitled project"}</strong>
          <small>{projectType || "Project type pending"} · {area ? `${area} m²` : "Area pending"}</small>
        </div>
        <ThemeToggle />
      </header>

      <main className="app-main">
        <section className="workspace-intro">
          <div>
            <div className="section-kicker">Quantity surveying / V1 workspace</div>
            <h1>Build a defensible cost view.</h1>
            <p>Organise project context, review reference evidence, and enter the BOQ price with control.</p>
          </div>
          <div className="workspace-intro__meta">
            <span className="workspace-intro__meta-label">Workspace status</span>
            <strong>{boq.length > 0 ? "Active BOQ" : "Ready for a request"}</strong>
            <span>{boq.filter(isPricingRequest).length} pricing requests</span>
          </div>
        </section>

        <ConversationalQsWorkspace
          projectContext={{
            projectName,
            area,
            location,
            currency,
            projectType,
            buildingCategory,
            constructionMethod,
            qualityLevel,
            scopeDescription,
          }}
          existingItems={boq}
          documentContext={documentContext}
          projectKey={
            activeProjectId ||
            `draft-session:${documentSessionKey}`
          }
        />

      <section className="project-overview" aria-labelledby="project-overview-title">
        <div className="section-heading">
          <div>
            <div className="section-kicker">01 / Project information</div>
            <h2 id="project-overview-title">Project context</h2>
          </div>
          <span className="section-heading__hint">Context informs review, never replaces pricing.</span>
        </div>
        <div className="project-overview__grid">
          <ProjectDetailsForm
            projectName={projectName}
            area={area}
            location={location}
            currency={currency}
            setProjectName={setProjectName}
            setArea={setArea}
            setLocation={setLocation}
            setCurrency={setCurrency}
            generateBOQ={generateBOQ}
            isGenerating={isGenerating}
            saveProject={saveProject}
            isSaving={isSaving}
            loadProjects={loadProjects}
            resetBOQ={resetBOQ}
            boqStructures={listBoqStructures()}
            selectedBoqStructureId={selectedBoqStructureId}
            setSelectedBoqStructureId={setSelectedBoqStructureId}
          />
          <div className="project-overview__intelligence">
            <ProjectIntelligenceProfile
              projectType={projectType}
              setProjectType={setProjectType}
              buildingCategory={buildingCategory}
              setBuildingCategory={setBuildingCategory}
              constructionMethod={constructionMethod}
              setConstructionMethod={setConstructionMethod}
              qualityLevel={qualityLevel}
              setQualityLevel={setQualityLevel}
            />
            <IntelligencePreviewPanel
              analysis={analyzeProjectProfile({
                projectType,
                buildingCategory,
                constructionMethod,
                qualityLevel,
              })}
            />
          </div>
        </div>
      </section>

      <ProjectDocumentIntake
        key={documentSessionKey}
        sessionKey={documentSessionKey}
        onDocumentContextChange={(nextContext) => {
          if (nextContext.sessionKey !== documentSessionKey) return;
          setDocumentContext(normalizeDocumentContext(nextContext));
        }}
        projectId={
          activeProjectId ||
          (projectName.trim() ? `draft:${projectName.trim()}` : null)
        }
        projectInformation={{
          projectName,
          area,
          location,
          projectType,
          buildingCategory,
          constructionMethod,
          qualityLevel,
          scopeDescription,
        }}
      />

      <ScopeBoqGenerator
        existingItems={boq}
        projectContext={{
          projectName,
          area,
          location,
          projectType,
          buildingCategory,
          constructionMethod,
          qualityLevel,
        }}
        onAddSuggestions={addScopeSuggestions}
        onScopeChange={changeScopeDescription}
        scopeDescription={scopeDescription}
        suggestionsResult={scopeSuggestions}
        onAnalyzeScope={analyzeScope}
        isAnalyzing={isAnalyzingScope}
      />

      <SouthAfricanCatalogueBrowser onAddItem={addCatalogueItem} />

      <PricingRequestForm
        description={requestDescription}
        quantity={requestQuantity}
        unit={requestUnit}
        setDescription={setRequestDescription}
        setQuantity={setRequestQuantity}
        setUnit={setRequestUnit}
        addPricingRequest={addPricingRequest}
      />

      {requestFeedback && (
        <p className="request-feedback" role="status">
          {requestFeedback}
        </p>
      )}

      {generationFeedback && (
        <p className="request-feedback" role="status">
          {generationFeedback}
        </p>
      )}

      {boq.length > 0 && (
        <>
          <BOQEditor
            boq={boq}
            updateItem={updateItem}
            addItem={addItem}
            deleteItem={deleteItem}
            currency={currency}
            projectProfile={{
              projectType,
              buildingCategory,
              constructionMethod,
              qualityLevel,
            }}
            intelligenceProfile={intelligenceProfile}
            projectContext={{ projectName, area, location }}
            benchmarks={[]}
          />

          <div
            className="grand-total"
            aria-label={
              boqTotals.classification === "complete"
                ? "Confirmed grand total"
                : "Provisional BOQ total"
            }
          >
            <span>
              {boqTotals.classification === "complete"
                ? "Confirmed grand total"
                : boqTotals.arithmeticValid &&
                  boqTotals.classification !== "invalid" &&
                  hasKnownLineAmounts
                  ? "Provisional Subtotal"
                  : boqTotals.arithmeticValid
                    ? hasKnownLineAmounts
                      ? "Known subtotal (not confirmed)"
                      : "No priced amounts available"
                    : "Subtotal unavailable — arithmetic overflow"}
            </span>
            <strong>
              {boqTotals.classification === "complete" &&
              boqTotals.confirmedGrandTotal !== null
                ? `${currency}${boqTotals.confirmedGrandTotal.toFixed(2)}`
                : boqTotals.arithmeticValid &&
                  boqTotals.classification !== "complete" &&
                  boqTotals.provisionalSubtotal !== null &&
                  hasKnownLineAmounts
                  ? `${currency}${boqTotals.provisionalSubtotal.toFixed(2)}`
                  : boqTotals.arithmeticValid
                    ? "No priced amounts available"
                    : "Not available"}
            </strong>
            {boqTotals.outstandingItems.length > 0 && (
              <div aria-live="polite">
                <strong>Outstanding items</strong>
                <ul>
                  {boqTotals.outstandingItems.map((item) => (
                    <li key={item.id ?? item.index}>
                      Row {item.index + 1}: {item.name || "Unnamed item"} — {item.classification}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!boqTotals.arithmeticValid && (
              <div role="alert">
                <strong>Rows contributing to the overflow</strong>
                <ul>
                  {boqTotals.items
                    .map((item, index) => ({ item, index }))
                    .filter(({ item }) => item.total !== undefined)
                    .map(({ item, index }) => (
                      <li key={item.id ?? index}>
                        Row {index + 1}: {item.name || "Unnamed item"}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}

      <ExportControls exportPDF={exportPDF} exportExcel={exportExcel} />

      <section className="saved-projects-section" aria-labelledby="saved-projects-title">
        <div className="section-heading">
          <div>
            <div className="section-kicker">Workspace history</div>
            <h2 id="saved-projects-title">Saved projects</h2>
          </div>
          <span className="section-heading__hint">Resume a previous cost view.</span>
        </div>
        <SavedProjectsList projects={projects} openProject={openProject} />
      </section>
      </main>
    </div>
  );
}