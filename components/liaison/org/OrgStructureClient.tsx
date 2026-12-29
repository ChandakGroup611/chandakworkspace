"use client";

import React, { useCallback, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Eye, Minus, Plus } from "lucide-react";
import { saveLiaisonDescription, setLiaisonManager, undoLiaisonManagerChange, type OrgStructure } from "@/lib/actions/liaison-org";
import { buildTree, canSeeEveryone, makesLoop } from "@/lib/liaison/org-rules";
import { teamLayout, wholeLayout, type CardMode } from "@/lib/liaison/org-layout";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppTabs } from "@/components/ui/AppTabs";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { SidePeekDrawer } from "@/components/ui/SidePeekDrawer";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { undoToast } from "../undoToast";
import { OrgChart } from "./OrgChart";
import { OrgPhoneList, OrgTable } from "./OrgLists";
import { OrgPersonPanel } from "./OrgPersonPanel";
import { OrgSearch } from "./OrgSearch";
import { PersonChip, plural } from "./parts";
import s from "./org.module.css";

const PATH = "/liaison/org-structure";

type View = "team" | "whole" | "list";
const VIEWS: { id: View; label: string }[] = [
  { id: "team", label: "Team by team" },
  { id: "whole", label: "Whole structure" },
  { id: "list", label: "List" },
];
const MODES: { id: CardMode; label: string }[] = [
  { id: "what", label: "What they do" },
  { id: "work", label: "Current work" },
  { id: "names", label: "Names only" },
];
/** Up to this many people, every team starts open in the whole structure. */
const OPEN_ALL_UP_TO = 60;
const NO_MANAGER_SHOWN = 40;
const LINK = "min-h-10 rounded-md px-1.5 text-[13.5px] font-semibold text-accent-soft-text hover:underline focus-visible:outline-2 focus-visible:outline-ring";

function Header({ children }: { children?: React.ReactNode }) {
  return (
    <PageHeader
      title="Org structure"
      description="See who reports to whom, and what each person and team is working on."
      breadcrumbs={[{ label: "Liaison", href: "/liaison" }, { label: "Org structure" }]}
      actions={children}
    />
  );
}

export function OrgStructureClient({ result }: { result: { success: true; data: OrgStructure } | { success: false; error: string } }) {
  const router = useRouter();
  if (!result.success)
    return (
      <>
        <Header />
        <ErrorState message={result.error} onRetry={() => router.refresh()} />
        <p className="text-center"><Link href={PATH} prefetch={false} className={LINK}>Open my own view</Link></p>
      </>
    );
  if (!result.data.people.length) return <><Header /><EmptyState title="No people yet" description="People appear here once they have access to Liaison Tracker." /></>;
  // Another person's view starts fresh, at their own team
  return <OrgStructureView key={result.data.viewer.id} data={result.data} />;
}

