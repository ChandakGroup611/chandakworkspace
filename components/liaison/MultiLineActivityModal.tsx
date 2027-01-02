"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "react-toastify";
import { AlertTriangle, Copy, Loader2, Lock, Plus, Trash2 } from "lucide-react";
import { AppButton } from "@/components/ui/AppButton";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getActivityExtrasForForm,
  getExistingActivitiesForDate,
  getMultiActivityOptions,
  reopenLiaisonMilestoneForActivity,
  reopenLiaisonStageForActivity,
  saveMultiLineActivities,
  updateDailyActivityStructured,
  type ExistingDayActivityRef,
  type MultiActivityOptions,
} from "@/lib/actions/liaison-daily";
import { ACTIVITY_CATEGORIES, CASE_STATUSES, LEAVE_CATEGORY, STAGE_STATUSES } from "@/lib/liaison/constants";
import { listLiaisonStatusMaster } from "@/lib/actions/liaison-daily";
import { isLeaveSession, LEAVE_SESSION_TEXT, parseSessionNotes } from "@/lib/liaison/session-notes";
import { NO_PEOPLE, PEOPLE_MAX, type AuthorityPeople } from "@/lib/liaison/authority-people";
import { parseActivitySpeech, splitActivityText } from "@/lib/liaison/activity-voice";
import { formatTenantDate, todayIST } from "@/lib/utils/date-utils";
import { ActivityVoiceBar, type ActivityFillResult } from "./ActivityVoiceBar";
import { DepartmentsField } from "./DepartmentsField";

export interface ActivityModalRecord {
  id: string;
  log_date: string;
  project_id: string;
  case_id: string | null;
  stage_id: string | null;
  status: string;
  activity_type?: string | null;
  notes?: string | null;
  first_half_log?: string | null;
  second_half_log?: string | null;
  due_date?: string | null;
  user_name?: string | null;
  can_edit?: boolean;
}

interface ActivityLine {
  uid: string;
  project_id: string;
  case_id: string;
  stage_id: string;
  status: string;
  first_half_category: string;
  first_half: string;
  second_half_category: string;
  second_half: string;
  full_day_category: string;
  full_day: string;
  /** Authority people, as typed, for each part of the day. */
  people: AuthorityPeople;
  internal_department_ids: string[];
}

interface LineError {
  project_id?: string;
  status?: string;
  session?: string;
  cat1?: string;
  cat2?: string;
  cat3?: string;
}

let uidSeq = 1;
const makeUid = () => `al-${Date.now()}-${uidSeq++}`;

function toActivityLineFromRecord(rec: ActivityModalRecord): ActivityLine {
  const parsed = parseSessionNotes(
    rec.notes,
    rec.first_half_log,
    rec.second_half_log,
    rec.activity_type || undefined
  );
  return {
    uid: makeUid(),
    project_id: rec.project_id || "",
    case_id: rec.case_id || "",
    stage_id: rec.stage_id || "",
    status: rec.stage_id || rec.case_id ? rec.status || "" : "",
    first_half_category: parsed.h1Cat,
    first_half: parsed.h1Note,
    second_half_category: parsed.h2Cat,
    second_half: parsed.h2Note,
    full_day_category: parsed.fdCat,
    full_day: parsed.fdNote,
    people: NO_PEOPLE,
    internal_department_ids: [],
  };
}

const emptyLine = (projectId = ""): ActivityLine => ({
  uid: makeUid(),
  project_id: projectId,
  case_id: "",
  stage_id: "",
  status: "",
  first_half_category: "",
  first_half: "",
  second_half_category: "",
  second_half: "",
  full_day_category: "",
  full_day: "",
  people: NO_PEOPLE,
  internal_department_ids: [],
});

/** Authority people of one part of the day: typed names, separated by commas. */
function PeopleInput({ id, value, view, disabled, onChange }: { id: string; value: string; view: boolean; disabled: boolean; onChange: (value: string) => void }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-foreground">
        Authority person
      </label>
      <input
        id={id}
        type="text"
        autoComplete="off"
        maxLength={PEOPLE_MAX}
        value={value}
        disabled={view || disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder={view ? "—" : "Names, separated by commas"}
        className="h-9 w-full rounded-md border border-border bg-surface px-2.5 text-[13px] text-foreground focus:border-primary focus:outline-none disabled:cursor-not-allowed disabled:bg-sunken"
      />
    </div>
  );
}

