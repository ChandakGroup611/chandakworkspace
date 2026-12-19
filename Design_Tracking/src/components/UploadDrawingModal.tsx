"use client";

import React, { useState, useRef, useEffect } from "react";
import { DesignDiscipline, DrawingItem } from "../types";
import { DesignMasterStore } from "../services/designMasterStore";
import { 
  Upload, 
  FileText, 
  Building2, 
  Tag, 
  Save, 
  Eye, 
  Download, 
  Trash2, 
  Paperclip,
  CheckCircle2,
  AlertCircle,
  Pencil,
  ChevronLeft,
  ChevronRight
} from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import { RecordModeProvider, RecordFieldset, type RecordMode } from "@/components/ui/record";
import { TransactionFormLayout } from "./DesignTransactionLayout";
import { AppCard, AppCardContent, AppCardHeader, AppCardTitle } from "@/components/ui/AppCard";
import { toast } from "react-toastify";
import { fetchDmacSetupAction, defineBuildingFloorsAction, submitNewDrawingAction, submitDrawingRevisionAction, scheduleRecurringFloorDrawingsAction, fetchPendingScheduledDrawingsAction, type DmacSetup, type PendingScheduledDrawingItem } from "@/lib/actions/dmac-drawings";
import { designDate } from "../utils/designDate";
import { todayIST } from "@/lib/utils/date-utils";

export interface UploadDrawingPrefill {
  projectId?: string;
  projectName?: string;
  packageName?: string;
  subPackage?: string;
  consultant?: string;
  referenceNumber?: string;
  title?: string;
  drawingId?: string;
}

interface UploadDrawingModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Called with the new drawing's register id once it is registered (and R0 submitted). */
  onDrawingUploaded: (drawingRef: string) => void;
  /** Record standard: the saved drawing, for view / edit in this same form. */
  drawing?: DrawingItem | null;
  /** create (default) · view (read-only) · edit (details only; file and revision change through Review) */
  recordMode?: RecordMode;
  onDrawingUpdated?: (drawing: DrawingItem) => void | Promise<{ success: boolean; error?: string } | void>;
  /** View mode: switch to edit. */
  onEdit?: () => void;
  /** View / edit mode: open the attached source file. */
  onOpenFile?: (drawing: DrawingItem) => void;
  /** Optional initial values when launching upload from Expected Deliverables or Matrix. */
  initialPrefill?: UploadDrawingPrefill | null;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

const MAX_DRAWING_BYTES = 28 * 1024 * 1024;
const ALLOWED_SHEET_EXTS = new Set(["pdf", "dwg", "dxf", "zip", "png", "jpg", "jpeg", "tif", "tiff"]);
const ALLOWED_CAD_EXTS = new Set(["dwg", "dxf", "zip"]);

/** Normalize package / discipline / category names across Design Masters & DMAC departments. */
function normalizeCategoryKey(raw?: string | null): string {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return "";
  if (s === "arc" || s === "arch" || s.startsWith("architect")) return "architecture";
  if (s === "str" || s === "stru" || s.startsWith("structur")) return "structural";
  if (s === "mep" || s.startsWith("mepf")) return "mep";
  if (s === "ele" || s.startsWith("electrical")) return "electrical";
  if (s === "plb" || s.startsWith("plumbing")) return "plumbing";
  if (s === "hvac" || s.startsWith("hvac")) return "hvac";
  if (s === "fire" || s.includes("fire")) return "fire";
  if (s === "int" || s.startsWith("interior")) return "interior";
  if (s === "lnd" || s === "land" || s.startsWith("landscape")) return "landscape";
  if (s === "civ" || s === "civi" || s.startsWith("civil")) return "civil";
  if (s === "fac" || s === "facd" || s.includes("facade") || s.includes("façade")) return "facade";
  if (s === "geo" || s === "geot" || s.startsWith("geotech")) return "geotechnical";
  if (s === "env" || s === "envi" || s.startsWith("environ")) return "environmental";
  if (s === "traf" || s.startsWith("traffic")) return "traffic";
  if (s === "bim" || s.startsWith("bim")) return "bim";
  if (s === "spec" || s.startsWith("specialist")) return "specialist";
  if (s === "fin" || s === "fini" || s.startsWith("finishing")) return "finishing";
  if (s === "lege" || s.startsWith("legend")) return "legend";
  return s;
}

