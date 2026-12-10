"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import useAuth from "./lib/useAuth";
import { PLATFORM_ROLES } from "./lib/admin/platformRoles.js";
import { db } from "./lib/firebase";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

import {
  collection,
  addDoc,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  updateDoc,
  serverTimestamp,
  writeBatch,
} from "firebase/firestore";
import ProjectDetailsForm from "./components/ProjectDetailsForm";
import BOQEditor from "./components/BOQEditor";
import BoqLifecyclePanel from "./components/BoqLifecyclePanel";
import ExportControls from "./components/ExportControls";
import WorkspaceSidebar from "./components/WorkspaceSidebar";
import ProjectIntelligenceProfile from "./components/ProjectIntelligenceProfile";
import IntelligencePreviewPanel from "./components/IntelligencePreviewPanel";
import PricingRequestForm from "./components/PricingRequestForm";
import SouthAfricanCatalogueBrowser from "./components/SouthAfricanCatalogueBrowser";
import ScopeBoqGenerator from "./components/ScopeBoqGenerator";
import ProjectDocumentIntake from "./components/ProjectDocumentIntake";
import BoqFinancialSummary from "./components/BoqFinancialSummary";
import BoqSectionManager from "./components/BoqSectionManager";
import ThemeToggle from "./components/ThemeToggle";
import { logoutUser } from "./lib/auth";
import ThapelloLogo from "./components/ThapelloLogo";
import { analyzeProjectProfile } from "./lib/intelligence/rulesEngine";
import { calculateBoqTotals } from "./lib/boq/calculateBoqTotals";
import { buildBoqPdfPresentation } from "./lib/boq/buildBoqPdfPresentation";
import { buildProfessionalBoqWorkbook } from "./lib/boq/buildProfessionalBoqWorkbook";
import { summarizeBoqFinancials } from "./lib/boq/summarizeBoqFinancials";
import { applyGlobalBoqMargin } from "./lib/boq/applyGlobalBoqMargin";
import { filterBoqExportSnapshot } from "./lib/boq/filterBoqExportSnapshot";
import { generateProjectBriefPdf } from "./lib/boq/projectBrief";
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
  BOQ_LINE_ITEM_LIMIT_MESSAGE,
  MAX_BOQ_LINE_ITEMS,
  reorderBoqItems,
  updateBoqItem,
  validateBoqItems,
} from "./lib/boq/boqItemContract";
import {
  buildProjectRecord,
  projectClassificationLabel,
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
  applyGuidedProjectStageToModel,
  validateGuidedProjectContext,
} from "./lib/intelligence/guidedProjectStages";
import { buildGuidedScopeDescription } from "./lib/intelligence/guidedBoqPreparation";
import {
  generateConversationReportExcel,
  generateConversationReportPdf,
} from "./lib/intelligence/conversationReportExports";
import {
  applyIfProjectSessionCurrent,
  createProjectSessionKey,
} from "./lib/projectSession";

const DEFAULT_BOQ_STRUCTURE_ID = listBoqStructures()[0]?.id || "";
const PROJECT_DOCUMENT_INTAKE_ENABLED = false;

