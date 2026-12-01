"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import useAuth from "./lib/useAuth";
import { db } from "./lib/firebase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx";

import {
  collection,
  addDoc,
  doc,
  getDocs,
  query,
  where,
  orderBy,
  updateDoc,
} from "firebase/firestore";
import ProjectDetailsForm from "./components/ProjectDetailsForm";
import BOQEditor from "./components/BOQEditor";
import BoqLifecyclePanel from "./components/BoqLifecyclePanel";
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
import {
  getBoqStructureById,
  listBoqStructures,
} from "./lib/boq/boqStructureRegistry";
import {
  mergeGeneratedBoqItems,
} from "./lib/boq/generateBoqItems";
import { processQsTask } from "./lib/intelligence/qsTaskEngine";
import { addSouthAfricanCatalogueItem } from "./lib/boq/southAfricanBuildingCatalogue";
import {
  createBoqItem,
  reorderBoqItems,
  updateBoqItem,
  validateBoqItems,
} from "./lib/boq/boqItemContract";
import {
  buildProjectRecord,
  restoreProjectRecord,
} from "./lib/boq/projectPersistence";
import {
  approveBoqVersion,
  createBoqIdentifier,
  createBoqRevision,
  createBoqWorkflow,
  createBoqExportSnapshot,
  getCurrentIssuedBoqVersion,
  issueBoqVersion,
  markBoqReviewed,
  returnBoqVersionToDraft,
  submitBoqForReview,
  updateBoqWorkflowSections,
} from "./lib/boq/boqLifecycle";
import { assessBoqReview, getBoqTaskConflict } from "./lib/boq/boqReview";
import { saveProjectRecord as writeProjectRecord } from "./lib/boq/projectSave";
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
import { getUnresolvedProjectFactConflicts } from "./lib/intelligence/conversationContinuity";
import {
  generateConversationReportExcel,
  generateConversationReportPdf,
} from "./lib/intelligence/conversationReportExports";
import {
  applyIfProjectSessionCurrent,
  createProjectSessionKey,
} from "./lib/projectSession";