/** Month-end safe YYYY-MM-DD month addition for recurring Drawing Track schedules. */
function addMonthsIso(yyyyMmDd: string, monthsToAdd: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(yyyyMmDd);
  if (!m) {
    const dt = new Date();
    dt.setMonth(dt.getMonth() + monthsToAdd);
    return dt.toISOString().split("T")[0];
  }
  const year = parseInt(m[1], 10);
  const month = parseInt(m[2], 10) - 1 + monthsToAdd;
  const day = parseInt(m[3], 10);
  const target = new Date(Date.UTC(year, month, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.toISOString().split("T")[0];
}

export const UploadDrawingModal: React.FC<UploadDrawingModalProps> = ({
  isOpen,
  onClose,
  onDrawingUploaded,
  drawing = null,
  recordMode = "create",
  onDrawingUpdated,
  onEdit,
  onOpenFile,
  initialPrefill = null
}) => {
  const [masterState, setMasterState] = useState(() => DesignMasterStore.getState());
  useEffect(() => {
    const unsub = DesignMasterStore.subscribe(() => setMasterState({ ...DesignMasterStore.getState() }));
    return unsub;
  }, []);
  const projects = React.useMemo(
    () => DesignMasterStore.getUserAccessibleProjects(),
    [masterState.projects, masterState.userAccessList]
  );
  const d = recordMode === "create" ? null : drawing;
  const isCreate = recordMode === "create";
  const [code, setCode] = useState(d?.code || "");
  const [referenceNumber, setReferenceNumber] = useState(d?.referenceNumber || initialPrefill?.referenceNumber || "");
  const [title, setTitle] = useState(d?.title || initialPrefill?.title || "");
  const [discipline, setDiscipline] = useState<DesignDiscipline>((d?.discipline as DesignDiscipline) || "Architectural");
  const [project, setProject] = useState(d?.project || initialPrefill?.projectName || projects[0]?.name || "");
  const [revision, setRevision] = useState(d?.revision || "R0");
  const [consultant, setConsultant] = useState(d?.consultant || initialPrefill?.consultant || "");
  const [subPackage, setSubPackage] = useState(d?.subPackage || initialPrefill?.subPackage || "");
  const [drawingType, setDrawingType] = useState(d?.drawingType || "");
  const [drawingDate, setDrawingDate] = useState(d?.drawingDate || "");
  const [description, setDescription] = useState(d?.description || "");
  const [fileSize, setFileSize] = useState(d?.fileSize || "");
  const [fileTypeLabel, setFileTypeLabel] = useState(d?.fileType || "");
  const [submitting, setSubmitting] = useState(false);

  // Review-loop fields (create only): where the sheet sits and when it is due
  const [projectId, setProjectId] = useState(initialPrefill?.projectId || projects[0]?.id || "");
  const [setup, setSetup] = useState<DmacSetup | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [buildingId, setBuildingId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [floorIds, setFloorIds] = useState<string[]>([]);
  const [plannedSubmission, setPlannedSubmission] = useState("");
  const [plannedApproval, setPlannedApproval] = useState("");
  const [floorGenCount, setFloorGenCount] = useState<string>("10");
  const [floorGenIncludeGround, setFloorGenIncludeGround] = useState<boolean>(true);
  const [generatingFloors, setGeneratingFloors] = useState<boolean>(false);
  const lastSyncedFloorBuildingRef = useRef<string>("");
  const [creationMode, setCreationMode] = useState<"SINGLE_SHEET" | "PER_FLOOR" | "RECURRING_FLOORS">("SINGLE_SHEET");
  const [attachmentMode, setAttachmentMode] = useState<"FIRST_ONLY" | "PER_DESIGN">("FIRST_ONLY");
  const [perFloorFiles, setPerFloorFiles] = useState<Record<string, { file: File | null; cadFile: File | null }>>({});
  const [uploadTargetMode, setUploadTargetMode] = useState<"NEW_DRAWING" | "EXISTING_SCHEDULED">("NEW_DRAWING");
  const [pendingDrawings, setPendingDrawings] = useState<PendingScheduledDrawingItem[]>([]);
  const [selectedPendingDrawingId, setSelectedPendingDrawingId] = useState<string>("");
  const [activeSection, setActiveSection] = useState<1 | 2 | 3>(1);
  const scheduleBatchKeyRef = useRef<string>("");

  useEffect(() => {
    if (isOpen) {
      setActiveSection(1);
      scheduleBatchKeyRef.current = "";
    }
  }, [isOpen, d?.id]);

  useEffect(() => {
    if (creationMode === "RECURRING_FLOORS" && floorIds.length === 0) {
      setCreationMode("SINGLE_SHEET");
    }
  }, [creationMode, floorIds.length]);

  // Sync defaults when projects finish hydrating or when launched with prefill
  useEffect(() => {
    if (!isOpen || !isCreate) return;
    if (initialPrefill) {
      const matchedProj = projects.find(
        (p) => p.id === initialPrefill.projectId || (initialPrefill.projectName && p.name === initialPrefill.projectName)
      );
      if (matchedProj) {
        setProjectId(matchedProj.id);
        setProject(matchedProj.name);
      } else if (initialPrefill.projectId) {
        setProjectId(initialPrefill.projectId);
      }
      if (initialPrefill.title) setTitle(initialPrefill.title);
      if (initialPrefill.referenceNumber) setReferenceNumber(initialPrefill.referenceNumber);
      if (initialPrefill.subPackage) setSubPackage(initialPrefill.subPackage);
      if (initialPrefill.consultant) setConsultant(initialPrefill.consultant);
      if (initialPrefill.packageName) setDiscipline(initialPrefill.packageName as DesignDiscipline);
    } else if (!projectId && projects[0]) {
      setProjectId(projects[0].id);
      setProject(projects[0].name);
    }
  }, [isOpen, isCreate, initialPrefill, projects, projectId]);

  const effectiveSetupProjectId = isCreate
    ? projectId
    : projects.find((p) => p.id === d?.projectId || p.name === d?.project || p.name === project)?.id || projectId;

  useEffect(() => {
    if (!isOpen || !effectiveSetupProjectId) return;
    let live = true;
    setSetup(null);
    setSetupError(null);
    fetchDmacSetupAction(effectiveSetupProjectId).then((res) => {
      if (!live) return;
      if (!res.success) { setSetupError(res.error); return; }
      setSetup(res.data);
      const firstTower = res.data.buildings.find((b) => b.code !== "GEN") || res.data.buildings[0];
      setBuildingId((cur) => {
        if (!isCreate && d?.towerName) {
          const byName = res.data.buildings.find((b) => b.name === d.towerName || b.code === d.towerName);
          if (byName) return byName.id;
        }
        return res.data.buildings.some((b) => b.id === cur) ? cur : firstTower?.id || "";
      });
      setFloorIds([]);
      const targetDiscName = isCreate ? (initialPrefill?.packageName || discipline) : (d?.discipline || discipline);
      const discKey = normalizeCategoryKey(targetDiscName);
      const match = res.data.departments.find(
        (dep) => normalizeCategoryKey(dep.name) === discKey || normalizeCategoryKey(dep.code) === discKey
      );
      setDepartmentId((cur) =>
        isCreate && !initialPrefill?.packageName && res.data.departments.some((x) => x.id === cur)
          ? cur
          : match?.id || res.data.departments[0]?.id || ""
      );
    });
    return () => { live = false; };
  }, [isOpen, isCreate, effectiveSetupProjectId, d?.towerName, d?.discipline, initialPrefill?.packageName]);

  useEffect(() => {
    if (!isCreate || !projectId || uploadTargetMode !== "EXISTING_SCHEDULED") return;
    let live = true;
    fetchPendingScheduledDrawingsAction({
      projectRef: projectId,
      buildingId: buildingId || undefined,
      departmentId: departmentId || undefined,
    }).then((res) => {
      if (!live || !res.success) return;
      setPendingDrawings(res.data);
      if (res.data.length > 0) {
        setSelectedPendingDrawingId((cur) => (res.data.some((x) => x.drawingId === cur) ? cur : res.data[0].drawingId));
      } else {
        setSelectedPendingDrawingId("");
      }
    });
    return () => { live = false; };
  }, [isCreate, projectId, buildingId, departmentId, uploadTargetMode]);

  const activeProjObj = projects.find((p) => p.id === effectiveSetupProjectId || p.name === project);
  const masterTowersForProject = DesignMasterStore.getUserAccessibleTowers(null, effectiveSetupProjectId);
  const buildingOptions = React.useMemo(() => {
    const dbBuildings = setup?.buildings || [];
    const seen = new Set(dbBuildings.map((b) => b.legacyId || b.id));
    const merged = [...dbBuildings];
    for (const t of masterTowersForProject) {
      if (!seen.has(t.id)) {
        merged.push({
          id: t.id,
          legacyId: t.id,
          code: t.subProjectCode || t.towerName.slice(0, 6).toUpperCase(),
          name: t.towerName,
          floors: [],
        });
      }
    }
    return merged;
  }, [setup?.buildings, masterTowersForProject]);

  const building = buildingOptions.find((b) => b.id === buildingId);

  const seriesScheduleRows = React.useMemo(() => {
    const allFloors = [...(building?.floors || [])].sort((a, b) => a.floorOrder - b.floorOrder);
    const orderedSelected = allFloors.filter((f) => floorIds.includes(f.id));
    const targetFloors =
      creationMode === "RECURRING_FLOORS"
        ? orderedSelected
        : creationMode === "PER_FLOOR"
        ? orderedSelected
        : [];
    const baseTrackDate = plannedSubmission || drawingDate || todayIST();
    return targetFloors.map((fl, idx) => ({
      id: fl.id,
      code: fl.code,
      name: fl.name,
      monthOffset: creationMode === "RECURRING_FLOORS" ? idx : 0,
      trackDate: creationMode === "RECURRING_FLOORS" ? addMonthsIso(baseTrackDate, idx) : baseTrackDate,
    }));
  }, [building?.floors, floorIds, creationMode, plannedSubmission, drawingDate]);

  const handlePerFloorFileSelect = (floorId: string, kind: "file" | "cadFile", nextFile: File | null) => {
    setUploadError(null);
    if (nextFile) {
      const ext = (nextFile.name.split(".").pop() || "").toLowerCase();
      if (kind === "file" && !ALLOWED_SHEET_EXTS.has(ext)) {
        const msg = `Unsupported file format ".${ext || "unknown"}". Allowed: PDF, DWG, DXF, ZIP, PNG, JPG, TIFF.`;
        setUploadError(msg);
        toast.error(msg);
        return;
      }
      if (kind === "cadFile" && !ALLOWED_CAD_EXTS.has(ext)) {
        const msg = `Unsupported CAD format ".${ext || "unknown"}". Allowed: DWG, DXF, ZIP.`;
        setUploadError(msg);
        toast.error(msg);
        return;
      }
      if (nextFile.size > MAX_DRAWING_BYTES) {
        const msg = `File "${nextFile.name}" exceeds the 28 MB maximum size limit.`;
        setUploadError(msg);
        toast.error(msg);
        return;
      }
    }
    setPerFloorFiles((prev) => ({
      ...prev,
      [floorId]: {
        file: kind === "file" ? nextFile : prev[floorId]?.file || null,
        cadFile: kind === "cadFile" ? nextFile : prev[floorId]?.cadFile || null,
      },
    }));
  };

  // Sync the inline floor-generator inputs with the newly selected building's actual floors
  useEffect(() => {
    if (!isOpen || !isCreate || !building) return;
    if (lastSyncedFloorBuildingRef.current === building.id) return;
    lastSyncedFloorBuildingRef.current = building.id;
    const typical = (building.floors || []).filter(
      (f) => f.code !== "GF" && f.code !== "B1" && f.code !== "SITE" && f.code !== "TR"
    );
    if (typical.length > 0) {
      setFloorGenCount(String(typical.length));
    } else {
      const configured = masterTowersForProject.find(
        (t) => t.id === (building.legacyId || building.id) || t.towerName === building.name
      )?.totalFloors;
      setFloorGenCount(String(configured && configured > 0 ? configured : 10));
    }
    if ((building.floors || []).length > 0) {
      setFloorGenIncludeGround(building.floors.some((f) => f.code === "GF"));
    } else {
      setFloorGenIncludeGround(true);
    }
  }, [isOpen, isCreate, building, masterTowersForProject]);

  // Merge live DB departments with active Package/Category metadata
  const activeDept = setup?.departments.find((dep) => dep.id === departmentId);
  const activeCategoryName = isCreate ? activeDept?.name || "" : String(discipline || "");
  const activeDeptKey = normalizeCategoryKey(activeCategoryName || activeDept?.code);

  // Resolve mapped categories & consultants for active Project / selected Sub-project (Tower)
  const selectedTowerObj =
    (setup?.towers || []).find((t) => t.id === (building?.legacyId || buildingId) || t.towerName === building?.name) ||
    masterTowersForProject.find((t) => t.id === (building?.legacyId || buildingId) || t.towerName === building?.name);

  const mappedCategoryKeys = React.useMemo(() => {
    const subCats = [
      ...(selectedTowerObj?.taggedCategories || []),
      ...(selectedTowerObj?.taggedPackages || []),
      ...((setup?.projectMappings?.subProjectCategories?.[building?.legacyId || buildingId]) || []),
      ...((activeProjObj?.subProjectCategories?.[building?.legacyId || buildingId]) || []),
    ];
    const projCats = [
      ...(setup?.projectMappings?.taggedCategories || []),
      ...(setup?.projectMappings?.taggedPackages || []),
      ...(activeProjObj?.taggedCategories || []),
      ...(activeProjObj?.taggedPackages || []),
    ];
    const source = subCats.length > 0 ? subCats : projCats;
    return new Set(source.map((c) => normalizeCategoryKey(c)).filter(Boolean));
  }, [selectedTowerObj, setup?.projectMappings, activeProjObj, building?.legacyId, buildingId]);

  const { mappedDepartments, otherDepartments } = React.useMemo(() => {
    const depts = setup?.departments || [];
    if (mappedCategoryKeys.size === 0) {
      return { mappedDepartments: [] as typeof depts, otherDepartments: depts };
    }
    const mapped: typeof depts = [];
    const other: typeof depts = [];
    for (const dep of depts) {
      if (mappedCategoryKeys.has(normalizeCategoryKey(dep.name)) || mappedCategoryKeys.has(normalizeCategoryKey(dep.code))) {
        mapped.push(dep);
      } else {
        other.push(dep);
      }
    }
    return { mappedDepartments: mapped, otherDepartments: other };
  }, [setup?.departments, mappedCategoryKeys]);

  // Merge DB sub-packages with any newly created client store sub-packages
  const allMasterSubPackages = React.useMemo(() => {
    const dbSubs = setup?.subPackages || [];
    const storeSubs = masterState.packages || [];
    const byKey = new Map<string, {
      id: string;
      disciplineId: string;
      disciplineName: string;
      packageName: string;
      packageCode: string;
      subPackageName: string;
      subPackageCode: string;
      defaultConsultant?: string | null;
    }>();
    for (const p of dbSubs) byKey.set(p.id, p);
    for (const p of storeSubs) {
      if (!byKey.has(p.id)) {
        byKey.set(p.id, {
          id: p.id,
          disciplineId: p.disciplineId,
          disciplineName: p.disciplineName,
          packageName: p.packageName,
          packageCode: p.packageCode,
          subPackageName: p.subPackageName || p.packageName,
          subPackageCode: p.subPackageCode || p.packageCode,
          defaultConsultant: p.defaultConsultant,
        });
      }
    }
    return Array.from(byKey.values());
  }, [setup?.subPackages, masterState.packages]);

  const subPackageOptions = React.useMemo(() => {
    if (!activeDeptKey && !activeDept) return allMasterSubPackages;
    return allMasterSubPackages.filter((pkg) => {
      if (activeDept) {
        if (pkg.disciplineId === activeDept.id || (activeDept.legacyPackageId && pkg.disciplineId === activeDept.legacyPackageId)) {
          return true;
        }
        if (normalizeCategoryKey(pkg.packageCode) === normalizeCategoryKey(activeDept.code)) {
          return true;
        }
      }
      return normalizeCategoryKey(pkg.disciplineName) === activeDeptKey;
    });
  }, [allMasterSubPackages, activeDept, activeDeptKey]);

  // Merge DB consultants, store consultants, and Project/Sub-project tagged consultants
  const { scopedConsultants, fallbackConsultants } = React.useMemo(() => {
    type Opt = {
      id: string;
      name: string;
      category: string;
      categories: string[];
      packages: string[];
      subPackages: string[];
      expertise: string[];
      activeProjects: string[];
      isMappedToProject: boolean;
    };
    const byName = new Map<string, Opt>();
    const taggedNames = new Set(
      [
        ...(selectedTowerObj?.taggedConsultants || []),
        ...(setup?.projectMappings?.taggedConsultants || []),
        ...(activeProjObj?.taggedConsultants || []),
      ]
        .map((n) => String(n).trim().toLowerCase())
        .filter(Boolean)
    );

    const addOpt = (raw: {
      id: string;
      name: string;
      category?: string;
      categories?: string[];
      packages?: string[];
      subPackages?: string[];
      expertise?: string[];
      activeProjects?: string[];
    }) => {
      const cleanName = String(raw.name || "").replace(/\s+/g, " ").trim();
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      if (byName.has(key)) return;
      byName.set(key, {
        id: raw.id,
        name: cleanName,
        category: String(raw.category || "").trim(),
        categories: raw.categories || [],
        packages: raw.packages || [],
        subPackages: raw.subPackages || [],
        expertise: raw.expertise || [],
        activeProjects: raw.activeProjects || [],
        isMappedToProject: taggedNames.has(key),
      });
    };

    for (const c of setup?.consultants || []) {
      addOpt({ ...c, category: c.discipline });
    }
    for (const c of masterState.consultants || []) {
      addOpt({
        id: c.id,
        name: c.name,
        category: String(c.category || ""),
        categories: c.categories,
        packages: c.packages,
        subPackages: c.subPackages,
        expertise: c.expertise,
        activeProjects: c.activeProjects,
      });
    }
    for (const tName of [
      ...(selectedTowerObj?.taggedConsultants || []),
      ...(setup?.projectMappings?.taggedConsultants || []),
      ...(activeProjObj?.taggedConsultants || []),
    ]) {
      const clean = String(tName || "").replace(/\s+/g, " ").trim();
      if (clean && !byName.has(clean.toLowerCase())) {
        addOpt({ id: `tagged-${clean}`, name: clean, category: "Project Mapped" });
      }
    }

    const all = Array.from(byName.values());
    const projMatches = all.filter((c) => {
      if (c.isMappedToProject) return true;
      if (!c.activeProjects.length) return true;
      return c.activeProjects.some(
        (ap) => ap === effectiveSetupProjectId || ap === activeProjObj?.name || ap === activeProjObj?.code
      );
    });

    const subPkgLower = subPackage.trim().toLowerCase();
    const matched = projMatches.filter((c) => {
      if (!activeDeptKey) return true;
      const catTags = [c.category, ...c.categories, ...c.packages, ...c.expertise].map((x) => normalizeCategoryKey(x));
      const catMatch = catTags.some((k) => k && k === activeDeptKey);
      const subMatch = subPkgLower
        ? [...c.subPackages, ...c.expertise].some((sp) => String(sp).trim().toLowerCase() === subPkgLower)
        : false;
      return catMatch || subMatch;
    });

    matched.sort((a, b) => Number(b.isMappedToProject) - Number(a.isMappedToProject) || a.name.localeCompare(b.name));
    const matchedIds = new Set(matched.map((c) => c.id));
    const others = projMatches
      .filter((c) => !matchedIds.has(c.id))
      .sort((a, b) => Number(b.isMappedToProject) - Number(a.isMappedToProject) || a.name.localeCompare(b.name));

    return { scopedConsultants: matched, fallbackConsultants: others };
  }, [setup?.consultants, setup?.projectMappings, masterState.consultants, selectedTowerObj, activeProjObj, effectiveSetupProjectId, activeDeptKey, subPackage]);

  const handleGenerateFloors = async () => {
    const count = parseInt(floorGenCount, 10);
    if (!count || count < 1 || count > 120) {
      toast.error("Enter a floor count between 1 and 120.");
      return;
    }
    if (!projectId || !buildingId) {
      toast.error("Select a project and building/tower first.");
      return;
    }
    setGeneratingFloors(true);
    try {
      const res = await defineBuildingFloorsAction({
        projectRef: projectId,
        buildingRef: buildingId,
        buildingName: building?.name,
        buildingCode: building?.code,
        floorCount: count,
        includeGround: floorGenIncludeGround,
      });
      if (!res.success) throw new Error(res.error);
      setSetup(res.data);
      const updatedBld =
        res.data.buildings.find((b) => b.id === buildingId || b.legacyId === buildingId) ||
        res.data.buildings.find((b) => b.name === building?.name);
      if (updatedBld) {
        lastSyncedFloorBuildingRef.current = updatedBld.id;
        setBuildingId(updatedBld.id);
        setFloorIds([]);
        const desiredTotal = count + (floorGenIncludeGround ? 1 : 0);
        const keptLegacyCount = Math.max(0, updatedBld.floors.length - desiredTotal);
        if (keptLegacyCount > 0) {
          toast.info(
            `Set ${count} floor(s)${floorGenIncludeGround ? " + GF" : ""} for ${building?.name || "tower"}; kept ${keptLegacyCount} older floor(s) linked to existing drawings.`
          );
        } else {
          toast.success(
            `Set ${count} floor(s)${floorGenIncludeGround ? " + GF" : ""} for ${building?.name || "tower"}.`
          );
        }
      } else {
        toast.success(`Generated ${count} floors${floorGenIncludeGround ? " + GF" : ""} for ${building?.name || "tower"}.`);
      }
    } catch (err: any) {
      toast.error(err?.message || "Could not generate floors.");
    } finally {
      setGeneratingFloors(false);
    }
  };
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Staged local file state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [stagedCadFile, setStagedCadFile] = useState<File | null>(null);
  const [cadPreviewUrl, setCadPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cadInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (cadPreviewUrl) URL.revokeObjectURL(cadPreviewUrl);
    };
  }, [cadPreviewUrl]);

  if (!isOpen) return null;

  const handleFileChange = (file: File | null) => {
    setUploadError(null);
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    if (!file) {
      setSelectedFile(null);
      setFileSize("");
      setFileTypeLabel("");
      return;
    }
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    if (!ALLOWED_SHEET_EXTS.has(ext)) {
      const msg = `Unsupported file format ".${ext || "unknown"}". Allowed: PDF, DWG, DXF, ZIP, PNG, JPG, TIFF.`;
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    if (file.size > MAX_DRAWING_BYTES) {
      const msg = `File "${file.name}" exceeds the 28 MB maximum size limit.`;
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    setSelectedFile(file);
    const formatted = formatBytes(file.size);
    setFileSize(formatted);
    const upperExt = ext.toUpperCase();
    setFileTypeLabel(file.type ? `${upperExt ? `${upperExt} · ` : ""}${file.type}` : upperExt || "Unknown");
    const objUrl = URL.createObjectURL(file);
    setPreviewUrl(objUrl);

    // Auto-fill drawing sheet title if empty
    if (!title.trim()) {
      const baseName = file.name.replace(/\.[^/.]+$/, "").replace(/[-_]/g, " ");
      setTitle(baseName);
    }
  };

  const handleCadFileChange = (cad: File | null) => {
    setUploadError(null);
    if (cadPreviewUrl) {
      URL.revokeObjectURL(cadPreviewUrl);
      setCadPreviewUrl(null);
    }
    if (!cad) {
      setStagedCadFile(null);
      return;
    }
    const ext = (cad.name.split(".").pop() || "").toLowerCase();
    if (!ALLOWED_CAD_EXTS.has(ext)) {
      const msg = `Unsupported CAD format ".${ext || "unknown"}". Allowed: DWG, DXF, ZIP.`;
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    if (cad.size > MAX_DRAWING_BYTES) {
      const msg = `CAD file "${cad.name}" exceeds the 28 MB maximum size limit.`;
      setUploadError(msg);
      toast.error(msg);
      return;
    }
    setStagedCadFile(cad);
    setCadPreviewUrl(URL.createObjectURL(cad));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileChange(e.dataTransfer.files[0]);
    }
  };

  const handlePreviewFile = () => {
    if (previewUrl) {
      window.open(previewUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleDownloadStagedFile = () => {
    if (previewUrl && selectedFile) {
      const a = document.createElement("a");
      a.href = previewUrl;
      a.download = selectedFile.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (recordMode === "view") { onEdit?.(); return; }
    if (isCreate && uploadTargetMode === "NEW_DRAWING" && creationMode === "RECURRING_FLOORS" && floorIds.length === 0) {
      setActiveSection(1);
      setUploadError("Select at least one floor before creating a monthly drawing track.");
      return;
    }
    if (!title.trim() || (!isCreate && !code.trim())) {
      setActiveSection(2);
      setUploadError(!title.trim() ? "Drawing title is required." : "Drawing number is required.");
      return;
    }

    // Edit: details only. The sheet code, revision and file change through Review / a new revision.
    if (recordMode === "edit" && d) {
      setSubmitting(true);
      setUploadError(null);
      try {
        const updateRes = await onDrawingUpdated?.({
          ...d,
          title: title.trim(),
          discipline,
          project: project || d.project,
          consultant: consultant.trim() || d.consultant,
          subPackage: subPackage.trim() || undefined,
          referenceNumber: referenceNumber.trim() || undefined,
          drawingDate: drawingDate || undefined,
          drawingType: drawingType || undefined,
          fileSize: d.fileSize,
          description: description.trim() || undefined,
        });
        if (updateRes && typeof updateRes === "object" && "success" in updateRes && !updateRes.success) {
          throw new Error(updateRes.error || "Failed to save drawing changes.");
        }
        onClose();
      } catch (err: any) {
        const msg = err?.message || "Failed to save drawing changes.";
        setUploadError(msg);
        toast.error(msg);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const hasAnyPerDesignFile =
      (creationMode === "RECURRING_FLOORS" || creationMode === "PER_FLOOR") &&
      attachmentMode === "PER_DESIGN" &&
      (seriesScheduleRows.some((r) => Boolean(perFloorFiles[r.id]?.file)) || Boolean(selectedFile));

    if (uploadTargetMode === "NEW_DRAWING" && !selectedFile && !hasAnyPerDesignFile) {
      setActiveSection(3);
      setUploadError(
        creationMode === "RECURRING_FLOORS" && attachmentMode === "FIRST_ONLY"
          ? "Attach at least the 1st drawing sheet (R0), or choose individual attachments."
          : "Attach at least one drawing sheet for R0."
      );
      return;
    }
    if (!departmentId || !buildingId) { setActiveSection(1); setUploadError("Pick the building and discipline."); return; }

    if (uploadTargetMode === "EXISTING_SCHEDULED") {
      if (!selectedFile) { setActiveSection(3); setUploadError("Attach the drawing sheet for R0."); return; }
      if (!selectedPendingDrawingId) {
        setActiveSection(1);
        setUploadError("Select an auto-scheduled drawing to upload.");
        return;
      }
      setSubmitting(true);
      setUploadError(null);
      try {
        const fd = new FormData();
        fd.append("drawingId", selectedPendingDrawingId);
        fd.append("file", selectedFile);
        if (stagedCadFile) fd.append("cadFile", stagedCadFile);
        fd.append("changeSummary", description.trim() || "Design uploaded from Drawing Register for scheduled approval");
        const res = await submitDrawingRevisionAction(fd);
        if (!res.success) throw new Error(res.error);
        toast.success(`R0 uploaded and sent to Design Approvals.`);
        onDrawingUploaded(selectedPendingDrawingId);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setSubmitting(false);
        onClose();
      } catch (err: any) {
        setUploadError(err?.message || "Failed to upload drawing for scheduled entry.");
        setSubmitting(false);
      }
      return;
    }
    if (referenceNumber.trim().length > 100) { setActiveSection(2); setUploadError("Reference number cannot exceed 100 characters."); return; }
    if (referenceNumber.trim() && !/^[a-zA-Z0-9\-_/. ]+$/.test(referenceNumber.trim())) {
      setActiveSection(2);
      setUploadError("Reference number can only contain letters, numbers, spaces, and - _ / .");
      return;
    }

    setSubmitting(true);
    setUploadError(null);
    try {
      if (!scheduleBatchKeyRef.current) {
        scheduleBatchKeyRef.current =
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? crypto.randomUUID()
            : `schedule-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
      const orderedFloors = (building?.floors || [])
        .filter((f) => floorIds.includes(f.id))
        .sort((a, b) => a.floorOrder - b.floorOrder);

      if (creationMode === "RECURRING_FLOORS") {
        const targetFloors = orderedFloors;
        const baseDate = plannedSubmission || drawingDate || todayIST();

        let lastDrawingRef = "";
        let attachedCount = 0;
        const missingFloors: Array<{ id: string; code: string; monthOffset: number }> = [];

        if (targetFloors.length === 0) {
          if (!selectedFile) throw new Error("Attach the drawing sheet (PDF) for R0.");
          const fd = new FormData();
          fd.append("projectId", projectId);
          fd.append("buildingId", buildingId);
          fd.append("departmentId", departmentId);
          fd.append("floorIds", JSON.stringify([]));
          fd.append("title", title.trim());
          if (referenceNumber.trim()) fd.append("referenceNumber", referenceNumber.trim());
          if (subPackage.trim()) fd.append("subPackage", subPackage.trim());
          if (drawingType) fd.append("drawingType", drawingType);
          if (drawingDate) fd.append("drawingDate", drawingDate);
          fd.append("plannedSubmissionDate", baseDate);
          fd.append("plannedApprovalDate", plannedApproval);
          fd.append("consultantName", consultant.trim());
          fd.append("changeSummary", description.trim());
          fd.append("file", selectedFile);
          if (stagedCadFile) fd.append("cadFile", stagedCadFile);
          const res = await submitNewDrawingAction(fd);
          if (!res.success) throw new Error(res.error);
          lastDrawingRef = res.data.drawingRef;
          attachedCount = 1;
        } else {
          for (let idx = 0; idx < targetFloors.length; idx++) {
            const fl = targetFloors[idx];
            const subDate = addMonthsIso(baseDate, idx);
            const appDate = plannedApproval ? addMonthsIso(plannedApproval, idx) : "";
            const rowFile =
              attachmentMode === "PER_DESIGN"
                ? perFloorFiles[fl.id]?.file || (idx === 0 ? selectedFile : null)
                : idx === 0
                ? selectedFile
                : null;
            const rowCad =
              attachmentMode === "PER_DESIGN"
                ? perFloorFiles[fl.id]?.cadFile || (idx === 0 ? stagedCadFile : null)
                : idx === 0
                ? stagedCadFile
                : null;

            if (rowFile) {
              const fd = new FormData();
              fd.append("projectId", projectId);
              fd.append("buildingId", buildingId);
              fd.append("departmentId", departmentId);
              fd.append("floorIds", JSON.stringify([fl.id]));
              fd.append("primaryFloorId", fl.id);
              fd.append("title", `${title.trim()} (${fl.code})`);
              if (referenceNumber.trim()) fd.append("referenceNumber", referenceNumber.trim());
              if (subPackage.trim()) fd.append("subPackage", subPackage.trim());
              if (drawingType) fd.append("drawingType", drawingType);
              if (drawingDate) fd.append("drawingDate", drawingDate || subDate);
              fd.append("plannedSubmissionDate", subDate);
              fd.append("plannedApprovalDate", appDate);
              fd.append("consultantName", consultant.trim());
              fd.append("changeSummary", description.trim());
              fd.append("file", rowFile);
              if (rowCad) fd.append("cadFile", rowCad);

              const res = await submitNewDrawingAction(fd);
              if (!res.success) throw new Error(res.error);
              lastDrawingRef = res.data.drawingRef;
              attachedCount++;
            } else {
              missingFloors.push({ id: fl.id, code: fl.code, monthOffset: idx });
            }
          }

          if (missingFloors.length > 0) {
            const schedRes = await scheduleRecurringFloorDrawingsAction({
              projectId,
              buildingId,
              departmentId,
              title: title.trim(),
              baseSubmissionDate: baseDate,
              baseApprovalDate: plannedApproval || null,
              subPackage: subPackage.trim() || null,
              drawingType: drawingType || null,
              consultantName: consultant.trim() || null,
              referenceNumber: referenceNumber.trim() || null,
              scheduleBatchKey: scheduleBatchKeyRef.current,
              floors: missingFloors,
            });
            if (!schedRes.success) throw new Error(schedRes.error);
            if (!lastDrawingRef && schedRes.data.items[0]?.drawingId) {
              lastDrawingRef = schedRes.data.items[0].drawingId;
            }
          }
        }

        const totalApprovals = attachedCount + missingFloors.length;
        toast.success(
          missingFloors.length > 0
            ? `Created ${totalApprovals} monthly Design Approvals (${attachedCount} with file, ${missingFloors.length} marked Drawing is Missing until attached).`
            : `Created ${attachedCount} monthly Design Approval${attachedCount === 1 ? "" : "s"} with attachments.`
        );
        onDrawingUploaded(lastDrawingRef);
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setSubmitting(false);
        onClose();
        return;
      }

      const selectedFloorEntries =
        creationMode === "PER_FLOOR" && floorIds.length > 1
          ? orderedFloors.map((fl) => ({ id: fl.id, label: fl.code || fl.id }))
          : [null];

      let lastDrawingRef = "";
      let createdCount = 0;
      let submittedCount = 0;
      const perFloorMissing: Array<{ id: string; code: string; monthOffset: number }> = [];

      for (let idx = 0; idx < selectedFloorEntries.length; idx++) {
        const floorEntry = selectedFloorEntries[idx];
        const rowFile =
          floorEntry && attachmentMode === "PER_DESIGN"
            ? perFloorFiles[floorEntry.id]?.file || (idx === 0 ? selectedFile : null)
            : selectedFile;
        const rowCad =
          floorEntry && attachmentMode === "PER_DESIGN"
            ? perFloorFiles[floorEntry.id]?.cadFile || (idx === 0 ? stagedCadFile : null)
            : stagedCadFile;

        if (!rowFile && floorEntry) {
          perFloorMissing.push({ id: floorEntry.id, code: floorEntry.label, monthOffset: 0 });
          continue;
        }
        if (!rowFile) throw new Error("Attach the drawing sheet for R0.");

        const fd = new FormData();
        fd.append("projectId", projectId);
        fd.append("buildingId", buildingId);
        fd.append("departmentId", departmentId);
        const entryFloorIds = floorEntry ? [floorEntry.id] : floorIds;
        fd.append("floorIds", JSON.stringify(entryFloorIds));
        if (entryFloorIds[0]) fd.append("primaryFloorId", entryFloorIds[0]);
        const sheetTitle = floorEntry ? `${title.trim()} (${floorEntry.label})` : title.trim();
        fd.append("title", sheetTitle);
        if (referenceNumber.trim()) fd.append("referenceNumber", referenceNumber.trim());
        if (subPackage.trim()) fd.append("subPackage", subPackage.trim());
        if (drawingType) fd.append("drawingType", drawingType);
        if (drawingDate) fd.append("drawingDate", drawingDate);
        fd.append("plannedSubmissionDate", plannedSubmission);
        fd.append("plannedApprovalDate", plannedApproval);
        fd.append("consultantName", consultant.trim());
        fd.append("changeSummary", description.trim());
        fd.append("file", rowFile);
        if (rowCad) fd.append("cadFile", rowCad);

        const res = await submitNewDrawingAction(fd);
        if (!res.success) throw new Error(res.error);
        createdCount++;
        lastDrawingRef = res.data.drawingRef;
        if (res.data.submitted) submittedCount++;
        else if (selectedFloorEntries.length === 1) {
          toast.warning(`${res.data.drawingNumber} is registered, but R0 wasn't submitted: ${res.data.submitError}. Open it from the register to submit the file.`);
        }
      }

      if (perFloorMissing.length > 0) {
        const schedRes = await scheduleRecurringFloorDrawingsAction({
          projectId,
          buildingId,
          departmentId,
          title: title.trim(),
          baseSubmissionDate: plannedSubmission || drawingDate || todayIST(),
          baseApprovalDate: plannedApproval || null,
          subPackage: subPackage.trim() || null,
          drawingType: drawingType || null,
          consultantName: consultant.trim() || null,
          referenceNumber: referenceNumber.trim() || null,
          scheduleBatchKey: scheduleBatchKeyRef.current,
          floors: perFloorMissing,
        });
        if (!schedRes.success) throw new Error(schedRes.error);
      }

      if (selectedFloorEntries.length > 1) {
        toast.success(
          perFloorMissing.length > 0
            ? `Created ${createdCount + perFloorMissing.length} floor approvals (${submittedCount} attached, ${perFloorMissing.length} Drawing is Missing).`
            : `Created ${createdCount} floor drawings and sent ${submittedCount} for Approval.`
        );
      } else if (submittedCount > 0) {
        toast.success(`Drawing registered and R0 sent to Design Approvals.`);
      }
      onDrawingUploaded(lastDrawingRef);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setSubmitting(false);
      onClose();
    } catch (err: any) {
      console.error("Drawing upload error:", err);
      setUploadError(err.message || "An error occurred while uploading drawing.");
      setSubmitting(false);
    }
  };

  const handleReset = () => {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
    }
    setSelectedFile(null);
    setCode("");
    setReferenceNumber("");
    setTitle("");
    setDiscipline("Architectural");
    setRevision("R0");
    setConsultant("");
    setSubPackage("");
    setDrawingType("");
    setDrawingDate("");
    setDescription("");
    setFileSize("");
    setFileTypeLabel("");
    setUploadError(null);
  };

  return (
    <RecordModeProvider mode={recordMode}>
      <span data-design-record hidden />
      <TransactionFormLayout
      title={isCreate ? "Upload drawing sheet" : recordMode === "edit" ? `Edit drawing · ${d?.code ?? ""}` : `${d?.code ?? "Drawing"} · ${d?.title ?? ""}`}
      badge={isCreate ? "Drawing Register Transaction" : recordMode === "edit" ? "Editing" : d?.status ?? "Viewing"}
      category="Design Tracking"
      icon={Upload}
      iconBg="bg-success-soft text-success-text border-success-border"
      description="Register new CAD, DWG, DXF, STEP, or PDF revision into the official drawing control register."
      breadcrumbs={[
        { label: "Drawing register", onClick: onClose },
        { label: isCreate ? "Upload drawing sheet" : d?.code ?? "Drawing" }
      ]}
      onBack={onClose}
      backLabel="Back to Drawing Register"
      onReset={isCreate ? handleReset : undefined}
      onSave={recordMode === "view" && !onEdit ? undefined : handleSubmit}
      saveLabel={
        isCreate
          ? uploadTargetMode === "EXISTING_SCHEDULED"
            ? "Upload & submit R0 for approval"
            : "Register and submit R0"
          : recordMode === "edit"
          ? "Save changes"
          : "Edit"
      }
      saveIcon={recordMode === "view" ? Pencil : Save}
      isSubmitting={submitting}
      isSaveDisabled={
        isCreate
          ? uploadTargetMode === "EXISTING_SCHEDULED"
            ? !selectedPendingDrawingId || !selectedFile
            : !title.trim() ||
              !buildingId ||
              !departmentId ||
              (!selectedFile &&
                !(
                  (creationMode === "RECURRING_FLOORS" || creationMode === "PER_FLOOR") &&
                  attachmentMode === "PER_DESIGN" &&
                  seriesScheduleRows.some((r) => Boolean(perFloorFiles[r.id]?.file))
                ))
          : !code.trim() || !title.trim()
      }
    >
      <RecordFieldset className="space-y-4 w-full">
        {uploadError && (
          <div className="p-3.5 rounded-lg border border-danger-border bg-danger-soft text-danger-text text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Section-Divided Form Card (full workspace width, no long receipt-slip scroll) */}
        <AppCard className="border-border shadow-xs">
          <div className="flex items-center gap-1.5 overflow-x-auto border-b border-border px-3 py-2 bg-sunken/30">
            {[
              { id: 1 as const, label: "1. Project & classification", icon: Building2 },
              { id: 2 as const, label: "2. Sheet identification", icon: Tag },
              { id: 3 as const, label: "3. Attachment & summary", icon: FileText },
            ].map((sec) => {
              const Icon = sec.icon;
              const active = activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setActiveSection(sec.id)}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-sunken hover:text-foreground"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{sec.label}</span>
                </button>
              );
            })}
          </div>

          {activeSection === 1 && (
          <AppCardContent className="p-5 space-y-4">
            {/* Upload Target Mode Switcher (New Drawing vs Existing Auto-Scheduled Floor Task) */}
            {isCreate && (
              <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-sunken/40 p-1.5">
                <button
                  type="button"
                  onClick={() => setUploadTargetMode("NEW_DRAWING")}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    uploadTargetMode === "NEW_DRAWING"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-surface"
                  }`}
                >
                  Register new drawing
                </button>
                <button
                  type="button"
                  onClick={() => setUploadTargetMode("EXISTING_SCHEDULED")}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    uploadTargetMode === "EXISTING_SCHEDULED"
                      ? "bg-primary text-primary-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground hover:bg-surface"
                  }`}
                >
                  Upload design to auto-scheduled floor / task
                </button>
              </div>
            )}

            {/* Row 1: Project -> Building / Tower -> Package / Discipline */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Target project *</label>
                <select
                  value={isCreate ? projectId : project}
                  disabled={!isCreate}
                  onChange={(e) => {
                    setProjectId(e.target.value);
                    setProject(projects.find((p) => p.id === e.target.value)?.name || "");
                    setBuildingId("");
                    setDepartmentId("");
                    setFloorIds([]);
                    setSubPackage("");
                    setConsultant("");
                  }}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground cursor-pointer focus:outline-hidden focus:ring-1 focus:ring-primary font-semibold"
                >
                  {projects.map(p => (
                    <option key={p.id} value={isCreate ? p.id : p.name}>{p.name}</option>
                  ))}
                </select>
              </div>

              {isCreate ? (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Building / tower (Sub-project) *</label>
                  <select
                    value={buildingId}
                    onChange={(e) => { setBuildingId(e.target.value); setFloorIds([]); setSubPackage(""); }}
                    className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground font-semibold cursor-pointer focus:outline-hidden focus:ring-1 focus:ring-primary"
                  >
                    {buildingOptions.map((b) => (
                      <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Building / tower (sub-project)</label>
                  <select
                    value={buildingId}
                    disabled
                    className="w-full h-10 rounded-lg border border-border bg-sunken px-3 text-xs text-muted-foreground font-semibold cursor-not-allowed"
                  >
                    {buildingOptions.length > 0 ? (
                      buildingOptions.map((b) => (
                        <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
                      ))
                    ) : (
                      <option value="">{d?.towerName || "General / site-wide"}</option>
                    )}
                  </select>
                </div>
              )}

              {(setup || !isCreate) && (
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Package / Engineering discipline *</label>
                  {isCreate ? (
                    <select
                      value={departmentId}
                      onChange={(e) => {
                        setDepartmentId(e.target.value);
                        setSubPackage("");
                        setConsultant("");
                      }}
                      className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary font-semibold cursor-pointer"
                    >
                      {mappedDepartments.length > 0 && (
                        <optgroup label="Mapped to Project / Sub-project">
                          {mappedDepartments.map((dep) => (
                            <option key={dep.id} value={dep.id}>{dep.name} ({dep.code})</option>
                          ))}
                        </optgroup>
                      )}
                      {otherDepartments.length > 0 && (
                        <optgroup label={mappedDepartments.length > 0 ? "Other Master Packages" : "Package Masters"}>
                          {otherDepartments.map((dep) => (
                            <option key={dep.id} value={dep.id}>{dep.name} ({dep.code})</option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                  ) : (
                    <select
                      value={discipline}
                      onChange={(e) => {
                        setDiscipline(e.target.value as DesignDiscipline);
                        setSubPackage("");
                        setConsultant("");
                      }}
                      className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary font-semibold cursor-pointer"
                    >
                      {(setup?.departments || []).map((dep) => (
                        <option key={dep.id} value={dep.name}>{dep.name} ({dep.code})</option>
                      ))}
                      {!(setup?.departments || []).some((dep) => normalizeCategoryKey(dep.name) === normalizeCategoryKey(discipline)) && (
                        <option value={discipline}>{discipline}</option>
                      )}
                    </select>
                  )}
                </div>
              )}
            </div>

            {isCreate && setupError && (
              <div className="p-2.5 rounded-lg border border-warning-border bg-warning-soft/60 text-warning-text text-xs">
                {setupError}
              </div>
            )}
            {isCreate && setup?.reviewWarning && buildingOptions.every((b) => b.code === "GEN") && (
              <div className="p-2.5 rounded-lg border border-warning-border bg-warning-soft/60 text-warning-text text-xs">
                {setup.reviewWarning}
              </div>
            )}

            {/* Row 2: Sub-package & Consultant / firm author */}
            {(setup || !isCreate) && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Sub-package</label>
                  <select
                    value={subPackage}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSubPackage(val);
                      const matchedPkg = subPackageOptions.find((p) => (p.subPackageName || p.packageName) === val);
                      if (matchedPkg?.defaultConsultant && !consultant.trim()) {
                        const defNorm = matchedPkg.defaultConsultant.trim().toLowerCase();
                        const matchedCons = [...scopedConsultants, ...fallbackConsultants].find(
                          (c) => c.name.toLowerCase() === defNorm
                        );
                        if (matchedCons) setConsultant(matchedCons.name);
                      }
                    }}
                    className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="">
                      {subPackageOptions.length > 0
                        ? "Select sub-package (optional)"
                        : "No master sub-packages for this package"}
                    </option>
                    {subPackageOptions.map((p) => {
                      const label = p.subPackageName || p.packageName;
                      return (
                        <option key={p.id} value={label}>
                          {label} {p.subPackageCode ? `(${p.subPackageCode})` : ""}
                        </option>
                      );
                    })}
                    {subPackage &&
                      !subPackageOptions.some((p) => (p.subPackageName || p.packageName) === subPackage) && (
                        <option value={subPackage}>{subPackage}</option>
                      )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Consultant / firm author</label>
                  <select
                    value={consultant}
                    onChange={(e) => setConsultant(e.target.value)}
                    className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="">
                      {scopedConsultants.length > 0 || fallbackConsultants.length > 0
                        ? "Select consultant (optional)"
                        : "No consultants configured in Design → Masters"}
                    </option>
                    {scopedConsultants.length > 0 && (
                      <optgroup label="Matching Package / Project Consultants">
                        {scopedConsultants.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}{c.category ? ` (${c.category})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {fallbackConsultants.length > 0 && (
                      <optgroup label={scopedConsultants.length > 0 ? "Other Master Consultants" : "Master Consultants"}>
                        {fallbackConsultants.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}{c.category ? ` (${c.category})` : ""}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {consultant &&
                      ![...scopedConsultants, ...fallbackConsultants].some((c) => c.name === consultant) && (
                        <option value={consultant}>{consultant}</option>
                      )}
                  </select>
                </div>
              </div>
            )}

            {isCreate && setup && (
              <>

                {/* Row 3: Existing Scheduled Floor Picker OR Floors this sheet covers + Floor Generator + Task Creation Mode */}
                {uploadTargetMode === "EXISTING_SCHEDULED" ? (
                  <div className="rounded-lg border border-primary/30 bg-accent-soft/40 p-3.5 space-y-2">
                    <label className="text-xs font-semibold text-foreground">
                      Select auto-scheduled floor drawing * <span className="font-normal text-muted-foreground">(attaches R0, submits for approval, and links file to the scheduled task)</span>
                    </label>
                    {pendingDrawings.length > 0 ? (
                      <select
                        value={selectedPendingDrawingId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setSelectedPendingDrawingId(id);
                          const item = pendingDrawings.find((x) => x.drawingId === id);
                          if (item) setTitle(item.title);
                        }}
                        className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground font-semibold cursor-pointer"
                      >
                        {pendingDrawings.map((item) => (
                          <option key={item.drawingId} value={item.drawingId}>
                            {item.drawingNumber} · {item.floorCode} — {item.title} {item.plannedSubmission ? `(Due: ${item.plannedSubmission})` : ""}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        No pending auto-scheduled floor drawings found for this project/tower/discipline. Switch to <strong>Register new drawing</strong> to create one.
                      </p>
                    )}
                  </div>
                ) : (
                <div className="rounded-lg border border-border bg-surface/40 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-foreground">
                      Floors this sheet covers <span className="font-normal text-muted-foreground">(first ticked is primary; pick multiple for typical-floor or batch creation)</span>
                    </label>
                    {building && building.floors.length > 0 && (
                      <div className="flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setFloorIds([...building.floors].sort((a, b) => a.floorOrder - b.floorOrder).map((f) => f.id))}
                          className="font-semibold text-primary hover:underline cursor-pointer"
                        >
                          Select all ({building.floors.length})
                        </button>
                        {floorIds.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setFloorIds([])}
                            className="font-semibold text-muted-foreground hover:text-danger cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {building && building.floors.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {[...building.floors].sort((a, b) => a.floorOrder - b.floorOrder).map((f) => {
                        const on = floorIds.includes(f.id);
                        return (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setFloorIds((cur) => (on ? cur.filter((x) => x !== f.id) : [...cur, f.id]))}
                            className={`h-8 px-2.5 rounded-md border text-xs font-mono font-semibold cursor-pointer transition-colors ${
                              on ? "border-primary bg-primary/10 text-primary" : "border-border bg-background text-muted-foreground hover:text-foreground"
                            }`}
                          >
                            {f.code}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">No floors defined yet for this building/tower.</p>
                  )}

                  {/* Inline Floor Generator (e.g., define 10 floors right here) */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                    <span className="text-xs font-semibold text-muted-foreground">Define floors for {building?.name || "tower"}:</span>
                    <input
                      type="number"
                      min={1}
                      max={120}
                      value={floorGenCount}
                      onChange={(e) => setFloorGenCount(e.target.value)}
                      aria-label="Number of floors"
                      className="h-8 w-20 rounded-md border border-border bg-background px-2 text-xs text-foreground font-mono"
                    />
                    <label className="inline-flex items-center gap-1.5 text-xs text-foreground cursor-pointer">
                      <input
                        type="checkbox"
                        checked={floorGenIncludeGround}
                        onChange={(e) => setFloorGenIncludeGround(e.target.checked)}
                        className="h-3.5 w-3.5 rounded border-border"
                      />
                      Include GF
                    </label>
                    <button
                      type="button"
                      disabled={generatingFloors}
                      onClick={handleGenerateFloors}
                      className="h-8 px-3 rounded-md border border-border bg-surface hover:bg-surface-hover text-xs font-semibold text-primary cursor-pointer disabled:opacity-50"
                    >
                      {generatingFloors ? "Generating…" : `Generate ${floorGenCount || 0} floors`}
                    </button>
                  </div>

                  {/* Approval & Monthly Schedule Creation Mode */}
                  <div className="flex flex-col gap-3 pt-2 border-t border-border/60 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="creationMode"
                            checked={creationMode === "SINGLE_SHEET"}
                            onChange={() => setCreationMode("SINGLE_SHEET")}
                          />
                          <span>Single drawing (1 approval)</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="radio"
                            name="creationMode"
                            checked={creationMode === "PER_FLOOR"}
                            onChange={() => setCreationMode("PER_FLOOR")}
                          />
                          <span>Separate drawing per floor (now)</span>
                        </label>
                        <label className={`inline-flex items-center gap-1.5 ${floorIds.length === 0 ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
                          <input
                            type="radio"
                            name="creationMode"
                            checked={creationMode === "RECURRING_FLOORS"}
                            disabled={floorIds.length === 0}
                            onChange={() => {
                              if (floorIds.length === 0) return;
                              setCreationMode("RECURRING_FLOORS");
                              if (!plannedSubmission) setPlannedSubmission(todayIST());
                            }}
                          />
                          <span>Monthly drawing track (auto-schedule approvals from start date)</span>
                        </label>
                      </div>
                      <span className="font-semibold text-primary">
                        {creationMode === "RECURRING_FLOORS"
                          ? seriesScheduleRows.length > 0
                            ? `Will generate ${seriesScheduleRows.length} monthly approval${seriesScheduleRows.length === 1 ? "" : "s"} (Design Task on Approval)`
                            : "Select at least one floor above to create a monthly track."
                          : `Will create: ${creationMode === "PER_FLOOR" && floorIds.length > 1 ? `${floorIds.length} drawings for approval` : "1 drawing for approval"}`}
                      </span>
                    </div>

                    {floorIds.length === 0 && (
                      <p className="text-muted-foreground">
                        Select at least one floor above to enable the monthly drawing track.
                      </p>
                    )}

                    {seriesScheduleRows.length > 1 && (
                      <div className="rounded-lg border border-border bg-surface p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-foreground">
                            Attachment option ({seriesScheduleRows.length} drawings)
                          </span>
                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="attachmentMode"
                                checked={attachmentMode === "FIRST_ONLY"}
                                onChange={() => setAttachmentMode("FIRST_ONLY")}
                              />
                              <span>1st approval attached now (rest manually later)</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="radio"
                                name="attachmentMode"
                                checked={attachmentMode === "PER_DESIGN"}
                                onChange={() => setAttachmentMode("PER_DESIGN")}
                              />
                              <span>Individual attachment per drawing</span>
                            </label>
                          </div>
                        </div>

                        <div className="divide-y divide-border/70 border border-border rounded-lg overflow-hidden bg-background">
                          {seriesScheduleRows.map((row, idx) => {
                            const rowFile =
                              attachmentMode === "PER_DESIGN"
                                ? perFloorFiles[row.id]?.file || (idx === 0 ? selectedFile : null)
                                : idx === 0
                                ? selectedFile
                                : null;
                            const rowCad =
                              attachmentMode === "PER_DESIGN"
                                ? perFloorFiles[row.id]?.cadFile || (idx === 0 ? stagedCadFile : null)
                                : idx === 0
                                ? stagedCadFile
                                : null;

                            return (
                              <div key={row.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className="font-mono font-semibold text-primary">#{idx + 1}</span>
                                  <span className="font-semibold text-foreground">{row.code}</span>
                                  <span className="text-muted-foreground">·</span>
                                  <span className="font-mono text-muted-foreground">
                                    Track date: {designDate(row.trackDate)}
                                  </span>
                                </div>

                                <div className="flex flex-wrap items-center gap-2">
                                  {rowFile ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-success-soft text-success-text border border-success-border font-medium max-w-[200px] truncate">
                                      <CheckCircle2 className="h-3 w-3 shrink-0" />
                                      <span className="truncate">{rowFile.name}</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-soft text-warning-text border border-warning-border font-medium">
                                      <AlertCircle className="h-3 w-3 shrink-0" />
                                      <span>Drawing is Missing</span>
                                    </span>
                                  )}

                                  {attachmentMode === "PER_DESIGN" && (
                                    <>
                                      <label className="inline-flex items-center gap-1 h-7 px-2.5 rounded border border-border bg-surface hover:bg-sunken text-foreground font-semibold cursor-pointer">
                                        <Upload className="h-3 w-3" />
                                        <span>{rowFile ? "Change file" : "Attach sheet"}</span>
                                        <input
                                          type="file"
                                          accept=".pdf,.dwg,.dxf,.zip,.png,.jpg,.jpeg,.tif,.tiff"
                                          className="hidden"
                                          onChange={(e) => {
                                            handlePerFloorFileSelect(row.id, "file", e.target.files?.[0] || null);
                                            e.target.value = "";
                                          }}
                                        />
                                      </label>
                                      <label className="inline-flex items-center gap-1 h-7 px-2 rounded border border-border bg-surface hover:bg-sunken text-muted-foreground hover:text-foreground font-medium cursor-pointer">
                                        <Paperclip className="h-3 w-3" />
                                        <span>{rowCad ? "CAD attached" : "+ CAD"}</span>
                                        <input
                                          type="file"
                                          accept=".dwg,.dxf,.zip"
                                          className="hidden"
                                          onChange={(e) => {
                                            handlePerFloorFileSelect(row.id, "cadFile", e.target.files?.[0] || null);
                                            e.target.value = "";
                                          }}
                                        />
                                      </label>
                                      {(perFloorFiles[row.id]?.file || perFloorFiles[row.id]?.cadFile) && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPerFloorFiles((prev) => {
                                              const next = { ...prev };
                                              delete next[row.id];
                                              return next;
                                            })
                                          }
                                          className="h-7 w-7 rounded border border-border hover:bg-danger-soft text-muted-foreground hover:text-danger-text inline-flex items-center justify-center cursor-pointer"
                                          title="Clear row attachment"
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                )}

                {/* Row 4: Drawing Track Start Date & Planned Approval SLA Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      {creationMode === "RECURRING_FLOORS" ? "Drawing track start date *" : "Planned submission"}
                    </label>
                    <input type="date" value={plannedSubmission} onChange={(e) => setPlannedSubmission(e.target.value)}
                      className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground" />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground">
                      {creationMode === "RECURRING_FLOORS" ? "1st Approval SLA target date" : "Planned approval"}
                    </label>
                    <input type="date" value={plannedApproval} min={plannedSubmission || undefined} onChange={(e) => setPlannedApproval(e.target.value)}
                      className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground" />
                  </div>
                </div>
              </>
            )}
          </AppCardContent>
          )}

          {/* Section 2: Drawing Identity & Revision Details */}
          {activeSection === 2 && (
          <AppCardContent className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Drawing number
                </label>
                <input
                  type="text"
                  value={isCreate ? "" : code}
                  disabled
                  readOnly
                  placeholder="Auto-generated on upload"
                  className="w-full h-10 rounded-lg border border-border bg-sunken px-3 text-xs text-muted-foreground font-mono disabled:opacity-80 cursor-not-allowed"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">
                  Reference number <span className="font-normal text-muted-foreground">(optional)</span>
                </label>
                <input
                  type="text"
                  value={referenceNumber}
                  maxLength={100}
                  onChange={(e) => setReferenceNumber(e.target.value)}
                  placeholder="e.g. EXT-REF-2026-01"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground font-mono focus:outline-hidden focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Revision *</label>
                <input
                  type="text"
                  required
                  value={isCreate ? "R0" : revision}
                  disabled
                  readOnly
                  placeholder="e.g. R0, R1"
                  className="w-full h-10 rounded-lg border border-border bg-sunken px-3 text-xs text-muted-foreground font-mono disabled:opacity-80 cursor-not-allowed"
                />
              </div>
            </div>
            {recordMode === "edit" && (
              <p className="text-xs text-muted-foreground">
                Drawing number and revision are fixed once registered. A new revision or file goes through Review.
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Drawing title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Tower 1 - typical floor architectural general arrangement plan"
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Drawing type</label>
                <select
                  value={drawingType}
                  onChange={(e) => setDrawingType(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary cursor-pointer"
                >
                  <option value="">Select type (optional)</option>
                  <option value="General Arrangement">General arrangement</option>
                  <option value="Detail Drawing">Detail drawing</option>
                  <option value="Shop Drawing">Shop drawing</option>
                  <option value="Section / Elevation">Section / elevation</option>
                  <option value="Schematic">Schematic</option>
                  <option value="As-Built">As-Built</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Drawing date</label>
                <input
                  type="date"
                  value={drawingDate}
                  onChange={(e) => setDrawingDate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary"
                />
              </div>
            </div>

              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-foreground block">File metadata</span>
                <div className="min-h-10 rounded-lg border border-border bg-sunken px-3 py-2 text-xs text-muted-foreground flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono">
                    {fileSize ? `File Size: ${fileSize}` : "File size will be calculated after file selection"}
                  </span>
                  {fileTypeLabel && (
                    <span className="text-xs font-mono text-foreground">{fileTypeLabel}</span>
                  )}
                </div>
              </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Revision change summary & markup notes</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detail key structural revisions, grid changes, clash resolution fixes…"
                className="w-full rounded-lg border border-border bg-background p-3 text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary resize-none"
              />
            </div>
          </AppCardContent>
          )}

          {/* Section 3: Interactive File Attachment & Record Summary */}
          {activeSection === 3 && (
          <AppCardContent className="p-5">
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-7 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-success-text" />
                    <span>Digital CAD / PDF file attachment</span>
                  </span>
                  <span className="text-muted-foreground">
                    PDF, DWG, DXF, ZIP, PNG, JPG, TIFF (up to 28 MB)
                  </span>
                </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.dwg,.dxf,.zip,.png,.jpg,.jpeg,.tif,.tiff"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  handleFileChange(e.target.files[0]);
                }
              }}
              className="hidden"
            />

            {!isCreate ? (
              <div className="p-4 rounded-lg border border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-lg bg-success-soft text-success-text flex items-center justify-center shrink-0 border border-success-border">
                    <Paperclip className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate">
                      {d?.fileName || (d?.fileUrl ? "Attached drawing file" : "No file attached")}
                    </div>
                    <div className="text-xs text-muted-foreground font-mono mt-0.5">
                      {d?.fileSize || "—"} · Rev {d?.revision} · {d?.submittedDate ? `submitted ${designDate(d.submittedDate)}` : "not submitted yet"}
                    </div>
                  </div>
                </div>
                {d?.fileUrl && (
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenFile && (
                      <button
                        type="button"
                        onClick={() => onOpenFile(d)}
                        className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-surface-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>View</span>
                      </button>
                    )}
                    <a
                      href={d.fileUrl.includes("?") ? `${d.fileUrl}&download=1` : `${d.fileUrl}?download=1`}
                      download={d.fileName || code || "drawing"}
                      className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-surface-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </a>
                  </div>
                )}
              </div>
            ) : !selectedFile ? (
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => fileInputRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); (e.currentTarget as HTMLElement).click(); } }}
                className={`p-8 rounded-lg border-2 border-dashed transition-all text-center space-y-3 cursor-pointer ${
                  isDragging
                    ? "border-primary bg-primary/5"
                    : "border-border hover:border-primary/50 hover:bg-muted/10 bg-muted/5"
                }`}
              >
                <div className="h-12 w-12 rounded-lg bg-success-soft text-success-text flex items-center justify-center mx-auto border border-success-border">
                  <Upload className="h-6 w-6" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-foreground">
                    Click to browse or drag and drop drawing file
                  </div>
                  <div className="text-xs text-muted-foreground mt-1">
                    Stored privately with a SHA-256 checksum • Up to 28 MB
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-lg border border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-10 w-10 rounded-lg bg-success-soft text-success-text flex items-center justify-center shrink-0 border border-success-border">
                    <Paperclip className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-foreground truncate select-all">
                      {selectedFile.name}
                    </div>
                    <div className="text-xs text-muted-foreground font-mono flex items-center gap-2 mt-0.5">
                      <span>{fileSize}</span>
                      <span>•</span>
                      <span className="text-success-text flex items-center gap-0.5 font-semibold">
                        <CheckCircle2 className="h-3 w-3" /> Ready for upload
                      </span>
                    </div>
                  </div>
                </div>

                {/* Staged File Action Buttons (Mandatory Zero Blind Upload Verification) */}
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handlePreviewFile}
                    className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-surface-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="View staged document in preview"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>View</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDownloadStagedFile}
                    className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-surface-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    title="Download staged document"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>

                  <button aria-label="Remove selected file"
                    type="button"
                    onClick={() => handleFileChange(null)}
                    className="h-8 w-8 rounded-lg hover:bg-danger-soft text-muted-foreground hover:text-danger-text inline-flex items-center justify-center transition-colors cursor-pointer"
                    title="Remove selected file"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}

            {isCreate && (
              <div className="mt-4 pt-4 border-t border-border/60 space-y-2">
                <input
                  ref={cadInputRef}
                  type="file"
                  accept=".dwg,.dxf,.zip"
                  onChange={(e) => {
                    handleCadFileChange(e.target.files?.[0] || null);
                    if (e.target) e.target.value = "";
                  }}
                  className="hidden"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-foreground">Companion CAD package (.DWG / .DXF / .ZIP · optional)</span>
                  {!stagedCadFile && (
                    <button
                      type="button"
                      onClick={() => cadInputRef.current?.click()}
                      className="h-8 px-3 rounded-lg border border-border bg-background hover:bg-surface-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                      <span>Attach CAD file</span>
                    </button>
                  )}
                </div>
                {stagedCadFile && (
                  <div className="p-3 rounded-lg border border-border bg-surface flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-foreground truncate">{stagedCadFile.name}</div>
                      <div className="text-xs text-muted-foreground font-mono">{formatBytes(stagedCadFile.size)}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {cadPreviewUrl && (
                        <a
                          href={cadPreviewUrl}
                          download={stagedCadFile.name}
                          className="h-8 px-2.5 rounded-lg border border-border bg-background hover:bg-surface-hover text-foreground text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Download</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCadFileChange(null)}
                        aria-label="Remove CAD file"
                        className="h-8 w-8 rounded-lg hover:bg-danger-soft text-muted-foreground hover:text-danger-text inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
              </div>

              <div className="xl:col-span-5 rounded-lg border border-border bg-sunken/30 p-4 space-y-3 text-xs">
                <div className="font-semibold text-sm text-foreground">Record summary</div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-muted-foreground block">Status</span>
                    <span className="font-semibold text-foreground">{isCreate ? "Draft registration" : d?.status || "—"}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Revision</span>
                    <span className="font-mono font-semibold text-foreground">{isCreate ? "R0" : revision || "—"}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Project</span>
                    <span className="font-semibold text-foreground">{project || "—"}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Discipline</span>
                    <span className="font-semibold text-foreground">
                      {isCreate ? activeDept?.name || "—" : discipline || "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Track start date</span>
                    <span className="font-mono font-semibold text-foreground">
                      {plannedSubmission
                        ? designDate(plannedSubmission)
                        : d?.plannedSubmissionDate
                        ? designDate(d.plannedSubmissionDate)
                        : "—"}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground block">Approval SLA</span>
                    <span className="font-mono font-semibold text-foreground">
                      {plannedApproval
                        ? designDate(plannedApproval)
                        : d?.plannedApprovalDate
                        ? designDate(d.plannedApprovalDate)
                        : "—"}
                    </span>
                  </div>
                </div>
                <div className="pt-2 border-t border-border flex items-center justify-between text-muted-foreground">
                  <span>Attachment status</span>
                  <span className="font-semibold text-foreground">
                    {isCreate
                      ? selectedFile
                        ? `Staged (${fileSize})`
                        : "Not attached yet"
                      : d?.fileUrl
                      ? `Attached (${d?.fileSize || "—"})`
                      : "Drawing is Missing"}
                  </span>
                </div>
              </div>
            </div>
          </AppCardContent>
          )}

          {/* Section Navigation Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-3 bg-sunken/30">
            <AppButton
              type="button"
              variant="outline"
              size="sm"
              disabled={activeSection === 1}
              onClick={() => setActiveSection((prev) => (prev > 1 ? ((prev - 1) as 1 | 2 | 3) : 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5 mr-1" />
              Previous section
            </AppButton>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              Section {activeSection} of 3
            </span>
            {activeSection < 3 ? (
              <AppButton
                type="button"
                size="sm"
                onClick={() => setActiveSection((prev) => (prev < 3 ? ((prev + 1) as 1 | 2 | 3) : 3))}
              >
                Next section
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </AppButton>
            ) : (
              <span className="text-xs font-semibold text-success-text">Ready on final section</span>
            )}
          </div>
        </AppCard>
      </RecordFieldset>
    </TransactionFormLayout>
    </RecordModeProvider>
  );
};