function OrgStructureView({ data }: { data: OrgStructure }) {
  const router = useRouter();
  const { viewer, meId } = data;
  /** Looking through someone else's eyes: everything is read-only. */
  const viewingAs = viewer.id !== meId;
  const [switching, startSwitch] = useTransition();
  const viewAs = (id: string) => startSwitch(() => router.push(id && id !== meId ? `${PATH}?as=${id}` : PATH, { scroll: false }));
  // Changes show at once; the server's answer then replaces them
  const [source, setSource] = useState(data);
  const [people, setPeople] = useState(data.people);
  if (source !== data) {
    setSource(data);
    setPeople(data.people);
  }

  const tree = useMemo(() => buildTree(people), [people]);
  const main = tree.tops[0];

  const [view, setView] = useState<View>("team");
  const [pickedMode, setMode] = useState<CardMode | null>(null);
  const mode = pickedMode ?? (view === "whole" ? "names" : "what");
  const [pickedId, setPickedId] = useState(viewer.id);
  const [pickedTop, setPickedTop] = useState(() => {
    const me = tree.byId.get(viewer.id);
    return me && !tree.reports(me.id).length && me.managerId ? me.managerId : viewer.id;
  });
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(people.length <= OPEN_ALL_UP_TO ? people.map((p) => p.id) : tree.chain(viewer.id).map((p) => p.id)));
  const [zoom, setZoom] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const wide = useMediaQuery("(min-width: 1280px)", true);
  const phone = useMediaQuery("(max-width: 767px)", false);

  // Someone may have left since they were picked
  const selected = tree.byId.get(pickedId) || tree.byId.get(viewer.id) || main;
  const top = tree.byId.get(pickedTop) || main;
  const chain = tree.chain(top.id);

  const select = useCallback((id: string) => {
    setPickedId(id);
    setPanelOpen(true);
  }, []);
  /** Opens the team the person is in (or leads), and selects them. */
  const goTo = useCallback(
    (id: string) => {
      const p = tree.byId.get(id);
      if (!p) return;
      select(id);
      setPickedTop(tree.reports(id).length || !p.managerId ? id : p.managerId);
      setOpen((was) => new Set([...was, ...tree.chain(id).map((x) => x.id)]));
      setZoom(null);
    },
    [tree, select]
  );
  const openTeam = useCallback((id: string) => {
    setPickedTop(id);
    setPickedId(id);
    setZoom(null);
    // Focus follows to the person now at the top
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-org-chart] [data-person="${id}"]`)?.focus({ preventScroll: true }));
  }, []);
  const toggle = useCallback((id: string) => {
    setOpen((was) => {
      const next = new Set(was);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);

  const wholeTop = chain[0];
  const layout = useMemo(() => {
    if (view === "team") return teamLayout(top.id, tree.reports(top.id).map((p) => p.id), mode);
    if (view === "whole") return wholeLayout(wholeTop.id, tree.reports, (id) => open.has(id), mode);
    return null;
  }, [view, top.id, wholeTop.id, tree, open, mode]);

  /** One save at a time, so two quick changes cannot land in the wrong order. */
  const save = async (work: () => Promise<{ success: boolean; error?: string }>, fallback: string): Promise<string | null> => {
    setSaving(true);
    try {
      const res = await work();
      return res.success ? null : res.error || fallback;
    } catch {
      return fallback;
    } finally {
      setSaving(false);
    }
  };

  const changeManager = async (personId: string, managerId: string | null) => {
    const person = tree.byId.get(personId);
    if (!person || makesLoop(tree, personId, managerId)) return;
    const before = people;
    setPeople(people.map((p) => (p.id === personId ? { ...p, managerId, savedManagerId: managerId } : p)));
    setOpen((was) => (managerId ? new Set([...was, managerId]) : was));
    const error = await save(() => setLiaisonManager({ personId, managerId, expectedManagerId: person.savedManagerId }), "The manager could not be saved. Try again.");
    if (error) {
      setPeople(before);
      toast.error(error);
      router.refresh();
      return;
    }
    const manager = managerId ? tree.byId.get(managerId) : null;
    undoToast(manager ? `${person.name} now reports to ${manager.name}` : `${person.name} has no manager now`, async () => {
      const problem = await save(() => undoLiaisonManagerChange(personId), "This could not be undone. Try again.");
      if (problem) toast.error(problem);
      else toast.info("Undone");
      router.refresh();
    });
  };

  const saveDescription = async (personId: string, text: string) => {
    let saved: string | null = null;
    const error = await save(async () => {
      const res = await saveLiaisonDescription(personId, text);
      if (res.success) saved = res.data;
      return res;
    }, "The description could not be saved. Try again.");
    if (!error) {
      setPeople((all) => all.map((p) => (p.id === personId ? { ...p, description: saved } : p)));
      toast.success("Description saved");
    }
    return error;
  };

  const panel = (
    <OrgPersonPanel key={selected.id} person={selected} people={people} tree={tree} viewer={viewer} meId={meId} readOnly={viewingAs} canOpenTimeline={data.canOpenTimeline} saving={saving} onSelect={goTo} onChangeManager={changeManager} onSaveDescription={saveDescription} />
  );
  const list = { tree, meId, selectedId: selected.id, onSelect: select };
  const without = tree.tops.slice(1);
  const step = (by: number) => setZoom(Math.min(1.6, Math.max(0.2, Math.round((scale + by) * 10) / 10)));
  const zoomButton = "inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-[13px] font-medium text-subtle hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <div className={s.root}>
      <Header>
        <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          <OrgSearch people={people} tree={tree} meId={meId} onPick={goTo} />
          {data.viewAs && (
            <div className="w-full sm:w-72">
              <span aria-hidden className="mb-1 block text-[12.5px] text-muted">View as</span>
              <SearchableSelect
                ariaLabel="View as"
                className="!h-10"
                value={viewer.id}
                disabled={switching}
                onChange={viewAs}
                searchPlaceholder="Search people"
                options={data.viewAs.map((p) => ({ value: p.id, label: `${p.name} (${p.role})`, sublabel: p.id === meId ? "You" : undefined }))}
              />
            </div>
          )}
        </div>
      </Header>

      {viewingAs && (
        <div role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border bg-accent-soft px-3.5 py-1.5 text-[13px] text-accent-soft-text">
          <Eye className="h-4 w-4 shrink-0" aria-hidden />
          <span>This is what {tree.byId.get(viewer.id)?.name || "this person"} sees. Nothing can be changed in this view.</span>
          <button type="button" className={cn(LINK, "ml-auto")} disabled={switching} onClick={() => viewAs(meId)}>Back to my view</button>
        </div>
      )}

      {!phone && (
        <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <AppTabs variant="segmented" aria-label="View" items={VIEWS} value={view} onValueChange={(v) => { setView(v as View); setZoom(null); }} />
          {view !== "list" && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 lg:ml-auto">
              <div className="flex items-center gap-2">
                <span className="text-[13px] text-muted" aria-hidden>Cards show</span>
                <AppTabs variant="segmented" aria-label="Cards show" items={MODES} value={mode} onValueChange={(m) => setMode(m as CardMode)} />
              </div>
              <div role="group" aria-label="Zoom" className="inline-flex items-center rounded-lg border border-border bg-sunken p-0.5">
                <button type="button" aria-label="Zoom out" onClick={() => step(-0.1)} className={zoomButton}><Minus className="h-4 w-4" aria-hidden /></button>
                <button type="button" onClick={() => setZoom(null)} className={zoomButton}>Fit</button>
                <output aria-label="Zoom level" className="min-w-11 text-center text-[12.5px] tabular-nums text-subtle">{Math.round(scale * 100)}%</output>
                <button type="button" aria-label="Zoom in" onClick={() => step(0.1)} className={zoomButton}><Plus className="h-4 w-4" aria-hidden /></button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className={cn("grid items-start gap-4", wide && "grid-cols-[minmax(0,1fr)_300px]")}>
        <div className="min-w-0">
          {phone || view === "team" ? (
            <nav aria-label="Path to this team" className="mb-2 flex flex-wrap items-center gap-x-1 text-[13.5px]">
              {chain.map((p, i) =>
                i < chain.length - 1 ? (
                  <React.Fragment key={p.id}>
                    <button type="button" onClick={() => openTeam(p.id)} className={LINK}>{p.name}</button>
                    <span aria-hidden className="text-muted">/</span>
                  </React.Fragment>
                ) : (
                  <strong key={p.id} aria-current="page" className="inline-flex min-h-10 items-center px-1.5 font-semibold text-heading">{p.name}</strong>
                )
              )}
              {top.side === "team" && <span className="ml-2 text-[12.5px] text-muted">{plural(tree.reports(top.id).length, "direct report")}, {tree.teamSize(top.id)} in the whole team</span>}
            </nav>
          ) : view === "whole" ? (
            <div className="mb-2 flex flex-wrap items-center gap-x-3">
              <button type="button" className={LINK} onClick={() => { setOpen(new Set(people.map((p) => p.id))); setZoom(null); }}>Open all teams</button>
              <button type="button" className={LINK} onClick={() => { setOpen(new Set()); setZoom(null); }}>Close all teams</button>
              {wholeTop.id !== main.id && (
                <span className="text-[12.5px] text-muted">Showing {wholeTop.name}&apos;s team. <button type="button" className={LINK} onClick={() => goTo(main.id)}>Show {main.name}&apos;s</button></span>
              )}
            </div>
          ) : (
            <p className="mb-2 flex min-h-10 items-center text-[12.5px] text-muted">{people.length === 1 ? "1 person" : `${people.length} people`}</p>
          )}

          {phone ? (
            <OrgPhoneList {...list} topId={top.id} onOpenTeam={openTeam} />
          ) : layout ? (
            <OrgChart {...list} layout={layout} mode={mode} zoom={zoom} onScale={setScale} onOpenTeam={view === "team" ? openTeam : undefined} onToggle={view === "whole" ? toggle : undefined} isOpen={(id) => open.has(id)} />
          ) : (
            <OrgTable {...list} people={people} />
          )}

          {canSeeEveryone(viewer) && (
            <section aria-labelledby="org-no-manager" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[14px] border border-dashed border-[var(--border-input)] bg-surface px-4 py-3">
              <h2 id="org-no-manager" className="text-[14px] font-semibold text-heading">No manager set</h2>
              {without.length ? (
                <>
                  <div className="flex min-w-0 flex-wrap gap-1.5">
                    {without.slice(0, NO_MANAGER_SHOWN).map((p) => <PersonChip key={p.id} person={p} onSelect={goTo} note={tree.teamSize(p.id) ? `team of ${tree.teamSize(p.id)}` : undefined} />)}
                  </div>
                  {!viewingAs && <p className="text-[12.5px] text-muted">Select a person to choose their manager.</p>}
                  {without.length > NO_MANAGER_SHOWN && <p className="text-[12.5px] text-muted">And {without.length - NO_MANAGER_SHOWN} more. Use the search to find them.</p>}
                </>
              ) : (
                <p className="text-[12.5px] text-muted">Everyone else has a manager.</p>
              )}
            </section>
          )}
        </div>

        {wide && <aside aria-label="Selected person" className="sticky top-3 max-h-[calc(100dvh-6rem)] overflow-y-auto rounded-[14px] border border-border bg-surface p-4 shadow-sm">{panel}</aside>}
      </div>

      {phone && <BottomSheet open={panelOpen} onOpenChange={setPanelOpen} title="Details"><div className={s.root}>{panel}</div></BottomSheet>}
      {!phone && !wide && <SidePeekDrawer isOpen={panelOpen} onClose={() => setPanelOpen(false)} title="Details" width="sm"><div className={cn(s.root, "p-4")}>{panel}</div></SidePeekDrawer>}
    </div>
  );
}