export default function Page() {
  const router = useRouter();
  const { user, loading } = useAuth();

  const [authChecked, setAuthChecked] = useState(false);
  const exportControlsRef = useRef(null);

  const [projectName, setProjectName] = useState("");
  const [area, setArea] = useState("");
  const [location, setLocation] = useState("");
  const [currency, setCurrency] = useState("R");

  const [boq, setBoq] = useState([]);
  const [boqLifecycle, setBoqLifecycleState] = useState(null);
  const boqLifecycleRef = useRef(null);
  const [selectedVersionId, setSelectedVersionId] = useState("current");
  const selectedVersionIdRef = useRef("current");
  const [unresolvedProjectConflicts, setUnresolvedProjectConflicts] = useState([]);
  const unresolvedProjectConflictsRef = useRef([]);
  const conversationProjectFactLedgerRef = useRef({});
  const [projectFeedback, setProjectFeedback] = useState("");
  const [boqWorkflowFeedback, setBoqWorkflowFeedback] = useState("");

  const [isGenerating, setIsGenerating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const saveInProgressRef = useRef(false);
  const boqWorkspaceRef = useRef(null);

  const [projectType, setProjectType] = useState("");
  const [buildingCategory, setBuildingCategory] = useState("");
  const [constructionMethod, setConstructionMethod] = useState("");
  const [qualityLevel, setQualityLevel] = useState("");
  const [selectedBoqStructureId, setSelectedBoqStructureId] = useState("");
  const [generationFeedback, setGenerationFeedback] = useState("");
  const [scopeDescription, setScopeDescription] = useState("");
  const [scopeHandoffProvenance, setScopeHandoffProvenance] = useState(null);
  const [scopeSuggestions, setScopeSuggestions] = useState(null);
  const [isAnalyzingScope, setIsAnalyzingScope] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [documentSessionKey, setDocumentSessionKey] = useState(0);
  const projectSessionIdentityRef = useRef(createProjectSessionKey(null, 0));
  const projectSessionIdentity = projectSessionIdentityRef.current;
  const getCurrentProjectSessionIdentity = useCallback(
    () => projectSessionIdentityRef.current,
    []
  );
  const [documentContext, setDocumentContext] = useState(() =>
    createEmptyDocumentContext(0)
  );

  const [projects, setProjects] = useState([]);

  const [requestDescription, setRequestDescription] = useState("");
  const [requestQuantity, setRequestQuantity] = useState("");
  const [requestUnit, setRequestUnit] = useState("");
  const [requestFeedback, setRequestFeedback] = useState("");

  const commitBoqLifecycle = (nextWorkflow) => {
    boqLifecycleRef.current = nextWorkflow;
    setBoqLifecycleState(nextWorkflow);
  };
  const selectBoqVersion = (versionId) => {
    selectedVersionIdRef.current = versionId;
    setSelectedVersionId(versionId);
  };
  const updateConversationContext = useCallback(
    (context) => {
      if (
        getCurrentProjectSessionIdentity() !== projectSessionIdentity
      ) return;
      const conflicts = getUnresolvedProjectFactConflicts(
        context?.projectFactLedger
      );
      conversationProjectFactLedgerRef.current =
        context?.projectFactLedger || {};
      unresolvedProjectConflictsRef.current = conflicts;
      setUnresolvedProjectConflicts(conflicts);
    },
    [getCurrentProjectSessionIdentity, projectSessionIdentity]
  );
  const clearConversationConflicts = () => {
    conversationProjectFactLedgerRef.current = {};
    unresolvedProjectConflictsRef.current = [];
    setUnresolvedProjectConflicts([]);
  };
  const openBoqWorkspace = useCallback(() => {
    if (!boqWorkspaceRef.current) return;
    boqWorkspaceRef.current.open = true;
    boqWorkspaceRef.current.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }, []);

  const defaultBoqSections =
    getBoqStructureById(selectedBoqStructureId)?.sections ||
    listBoqStructures()[0]?.sections ||
    [];
  const currentIssuedVersion = getCurrentIssuedBoqVersion(boqLifecycle);
  const selectedIssuedVersion = selectedVersionId === "current"
    ? currentIssuedVersion
    : boqLifecycle?.issuedVersions?.find(
        ({ id }) => id === selectedVersionId
      ) || null;
  const displayedBoq = selectedIssuedVersion
    ? calculateBoqTotals(selectedIssuedVersion.items).items
    : boq;
  const displayedSections =
    selectedIssuedVersion?.sections ||
    boqLifecycle?.sections ||
    defaultBoqSections;
  const displayedProjectContext = selectedIssuedVersion?.projectSnapshot || {
    projectName,
    area,
    location,
    currency,
    projectType,
    buildingCategory,
    constructionMethod,
    qualityLevel,
    selectedBoqStructureId,
    scopeDescription,
    scopeProvenance: scopeHandoffProvenance,
  };
  const displayedProjectConflicts =
    selectedIssuedVersion?.projectInformationConflicts ||
    unresolvedProjectConflicts;
  const isHistoricalVersion = selectedVersionId !== "current";
  const boqIsReadOnly =
    isHistoricalVersion ||
    Boolean(
      boqLifecycle &&
      boqLifecycle.currentVersion.status !== "draft"
    );
  const canEditBoq =
    !isHistoricalVersion &&
    (!boqLifecycle || boqLifecycle.currentVersion.status === "draft");
  const scopeConflict = getBoqTaskConflict(
    unresolvedProjectConflicts,
    "scope-dependent BOQ work"
  );
  const handleBoqScopeHandoff = useCallback(
    (handoff) => {
      if (getCurrentProjectSessionIdentity() !== projectSessionIdentity) {
        return;
      }
      const currentFact =
        conversationProjectFactLedgerRef.current.scopeDescription;
      if (
        !currentFact ||
        currentFact.status === "conflicting-user-statement" ||
        currentFact.userConfirmationStatus !== "confirmed-by-user" ||
        String(currentFact.value ?? "").trim() !== handoff.scopeDescription
      ) {
        setBoqWorkflowFeedback(
          "The conversation scope confirmation has changed. Review and confirm the current scope before transferring it."
        );
        openBoqWorkspace();
        return;
      }
      const currentConflict = getBoqTaskConflict(
        unresolvedProjectConflictsRef.current,
        "scope-based BOQ work"
      );
      if (currentConflict) {
        setBoqWorkflowFeedback(currentConflict.message);
        openBoqWorkspace();
        return;
      }
      if (!canEditBoq) {
        setBoqWorkflowFeedback(
          "Create a draft or revision before transferring scope into the BOQ workspace."
        );
        openBoqWorkspace();
        return;
      }

      const scope = handoff.scopeDescription;
      setScopeDescription(scope);
      setScopeHandoffProvenance({
        value: scope,
        source: currentFact.source || "user-message",
        sourceReference: currentFact.sourceReference || null,
        message: currentFact.message || null,
        userConfirmationStatus: currentFact.userConfirmationStatus,
        verificationStatus: currentFact.verificationStatus,
      });
      setScopeSuggestions(null);
      setGenerationFeedback("");
      setBoqWorkflowFeedback(
        "Confirmed scope copied from the conversation. Review suggestions before adding any BOQ items."
      );
      openBoqWorkspace();
    },
    [
      canEditBoq,
      getCurrentProjectSessionIdentity,
      openBoqWorkspace,
      projectSessionIdentity,
    ]
  );
  const boqReview = assessBoqReview({
    items: displayedBoq,
    sections: displayedSections,
    unresolvedProjectConflicts: displayedProjectConflicts,
  });
  const boqTotals = calculateBoqTotals(displayedBoq);
  const hasKnownLineAmounts = boqTotals.items.some((item) =>
    item.pricingStatus === "complete"
      ? item.total !== undefined
      : item.provisionalTotal !== undefined
  );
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

  const requestConversationExport = useCallback(
    (formats, report) =>
      new Promise((resolve) => {
        if (!exportControlsRef.current) {
          resolve({
            artifacts: [],
            errors: [{
              format: "document",
              message: "Document export is unavailable in this workspace.",
            }],
            cancelled: false,
          });
          return;
        }
        exportControlsRef.current.requestExport(
          formats,
          resolve,
          report
            ? {
                report,
                documentTitle: report.title,
              }
            : null
        );
      }),
    []
  );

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

  const ensureBoqItemIds = (items) =>
    items.map((item) =>
      typeof item.id === "string" && item.id
        ? item
        : { ...item, id: createBoqIdentifier("line") }
    );

  const getEditableWorkflow = () => {
    const current = boqLifecycleRef.current;
    if (
      selectedVersionIdRef.current !== "current" ||
      (current && current.currentVersion.status !== "draft")
    ) {
      setBoqWorkflowFeedback(
        "Return the current version to draft or create a revision before editing."
      );
      return null;
    }
    if (current) return current;

    const created = createBoqWorkflow({
      userId: user?.uid || null,
      sections: defaultBoqSections,
    });
    commitBoqLifecycle(created);
    return created;
  };

  const generateBOQ = async () => {
    if (!selectedBoqStructureId) {
      setGenerationFeedback("Choose a BOQ structure before generating.");
      return;
    }
    const conflict = getBoqTaskConflict(
      unresolvedProjectConflictsRef.current,
      "BOQ generation"
    );
    if (conflict) {
      setGenerationFeedback(conflict.message);
      return;
    }
    if (!canEditBoq) {
      setGenerationFeedback(
        "Create a draft or revision before generating BOQ items."
      );
      return;
    }

    const requestSessionIdentity = projectSessionIdentity;
    const requestVersionId = boqLifecycleRef.current?.currentVersion.id || null;
    try {
      setIsGenerating(true);
      setGenerationFeedback("");

      const analysis = analyzeProjectProfile({
        projectType,
        buildingCategory,
        constructionMethod,
        qualityLevel,
      });

      const applied = await applyIfProjectSessionCurrent(
        requestSessionIdentity,
        getCurrentProjectSessionIdentity,
        async () => {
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
          return { response, data: await response.json() };
        },
        ({ response, data }) => {
          const currentWorkflow = boqLifecycleRef.current;
          const currentConflict = getBoqTaskConflict(
            unresolvedProjectConflictsRef.current,
            "BOQ generation"
          );
          if (
            (requestVersionId &&
              currentWorkflow?.currentVersion.id !== requestVersionId) ||
            (currentWorkflow &&
              currentWorkflow.currentVersion.status !== "draft")
          ) {
            setGenerationFeedback(
              "The active BOQ version changed while generation was running. No generated items were applied."
            );
            return;
          }
          if (currentConflict) {
            setGenerationFeedback(currentConflict.message);
            return;
          }
          if (!response.ok) {
            setGenerationFeedback(
              data.error || "Unable to generate a BOQ for this selection."
            );
            return;
          }

          if (Array.isArray(data.items) && data.items.length > 0) {
            const workflow = getEditableWorkflow();
            if (!workflow) return;
            const generatedItems = ensureBoqItemIds(data.items);
            setBoq((current) =>
              mergeGeneratedBoqItems(current, generatedItems)
            );
          }
          setGenerationFeedback(data.message || "BOQ generation completed.");
        }
      );
      if (!applied) return;
    } catch (error) {
      if (getCurrentProjectSessionIdentity() !== requestSessionIdentity) return;
      console.error(error);
      setGenerationFeedback(
        "BOQ generation failed. Your existing BOQ was not changed; try again."
      );
    } finally {
      if (getCurrentProjectSessionIdentity() === requestSessionIdentity) {
        setIsGenerating(false);
      }
    }
  };

  const updateItem = (index, field, value) => {
    if (!getEditableWorkflow()) return;
    const items = ensureBoqItemIds(boq);
    const updated = items.map((item, itemIndex) =>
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
    if (!getEditableWorkflow()) return;
    setBoq(calculateBoqTotals([
      ...boq,
      createBoqItem({
        id: createBoqIdentifier("line"),
        name: "",
        qty: "",
        unit: "item",
        pricingBasis: "unresolved",
      }),
    ]).items);
  };

  const addCatalogueItem = (itemId) => {
    if (!getEditableWorkflow()) return false;
    const result = addSouthAfricanCatalogueItem(boq, itemId);
    setBoq(calculateBoqTotals(ensureBoqItemIds(result.items)).items);
    return result.added;
  };

  const analyzeScope = (input) => {
    const conflict = getBoqTaskConflict(
      unresolvedProjectConflictsRef.current,
      "scope assessment"
    );
    if (conflict) {
      setGenerationFeedback(conflict.message);
      return null;
    }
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
    if (scopeHandoffProvenance?.value !== value) {
      setScopeHandoffProvenance(null);
    }
  };

  const addScopeSuggestions = (suggestions) => {
    const conflict = getBoqTaskConflict(
      unresolvedProjectConflictsRef.current,
      "scope-based BOQ changes"
    );
    if (conflict) {
      setGenerationFeedback(conflict.message);
      return { added: 0, skipped: suggestions.length };
    }
    if (!getEditableWorkflow()) {
      return { added: 0, skipped: suggestions.length };
    }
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
    setBoq(calculateBoqTotals(ensureBoqItemIds(items)).items);
    return { added, skipped };
  };

  const addPricingRequest = () => {
    if (!getEditableWorkflow()) return;
    const request = buildPricingRequest({
      description: requestDescription,
      quantity: requestQuantity,
      unit: requestUnit,
      projectContext: { projectName, area, location },
    });
    const item = {
      ...pricingRequestToBoqItem(request),
      id: createBoqIdentifier("line"),
    };

    setBoq(calculateBoqTotals([...boq, item]).items);
    setRequestFeedback(
      `Added "${request.description}" to the BOQ. Pricing is still required.`
    );
    setRequestDescription("");
    setRequestQuantity("");
    setRequestUnit("");
  };

  const deleteItem = (index) => {
    if (!getEditableWorkflow()) return;
    const updated = ensureBoqItemIds(boq).filter((_, i) => i !== index);
    setBoq(updated);
  };

  const moveItem = (index, offset) => {
    if (!getEditableWorkflow()) return;
    const items = ensureBoqItemIds(boq);
    const targetIndex = index + offset;
    if (targetIndex < 0 || targetIndex >= items.length) return;
    setBoq(calculateBoqTotals(
      reorderBoqItems(items, index, targetIndex)
    ).items);
  };

  const resetBOQ = () => {
    const nextDocumentSessionKey = documentSessionKey + 1;
    projectSessionIdentityRef.current = createProjectSessionKey(
      null,
      nextDocumentSessionKey
    );
    setActiveProjectId(null);
    setDocumentSessionKey(nextDocumentSessionKey);
    setDocumentContext(createEmptyDocumentContext(nextDocumentSessionKey));
    commitBoqLifecycle(null);
    selectBoqVersion("current");
    clearConversationConflicts();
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
    setIsGenerating(false);
    setScopeDescription("");
    setScopeHandoffProvenance(null);
    setScopeSuggestions(null);
    setIsAnalyzingScope(false);
    setRequestDescription("");
    setRequestQuantity("");
    setRequestUnit("");
    setRequestFeedback("");
    setProjectFeedback("");
    setBoqWorkflowFeedback("");
  };

  const getBoqExportContext = () =>
    createBoqExportSnapshot({
      items: displayedBoq,
      sections: displayedSections,
      projectSnapshot: displayedProjectContext,
      version: selectedIssuedVersion
        ? {
          id: selectedIssuedVersion.id,
          number: selectedIssuedVersion.number,
          status: "issued",
          issuedAt: selectedIssuedVersion.issuedAt,
        }
        : boqLifecycle
          ? { ...boqLifecycle.currentVersion }
          : { id: null, number: null, status: "draft" },
      projectInformationConflicts: displayedProjectConflicts,
    });

  const exportPDF = (exportRequest = null) => {
    if (exportRequest?.report) {
      return generateConversationReportPdf(exportRequest.report);
    }
    const snapshot = exportRequest?.type === "boq-version"
      ? exportRequest
      : getBoqExportContext();
    const items = snapshot.items || [];
    const project = snapshot.projectSnapshot || {};
    const exportCurrency = project.currency || "R";
    if (items.length === 0) {
      throw new Error("No BOQ data is available for this project.");
    }

    const doc = new jsPDF();

    doc.setFontSize(18);
    doc.text("Thapello AI - BOQ Report", 14, 20);

    doc.setFontSize(11);
    doc.text(`Project: ${project.projectName || "Unnamed project"}`, 14, 35);
    doc.text(`Area: ${project.area || "Not supplied"}`, 14, 42);
    doc.text(`Location: ${project.location || "Not supplied"}`, 14, 49);
    doc.text(`Currency: ${exportCurrency}`, 14, 56);
    doc.text(
      snapshot.version?.status === "issued"
        ? `Issued version ${snapshot.version.number} · ${snapshot.version.issuedAt || "issue time not recorded"}`
        : `Draft version ${snapshot.version?.number || ""} · not issued`,
      14,
      63
    );

    const conflictRows = snapshot.projectInformationConflicts.map((conflict) => [
      conflict.field,
      (conflict.values || [])
        .map(({ value, sourceReference }) =>
          `${value}${sourceReference ? ` (${sourceReference})` : ""}`
        )
        .join(" / "),
    ]);
    let tableStart = 70;
    if (conflictRows.length > 0) {
      autoTable(doc, {
        startY: tableStart,
        head: [["Unresolved project information", "Disputed values and references"]],
        body: conflictRows,
      });
      tableStart = doc.lastAutoTable.finalY + 6;
    }

    const exportData = buildBoqExportData(
      items,
      exportCurrency,
      snapshot.sections || []
    );
    autoTable(doc, {
      startY: tableStart,
      head: [
        ["No.", "Section", "Item", "Qty", "Unit", "Notes / assumptions", "Status", "Rate", "Total"],
      ],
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

    return {
      filename: "Thapello_AI_BOQ_Report.pdf",
      contentType: "application/pdf",
      blob: doc.output("blob"),
      projectName: project.projectName,
    };
  };

  const exportExcel = (exportRequest = null) => {
    if (exportRequest?.report) {
      return generateConversationReportExcel(exportRequest.report);
    }
    const snapshot = exportRequest?.type === "boq-version"
      ? exportRequest
      : getBoqExportContext();
    const items = snapshot.items || [];
    const project = snapshot.projectSnapshot || {};
    const exportCurrency = project.currency || "R";
    if (items.length === 0) {
      throw new Error("No BOQ data is available for this project.");
    }

    const exportData = buildBoqExportData(
      items,
      exportCurrency,
      snapshot.sections || []
    );
    const worksheetData = [
      ["Project Name", project.projectName || "Unnamed project"],
      ["Area", project.area || "Not supplied"],
      ["Location", project.location || "Not supplied"],
      ["Currency", exportCurrency],
      [
        "BOQ Version",
        snapshot.version?.status === "issued"
          ? `Issued version ${snapshot.version.number}`
          : `Draft version ${snapshot.version?.number || ""} — not issued`,
      ],
      ...(snapshot.projectInformationConflicts.length > 0
        ? [
            [],
            ["Unresolved project information conflicts"],
            ["Field", "Disputed values and source references"],
            ...snapshot.projectInformationConflicts.map((conflict) => [
              conflict.field,
              (conflict.values || [])
                .map(({ value, sourceReference }) =>
                  `${value}${sourceReference ? ` (${sourceReference})` : ""}`
                )
                .join(" / "),
            ]),
          ]
        : []),
      [],
      ["No.", "Section", "Item", "Qty", "Unit", "Notes / assumptions", "Status", "Rate", "Total"],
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
    const workbookData = XLSX.write(workbook, {
      bookType: "xlsx",
      type: "array",
    });
    return {
      filename: "Thapello_AI_BOQ_Report.xlsx",
      contentType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      blob: new Blob([workbookData], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
      projectName: project.projectName,
    };
  };

  const makeProjectRecord = ({
    items = boq,
    workflow = boqLifecycle,
  } = {}) => buildProjectRecord({
    projectName,
    area,
    location,
    currency,
    projectType,
    buildingCategory,
    constructionMethod,
    qualityLevel,
    selectedBoqStructureId,
    scopeDescription,
    scopeProvenance: scopeHandoffProvenance,
    intelligenceAnalysis: analyzeProjectProfile({
      projectType,
      buildingCategory,
      constructionMethod,
      qualityLevel,
    }),
    boq: items,
    boqWorkflow: workflow,
    userId: user?.uid,
    timestamp: new Date(),
  });

  const persistProjectRecord = async (projectRecord) => {
    const result = await writeProjectRecord({
      activeProjectId,
      projects,
      userId: user?.uid,
      projectRecord,
      createProject: async (record) => {
        const created = await addDoc(collection(db, "projects"), record);
        return created.id;
      },
      updateProject: (id, record) =>
        updateDoc(doc(db, "projects", id), record),
    });
    const savedProject = { id: result.id, ...projectRecord };
    setActiveProjectId(result.id);
    setProjects((current) => {
      const existingIndex = current.findIndex(({ id }) => id === result.id);
      if (existingIndex < 0) return [savedProject, ...current];
      return current.map((project) =>
        project.id === result.id ? savedProject : project
      );
    });
    return result;
  };

  const saveProject = async () => {
    if (saveInProgressRef.current) return;
    if (!user?.uid) {
      setProjectFeedback("Sign in before saving a project.");
      return;
    }
    if (!projectName.trim()) {
      setProjectFeedback("Enter a project name before saving.");
      return;
    }

    saveInProgressRef.current = true;
    setIsSaving(true);
    try {
      const validation = validateBoqItems(boq);
      const projectRecord = makeProjectRecord();
      const result = await persistProjectRecord(projectRecord);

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
      setProjectFeedback(
        `${result.operation === "created" ? "Project created" : "Project updated"} successfully.${validationNotice}`
      );
      await loadProjects();
    } catch (error) {
      console.error(error);
      setProjectFeedback(
        `Failed to save project: ${error instanceof Error ? error.message : "Unknown save error."}`
      );
    } finally {
      saveInProgressRef.current = false;
      setIsSaving(false);
    }
  };

  const runWorkflowTransition = async (
    buildTransition,
    successMessage
  ) => {
    if (saveInProgressRef.current) return false;
    if (!activeProjectId) {
      setBoqWorkflowFeedback(
        "Save the project before recording this lifecycle action."
      );
      return false;
    }

    saveInProgressRef.current = true;
    setIsSaving(true);
    try {
      const transition = buildTransition();
      const nextWorkflow = transition.workflow || transition;
      const nextItems = transition.items || boq;
      const projectRecord = makeProjectRecord({
        items: nextItems,
        workflow: nextWorkflow,
      });
      await persistProjectRecord(projectRecord);
      if (nextItems !== boq) {
        setBoq(calculateBoqTotals(nextItems).items);
      }
      commitBoqLifecycle(nextWorkflow);
      selectBoqVersion("current");
      setBoqWorkflowFeedback(successMessage);
      return true;
    } catch (error) {
      console.error(error);
      setBoqWorkflowFeedback(
        `Could not record this BOQ action: ${error instanceof Error ? error.message : "Unknown workflow error."}`
      );
      return false;
    } finally {
      saveInProgressRef.current = false;
      setIsSaving(false);
    }
  };

  const startBoqDraft = () => {
    if (boqLifecycleRef.current) {
      setBoqWorkflowFeedback(
        "Create a revision from the issued version to start the next draft."
      );
      return;
    }
    const workflow = createBoqWorkflow({
      userId: user?.uid || null,
      sections: defaultBoqSections,
    });
    commitBoqLifecycle(workflow);
    selectBoqVersion("current");
    setBoqWorkflowFeedback("BOQ draft started. Save the project to preserve it.");
  };

  const addBoqSection = (label) => {
    const workflow = getEditableWorkflow();
    if (!workflow) return;
    if (
      workflow.sections.some(
        (section) => section.label.toLocaleLowerCase() === label.toLocaleLowerCase()
      )
    ) {
      setBoqWorkflowFeedback("A section with that name already exists.");
      return;
    }
    const section = {
      id: createBoqIdentifier("section"),
      label,
    };
    const nextWorkflow = updateBoqWorkflowSections(
      workflow,
      [...workflow.sections, section],
      { userId: user?.uid || null }
    );
    commitBoqLifecycle(nextWorkflow);
    setBoqWorkflowFeedback(
      "Section added to the draft. Save the project to preserve it."
    );
  };

  const submitBoqForReviewAction = () =>
    runWorkflowTransition(
      () => submitBoqForReview(boqLifecycle, { userId: user?.uid || null }),
      "BOQ submitted for review and saved."
    );

  const markBoqReviewedAction = () =>
    runWorkflowTransition(
      () => markBoqReviewed(boqLifecycle, { userId: user?.uid || null }),
      "Review action recorded and saved."
    );

  const approveBoqVersionAction = () =>
    runWorkflowTransition(
      () => approveBoqVersion(boqLifecycle, {
        items: boq,
        unresolvedProjectConflicts: unresolvedProjectConflictsRef.current,
        userId: user?.uid || null,
      }),
      "Approval action recorded and saved. This does not independently verify sources or rates."
    );

  const issueBoqVersionAction = () =>
    runWorkflowTransition(
      () => issueBoqVersion(boqLifecycle, {
        items: boq,
        projectId: activeProjectId,
        projectSnapshot: {
          projectName,
          area,
          location,
          currency,
          projectType,
          buildingCategory,
          constructionMethod,
          qualityLevel,
          selectedBoqStructureId,
          scopeDescription,
          scopeProvenance: scopeHandoffProvenance,
        },
        projectInformationConflicts: unresolvedProjectConflictsRef.current,
        unresolvedProjectConflicts: unresolvedProjectConflictsRef.current,
        userId: user?.uid || null,
      }),
      "BOQ version issued and saved as an immutable version snapshot."
    );

  const returnBoqToDraftAction = () =>
    runWorkflowTransition(
      () => returnBoqVersionToDraft(boqLifecycle, {
        userId: user?.uid || null,
      }),
      "BOQ returned to draft. Previous lifecycle actions remain in its history."
    );

  const createBoqRevisionAction = () =>
    runWorkflowTransition(
      () => createBoqRevision(boqLifecycle, {
        userId: user?.uid || null,
      }),
      "A new draft revision has been created and saved from the issued version."
    );

  const openProject = (project) => {
    let restored;
    try {
      restored = restoreProjectRecord(project);
    } catch (error) {
      console.error(error);
      setProjectFeedback(
        `Unable to open project: ${error instanceof Error ? error.message : "The saved project record is invalid."}`
      );
      return;
    }
    const nextDocumentSessionKey = documentSessionKey + 1;
    const nextProjectId = project.id || null;
    projectSessionIdentityRef.current = createProjectSessionKey(
      nextProjectId,
      nextDocumentSessionKey
    );
    setActiveProjectId(nextProjectId);
    setDocumentSessionKey(nextDocumentSessionKey);
    setDocumentContext(createEmptyDocumentContext(nextDocumentSessionKey));
    commitBoqLifecycle(restored.boqWorkflow || null);
    selectBoqVersion("current");
    clearConversationConflicts();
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
    setProjectFeedback("");
    setBoqWorkflowFeedback("");
    setIsGenerating(false);
    setGenerationFeedback("");
    setScopeDescription(restored.scopeDescription ?? "");
    setScopeHandoffProvenance(restored.scopeProvenance ?? null);
    setScopeSuggestions(null);
    setIsAnalyzingScope(false);
    setRequestDescription("");
    setRequestQuantity("");
    setRequestUnit("");
    setRequestFeedback("");
  };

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
            <strong>{displayedBoq.length > 0 ? "Active BOQ" : "Ready for a request"}</strong>
            <span>{boq.filter(isPricingRequest).length} pricing requests</span>
          </div>
        </section>

        <ConversationalQsWorkspace
          key={projectSessionIdentity}
          projectContext={{
            projectName,
            area,
            location,
            currency,
            projectType,
            buildingCategory,
            constructionMethod,
            qualityLevel,
            selectedBoqStructureId,
            scopeDescription,
          }}
          existingItems={displayedBoq}
          documentContext={documentContext}
          onRequestExport={requestConversationExport}
          onConversationContextChange={updateConversationContext}
          onOpenBoqWorkspace={openBoqWorkspace}
          onHandoffConfirmedScope={handleBoqScopeHandoff}
          projectKey={projectSessionIdentity}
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
            canGenerateBoq={canEditBoq && !scopeConflict}
            generationFeedback={generationFeedback || scopeConflict?.message || ""}
            saveProject={saveProject}
            isSaving={isSaving}
            isActiveProject={Boolean(activeProjectId)}
            projectFeedback={projectFeedback}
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
        projectSessionIdentity={projectSessionIdentity}
        getCurrentProjectSessionIdentity={getCurrentProjectSessionIdentity}
        onDocumentContextChange={(nextContext) => {
          if (
            nextContext.projectSessionIdentity !==
            projectSessionIdentityRef.current
          ) return;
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
          scopeProvenance: scopeHandoffProvenance,
        }}
      />

      <details className="boq-workspace-disclosure" ref={boqWorkspaceRef}>
        <summary>
          <span>
            <strong>Optional BOQ workspace</strong>
            <small>Prepare, organise, review, approve, issue, and export a BOQ.</small>
          </span>
          <span aria-hidden="true">Open workspace</span>
        </summary>
        <BoqLifecyclePanel
          workflow={boqLifecycle}
          items={displayedBoq}
          sections={displayedSections}
          review={boqReview}
          unresolvedProjectConflicts={unresolvedProjectConflicts}
          currency={displayedProjectContext.currency || currency}
          selectedVersionId={selectedVersionId}
          onSelectVersion={selectBoqVersion}
          onStartDraft={startBoqDraft}
          onSubmitForReview={submitBoqForReviewAction}
          onMarkReviewed={markBoqReviewedAction}
          onApprove={approveBoqVersionAction}
          onIssue={issueBoqVersionAction}
          onReturnToDraft={returnBoqToDraftAction}
          onCreateRevision={createBoqRevisionAction}
          onAddSection={addBoqSection}
          isSaving={isSaving}
          projectSaved={Boolean(activeProjectId)}
          canEdit={canEditBoq}
          feedback={boqWorkflowFeedback}
        />
        {scopeConflict && (
          <p className="boq-conflict-notice" role="alert">
            {scopeConflict.message} Resolve this conflict in the conversation
            before using scope-based BOQ tools.
          </p>
        )}
        <fieldset
          className="boq-workspace__editing"
          disabled={boqIsReadOnly}
        >
          <legend>
            {boqIsReadOnly
              ? "Read-only issued or reviewed version"
              : "Draft BOQ tools"}
          </legend>
          <fieldset
            className="boq-workspace__scope-tools"
            disabled={Boolean(scopeConflict)}
          >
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
              scopeProvenance={scopeHandoffProvenance}
              suggestionsResult={scopeSuggestions}
              onAnalyzeScope={analyzeScope}
              isAnalyzing={isAnalyzingScope}
            />
          </fieldset>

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

          <BOQEditor
            key={`${selectedVersionId}-${boqLifecycle?.currentVersion.status || "draft"}`}
            boq={displayedBoq}
            updateItem={updateItem}
            addItem={addItem}
            deleteItem={deleteItem}
            moveItem={moveItem}
            currency={displayedProjectContext.currency || currency}
            sections={displayedSections}
            projectProfile={{
              projectType: displayedProjectContext.projectType,
              buildingCategory: displayedProjectContext.buildingCategory,
              constructionMethod: displayedProjectContext.constructionMethod,
              qualityLevel: displayedProjectContext.qualityLevel,
            }}
            intelligenceProfile={analyzeProjectProfile({
              projectType: displayedProjectContext.projectType,
              buildingCategory: displayedProjectContext.buildingCategory,
              constructionMethod: displayedProjectContext.constructionMethod,
              qualityLevel: displayedProjectContext.qualityLevel,
            })}
            projectContext={{
              projectName: displayedProjectContext.projectName,
              area: displayedProjectContext.area,
              location: displayedProjectContext.location,
            }}
            benchmarks={[]}
          />
        </fieldset>

        {displayedBoq.length > 0 && (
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
                ? `${displayedProjectContext.currency || currency}${boqTotals.confirmedGrandTotal.toFixed(2)}`
                : boqTotals.arithmeticValid &&
                  boqTotals.classification !== "complete" &&
                  boqTotals.provisionalSubtotal !== null &&
                  hasKnownLineAmounts
                  ? `${displayedProjectContext.currency || currency}${boqTotals.provisionalSubtotal.toFixed(2)}`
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
        )}

        <ExportControls
          ref={exportControlsRef}
          exportPDF={exportPDF}
          exportExcel={exportExcel}
          getExportRequestContext={getBoqExportContext}
        />
      </details>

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