export default function Page() {
  const router = useRouter();
  const { user, loading, platformRole } = useAuth();

  const exportControlsRef = useRef(null);

  const [projectName, setProjectName] = useState("");
  const [area, setArea] = useState("");
  const [location, setLocation] = useState("");
  const [currency, setCurrency] = useState("R");

  const [boq, setBoq] = useState([]);
  const [globalMarginPercent, setGlobalMarginPercent] = useState("");
  const boqItemsRef = useRef(boq);
  const commitBoqItems = (nextItems) => {
    const resolvedItems = typeof nextItems === "function"
      ? nextItems(boqItemsRef.current)
      : nextItems;
    boqItemsRef.current = resolvedItems;
    setBoq(resolvedItems);
    return resolvedItems;
  };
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
  const [projectTypeOtherDescription, setProjectTypeOtherDescription] = useState("");
  const [buildingCategory, setBuildingCategory] = useState("");
  const [constructionMethod, setConstructionMethod] = useState("");
  const [constructionMethodOtherDescription, setConstructionMethodOtherDescription] = useState("");
  const [qualityLevel, setQualityLevel] = useState("");
  const [selectedBoqStructureId, setSelectedBoqStructureId] = useState("");
  const [generationFeedback, setGenerationFeedback] = useState("");
  const [scopeDescription, setScopeDescription] = useState("");
  const [scopeHandoffProvenance, setScopeHandoffProvenance] = useState(null);
  const [scopeSuggestions, setScopeSuggestions] = useState(null);
  const [isAnalyzingScope, setIsAnalyzingScope] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [documentSessionKey, setDocumentSessionKey] = useState(0);
  const [projectSessionIdentity, setProjectSessionIdentity] = useState(() =>
    createProjectSessionKey(null, 0)
  );
  const projectSessionIdentityRef = useRef(projectSessionIdentity);
  const updateProjectSessionIdentity = (projectId, sessionKey) => {
    const nextIdentity = createProjectSessionKey(projectId, sessionKey);
    projectSessionIdentityRef.current = nextIdentity;
    setProjectSessionIdentity(nextIdentity);
    return nextIdentity;
  };
  const getCurrentProjectSessionIdentity = useCallback(
    () => projectSessionIdentityRef.current,
    []
  );
  const [documentContext, setDocumentContext] = useState(() =>
    createEmptyDocumentContext(0)
  );

  const [projects, setProjects] = useState([]);
  const deepLinkedProjectRef = useRef("");
  const [projectsLoading, setProjectsLoading] = useState(false);
  const [projectLoadError, setProjectLoadError] = useState("");
  const [conversationEntries, setConversationEntries] = useState([]);
  const [activeConversationId, setActiveConversationId] = useState(null);
  const [conversationLoadError, setConversationLoadError] = useState("");
  const [logoutError, setLogoutError] = useState("");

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
    projectTypeOtherDescription,
    buildingCategory,
    constructionMethod,
    constructionMethodOtherDescription,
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
    setProjectsLoading(true);
    setProjectLoadError("");
    try {
      if (!user) {
        setProjects([]);
        return;
      }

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
      setProjects([]);
      setProjectLoadError("Saved projects could not be loaded. Check the connection or project access, then retry.");
    } finally {
      setProjectsLoading(false);
    }
  }, [user]);

  const loadConversations = useCallback(async () => {
    if (!user?.uid) {
      setConversationEntries([]);
      return;
    }
    setConversationLoadError("");
    try {
      const conversationQuery = query(
        collection(db, "conversations"),
        where("userId", "==", user.uid),
        orderBy("updatedAt", "desc"),
        limit(25)
      );
      const snapshot = await getDocs(conversationQuery);
      setConversationEntries(snapshot.docs.map((entry) => ({ id: entry.id, ...entry.data() })));
    } catch (loadError) {
      console.error(loadError);
      setConversationLoadError("Conversation history could not be loaded. Retry to check your saved conversations.");
    }
  }, [user]);

  const handleConversationSaved = useCallback((conversationId, activateConversation = true) => {
    if (activateConversation) setActiveConversationId(conversationId);
    loadConversations();
  }, [loadConversations]);

  const selectConversation = (conversationId) => {
    const selected = conversationEntries.find((entry) => entry.id === conversationId);
    if (selected?.projectId && selected.projectId !== activeProjectId) {
      const associatedProject = projects.find((project) => project.id === selected.projectId);
      if (associatedProject) {
        openProject(associatedProject);
      } else if (activeProjectId) {
        setConversationLoadError("This conversation is linked to a saved project that is not available in this workspace.");
        return;
      }
    }
    setConversationLoadError("");
    setActiveConversationId(conversationId);
  };

  const deleteConversation = async (conversationId) => {
    if (!user?.uid || !conversationId) return;
    const conversation = conversationEntries.find((entry) => entry.id === conversationId);
    if (!conversation || conversation.userId !== user.uid) return;
    if (!window.confirm(`Delete the conversation “${conversation.title || "Untitled conversation"}” and its messages? This cannot be undone.`)) return;
    try {
      const conversationRef = doc(db, "conversations", conversationId);
      const currentConversation = await getDoc(conversationRef);
      if (!currentConversation.exists() || currentConversation.data().userId !== user.uid) {
        throw new Error("Conversation ownership could not be verified.");
      }
      const messagesRef = collection(db, "conversations", conversationId, "messages");
      const messages = await getDocs(messagesRef);
      for (let start = 0; start < messages.docs.length; start += 450) {
        const batch = writeBatch(db);
        messages.docs.slice(start, start + 450).forEach((entry) => batch.delete(entry.ref));
        await batch.commit();
      }
      await deleteDoc(conversationRef);
      setConversationEntries((current) => current.filter((entry) => entry.id !== conversationId));
      if (activeConversationId === conversationId) setActiveConversationId(null);
    } catch (deleteError) {
      console.error(deleteError);
      setConversationLoadError("The conversation could not be deleted. Check your connection and try again.");
    }
  };

  const archiveProject = async (project) => {
    if (!user?.uid || !project?.id || project.userId !== user.uid) return;
    const isActive = project.id === activeProjectId;
    const detail = isActive
      ? " Its current workspace will close, while its conversations and commercial records remain available."
      : "";
    if (!window.confirm(`Archive saved project “${project.projectName || "Untitled project"}”?${detail} You can restore it later.`)) return;
    try {
      const projectRef = doc(db, "projects", project.id);
      const snapshot = await getDoc(projectRef);
      if (!snapshot.exists() || snapshot.data().userId !== user.uid || snapshot.data().archivedAt) {
        throw new Error("Project ownership could not be verified.");
      }
      await updateDoc(projectRef, { archivedAt: serverTimestamp() });
      setProjects((current) => current.map((entry) => entry.id === project.id
        ? { ...entry, archivedAt: new Date() }
        : entry));
      if (isActive) resetBOQ();
    } catch (deleteError) {
      console.error(deleteError);
      setProjectFeedback("The project could not be archived. Check your connection and try again.");
    }
  };

  const restoreArchivedProject = async (project) => {
    if (!user?.uid || !project?.id || project.userId !== user.uid) return;
    try {
      const projectRef = doc(db, "projects", project.id);
      const snapshot = await getDoc(projectRef);
      if (!snapshot.exists() || snapshot.data().userId !== user.uid || !snapshot.data().archivedAt) {
        throw new Error("Project ownership could not be verified.");
      }
      await updateDoc(projectRef, { archivedAt: null });
      setProjects((current) => current.map((entry) => entry.id === project.id
        ? { ...entry, archivedAt: null }
        : entry));
    } catch (restoreError) {
      console.error(restoreError);
      setProjectFeedback("The project could not be restored. Check your connection and try again.");
    }
  };

  const handleLogout = async () => {
    setLogoutError("");
    try {
      await logoutUser();
      router.push("/login");
    } catch {
      setLogoutError("Unable to log out right now. Please try again.");
    }
  };

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.push("/login");
      } else {
        queueMicrotask(() => {
          loadProjects();
          loadConversations();
        });
      }
    }
  }, [loading, user, router, loadProjects, loadConversations]);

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
    const structureId = selectedBoqStructureId || DEFAULT_BOQ_STRUCTURE_ID;
    if (!structureId) {
      setGenerationFeedback("No registered BOQ structure is available for generation.");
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
        projectTypeOtherDescription,
        buildingCategory,
        constructionMethod,
        constructionMethodOtherDescription,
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
              projectTypeOtherDescription,
              buildingCategory,
              constructionMethod,
              constructionMethodOtherDescription,
              qualityLevel,
              intelligenceAnalysis: analysis,
              structureId,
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
            try {
              const mergedItems = mergeGeneratedBoqItems(
                boqItemsRef.current,
                generatedItems
              );
              commitBoqItems(mergedItems);
            } catch (limitError) {
              setGenerationFeedback(
                limitError instanceof Error
                  ? limitError.message
                  : `The generated BOQ exceeds the ${MAX_BOQ_LINE_ITEMS}-item limit. No items were added.`
              );
              return;
            }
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
    const items = ensureBoqItemIds(boqItemsRef.current);
    const updated = items.map((item, itemIndex) =>
      itemIndex === index
        ? updateBoqItem(
            item,
            typeof field === "object" ? field : { [field]: value }
          )
        : item
    );

    commitBoqItems(calculateBoqTotals(updated).items);
  };

  const applyGlobalMargin = (reapply) => {
    if (!getEditableWorkflow()) return;
    const result = applyGlobalBoqMargin(ensureBoqItemIds(boqItemsRef.current), globalMarginPercent);
    if (!result.valid) {
      setBoqWorkflowFeedback("Enter a valid margin from 0% up to (but not including) 100%.");
      return;
    }
    commitBoqItems(result.items);
    setBoqWorkflowFeedback(`${reapply ? "Global margin reapplied" : "Global margin applied"} to ${result.applied} eligible item${result.applied === 1 ? "" : "s"}; ${result.skipped} skipped. Save the project to preserve changes.`);
  };

  const addItem = () => {
    if (!getEditableWorkflow()) return;
    if (boqItemsRef.current.length >= MAX_BOQ_LINE_ITEMS) {
      setBoqWorkflowFeedback(BOQ_LINE_ITEM_LIMIT_MESSAGE);
      return false;
    }
    commitBoqItems(calculateBoqTotals([
      ...boqItemsRef.current,
      createBoqItem({
        id: createBoqIdentifier("line"),
        name: "",
        qty: "",
        unit: "item",
        pricingBasis: "unresolved",
      }),
    ]).items);
    return true;
  };

  const addCatalogueItem = (itemId) => {
    if (!getEditableWorkflow()) return false;
    const result = addSouthAfricanCatalogueItem(boqItemsRef.current, itemId);
    if (result.reason === "line-item-limit") {
      setBoqWorkflowFeedback(result.message || BOQ_LINE_ITEM_LIMIT_MESSAGE);
      return "limit";
    }
    if (result.added) commitBoqItems(calculateBoqTotals(ensureBoqItemIds(result.items)).items);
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

  const startGuidedBoqHandoff = ({
    sessionContext,
    constructionSelections,
    rateChoice,
  }) => {
    if (saveInProgressRef.current) {
      return { ok: false, message: "The project is being saved. Please try the BOQ handoff again shortly." };
    }
    if (!canEditBoq) {
      return { ok: false, message: "Select or create the current draft before preparing BOQ suggestions." };
    }
    const currentVersionId = selectedVersionIdRef.current === "current"
      ? boqLifecycleRef.current?.currentVersion?.id || "current"
      : selectedVersionIdRef.current;
    const contextCheck = validateGuidedProjectContext({
      sessionContext,
      projectIdentity: activeProjectId,
      projectSessionId: getCurrentProjectSessionIdentity(),
      boqVersionId: currentVersionId,
      historicalVersionSelected: selectedVersionIdRef.current !== "current",
      workflowStatus: boqLifecycleRef.current?.currentVersion?.status || null,
    });
    if (!contextCheck.ok) return contextCheck;
    const conflict = getBoqTaskConflict(
      unresolvedProjectConflictsRef.current,
      "guided BOQ generation"
    );
    if (conflict) return { ok: false, message: conflict.message };
    const categories = constructionSelections?.categories || [];
    if (!categories.some(({ status }) => status === "included")) {
      return { ok: false, message: "Select at least one construction category before preparing a BOQ. You can revise the category review card." };
    }

    const guidedScope = buildGuidedScopeDescription(constructionSelections);
    const existingScope = scopeDescription.trim();
    const combinedScope = [
      existingScope ? `Previously recorded scope (retained):\n${existingScope}` : "",
      "Guided categories confirmed by the user:",
      guidedScope,
    ].filter(Boolean).join("\n\n");
    const currentScopeProvenance = scopeHandoffProvenance;
    setScopeDescription(combinedScope);
    setScopeHandoffProvenance({
      value: combinedScope,
      source: "guided-preparation-and-existing-project-scope",
      sourceReference: sessionContext.projectSessionId,
      message: currentScopeProvenance?.message || null,
      userConfirmationStatus: "confirmed-by-user",
      verificationStatus: "not-independently-verified",
      existingScopeRetained: existingScope,
    });
    const scopeResult = analyzeScope({
      scopeDescription: combinedScope,
      projectContext: {
        projectName,
        area,
        location,
        projectType,
        projectTypeOtherDescription,
        buildingCategory,
        constructionMethod,
        constructionMethodOtherDescription,
        qualityLevel,
      },
      existingItems: boqItemsRef.current,
    });
    if (!scopeResult) {
      return { ok: false, message: "The scope assessment could not be prepared. Resolve the project scope issue and try again." };
    }
    setBoqWorkflowFeedback(
      scopeResult.suggestions.length > 0
        ? `${scopeResult.suggestions.length} provisional catalogue suggestion${scopeResult.suggestions.length === 1 ? " is" : "s are"} ready for review. No BOQ rows, quantities, or rates were added. Select only the work you confirm in the workspace.`
        : "No catalogue items matched the selected scope rules. The existing BOQ is unchanged; you can describe more specific work or add items manually in the workspace."
    );
    if (rateChoice === "supported-rates") {
      setRequestFeedback("No supported verified benchmark rates are available for this guided catalogue selection. Items remain unpriced until you provide and review pricing inputs.");
    }
    openBoqWorkspace();
    return {
      ok: true,
      message: scopeResult.suggestions.length > 0
        ? `The existing scope assessment prepared ${scopeResult.suggestions.length} provisional catalogue suggestions. Review and select them in the BOQ workspace; no rows were added automatically.`
        : "The existing scope assessment found no catalogue matches. The BOQ workspace is open and existing project data was left unchanged.",
    };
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
    let items = boqItemsRef.current;
    let added = 0;
    let skipped = 0;
    for (const suggestion of suggestions) {
      const result = addSouthAfricanCatalogueItem(items, suggestion.item.id, {
        description: suggestion.description,
        quantity: suggestion.quantity,
        quantitySource: suggestion.quantitySource,
        scopeSuggestion: suggestion,
      });
      if (result.reason === "line-item-limit") {
        setBoqWorkflowFeedback(BOQ_LINE_ITEM_LIMIT_MESSAGE);
        return { added: 0, skipped: suggestions.length, limitReached: true };
      }
      items = result.items;
      if (result.added) added += 1;
      else skipped += 1;
    }
    commitBoqItems(calculateBoqTotals(ensureBoqItemIds(items)).items);
    return { added, skipped };
  };

  const addPricingRequest = () => {
    if (!getEditableWorkflow()) return;
    if (boqItemsRef.current.length >= MAX_BOQ_LINE_ITEMS) {
      setRequestFeedback(BOQ_LINE_ITEM_LIMIT_MESSAGE);
      return;
    }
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

    commitBoqItems(calculateBoqTotals([...boqItemsRef.current, item]).items);
    setRequestFeedback(
      `Added "${request.description}" to the BOQ. Pricing is still required.`
    );
    setRequestDescription("");
    setRequestQuantity("");
    setRequestUnit("");
  };

  const deleteItem = (index) => {
    if (!getEditableWorkflow()) return;
    const updated = ensureBoqItemIds(boqItemsRef.current).filter((_, i) => i !== index);
    commitBoqItems(updated);
  };

  const applyConversationalBoqProposal = (proposal) => {
    const reject = (message) => {
      setBoqWorkflowFeedback(message);
      return false;
    };
    if (saveInProgressRef.current) return reject("The project is being saved. Review and confirm this BOQ change again shortly.");
    if (proposal?.projectSessionId !== getCurrentProjectSessionIdentity() || proposal?.projectId !== (activeProjectId || null)) {
      return reject("The project changed after this proposal was prepared. Request the BOQ action again for the active project.");
    }
    const currentWorkflowContextId = selectedVersionIdRef.current === "current"
      ? boqLifecycleRef.current?.currentVersion?.id || "current"
      : selectedVersionIdRef.current;
    if (proposal.workflowContextId !== currentWorkflowContextId || selectedVersionIdRef.current !== "current") {
      return reject("The BOQ version changed or is read-only. Request the action again for the current draft.");
    }
    const conflict = getBoqTaskConflict(unresolvedProjectConflictsRef.current, "conversational BOQ changes");
    if (conflict) return reject(conflict.message);
    if (!getEditableWorkflow()) return false;
    const items = ensureBoqItemIds(boqItemsRef.current);
    if (proposal?.kind === "add-catalogue-item") {
      if (items.some((item) => item.catalogueItemId === proposal.catalogueItemId)) {
        return reject("That catalogue item is already in the BOQ. No duplicate was added.");
      }
      const result = addSouthAfricanCatalogueItem(items, proposal.catalogueItemId);
      if (result.reason === "line-item-limit") return reject(result.message || BOQ_LINE_ITEM_LIMIT_MESSAGE);
      if (!result.added) return reject("The catalogue item could not be added. The BOQ was not changed.");
      commitBoqItems(calculateBoqTotals(ensureBoqItemIds(result.items)).items);
      setBoqWorkflowFeedback("Confirmed catalogue item added with quantity and rate unresolved. Save the project to persist it.");
      return true;
    }
    const index = items.findIndex((item) => item.id === proposal.itemId);
    const current = items[index];
    const snapshot = proposal.snapshot;
    if (!current || !snapshot || ["id", "name", "qty", "unit", "manualRate", "pricingBasis"].some((field) => current[field] !== snapshot[field])) {
      return reject("That BOQ item changed after the proposal was prepared. Review the current row and request the change again.");
    }
    let updated;
    if (proposal.kind === "delete") {
      updated = items.filter((item) => item.id !== proposal.itemId);
    } else if (proposal.kind === "analysed-rate") {
      const currencyKey = (value) => String(value || "").trim().toUpperCase().replace(/^ZAR$/, "R");
      const unitKey = (value) => String(value || "").toLowerCase().replace(/\s/g, "").replace(/^(?:sqm|m2|squaremetres?|squaremeters?)$/, "m²").replace(/^(?:cum|m3|cubicmetres?|cubicmeters?)$/, "m³").replace(/^(?:each|no|nr|pcs?)$/, "each");
      if (proposal.rateAnalysisStatus !== "calculated" || !Number.isFinite(proposal.rate) || proposal.rate < 0 || unitKey(proposal.unit) !== unitKey(current.unit) || currencyKey(proposal.currency) !== currencyKey(currency)) {
        return reject("The analysed rate is incomplete or its unit/currency does not match the BOQ item. No change was made.");
      }
      updated = items.map((item) => item.id === proposal.itemId
        ? updateBoqItem(item, {
            pricingBasis: "manual",
            manualRate: proposal.rate,
            rateSource: { kind: "deterministic-rate-analysis", verificationStatus: "user-supplied components; not independently verified", acceptedByUser: true, currency: proposal.currency, unit: proposal.unit },
          })
        : item);
    } else if (proposal.kind === "update" && ["name", "qty", "unit"].includes(proposal.field)) {
      const changes = proposal.changes || { [proposal.field]: proposal.value };
      if (Object.keys(changes).some((field) => !["name", "qty", "unit"].includes(field)) ||
          (changes.qty !== undefined && (!Number.isFinite(changes.qty) || changes.qty < 0)) ||
          (changes.unit !== undefined && (!String(changes.unit).trim() || current.pricingBasis !== "unresolved" || current.manualRate !== undefined || current.rate !== undefined))) {
        return reject("The proposed quantity or unit is invalid, or changing the unit would detach an existing manual rate. No change was made.");
      }
      updated = items.map((item) => item.id === proposal.itemId
        ? updateBoqItem(item, changes)
        : item);
    } else {
      return reject("This conversational BOQ action is not supported. No change was made.");
    }
    commitBoqItems(calculateBoqTotals(updated).items);
    setBoqWorkflowFeedback("Confirmed BOQ change applied to the current draft. Save the project to persist it.");
    return true;
  };

  const moveItem = (index, offset) => {
    if (!getEditableWorkflow()) return;
    const items = ensureBoqItemIds(boqItemsRef.current);
    const targetIndex = index + offset;
    if (targetIndex < 0 || targetIndex >= items.length) return;
    commitBoqItems(calculateBoqTotals(
      reorderBoqItems(items, index, targetIndex)
    ).items);
  };

  const resetBOQ = () => {
    const nextDocumentSessionKey = documentSessionKey + 1;
    updateProjectSessionIdentity(
      null,
      nextDocumentSessionKey
    );
    setActiveProjectId(null);
    setActiveConversationId(null);
    setGlobalMarginPercent("");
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
    setProjectTypeOtherDescription("");
    setBuildingCategory("");
    setConstructionMethod("");
    setConstructionMethodOtherDescription("");
    setQualityLevel("");
    commitBoqItems([]);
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

  const getBoqExportContext = (scope = "visible", selectedIds = []) =>
    filterBoqExportSnapshot(createBoqExportSnapshot({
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
    }), scope, selectedIds);

  const projectBriefAvailable = Boolean(
    selectedVersionId === "current" &&
    currentIssuedVersion &&
    boqLifecycle?.currentVersion.status === "issued" &&
    currentIssuedVersion.projectId === activeProjectId
  );

  const getProjectBriefExportContext = () => {
    if (!projectBriefAvailable || !currentIssuedVersion) return null;
    return {
      type: "project-brief-snapshot",
      documentTitle: "Project Brief",
      projectId: currentIssuedVersion.projectId,
      version: {
        id: currentIssuedVersion.id,
        number: currentIssuedVersion.number,
        status: currentIssuedVersion.status,
        issuedAt: currentIssuedVersion.issuedAt,
        projectId: currentIssuedVersion.projectId,
      },
      projectSnapshot: currentIssuedVersion.projectSnapshot,
      sections: currentIssuedVersion.sections,
      items: currentIssuedVersion.items,
      projectInformationConflicts: currentIssuedVersion.projectInformationConflicts || [],
    };
  };

  const exportPDF = (exportRequest = null) => {
    if (exportRequest?.type === "project-brief-snapshot") {
      return generateProjectBriefPdf(exportRequest);
    }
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

    const presentation = exportRequest?.pdfPresentation || "internal";
    const pdfPresentation = buildBoqPdfPresentation({
      items,
      sections: snapshot.sections || [],
      currency: exportCurrency,
      presentation,
    });
    const financialSummary = summarizeBoqFinancials(items);
    const doc = new jsPDF(presentation === "internal" ? "landscape" : "portrait");

    doc.setFontSize(18);
    doc.text(`Thapello AI - BOQ ${pdfPresentation.title}`, 14, 20);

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
    doc.text(snapshot.version?.exportLabel || `Export scope: ${snapshot.exportScopeLabel || "All visible / active items"}`, 14, 70);

    const conflictRows = presentation === "external"
      ? []
      : snapshot.projectInformationConflicts.map((conflict) => [
      conflict.field,
      (conflict.values || [])
        .map(({ value, sourceReference }) =>
          `${value}${sourceReference ? ` (${sourceReference})` : ""}`
        )
        .join(" / "),
      ]);
    let tableStart = 77;
    if (conflictRows.length > 0) {
      autoTable(doc, {
        startY: tableStart,
        head: [["Unresolved project information", "Disputed values and references"]],
        body: conflictRows,
      });
      tableStart = doc.lastAutoTable.finalY + 6;
    }

    autoTable(doc, {
      startY: tableStart,
      head: [pdfPresentation.headers],
      body: pdfPresentation.rows,
      styles: {
        font: "helvetica",
        fontSize: presentation === "internal" ? 5.4 : 8,
        cellPadding: presentation === "internal" ? 1.5 : 2.3,
        overflow: "linebreak",
      },
      horizontalPageBreak: presentation === "internal",
      horizontalPageBreakRepeat: [0, 2],
    });

    const formatSummary = (value) =>
      value && Number.isFinite(value.amount)
        ? `${exportCurrency}${value.amount.toFixed(2)}${value.status === "partial" ? " (partial / provisional)" : value.status === "provisional" ? " (provisional)" : ""}`
        : "Not available";
    const financialRows = presentation === "internal"
      ? [
          ["Total material cost", formatSummary(financialSummary.materialCost)],
          ["Total labour cost", formatSummary(financialSummary.labourCost)],
          ["Total other cost", formatSummary(financialSummary.otherCost)],
          ["Total margin", formatSummary(financialSummary.margin)],
          ["Total manual-rate amount (before margin)", formatSummary(financialSummary.manualRateAmount)],
          ["Total excluding VAT", formatSummary(financialSummary.excludingVat)],
          [`Total VAT (${financialSummary.vatRatePercent}%)`, financialSummary.vatConfigured ? formatSummary({ amount: financialSummary.vatAmount, status: financialSummary.excludingVat.status }) : "Not configured"],
          ["Total including VAT", financialSummary.vatConfigured ? formatSummary(financialSummary.includingVat) : "Not calculated — VAT not configured"],
        ]
      : [
          ["Total excluding VAT", formatSummary(financialSummary.excludingVat)],
          [`Total VAT (${financialSummary.vatRatePercent}%)`, financialSummary.vatConfigured ? formatSummary({ amount: financialSummary.vatAmount, status: financialSummary.excludingVat.status }) : "Not configured"],
          ["Total including VAT", financialSummary.vatConfigured ? formatSummary(financialSummary.includingVat) : "Not calculated — VAT not configured"],
        ];
    autoTable(doc, {
      startY: doc.lastAutoTable.finalY + 5,
      head: [["Financial summary", "Amount"]],
      body: financialRows,
      theme: "plain",
      styles: { font: "helvetica", fontSize: 9, fontStyle: "bold" },
      columnStyles: { 1: { halign: "right" } },
    });
    if (presentation === "internal" && financialSummary.outstandingItems.length > 0) {
      autoTable(doc, {
        startY: doc.lastAutoTable.finalY + 5,
        head: [["Row", "Item", "Status"]],
        body: financialSummary.outstandingItems.map((item) => [
          item.index + 1,
          item.name,
          item.classification,
        ]),
      });
    }

    return {
      filename: pdfPresentation.filename,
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

    const workbookData = buildProfessionalBoqWorkbook(snapshot, {
      presentation: exportRequest?.excelPresentation || "internal",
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
    projectTypeOtherDescription,
    buildingCategory,
    constructionMethod,
    constructionMethodOtherDescription,
    qualityLevel,
    selectedBoqStructureId,
    scopeDescription,
    scopeProvenance: scopeHandoffProvenance,
    intelligenceAnalysis: analyzeProjectProfile({
      projectType,
      projectTypeOtherDescription,
      buildingCategory,
      constructionMethod,
      constructionMethodOtherDescription,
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
      commitBoqItems(projectRecord.boq);
      commitBoqLifecycle(projectRecord.boqWorkflow || null);

      if (activeConversationId && result.id) {
        try {
          const conversationRef = doc(db, "conversations", activeConversationId);
          const conversationSnapshot = await getDoc(conversationRef);
          if (
            conversationSnapshot.exists() &&
            conversationSnapshot.data().userId === user.uid &&
            conversationSnapshot.data().projectId == null
          ) {
            await updateDoc(conversationRef, {
              projectId: result.id,
              updatedAt: serverTimestamp(),
            });
            await loadConversations();
          }
        } catch (linkError) {
          console.error(linkError);
          setConversationLoadError("The project was saved, but its conversation could not be linked to the project.");
        }
      }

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

  const applyGuidedProjectStage = ({ sessionContext, stageId, questions }) => {
    if (saveInProgressRef.current) {
      return { ok: false, message: "The project is being saved. Please try confirming this step again in a moment." };
    }
    const currentVersionId = selectedVersionIdRef.current === "current"
      ? boqLifecycleRef.current?.currentVersion?.id || "current"
      : selectedVersionIdRef.current;
    const contextCheck = validateGuidedProjectContext({
      sessionContext,
      projectIdentity: activeProjectId,
      projectSessionId: getCurrentProjectSessionIdentity(),
      boqVersionId: currentVersionId,
      historicalVersionSelected: selectedVersionIdRef.current !== "current",
      workflowStatus: boqLifecycleRef.current?.currentVersion?.status || null,
    });
    if (!contextCheck.ok) return contextCheck;

    const confirmedFields = questions
      .filter((question) => ["confirmed-by-user", "unknown"].includes(question.status))
      .map(({ id }) => id);
    const unresolvedConflict = unresolvedProjectConflictsRef.current.find(
      ({ field }) => confirmedFields.includes(field)
    );
    if (unresolvedConflict) {
      return {
        ok: false,
        message: `There is conflicting information about ${unresolvedConflict.field}. Resolve it in the conversation before applying this step.`,
      };
    }

    const currentProjectValues = {
      projectName,
      location,
      area,
      currency,
      projectType,
      projectTypeOtherDescription,
      buildingCategory,
      constructionMethod,
      constructionMethodOtherDescription,
      qualityLevel,
      selectedBoqStructureId,
      scopeDescription,
    };
    const result = applyGuidedProjectStageToModel({
      project: currentProjectValues,
      expectedProjectValues: sessionContext.projectValues,
      stageId,
      questions,
      hasProjectIdentity: Boolean(activeProjectId),
    });
    if (!result.ok) return result;

    for (const field of result.updatedFields) {
      if (field === "projectName") setProjectName(result.project.projectName);
      if (field === "location") setLocation(result.project.location);
      if (field === "area") setArea(result.project.area);
      if (field === "currency") setCurrency(result.project.currency);
      if (field === "projectType") setProjectType(result.project.projectType);
      if (field === "buildingCategory") setBuildingCategory(result.project.buildingCategory);
      if (field === "constructionMethod") setConstructionMethod(result.project.constructionMethod);
      if (field === "qualityLevel") setQualityLevel(result.project.qualityLevel);
    }
    setProjectFeedback(
      activeProjectId
        ? "Guided project information updated in this workspace. Use Save changes to persist it."
        : "Guided project information added to this draft. Save the project when you are ready."
    );
    return {
      ok: true,
      projectValues: result.project,
      confirmedValues: result.updates,
    };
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
        commitBoqItems(calculateBoqTotals(nextItems).items);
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
          projectTypeOtherDescription,
          buildingCategory,
          constructionMethod,
          constructionMethodOtherDescription,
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
    updateProjectSessionIdentity(
      nextProjectId,
      nextDocumentSessionKey
    );
    setActiveProjectId(nextProjectId);
    setActiveConversationId(null);
    setGlobalMarginPercent("");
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
    setProjectTypeOtherDescription(restored.projectTypeOtherDescription ?? "");
    setBuildingCategory(restored.buildingCategory ?? "");
    setConstructionMethod(restored.constructionMethod ?? "");
    setConstructionMethodOtherDescription(restored.constructionMethodOtherDescription ?? "");
    setQualityLevel(restored.qualityLevel ?? "");
    setSelectedBoqStructureId(restored.selectedBoqStructureId);
    commitBoqItems(restored.boq);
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
  const openProjectRef = useRef(openProject);
  useEffect(() => { openProjectRef.current = openProject; });

  useEffect(() => {
    if (!projects.length || typeof window === "undefined") return;
    const requestedId = new URLSearchParams(window.location.search).get("projectId") || "";
    if (!requestedId || deepLinkedProjectRef.current === requestedId) return;
    const project = projects.find((entry) => entry.id === requestedId);
    if (!project) return;
    deepLinkedProjectRef.current = requestedId;
    openProjectRef.current(project);
  }, [projects]);

  if (loading || !user) {
    return (
      <div className="loading-screen">
        <ThapelloLogo variant="symbol" className="loading-screen__logo" />
        <span>Loading workspace</span>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-header__brand">
          <ThapelloLogo variant="symbol" className="app-header__logo" />
          <div>
            <strong>Thapello</strong>
            <span>Cost intelligence workspace</span>
          </div>
        </div>
        <div className="app-header__project">
          <span>Current project</span>
          <strong>{projectName || "Untitled project"}</strong>
          <small>{projectClassificationLabel(projectType, projectTypeOtherDescription) || "Project type pending"} · {area ? `${area} m²` : "Area pending"}</small>
        </div>
        <ThemeToggle />
        <Link href="/commercial" className="app-header__commercial-link">Commercial</Link>
        <Link href="/payment-certificates" className="app-header__commercial-link">Payment certificates</Link>
        <Link href="/cost-reporting" className="app-header__commercial-link">Cost reporting</Link>
        {platformRole === PLATFORM_ROLES.ADMIN || platformRole === PLATFORM_ROLES.SUPER_ADMIN
          ? <Link href="/admin" className="app-header__commercial-link">Administration</Link>
          : null}
      </header>

      <div className="app-content-layout">
      <WorkspaceSidebar
        conversations={conversationEntries}
        activeConversationId={activeConversationId}
        conversationLoadError={conversationLoadError}
        projects={projects.filter((project) => !project.archivedAt)}
        archivedProjects={projects.filter((project) => Boolean(project.archivedAt))}
        activeProjectId={activeProjectId}
        projectLoadError={projectLoadError}
        projectsLoading={projectsLoading}
        onSelectConversation={selectConversation}
        onNewConversation={() => setActiveConversationId(null)}
        onDeleteConversation={deleteConversation}
        onRetryConversations={loadConversations}
        onOpenProject={openProject}
        onArchiveProject={archiveProject}
        onRestoreProject={restoreArchivedProject}
        onRetryProjects={loadProjects}
        onLogout={handleLogout}
        logoutError={logoutError}
      />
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
          authenticatedUser={user}
          activeConversationId={activeConversationId}
          onConversationSaved={handleConversationSaved}
          projectId={activeProjectId}
          projectContext={displayedProjectContext}
          existingItems={displayedBoq}
          existingSections={displayedSections}
          workflowContextId={selectedVersionId === "current"
            ? boqLifecycle?.currentVersion?.id || "current"
            : selectedVersionId}
          documentContext={documentContext}
          onRequestExport={requestConversationExport}
          onConversationContextChange={updateConversationContext}
          onConversationEntriesChange={setConversationEntries}
          onOpenBoqWorkspace={openBoqWorkspace}
          onHandoffConfirmedScope={handleBoqScopeHandoff}
          onGuidedProjectStageConfirmed={applyGuidedProjectStage}
          onGuidedBoqHandoff={startGuidedBoqHandoff}
          onApplyBoqProposal={applyConversationalBoqProposal}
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
              projectTypeOtherDescription={projectTypeOtherDescription}
              setProjectTypeOtherDescription={setProjectTypeOtherDescription}
              buildingCategory={buildingCategory}
              setBuildingCategory={setBuildingCategory}
              constructionMethod={constructionMethod}
              setConstructionMethod={setConstructionMethod}
              constructionMethodOtherDescription={constructionMethodOtherDescription}
              setConstructionMethodOtherDescription={setConstructionMethodOtherDescription}
              qualityLevel={qualityLevel}
              setQualityLevel={setQualityLevel}
            />
            <IntelligencePreviewPanel
              analysis={analyzeProjectProfile({
                projectType,
                projectTypeOtherDescription,
                buildingCategory,
                constructionMethod,
                constructionMethodOtherDescription,
                qualityLevel,
              })}
            />
          </div>
        </div>
      </section>

      {PROJECT_DOCUMENT_INTAKE_ENABLED && <ProjectDocumentIntake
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
          projectTypeOtherDescription,
          buildingCategory,
          constructionMethod,
          constructionMethodOtherDescription,
          qualityLevel,
          scopeDescription,
          scopeProvenance: scopeHandoffProvenance,
        }}
      />}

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
                projectTypeOtherDescription,
                buildingCategory,
                constructionMethod,
                constructionMethodOtherDescription,
                qualityLevel,
              }}
              onAddSuggestions={addScopeSuggestions}
              onScopeChange={changeScopeDescription}
              scopeDescription={scopeDescription}
              scopeProvenance={scopeHandoffProvenance}
              suggestionsResult={scopeSuggestions}
              onAnalyzeScope={analyzeScope}
              isAnalyzing={isAnalyzingScope}
              maxItemsReached={boq.length >= MAX_BOQ_LINE_ITEMS}
            />
          </fieldset>

          <SouthAfricanCatalogueBrowser
            onAddItem={addCatalogueItem}
            maxItemsReached={boq.length >= MAX_BOQ_LINE_ITEMS}
          />

          <PricingRequestForm
            description={requestDescription}
            quantity={requestQuantity}
            unit={requestUnit}
            setDescription={setRequestDescription}
            setQuantity={setRequestQuantity}
            setUnit={setRequestUnit}
            addPricingRequest={addPricingRequest}
            maxItemsReached={boq.length >= MAX_BOQ_LINE_ITEMS}
          />

          {canEditBoq && boqLifecycle?.currentVersion?.status === "draft" && <BoqSectionManager sections={displayedSections} onAddSection={addBoqSection} />}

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
              projectTypeOtherDescription: displayedProjectContext.projectTypeOtherDescription,
              buildingCategory: displayedProjectContext.buildingCategory,
              constructionMethod: displayedProjectContext.constructionMethod,
              constructionMethodOtherDescription: displayedProjectContext.constructionMethodOtherDescription,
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
            maxItemsReached={boq.length >= MAX_BOQ_LINE_ITEMS}
            globalMarginPercent={globalMarginPercent}
            onGlobalMarginChange={setGlobalMarginPercent}
            onApplyGlobalMargin={applyGlobalMargin}
            onSetHidden={(index, hidden) => updateItem(index, "hidden", hidden)}
          />
        </fieldset>

        {displayedBoq.length > 0 && (
          <BoqFinancialSummary
            items={displayedBoq}
            currency={displayedProjectContext.currency || currency}
          />
        )}

        <ExportControls
          ref={exportControlsRef}
          exportPDF={exportPDF}
          exportExcel={exportExcel}
          getExportRequestContext={getBoqExportContext}
          canExportProjectBrief={projectBriefAvailable}
          getProjectBriefExportContext={getProjectBriefExportContext}
        />
      </details>

      </main>
      </div>
    </div>
  );
}