export function MultiLineActivityModal({
  open,
  onOpenChange,
  mode = "create",
  initialRecord = null,
  defaultProjectId,
  defaultCaseId,
  defaultStageId,
  onSaved,
  onSwitchToEdit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode?: "create" | "edit" | "view";
  initialRecord?: ActivityModalRecord | null;
  defaultProjectId?: string | null;
  defaultCaseId?: string | null;
  defaultStageId?: string | null;
  onSaved?: () => void;
  onSwitchToEdit?: (rec: ActivityModalRecord) => void;
}) {
  const [activeMode, setActiveMode] = useState<"create" | "edit" | "view">(mode);
  const [activeRecord, setActiveRecord] = useState<ActivityModalRecord | null>(initialRecord);
  // Milestone and stage statuses come from Liaison masters; the fixed lists are only a fallback.
  const [masterStatuses, setMasterStatuses] = useState<string[]>([]);
  useEffect(() => {
    let live = true;
    listLiaisonStatusMaster().then((r) => {
      if (live && r.success) setMasterStatuses(r.data.filter((m) => m.is_active !== false).map((m) => String(m.name)));
    });
    return () => {
      live = false;
    };
  }, []);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [opts, setOpts] = useState<MultiActivityOptions>({ projects: [], milestones: [], stages: [] });
  const [existingForDate, setExistingForDate] = useState<ExistingDayActivityRef[]>([]);
  const [activityDate, setActivityDate] = useState(() => todayIST());
  const [lines, setLines] = useState<ActivityLine[]>([]);
  const [activeLineUid, setActiveLineUid] = useState<string>("");
  const [errors, setErrors] = useState<Record<string, LineError>>({});
  const [reopenCtx, setReopenCtx] = useState<{ lineUid: string; kind: "milestone" | "stage" } | null>(null);
  const [reopeningId, setReopeningId] = useState<string | null>(null);
  const [dupCtx, setDupCtx] = useState<{
    lineUid: string;
    target: "project" | "milestone" | "stage";
    existing: ExistingDayActivityRef;
  } | null>(null);

  // The authority person and departments of the saved activity on screen. null until they are read, and
  // while it is null a save leaves them as they are.
  const [savedExtras, setSavedExtras] = useState<{ id: string; departments: { id: string; name: string }[] } | null>(null);
  const recordId = open && activeMode !== "create" ? activeRecord?.id || "" : "";
  const extrasReady = Boolean(opts.extras_ready);
  useEffect(() => {
    if (!recordId || !extrasReady) return;
    let live = true;
    getActivityExtrasForForm(recordId).then((r) => {
      if (!live) return;
      if (!r.success) return void toast.error("Could not load the authority person and departments. Saving will not change them.");
      setSavedExtras({
        id: recordId,
        departments: r.data.internal_department_ids.map((id) => ({ id, name: opts.departments?.find((d) => d.id === id)?.name || "Archived department" })),
      });
      const saved = r.data.authority_people;
      // An older activity has one person from the master: shown in the part of the day it has a note for
      const older = saved.h1 || saved.h2 || saved.fd ? "" : (r.data.authority_names[0] || "").replace(/,\s*(.+)$/, " ($1)").replace(/[,;]/g, " ");
      setLines((prev) =>
        prev.map((l) => ({
          ...l,
          people: older ? { ...NO_PEOPLE, [l.full_day.trim() ? "fd" : l.first_half.trim() ? "h1" : "h2"]: older } : saved,
          internal_department_ids: r.data.internal_department_ids,
        }))
      );
    });
    return () => {
      live = false;
    };
  }, [recordId, extrasReady, opts.departments]);
  const extrasLoaded = !recordId || savedExtras?.id === recordId;
  const showExtras = extrasReady && extrasLoaded;
  const showPeople = showExtras && Boolean(opts.people_ready);
  const extrasOf = (l: ActivityLine) =>
    showExtras ? { ...(showPeople && { authority_people: l.people }), internal_department_ids: l.internal_department_ids } : {};
  const categories = (opts.categories || [...ACTIVITY_CATEGORIES]).filter(Boolean);

  const isView = activeMode === "view";
  const isEdit = activeMode === "edit";
  const isCreate = activeMode === "create";

  useEffect(() => {
    if (!open) return;
    setActiveMode(mode);
    setActiveRecord(initialRecord);
    setErrors({});
    setReopenCtx(null);
    setDupCtx(null);
    setSavedExtras(null);

    const initDate =
      (mode === "edit" || mode === "view") && initialRecord?.log_date
        ? initialRecord.log_date.slice(0, 10)
        : todayIST();
    setActivityDate(initDate);

    setLoading(true);
    Promise.all([getMultiActivityOptions(), getExistingActivitiesForDate(initDate)]).then(
      ([res, existingRes]) => {
        setLoading(false);
        if (!res.success) {
          toast.error(res.error || "Could not load projects.");
          return;
        }
        setOpts(res.data);
        setExistingForDate(existingRes.success ? existingRes.data : []);

        if ((mode === "edit" || mode === "view") && initialRecord) {
          const recLine = toActivityLineFromRecord(initialRecord);
          setLines([recLine]);
          setActiveLineUid(recLine.uid);
          return;
        }

        const defaultMs = defaultCaseId ? res.data.milestones.find((m) => m.id === defaultCaseId) : undefined;
        const initMs = defaultMs && !defaultMs.is_closed ? defaultMs : undefined;
        // A closed milestone is not filled in, but its project still is
        const initProj = defaultProjectId || defaultMs?.project_id || res.data.projects[0]?.id || "";
        const initSt = defaultStageId
          ? res.data.stages.find((s) => s.id === defaultStageId && !s.is_closed)
          : undefined;
        const firstUid = makeUid();
        setLines([
          {
            uid: firstUid,
            project_id: initMs?.project_id || initProj,
            case_id: initMs?.id || "",
            stage_id: initSt?.id || "",
            status: initSt?.status || initMs?.status || "",
            first_half_category: "",
            first_half: "",
            second_half_category: "",
            second_half: "",
            full_day_category: "",
            full_day: "",
            people: NO_PEOPLE,
            internal_department_ids: [],
          },
        ]);
        setActiveLineUid(firstUid);
      }
    );
  }, [open, mode, initialRecord, defaultProjectId, defaultCaseId, defaultStageId]);

  const handleDateChange = async (nextDate: string, nowLines: ActivityLine[] = lines) => {
    setActivityDate(nextDate);
    if (!nextDate) return;
    const res = await getExistingActivitiesForDate(nextDate);
    if (!res.success) return;
    setExistingForDate(res.data);
    if (isCreate) {
      for (const l of nowLines) {
        if (!l.project_id) continue;
        const dup = res.data.find(
          (r) =>
            r.project_id === l.project_id &&
            (r.case_id || "") === (l.case_id || "") &&
            (r.stage_id || "") === (l.stage_id || "")
        );
        if (dup) {
          setDupCtx({
            lineUid: l.uid,
            target: l.stage_id ? "stage" : l.case_id ? "milestone" : "project",
            existing: dup,
          });
          break;
        }
      }
    }
  };

  const findDuplicate = (
    projectId: string,
    caseId: string,
    stageId: string,
    excludeRowId?: string | null
  ): ExistingDayActivityRef | undefined => {
    if (!projectId) return undefined;
    return existingForDate.find(
      (r) =>
        r.id !== excludeRowId &&
        r.project_id === projectId &&
        (r.case_id || "") === (caseId || "") &&
        (r.stage_id || "") === (stageId || "")
    );
  };

  const clearLineError = (uid: string, field: keyof LineError) => {
    setErrors((prev) => {
      const curr = prev[uid];
      if (!curr || !curr[field]) return prev;
      const next = { ...curr };
      delete next[field];
      return { ...prev, [uid]: next };
    });
  };

  const updateLine = (uid: string, patch: Partial<ActivityLine>) => {
    if (isView) return;
    setLines((prev) =>
      prev.map((l) => {
        if (l.uid !== uid) return l;
        const next = { ...l, ...patch };
        if (patch.project_id !== undefined && patch.project_id !== l.project_id) {
          next.case_id = "";
          next.stage_id = "";
          next.status = "";
          clearLineError(uid, "project_id");
          if (patch.project_id && isCreate) {
            const dup = findDuplicate(patch.project_id, "", "");
            if (dup) {
              setDupCtx({ lineUid: uid, target: "project", existing: dup });
            }
          }
        }
        if (patch.case_id !== undefined && patch.case_id !== l.case_id) {
          next.stage_id = "";
          const ms = opts.milestones.find((m) => m.id === patch.case_id);
          next.status = ms ? ms.status : "";
          clearLineError(uid, "status");
          if (isCreate) {
            if (patch.case_id) {
              const dup = findDuplicate(next.project_id, patch.case_id, "");
              if (dup) setDupCtx({ lineUid: uid, target: "milestone", existing: dup });
            } else if (next.project_id) {
              const dup = findDuplicate(next.project_id, "", "");
              if (dup) setDupCtx({ lineUid: uid, target: "project", existing: dup });
            }
          }
        }
        if (patch.stage_id !== undefined && patch.stage_id !== l.stage_id) {
          const st = opts.stages.find((s) => s.id === patch.stage_id);
          const ms = opts.milestones.find((m) => m.id === next.case_id);
          next.status = st ? st.status : ms ? ms.status : "";
          clearLineError(uid, "status");
          if (patch.stage_id && isCreate) {
            const dup = findDuplicate(next.project_id, next.case_id, patch.stage_id);
            if (dup) {
              setDupCtx({ lineUid: uid, target: "stage", existing: dup });
            }
          }
        }
        if (patch.status !== undefined) clearLineError(uid, "status");
        if (patch.first_half_category !== undefined) clearLineError(uid, "cat1");
        if (patch.second_half_category !== undefined) clearLineError(uid, "cat2");
        if (patch.full_day_category !== undefined) clearLineError(uid, "cat3");
        if (
          patch.first_half !== undefined ||
          patch.second_half !== undefined ||
          patch.full_day !== undefined
        ) {
          clearLineError(uid, "session");
        }
        return next;
      })
    );
  };

  // The last fill, so that filling the corrected text again replaces it instead of adding to it
  const lastFill = useRef<{ before: ActivityLine; after: ActivityLine; added: string[] } | null>(null);
  useEffect(() => {
    lastFill.current = null;
  }, [activeLineUid]);

  /** One spoken or pasted activity put on a line. Fields that were not mentioned stay as they are. */
  const heardOnLine = (text: string, line: ActivityLine) => {
    const heard = parseActivitySpeech(text, {
      today: todayIST(),
      projects: opts.projects,
      milestones: opts.milestones,
      stages: opts.stages,
      statuses: masterStatuses.length ? masterStatuses : [...CASE_STATUSES],
      categories,
      contacts: showPeople ? opts.contacts || [] : [],
      departments: showExtras ? opts.departments || [] : [],
      project_id: line.project_id,
      case_id: line.case_id,
    });
    const projectId = heard.project_id || line.project_id;
    const caseId = heard.case_id ?? (projectId === line.project_id ? line.case_id : "");
    const stageId = heard.stage_id ?? (caseId === line.case_id ? line.stage_id : "");
    const moved = projectId !== line.project_id || caseId !== line.case_id || stageId !== line.stage_id;
    const current = opts.stages.find((s) => s.id === stageId)?.status || opts.milestones.find((m) => m.id === caseId)?.status || "";
    const { h1, h2, fd } = heard.sessions;
    const next: ActivityLine = {
      ...line,
      project_id: projectId,
      case_id: caseId,
      stage_id: stageId,
      status: stageId || caseId ? heard.status || (moved ? current : line.status) : "",
      ...(h1 && { first_half_category: h1.category || line.first_half_category, first_half: h1.note || line.first_half }),
      ...(h2 && { second_half_category: h2.category || line.second_half_category, second_half: h2.note || line.second_half }),
      ...(fd && { full_day_category: fd.category || line.full_day_category, full_day: fd.note || line.full_day }),
      people: { h1: h1?.people ?? line.people.h1, h2: h2?.people ?? line.people.h2, fd: fd?.people ?? line.people.fd },
      ...(heard.department_ids && { internal_department_ids: heard.department_ids }),
    };
    const noStatus = Boolean(heard.status) && !(stageId || caseId);
    return {
      next,
      moved,
      date: heard.date,
      filled: heard.filled.filter((f) => (f !== "Status" || !noStatus) && (f !== "Authority person" || showPeople)),
      unclear: noStatus ? [...heard.unclear, "The status needs a milestone or stage. Pick one, then set the status."] : heard.unclear,
    };
  };

  /** Fills the line on screen, and adds a line for each further activity in the text. Nothing is saved. */
  const fillFromText = (input: string): ActivityFillResult => {
    const start = lines.find((l) => l.uid === activeLineUid) || lines[0];
    const parts = splitActivityText(input);
    if (!start || !parts.length) return { activities: 0, filled: [], unclear: [] };
    const again = lastFill.current && lastFill.current.after === start ? lastFill.current : null;
    const before = again ? again.before : start;
    const kept = again ? lines.filter((l) => !again.added.includes(l.uid)) : lines;
    const at = kept.findIndex((l) => l.uid === start.uid);

    const made: ActivityLine[] = [];
    const unclear: string[] = [];
    const otherDates: string[] = [];
    let filled: string[] = [];
    let date: string | undefined;
    let moved = false;
    for (const part of parts) {
      const last = made[made.length - 1];
      const base: ActivityLine = !last ? before : part.copy ? { ...last, uid: makeUid() } : emptyLine(last.project_id);
      const heard = heardOnLine(part.text, base);
      if (heard.date) {
        if (date && heard.date !== date) {
          otherDates.push(heard.date);
          continue;
        }
        date = heard.date;
      }
      // A copied half day that is now said to be a full day, or the other way round, keeps only what was said
      if (last && part.copy) {
        const { next } = heard;
        if (next.full_day !== base.full_day) Object.assign(next, { first_half: "", first_half_category: "", second_half: "", second_half_category: "" });
        else if (next.first_half !== base.first_half || next.second_half !== base.second_half) Object.assign(next, { full_day: "", full_day_category: "" });
      }
      if (!made.length) ({ filled, moved } = heard);
      made.push(heard.next);
      unclear.push(...heard.unclear.map((u) => (parts.length > 1 ? `Activity #${at + made.length}: ${u}` : u)));
    }
    if (otherDates.length) {
      const days = Array.from(new Set(otherDates)).map((d) => formatTenantDate(d)).join(", ");
      unclear.push(
        `${otherDates.length} ${otherDates.length === 1 ? "activity is" : "activities are"} for another date (${days}) and ${otherDates.length === 1 ? "was" : "were"} not added. One save is for one date, so save this first and then paste ${otherDates.length === 1 ? "it" : "them"} again.`
      );
    }

    const next = [...kept.slice(0, at), ...made, ...kept.slice(at + 1)];
    lastFill.current = { before, after: made[0], added: made.slice(1).map((l) => l.uid) };
    setLines(next);
    setErrors({});
    if (date && date !== activityDate) {
      void handleDateChange(date, next);
    } else if (moved) {
      const { project_id, case_id, stage_id } = made[0];
      const dup = findDuplicate(project_id, case_id, stage_id);
      if (dup) setDupCtx({ lineUid: start.uid, target: stage_id ? "stage" : case_id ? "milestone" : "project", existing: dup });
    }
    return { activities: made.length, filled, unclear };
  };

  const addLine = () => {
    const line = emptyLine(lines[lines.length - 1]?.project_id || opts.projects[0]?.id);
    setLines((prev) => [...prev, line]);
    setActiveLineUid(line.uid);
  };

  const copyLine = (uid: string) => {
    const newUid = makeUid();
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.uid === uid);
      if (idx < 0) return prev;
      const next = [...prev];
      next.splice(idx + 1, 0, { ...prev[idx], uid: newUid });
      return next;
    });
    setActiveLineUid(newUid);
  };

  const removeLine = (uid: string) => {
    if (lines.length <= 1) return;
    setLines((prev) => {
      const next = prev.filter((l) => l.uid !== uid);
      if (activeLineUid === uid) setActiveLineUid(next[next.length - 1]?.uid || "");
      return next;
    });
    setErrors((prev) => {
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  };

  const handleReopen = async (id: string) => {
    if (!reopenCtx) return;
    setReopeningId(id);
    if (reopenCtx.kind === "milestone") {
      const res = await reopenLiaisonMilestoneForActivity(id);
      setReopeningId(null);
      if (!res.success) return void toast.error(res.error || "Could not reopen milestone.");
      setOpts((prev) => ({
        ...prev,
        milestones: prev.milestones.map((m) =>
          m.id === id ? { ...m, status: res.data.status, is_closed: false } : m
        ),
      }));
      updateLine(reopenCtx.lineUid, { case_id: id, stage_id: "", status: res.data.status });
      toast.success("Milestone reopened and selected.");
    } else {
      const res = await reopenLiaisonStageForActivity(id);
      setReopeningId(null);
      if (!res.success) return void toast.error(res.error || "Could not reopen stage.");
      setOpts((prev) => ({
        ...prev,
        stages: prev.stages.map((s) =>
          s.id === id ? { ...s, status: res.data.status, is_closed: false } : s
        ),
      }));
      updateLine(reopenCtx.lineUid, { stage_id: id, status: res.data.status });
      toast.success("Stage reopened and selected.");
    }
    setReopenCtx(null);
  };

  const handleDupChangeSelection = () => {
    if (!dupCtx) return;
    const { lineUid, target } = dupCtx;
    setDupCtx(null);
    if (target === "stage") {
      updateLine(lineUid, { stage_id: "" });
    } else if (target === "milestone") {
      updateLine(lineUid, { case_id: "", stage_id: "", status: "" });
    } else {
      updateLine(lineUid, { project_id: "", case_id: "", stage_id: "", status: "" });
    }
  };

  const handleDupEditExisting = () => {
    if (!dupCtx) return;
    const ex = dupCtx.existing;
    setDupCtx(null);
    const rec: ActivityModalRecord = {
      id: ex.id,
      log_date: ex.log_date,
      project_id: ex.project_id,
      case_id: ex.case_id,
      stage_id: ex.stage_id,
      status: ex.status,
      activity_type: ex.activity_type,
      notes: ex.notes,
      first_half_log: ex.first_half_log,
      second_half_log: ex.second_half_log,
      due_date: ex.due_date,
      user_name: ex.user_name,
      can_edit: ex.can_edit,
    };
    if (onSwitchToEdit) {
      onSwitchToEdit(rec);
    }
    setActiveMode(ex.can_edit ? "edit" : "view");
    setActiveRecord(rec);
    setActivityDate(rec.log_date.slice(0, 10));
    setErrors({});
    setLines([toActivityLineFromRecord(rec)]);
    toast.info(
      ex.can_edit
        ? "Opened existing activity in Edit mode."
        : "Opened existing activity in View mode (read-only)."
    );
  };

  const handleSave = async () => {
    if (isView) return;
    const nextErrs: Record<string, LineError> = {};
    let firstBadElId: string | null = null;
    const batchKeys = new Set<string>();

    for (const l of lines) {
      const le: LineError = {};
      if (!l.project_id) {
        le.project_id = "Project is required.";
        if (!firstBadElId) firstBadElId = `al-proj-${l.uid}`;
      }
      if ((l.stage_id || l.case_id) && !l.status) {
        le.status = l.stage_id ? "Stage status is required." : "Milestone status is required.";
        if (!firstBadElId) firstBadElId = `al-st-${l.uid}`;
      }
      const h1 = l.first_half.trim();
      const h2 = l.second_half.trim();
      const fd = l.full_day.trim();
      if (!h1 && !h2 && !fd) {
        le.session = "Fill at least 1st Half Note, 2nd Half Note, or Full Day Note.";
        if (!firstBadElId) firstBadElId = `al-h1-${l.uid}`;
      } else if ((h1 || h2) && fd) {
        le.session = "Cannot save both Half-day (1st/2nd) and Full Day notes together. Clear one side first.";
        if (!firstBadElId) firstBadElId = `al-fd-${l.uid}`;
      }
      if (h1 && !l.first_half_category) {
        le.cat1 = "Select 1st Half Category.";
        if (!firstBadElId) firstBadElId = `al-c1-${l.uid}`;
      }
      if (h2 && !l.second_half_category) {
        le.cat2 = "Select 2nd Half Category.";
        if (!firstBadElId) firstBadElId = `al-c2-${l.uid}`;
      }
      if (fd && !l.full_day_category) {
        le.cat3 = "Select Full Day Category.";
        if (!firstBadElId) firstBadElId = `al-c3-${l.uid}`;
      }

      if (l.project_id && isCreate) {
        const key = `${l.project_id}|${l.case_id || ""}|${l.stage_id || ""}`;
        if (batchKeys.has(key)) {
          le.project_id = l.stage_id
            ? "Duplicate stage in this batch for this day."
            : l.case_id
            ? "Duplicate milestone in this batch for this day."
            : "Duplicate project-level activity in this batch for this day.";
          if (!firstBadElId) {
            firstBadElId = l.stage_id ? `al-sg-${l.uid}` : l.case_id ? `al-ms-${l.uid}` : `al-proj-${l.uid}`;
          }
        }
        batchKeys.add(key);
      }

      // A frozen part is not saved, so only a name in an open part needs its note
      const lone = showPeople && !le.session ? (fd ? "" : l.people.h1.trim() && !h1 ? "1st Half" : l.people.h2.trim() && !h2 ? "2nd Half" : "") : "";
      if (lone) {
        le.session = `Add the ${lone} Note, or clear its authority person.`;
        if (!firstBadElId) firstBadElId = `al-${lone === "1st Half" ? "h1" : "h2"}-${l.uid}`;
      }

      if (Object.keys(le).length > 0) nextErrs[l.uid] = le;
    }

    if (Object.keys(nextErrs).length > 0) {
      setErrors(nextErrs);
      const firstErrUid = Object.keys(nextErrs)[0];
      if (firstErrUid) setActiveLineUid(firstErrUid);
      if (firstBadElId) {
        setTimeout(() => {
          const el = document.getElementById(firstBadElId!);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
          el?.focus();
        }, 30);
      }
      return;
    }

    // Check against existing activities for this date BEFORE saving — always show the proper warning popup
    // (covers auto-selected Project on Create modal open, Milestone-level, and Stage-level identically).
    if (isCreate || isEdit) {
      const excludeId = isEdit ? activeRecord?.id || null : null;
      for (const l of lines) {
        if (!l.project_id) continue;
        const dup = findDuplicate(l.project_id, l.case_id, l.stage_id, excludeId);
        if (dup) {
          setDupCtx({
            lineUid: l.uid,
            target: l.stage_id ? "stage" : l.case_id ? "milestone" : "project",
            existing: dup,
          });
          return;
        }
      }
    }

    setSaving(true);
    if (isEdit && activeRecord) {
      const l = lines[0];
      const h1 = l.first_half.trim();
      const h2 = l.second_half.trim();
      const fd = l.full_day.trim();
      const res = await updateDailyActivityStructured(activeRecord.id, {
        activity_date: activityDate,
        project_id: l.project_id,
        case_id: l.case_id || null,
        stage_id: l.stage_id || null,
        status: l.stage_id || l.case_id ? l.status : null,
        first_half_category: h1 ? l.first_half_category : "",
        first_half: h1,
        second_half_category: h2 ? l.second_half_category : "",
        second_half: h2,
        full_day_category: fd ? l.full_day_category : "",
        full_day: fd,
        ...extrasOf(l),
      });
      setSaving(false);
      if (!res.success) {
        toast.error(res.error || "Could not update activity.");
        return;
      }
      toast.success("Activity updated.");
      for (const note of res.data.status_notes) toast.info(note, { autoClose: 8000 });
      onOpenChange(false);
      onSaved?.();
      return;
    }

    const res = await saveMultiLineActivities({
      activity_date: activityDate,
      lines: lines.map((l) => {
        const h1 = l.first_half.trim();
        const h2 = l.second_half.trim();
        const fd = l.full_day.trim();
        return {
          project_id: l.project_id,
          case_id: l.case_id || null,
          stage_id: l.stage_id || null,
          status: l.stage_id || l.case_id ? l.status : null,
          first_half_category: h1 ? l.first_half_category : "",
          first_half: h1,
          second_half_category: h2 ? l.second_half_category : "",
          second_half: h2,
          full_day_category: fd ? l.full_day_category : "",
          full_day: fd,
          ...extrasOf(l),
        };
      }),
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.error || "Could not save activities.");
      return;
    }
    toast.success(`Saved ${res.data.saved} ${res.data.saved === 1 ? "activity" : "activities"}.`);
    for (const note of res.data.status_notes) toast.info(note, { autoClose: 8000 });
    onOpenChange(false);
    onSaved?.();
  };

  const reopenLine = reopenCtx ? lines.find((l) => l.uid === reopenCtx.lineUid) || null : null;
  const closedMilestonesForModal = reopenLine
    ? opts.milestones.filter((m) => m.project_id === reopenLine.project_id && m.is_closed)
    : [];
  const closedStagesForModal = reopenLine
    ? opts.stages.filter((s) => s.case_id === reopenLine.case_id && s.is_closed)
    : [];

  // The help beside Speak uses the names of the project on screen
  const exampleProject = lines.find((l) => l.uid === activeLineUid)?.project_id;
  const openHere = opts.milestones.filter((m) => m.project_id === exampleProject && !m.is_closed);
  const exampleMilestone = openHere.find((m) => opts.stages.some((s) => s.case_id === m.id && !s.is_closed)) || openHere[0];

  const statusNames = masterStatuses.length ? masterStatuses : [...CASE_STATUSES];

  const titleText = isView
    ? "View Daily Activity"
    : isEdit
    ? "Edit Daily Activity"
    : "Log Daily Activities";

  const parentDeadlinePassed = Boolean(
    isView &&
      activeRecord &&
      (activeRecord.case_id || activeRecord.stage_id) &&
      activeRecord.due_date &&
      activeRecord.due_date.slice(0, 10) < todayIST()
  );

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl overflow-y-auto">
          <DialogHeader>
            <div className="flex flex-wrap items-center justify-between gap-3 pr-10">
              <div>
                <DialogTitle>{titleText}</DialogTitle>
                <p className="mt-0.5 text-xs text-muted">
                  {isView
                    ? "Read-only view matching the activity form."
                    : "Enter 1st/2nd Half or Full Day — the other side locks automatically."}
                </p>
              </div>
              <label className="flex items-center gap-2 text-[12px] font-semibold text-foreground">
                <span>Activity date <span className="text-danger-text">*</span></span>
                <input
                  type="date"
                  value={activityDate}
                  disabled={isView}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="h-9 rounded-md border border-border bg-surface px-2.5 text-[13px] disabled:bg-sunken disabled:opacity-80"
                />
              </label>
            </div>
          </DialogHeader>

          {parentDeadlinePassed && activeRecord?.due_date && (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-sunken px-3 py-2 text-[12px] font-medium text-muted">
              <Lock className="h-3.5 w-3.5" aria-hidden />
              Parent deadline passed ({formatTenantDate(activeRecord.due_date)}) — view only.
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading projects and milestones…
            </div>
          ) : (
            <div className="space-y-3">
              {isCreate && lines.length > 0 && (
                <ActivityVoiceBar
                  key={activeLineUid || lines[0].uid}
                  onFill={fillFromText}
                  example={{
                    project: opts.projects.find((p) => p.id === exampleProject)?.name,
                    milestone: exampleMilestone?.title,
                    stage: opts.stages.find((s) => s.case_id === exampleMilestone?.id && !s.is_closed)?.name,
                    department: opts.departments?.[0]?.name,
                    status: statusNames.find((s) => /progress/i.test(s)) || statusNames[0],
                    people: showPeople,
                  }}
                />
              )}

              {/* Fixed-height horizontal scrollable line pill strip — form below NEVER shrinks! */}
              {isCreate && (
                <div className="flex items-center gap-1.5 overflow-x-auto rounded-lg border border-border bg-sunken/40 p-1.5">
                  {lines.map((line, i) => {
                    const isActive = line.uid === (activeLineUid || lines[0]?.uid);
                    const hasData = Boolean(
                      line.first_half.trim() || line.second_half.trim() || line.full_day.trim()
                    );
                    const hasErr = Boolean(errors[line.uid] && Object.keys(errors[line.uid]).length > 0);
                    const pName =
                      opts.projects.find((p) => p.id === line.project_id)?.name || "Project";
                    return (
                      <button
                        key={line.uid}
                        type="button"
                        onClick={() => setActiveLineUid(line.uid)}
                        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                          isActive
                            ? "border-primary bg-primary text-primary-foreground"
                            : hasErr
                            ? "border-danger bg-danger-soft text-danger-text"
                            : "border-border bg-surface text-foreground hover:bg-surface-hover"
                        }`}
                      >
                        <span
                          className={`h-2 w-2 rounded-full ${
                            hasErr
                              ? "bg-danger"
                              : hasData
                              ? isActive
                                ? "bg-primary-foreground"
                                : "bg-success"
                              : isActive
                              ? "bg-primary-foreground/50"
                              : "bg-muted/40"
                          }`}
                        />
                        <span>#{i + 1} {pName}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {lines
                .filter((line) => !isCreate || line.uid === (activeLineUid || lines[0]?.uid))
                .map((l) => {
                const idx = lines.findIndex((x) => x.uid === l.uid);
                const le = errors[l.uid] || {};
                const openMilestones = opts.milestones.filter(
                  (m) => m.project_id === l.project_id && (!m.is_closed || m.id === l.case_id)
                );
                const closedMilestones = opts.milestones.filter(
                  (m) => m.project_id === l.project_id && m.is_closed && m.id !== l.case_id
                );
                const openStages = opts.stages.filter(
                  (s) => s.case_id === l.case_id && (!s.is_closed || s.id === l.stage_id)
                );
                const closedStages = opts.stages.filter(
                  (s) => s.case_id === l.case_id && s.is_closed && s.id !== l.stage_id
                );
                const hasStatusTarget = Boolean(l.stage_id || l.case_id);
                const fieldBase =
                  "h-9 w-full rounded-md border bg-surface px-2.5 text-[13px] text-foreground focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed";

                // Pure Note-text freeze rule (identical in Create and Edit)
                const isLeave1 = isLeaveSession(l.first_half_category, l.first_half);
                const isLeave2 = isLeaveSession(l.second_half_category, l.second_half);
                const isLeave3 = isLeaveSession(l.full_day_category, l.full_day);
                const has1 = isLeave1 || Boolean(l.first_half.trim());
                const has2 = isLeave2 || Boolean(l.second_half.trim());
                const has3 = isLeave3 || Boolean(l.full_day.trim());
                const hasHalf = has1 || has2;
                const hasConflict = hasHalf && has3;
                const freezeFull = !isView && !hasConflict && hasHalf;
                const freezeHalf = !isView && !hasConflict && has3;
                const linksFor = (cat: string): string[] => {
                  const clean = cat.trim();
                  if (!clean) return [];
                  if (opts.category_links && clean in opts.category_links) return opts.category_links[clean] || [];
                  const out: string[] = [];
                  if (/authority/i.test(clean)) out.push("authority_contacts");
                  if (/internal\s+meeting|\bmeeting\b/i.test(clean)) out.push("departments");
                  return out;
                };
                const hasMaster = (cat: string, key: string) => linksFor(cat).includes(key);
                const showPeople1 = !freezeHalf && !isLeave1 && showPeople && (hasMaster(l.first_half_category, "authority_contacts") || Boolean(l.people.h1.trim()));
                const showPeople2 = !freezeHalf && !isLeave2 && showPeople && (hasMaster(l.second_half_category, "authority_contacts") || Boolean(l.people.h2.trim()));
                const showPeople3 = !freezeFull && !isLeave3 && showPeople && (hasMaster(l.full_day_category, "authority_contacts") || Boolean(l.people.fd.trim()));
                const showDept1 = !freezeHalf && !isLeave1 && showExtras && hasMaster(l.first_half_category, "departments");
                const showDept2 = !freezeHalf && !isLeave2 && showExtras && hasMaster(l.second_half_category, "departments");
                const showDept3 = !freezeFull && !isLeave3 && showExtras && hasMaster(l.full_day_category, "departments");
                const savedDeptsFallback =
                  showExtras &&
                  l.internal_department_ids.length > 0 &&
                  !showDept1 &&
                  !showDept2 &&
                  !showDept3;
                const deptOptions = [
                  ...(opts.departments || []),
                  ...(savedExtras?.departments || []).filter((d) => !opts.departments?.some((o) => o.id === d.id)),
                ];

                return (
                  <div
                    key={l.uid}
                    className={`rounded-xl border p-3 space-y-2.5 ${
                      Object.keys(le).length > 0 || hasConflict
                        ? "border-danger bg-danger-soft/20"
                        : "border-border bg-sunken/30"
                    }`}
                  >
                    {isCreate && (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                        <span className="text-[12.5px] font-bold text-foreground">
                          Activity #{idx + 1}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <AppButton
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => copyLine(l.uid)}
                            leftIcon={<Copy className="h-3.5 w-3.5" />}
                          >
                            Copy line
                          </AppButton>
                          <AppButton
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={lines.length <= 1}
                            onClick={() => removeLine(l.uid)}
                            className="text-danger-text border-danger/30 hover:bg-danger-soft"
                            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          >
                            Delete
                          </AppButton>
                        </div>
                      </div>
                    )}

                    <div className={`grid grid-cols-1 gap-2.5 sm:grid-cols-2 ${hasStatusTarget ? "lg:grid-cols-4" : "lg:grid-cols-3"}`}>
                      <div>
                        <label htmlFor={`al-proj-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Project <span className="text-danger-text">*</span>
                        </label>
                        <select
                          id={`al-proj-${l.uid}`}
                          value={l.project_id}
                          disabled={isView}
                          onChange={(e) => updateLine(l.uid, { project_id: e.target.value })}
                          className={`${fieldBase} ${le.project_id ? "border-danger" : "border-border focus:border-primary"}`}
                        >
                          <option value="">Select project</option>
                          {opts.projects.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        {le.project_id && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.project_id}</p>}
                      </div>

                      <div>
                        <label htmlFor={`al-ms-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Milestone
                        </label>
                        <select
                          id={`al-ms-${l.uid}`}
                          value={l.case_id}
                          disabled={isView}
                          onChange={(e) => updateLine(l.uid, { case_id: e.target.value })}
                          className={`${fieldBase} border-border focus:border-primary`}
                        >
                          <option value="">Project only (no milestone)</option>
                          {openMilestones.map((m) => (
                            <option key={m.id} value={m.id}>{m.case_no} · {m.title}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label htmlFor={`al-sg-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Stage
                        </label>
                        <select
                          id={`al-sg-${l.uid}`}
                          value={l.stage_id}
                          disabled={isView || !l.case_id || openStages.length === 0}
                          onChange={(e) => updateLine(l.uid, { stage_id: e.target.value })}
                          className={`${fieldBase} border-border focus:border-primary disabled:opacity-60`}
                        >
                          <option value="">{openStages.length ? "No stage (Milestone level)" : "No open stages"}</option>
                          {openStages.map((s) => (
                            <option key={s.id} value={s.id}>{s.seq}. {s.name}</option>
                          ))}
                        </select>
                      </div>

                      {hasStatusTarget && (
                        <div>
                          <label htmlFor={`al-st-${l.uid}`} className="mb-1 flex items-center justify-between text-[11.5px] font-semibold text-foreground">
                            <span>{l.stage_id ? "Stage Status" : "Milestone Status"} <span className="text-danger-text">*</span></span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                l.stage_id
                                  ? "bg-info-soft text-info-text"
                                  : "bg-accent-soft text-primary"
                              }`}
                            >
                              {l.stage_id ? "Stage" : "Milestone"}
                            </span>
                          </label>
                          <select
                            id={`al-st-${l.uid}`}
                            value={l.status}
                            disabled={isView}
                            onChange={(e) => updateLine(l.uid, { status: e.target.value })}
                            className={`${fieldBase} ${
                              le.status
                                ? "border-danger"
                                : l.stage_id
                                ? "border-info bg-info-soft/40"
                                : "border-primary/50 bg-accent-soft/40"
                            }`}
                          >
                            {(masterStatuses.length ? masterStatuses : [...(l.stage_id ? STAGE_STATUSES : CASE_STATUSES)]).map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                            {!(masterStatuses.length ? masterStatuses : [...(l.stage_id ? STAGE_STATUSES : CASE_STATUSES)]).includes(l.status) && l.status && (
                              <option value={l.status}>{l.status}</option>
                            )}
                          </select>
                          {le.status && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.status}</p>}
                        </div>
                      )}
                    </div>

                    {savedDeptsFallback && (
                      <div>
                        <label htmlFor={`al-dp-${l.uid}`} className="mb-1 block text-[11.5px] font-semibold text-foreground">
                          Internal departments
                        </label>
                        <DepartmentsField
                          id={`al-dp-${l.uid}`}
                          options={deptOptions}
                          value={l.internal_department_ids}
                          disabled={isView}
                          onChange={(next) => updateLine(l.uid, { internal_department_ids: next })}
                        />
                      </div>
                    )}

                    {!isView && ((opts.can_reopen_milestone && closedMilestones.length > 0) || (opts.can_reopen_stage && closedStages.length > 0)) && (
                      <div className="flex flex-wrap gap-2">
                        {opts.can_reopen_milestone && closedMilestones.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-2.5 py-1.5 text-[11.5px] text-warning-text">
                            <span>
                              {closedMilestones.length} closed milestone{closedMilestones.length === 1 ? "" : "s"} hidden
                            </span>
                            <button
                              type="button"
                              onClick={() => setReopenCtx({ lineUid: l.uid, kind: "milestone" })}
                              className="font-bold underline cursor-pointer"
                            >
                              Reopen milestone
                            </button>
                          </div>
                        )}
                        {opts.can_reopen_stage && closedStages.length > 0 && (
                          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-2.5 py-1.5 text-[11.5px] text-warning-text">
                            <span>
                              {closedStages.length} closed stage{closedStages.length === 1 ? "" : "s"} hidden
                            </span>
                            <button
                              type="button"
                              onClick={() => setReopenCtx({ lineUid: l.uid, kind: "stage" })}
                              className="font-bold underline cursor-pointer"
                            >
                              Reopen stage
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {hasConflict && !isView && (
                      <div className="flex items-center gap-2 rounded-lg border border-danger/40 bg-danger-soft px-2.5 py-1.5 text-[11.5px] font-medium text-danger-text">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Legacy conflict: both Half-day and Full Day notes are filled. Clear either side to proceed.
                      </div>
                    )}

                    {/* 3 Independent Session Blocks — pure Note-text freeze rule + Leave toggle */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div
                        className={`space-y-2 rounded-lg border p-2.5 transition-opacity ${
                          freezeHalf
                            ? "border-border bg-sunken opacity-50"
                            : isLeave1
                            ? "border-warning-border bg-warning-soft/40"
                            : le.session || le.cat1
                            ? "border-danger bg-surface"
                            : has1
                            ? "border-primary bg-surface"
                            : "border-border bg-surface"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[12px] font-bold text-primary">
                          <span>1st Half</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              freezeHalf
                                ? "border border-warning-border bg-warning-soft text-warning-text"
                                : isLeave1
                                ? "border border-warning-border bg-warning-soft text-warning-text"
                                : hasConflict
                                ? "bg-danger-soft text-danger-text"
                                : has1
                                ? "bg-accent-soft text-primary"
                                : "bg-sunken text-muted"
                            }`}
                          >
                            {freezeHalf ? "Frozen" : isLeave1 ? "Leave" : hasConflict ? "Conflict" : has1 ? "Active" : "Open"}
                          </span>
                        </div>
                        <label className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-[12px] font-semibold ${isLeave1 ? "border-warning-border bg-warning-soft text-warning-text" : "border-border bg-sunken/50 text-foreground"} ${isView || freezeHalf ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-primary"
                            checked={isLeave1}
                            disabled={isView || freezeHalf}
                            onChange={(e) => {
                              if (e.target.checked) {
                                updateLine(l.uid, { first_half_category: LEAVE_CATEGORY, first_half: LEAVE_SESSION_TEXT.h1, people: { ...l.people, h1: "" } });
                              } else {
                                updateLine(l.uid, { first_half_category: "", first_half: "" });
                              }
                            }}
                          />
                          <span>On leave (1st Half)</span>
                        </label>
                        <div>
                          <label htmlFor={`al-c1-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            1st Half Category
                          </label>
                          <select
                            id={`al-c1-${l.uid}`}
                            value={l.first_half_category}
                            disabled={isView || freezeHalf || isLeave1}
                            onChange={(e) => updateLine(l.uid, { first_half_category: e.target.value })}
                            className={`${fieldBase} ${le.cat1 ? "border-danger" : "border-border focus:border-primary"}`}
                          >
                            <option value="">Select category</option>
                            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                            {l.first_half_category && !categories.includes(l.first_half_category) && (
                              <option value={l.first_half_category}>{l.first_half_category}</option>
                            )}
                          </select>
                          {le.cat1 && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.cat1}</p>}
                        </div>
                        <div>
                          <label htmlFor={`al-h1-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            1st Half Note
                          </label>
                          <textarea
                            id={`al-h1-${l.uid}`}
                            rows={2}
                            value={l.first_half}
                            disabled={isView || freezeHalf}
                            readOnly={isLeave1}
                            onChange={(e) => { if (!isLeave1) updateLine(l.uid, { first_half: e.target.value }); }}
                            placeholder={isView ? "—" : "Morning activity"}
                            className={`w-full rounded-md border px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed ${isLeave1 ? "border-warning-border bg-warning-soft/60 font-semibold text-warning-text" : "border-border bg-surface"}`}
                          />
                        </div>
                        {showPeople1 && (
                          <PeopleInput
                            id={`al-p1-${l.uid}`}
                            value={l.people.h1}
                            view={isView}
                            disabled={freezeHalf || isLeave1}
                            onChange={(h1) => updateLine(l.uid, { people: { ...l.people, h1 } })}
                          />
                        )}
                        {showDept1 && (
                          <div>
                            <label htmlFor={`al-dp1-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                              Internal departments
                            </label>
                            <DepartmentsField
                              id={`al-dp1-${l.uid}`}
                              options={deptOptions}
                              value={l.internal_department_ids}
                              disabled={isView}
                              onChange={(next) => updateLine(l.uid, { internal_department_ids: next })}
                            />
                          </div>
                        )}
                      </div>

                      <div
                        className={`space-y-2 rounded-lg border p-2.5 transition-opacity ${
                          freezeHalf
                            ? "border-border bg-sunken opacity-50"
                            : isLeave2
                            ? "border-warning-border bg-warning-soft/40"
                            : le.session || le.cat2
                            ? "border-danger bg-surface"
                            : has2
                            ? "border-primary bg-surface"
                            : "border-border bg-surface"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[12px] font-bold text-primary">
                          <span>2nd Half</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              freezeHalf
                                ? "border border-warning-border bg-warning-soft text-warning-text"
                                : isLeave2
                                ? "border border-warning-border bg-warning-soft text-warning-text"
                                : hasConflict
                                ? "bg-danger-soft text-danger-text"
                                : has2
                                ? "bg-accent-soft text-primary"
                                : "bg-sunken text-muted"
                            }`}
                          >
                            {freezeHalf ? "Frozen" : isLeave2 ? "Leave" : hasConflict ? "Conflict" : has2 ? "Active" : "Open"}
                          </span>
                        </div>
                        <label className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-[12px] font-semibold ${isLeave2 ? "border-warning-border bg-warning-soft text-warning-text" : "border-border bg-sunken/50 text-foreground"} ${isView || freezeHalf ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-primary"
                            checked={isLeave2}
                            disabled={isView || freezeHalf}
                            onChange={(e) => {
                              if (e.target.checked) {
                                updateLine(l.uid, { second_half_category: LEAVE_CATEGORY, second_half: LEAVE_SESSION_TEXT.h2, people: { ...l.people, h2: "" } });
                              } else {
                                updateLine(l.uid, { second_half_category: "", second_half: "" });
                              }
                            }}
                          />
                          <span>On leave (2nd Half)</span>
                        </label>
                        <div>
                          <label htmlFor={`al-c2-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            2nd Half Category
                          </label>
                          <select
                            id={`al-c2-${l.uid}`}
                            value={l.second_half_category}
                            disabled={isView || freezeHalf || isLeave2}
                            onChange={(e) => updateLine(l.uid, { second_half_category: e.target.value })}
                            className={`${fieldBase} ${le.cat2 ? "border-danger" : "border-border focus:border-primary"}`}
                          >
                            <option value="">Select category</option>
                            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                            {l.second_half_category && !categories.includes(l.second_half_category) && (
                              <option value={l.second_half_category}>{l.second_half_category}</option>
                            )}
                          </select>
                          {le.cat2 && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.cat2}</p>}
                        </div>
                        <div>
                          <label htmlFor={`al-h2-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            2nd Half Note
                          </label>
                          <textarea
                            id={`al-h2-${l.uid}`}
                            rows={2}
                            value={l.second_half}
                            disabled={isView || freezeHalf}
                            readOnly={isLeave2}
                            onChange={(e) => { if (!isLeave2) updateLine(l.uid, { second_half: e.target.value }); }}
                            placeholder={isView ? "—" : "Afternoon activity"}
                            className={`w-full rounded-md border px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed ${isLeave2 ? "border-warning-border bg-warning-soft/60 font-semibold text-warning-text" : "border-border bg-surface"}`}
                          />
                        </div>
                        {showPeople2 && (
                          <PeopleInput
                            id={`al-p2-${l.uid}`}
                            value={l.people.h2}
                            view={isView}
                            disabled={freezeHalf || isLeave2}
                            onChange={(h2) => updateLine(l.uid, { people: { ...l.people, h2 } })}
                          />
                        )}
                        {showDept2 && (
                          <div>
                            <label htmlFor={`al-dp2-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                              Internal departments
                            </label>
                            <DepartmentsField
                              id={`al-dp2-${l.uid}`}
                              options={deptOptions}
                              value={l.internal_department_ids}
                              disabled={isView}
                              onChange={(next) => updateLine(l.uid, { internal_department_ids: next })}
                            />
                          </div>
                        )}
                      </div>

                      <div
                        className={`space-y-2 rounded-lg border p-2.5 transition-opacity ${
                          freezeFull
                            ? "border-border bg-sunken opacity-50"
                            : isLeave3
                            ? "border-warning-border bg-warning-soft/40"
                            : le.session || le.cat3
                            ? "border-danger bg-surface"
                            : has3
                            ? "border-primary bg-surface"
                            : "border-border bg-surface"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[12px] font-bold text-primary">
                          <span>Full Day</span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              freezeFull
                                ? "border border-warning-border bg-warning-soft text-warning-text"
                                : isLeave3
                                ? "border border-warning-border bg-warning-soft text-warning-text"
                                : hasConflict
                                ? "bg-danger-soft text-danger-text"
                                : has3
                                ? "bg-accent-soft text-primary"
                                : "bg-sunken text-muted"
                            }`}
                          >
                            {freezeFull ? "Frozen" : isLeave3 ? "Leave" : hasConflict ? "Conflict" : has3 ? "Active" : "Open"}
                          </span>
                        </div>
                        <label className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-[12px] font-semibold ${isLeave3 ? "border-warning-border bg-warning-soft text-warning-text" : "border-border bg-sunken/50 text-foreground"} ${isView || freezeFull ? "cursor-not-allowed opacity-70" : "cursor-pointer"}`}>
                          <input
                            type="checkbox"
                            className="h-3.5 w-3.5 accent-primary"
                            checked={isLeave3}
                            disabled={isView || freezeFull}
                            onChange={(e) => {
                              if (e.target.checked) {
                                updateLine(l.uid, { full_day_category: LEAVE_CATEGORY, full_day: LEAVE_SESSION_TEXT.fd, people: { ...l.people, fd: "" } });
                              } else {
                                updateLine(l.uid, { full_day_category: "", full_day: "" });
                              }
                            }}
                          />
                          <span>On leave (Full Day)</span>
                        </label>
                        <div>
                          <label htmlFor={`al-c3-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            Full Day Category
                          </label>
                          <select
                            id={`al-c3-${l.uid}`}
                            value={l.full_day_category}
                            disabled={isView || freezeFull || isLeave3}
                            onChange={(e) => updateLine(l.uid, { full_day_category: e.target.value })}
                            className={`${fieldBase} ${le.cat3 ? "border-danger" : "border-border focus:border-primary"}`}
                          >
                            <option value="">Select category</option>
                            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                            {l.full_day_category && !categories.includes(l.full_day_category) && (
                              <option value={l.full_day_category}>{l.full_day_category}</option>
                            )}
                          </select>
                          {le.cat3 && <p className="mt-1 text-[11px] font-medium text-danger-text">{le.cat3}</p>}
                        </div>
                        <div>
                          <label htmlFor={`al-fd-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                            Full Day Note
                          </label>
                          <textarea
                            id={`al-fd-${l.uid}`}
                            rows={2}
                            value={l.full_day}
                            disabled={isView || freezeFull}
                            readOnly={isLeave3}
                            onChange={(e) => { if (!isLeave3) updateLine(l.uid, { full_day: e.target.value }); }}
                            placeholder={isView ? "—" : "Full day activity"}
                            className={`w-full rounded-md border px-2.5 py-1.5 text-[13px] focus:border-primary focus:outline-none disabled:bg-sunken disabled:cursor-not-allowed ${isLeave3 ? "border-warning-border bg-warning-soft/60 font-semibold text-warning-text" : "border-border bg-surface"}`}
                          />
                        </div>
                        {showPeople3 && (
                          <PeopleInput
                            id={`al-p3-${l.uid}`}
                            value={l.people.fd}
                            view={isView}
                            disabled={freezeFull || isLeave3}
                            onChange={(fd) => updateLine(l.uid, { people: { ...l.people, fd } })}
                          />
                        )}
                        {showDept3 && (
                          <div>
                            <label htmlFor={`al-dp3-${l.uid}`} className="mb-1 block text-[11px] font-semibold text-foreground">
                              Internal departments
                            </label>
                            <DepartmentsField
                              id={`al-dp3-${l.uid}`}
                              options={deptOptions}
                              value={l.internal_department_ids}
                              disabled={isView}
                              onChange={(next) => updateLine(l.uid, { internal_department_ids: next })}
                            />
                          </div>
                        )}
                      </div>
                    </div>
                    {le.session && (
                      <p className="text-[11.5px] font-semibold text-danger-text">{le.session}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <DialogFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 sm:justify-between">
            <div>
              {isCreate && (
                <AppButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addLine}
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                >
                  Add activity line
                </AppButton>
              )}
            </div>
            <div className="flex items-center gap-2">
              <AppButton type="button" variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                {isView ? "Close" : "Cancel"}
              </AppButton>
              {!isView && (
                <AppButton type="button" variant="primary" size="sm" isLoading={saving} onClick={handleSave}>
                  {isEdit
                    ? "Save changes"
                    : `Save ${lines.length} ${lines.length === 1 ? "activity" : "activities"}`}
                </AppButton>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Duplicate Activity Warning Popup (1 per day per Project, Milestone, or Stage) */}
      <Dialog open={Boolean(dupCtx)} onOpenChange={(o) => !o && handleDupChangeSelection()}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-warning-text">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              <span>Activity already exists for this day</span>
            </DialogTitle>
          </DialogHeader>
          {dupCtx && (
            <div className="space-y-3 text-[13px] text-foreground">
              <p className="break-words">
                An activity is already created for this{" "}
                <strong>{dupCtx.target}</strong> on{" "}
                <strong>{formatTenantDate(dupCtx.existing.log_date)}</strong>. If you want to change anything,
                kindly edit <strong>{dupCtx.existing.label}</strong>.
              </p>
              <div className="rounded-lg border border-border bg-sunken/60 p-3 text-[12px]">
                <div className="break-words font-semibold text-primary">{dupCtx.existing.label}</div>
                <div className="mt-0.5 text-muted">
                  Owner: {dupCtx.existing.user_name} · Status: {dupCtx.existing.status}
                </div>
              </div>
            </div>
          )}
          <DialogFooter className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <AppButton type="button" variant="outline" size="sm" onClick={handleDupChangeSelection}>
              Change selection
            </AppButton>
            {dupCtx?.target === "project" && (
              <AppButton type="button" variant="outline" size="sm" onClick={() => setDupCtx(null)}>
                Select milestone / stage
              </AppButton>
            )}
            <AppButton type="button" variant="primary" size="sm" onClick={handleDupEditExisting}>
              {dupCtx?.existing.can_edit ? "Edit existing activity" : "View existing activity"}
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reopen Closed Milestone or Stage Dialog */}
      <Dialog open={Boolean(reopenCtx)} onOpenChange={(o) => !o && setReopenCtx(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {reopenCtx?.kind === "stage" ? "Reopen closed stage" : "Reopen closed milestone"}
            </DialogTitle>
          </DialogHeader>
          <p className="text-[12.5px] text-muted">
            Closed {reopenCtx?.kind === "stage" ? "stages" : "milestones"} are hidden from selection. Reopen one to log activity on it:
          </p>
          <div className="max-h-64 space-y-2 overflow-y-auto">
            {(reopenCtx?.kind === "stage" ? closedStagesForModal : closedMilestonesForModal).map((item: any) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface p-2.5"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-semibold text-foreground">
                    {item.case_no ? `${item.case_no} · ${item.title}` : `${item.seq}. ${item.name}`}
                  </div>
                  <div className="text-[11px] text-muted">Status: {item.status}</div>
                </div>
                <AppButton
                  type="button"
                  size="sm"
                  variant="primary"
                  isLoading={reopeningId === item.id}
                  onClick={() => handleReopen(item.id)}
                >
                  Reopen &amp; select
                </AppButton>
              </div>
            ))}
          </div>
          <DialogFooter>
            <AppButton type="button" variant="outline" size="sm" onClick={() => setReopenCtx(null)}>
              Close
            </AppButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
