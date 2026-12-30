"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import { Eye, Minus, Plus } from "lucide-react";
import { saveLiaisonDescription, setLiaisonManager, setLiaisonOrgShown, undoLiaisonManagerChange, type OrgStructure } from "@/lib/actions/liaison-org";
import { buildTree, canSeeDescription, makesLoop, notShown, type OrgPerson } from "@/lib/liaison/org-rules";
import { teamLayout, wholeLayout, type CardMode, type Room } from "@/lib/liaison/org-layout";
import { PageHeader } from "@/components/layout/PageHeader";
import { AppTabs } from "@/components/ui/AppTabs";
import { BottomSheet } from "@/components/ui/BottomSheet";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { EmptyState, ErrorState } from "@/components/ui/feedback/States";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { cn } from "@/lib/utils";
import { undoToast } from "../undoToast";
import { OrgChart } from "./OrgChart";
import { OrgPhoneList, OrgTable } from "./OrgLists";
import { OrgPersonPanel, OrgPersonWork } from "./OrgPersonPanel";
import { OrgSearch } from "./OrgSearch";
import { PersonChip, plural, seesWork } from "./parts";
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
type Scope = "all" | "mine";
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

  /** Everyone sent to the page. For the Super Admin that includes the people who are not shown. */
  const everyone = useMemo(() => buildTree(people), [people]);
  const hidden = useMemo(() => notShown(people), [people]);
  /** The structure without them. An empty page would leave no way back, so if nobody is left it shows all. */
  const inside = useMemo(() => (hidden.size < people.length ? people.filter((p) => !hidden.has(p.id)) : people), [people, hidden]);
  const tree = useMemo(() => buildTree(inside), [inside]);
  const myTeam = useMemo(() => inside.filter((p) => p.side === "team"), [inside]);
  const [pickedScope, setScope] = useState<Scope>("all");
  const scope: Scope = myTeam.length > 1 ? pickedScope : "all";
  const shown = scope === "mine" ? myTeam : inside;
  /** The part of the structure on the page. */
  const part = useMemo(() => (scope === "mine" ? buildTree(myTeam) : tree), [scope, myTeam, tree]);
  const main = part.tops[0];

  const [view, setView] = useState<View>("whole");
  const [pickedMode, setMode] = useState<CardMode | null>(null);
  const mode = pickedMode ?? "what";
  const [pickedId, setPickedId] = useState(() => (tree.byId.has(viewer.id) ? viewer.id : tree.tops[0].id));
  const [pickedTop, setPickedTop] = useState(() => {
    const me = tree.byId.get(viewer.id);
    return me && !tree.reports(me.id).length && me.managerId ? me.managerId : viewer.id;
  });
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(people.map((p) => p.id)));
  const [zoom, setZoom] = useState<number | null>(null);
  const [scale, setScale] = useState(1);
  const [panelOpen, setPanelOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const phone = useMediaQuery("(max-width: 767px)", false);
  /** The person sits beside the chart. On a narrower screen they come below it. */
  const wide = useMediaQuery("(min-width: 1280px)", true);

  // Someone may have left since they were picked
  const selected = everyone.byId.get(pickedId) || tree.byId.get(viewer.id) || main;
  const top = part.byId.get(pickedTop) || main;
  const chain = part.chain(top.id);
  // Everyone at the top who leads a team gets their own chart, side by side; the rest are listed under "No manager set"
  const wholeTops = useMemo(() => {
    const leads = part.tops.filter((p) => part.teamSize(p.id));
    return (leads.length ? leads : part.tops.slice(0, 1)).map((p) => p.id);
  }, [part]);

  const work = useRef<HTMLElement>(null);
  const about = useRef<HTMLElement>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    // Beside the chart the person is already in view
    if (asked && !wide) about.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [asked, wide]);
  const openWork = () => {
    setPanelOpen(true);
    requestAnimationFrame(() => work.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const select = useCallback((id: string) => {
    setPickedId(id);
    setPanelOpen(true);
    setAsked((n) => n + 1);
  }, []);
  /** Opens the team the person is in (or leads), and selects them. */
  const goTo = useCallback(
    (id: string) => {
      if (!everyone.byId.has(id)) return;
      select(id);
      const p = tree.byId.get(id);
      // Not in the chart, so only their details open
      if (!p) return;
      if (p.side !== "team") setScope("all");
      setPickedTop(tree.reports(id).length || !p.managerId ? id : p.managerId);
      setOpen((was) => new Set([...was, ...tree.chain(id).map((x) => x.id)]));
      setZoom(null);
    },
    [everyone, tree, select]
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

  const layoutFor = useCallback(
    (room: Room) => (view === "team" ? teamLayout(top.id, part.reports(top.id).map((p) => p.id), mode) : wholeLayout(wholeTops, part.reports, (id) => open.has(id), mode, room)),
    [view, top.id, wholeTops, part, open, mode]
  );
  const describes = useCallback((p: OrgPerson) => canSeeDescription(viewer, p.side), [viewer]);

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
    const person = everyone.byId.get(personId);
    if (!person || makesLoop(everyone, personId, managerId)) return;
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
    const manager = managerId ? everyone.byId.get(managerId) : null;
    undoToast(manager ? `${person.name} now reports to ${manager.name}` : `${person.name} has no manager now`, async () => {
      const problem = await save(() => undoLiaisonManagerChange(personId), "This could not be undone. Try again.");
      if (problem) toast.error(problem);
      else toast.info("Undone");
      router.refresh();
    });
  };

  const changeShown = async (personId: string, show: boolean) => {
    const person = everyone.byId.get(personId);
    if (!person) return;
    const before = people;
    setPeople(people.map((p) => (p.id === personId ? { ...p, hidden: !show } : p)));
    const error = await save(() => setLiaisonOrgShown(personId, show), "This choice could not be saved. Try again.");
    if (error) {
      setPeople(before);
      toast.error(error);
      router.refresh();
      return;
    }
    const under = everyone.teamSize(personId);
    const who = under ? `${person.name} and ${plural(under, "person", "people")} under them` : person.name;
    undoToast(show ? `Shown again: ${who}` : `No longer shown: ${who}`, async () => {
      const problem = await save(() => setLiaisonOrgShown(personId, !show), "This could not be undone. Try again.");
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
    <OrgPersonPanel key={selected.id} person={selected} people={people} tree={hidden.has(selected.id) ? everyone : tree} everyone={everyone} hidden={hidden} viewer={viewer} meId={meId} readOnly={viewingAs} saving={saving} onOpenWork={phone ? undefined : openWork} onSelect={goTo} onChangeManager={changeManager} onChangeShown={data.canChooseShown && !viewingAs ? changeShown : undefined} onSaveDescription={saveDescription} />
  );
  const theirWork = seesWork(selected) && (
    <OrgPersonWork key={selected.id} person={selected} viewer={viewer} readOnly={viewingAs} someProjects={data.someProjects} onClose={phone ? undefined : () => setPanelOpen(false)} />
  );
  const list = { tree: part, meId, selectedId: phone && !panelOpen ? "" : selected.id, onSelect: select };
  const without = tree.tops.slice(1);
  // Only the people chosen; whoever is under them is reached from there
  const left = people.filter((p) => p.hidden && !(p.managerId && hidden.has(p.managerId)));
  const step = (by: number) => setZoom(Math.min(1.6, Math.max(0.1, Math.round((scale + by) * 10) / 10)));
  const zoomButton = "inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-[13px] font-medium text-subtle hover:bg-surface focus-visible:outline-2 focus-visible:outline-ring";

  const scopeTabs = (
    <AppTabs
      variant="segmented"
      className={s.tabs}
      aria-label="People shown"
      items={[{ id: "all", label: "Everyone" }, { id: "mine", label: "My team", disabled: myTeam.length < 2 }]}
      value={scope}
      onValueChange={(v) => {
        setScope(v as Scope);
        setZoom(null);
        // My team opens at the viewer, and Everyone at the top
        setPickedTop(v === "mine" ? viewer.id : tree.tops[0].id);
      }}
    />
  );

  return (
    <div className={s.root}>
      <Header>
        <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          <OrgSearch people={people} tree={everyone} hidden={hidden} meId={meId} onPick={goTo} />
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
          <span>This is what {everyone.byId.get(viewer.id)?.name || data.viewAs?.find((p) => p.id === viewer.id)?.name || "this person"} sees. Nothing can be changed in this view.</span>
          <button type="button" className={cn(LINK, "ml-auto")} disabled={switching} onClick={() => viewAs(meId)}>Back to my view</button>
        </div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-2.5">
        {!phone && <>
          <AppTabs variant="segmented" className={s.tabs} aria-label="View" items={VIEWS} value={view} onValueChange={(v) => { setView(v as View); setZoom(null); }} />
          {view !== "list" && (
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 lg:ml-auto">
              <div className="flex items-center gap-2">
                <span className="text-[13px] text-muted" aria-hidden>Cards show</span>
                <AppTabs variant="segmented" className={s.tabs} aria-label="Cards show" items={MODES} value={mode} onValueChange={(m) => setMode(m as CardMode)} />
              </div>
              <div role="group" aria-label="Zoom" className="inline-flex items-center rounded-lg border border-border bg-sunken p-0.5">
                <button type="button" aria-label="Zoom out" onClick={() => step(-0.1)} className={zoomButton}><Minus className="h-4 w-4" aria-hidden /></button>
                <button type="button" onClick={() => setZoom(null)} className={zoomButton}>Fit</button>
                <output aria-label="Zoom level" className="min-w-11 text-center text-[12.5px] tabular-nums text-subtle">{Math.round(scale * 100)}%</output>
                <button type="button" aria-label="Zoom in" onClick={() => step(0.1)} className={zoomButton}><Plus className="h-4 w-4" aria-hidden /></button>
              </div>
            </div>
          )}
        </>}
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px] xl:grid-rows-[auto_1fr] 2xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {phone || view === "team" ? (
            <nav aria-label="Path to this team" className="flex flex-wrap items-center gap-x-1 text-[13.5px]">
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
              <span className="ml-2 text-[12.5px] text-muted">{plural(part.reports(top.id).length, "direct report")}, {part.teamSize(top.id)} in the whole team</span>
            </nav>
          ) : view === "whole" ? (
            <div className="flex flex-wrap items-center gap-x-3">
              <button type="button" className={LINK} onClick={() => { setOpen(new Set(people.map((p) => p.id))); setZoom(null); }}>Open all teams</button>
              <button type="button" className={LINK} onClick={() => { setOpen(new Set()); setZoom(null); }}>Close all teams</button>
              <span className="text-[12.5px] text-muted">{plural(shown.length, "person", "people")}. Select a card to see their milestones, stages and activities.</span>
            </div>
          ) : (
            <p className="flex min-h-10 items-center text-[12.5px] text-muted">{plural(shown.length, "person", "people")}</p>
          )}
          {scopeTabs}
        </div>

          {phone ? (
            <OrgPhoneList {...list} topId={top.id} onOpenTeam={openTeam} />
          ) : view !== "list" ? (
            <OrgChart {...list} layoutFor={layoutFor} onePage={view === "whole"} describes={describes} mode={mode} zoom={zoom} onScale={setScale} onOpenTeam={view === "team" ? openTeam : undefined} onToggle={view === "whole" ? toggle : undefined} isOpen={(id) => open.has(id)} />
          ) : (
            <OrgTable {...list} people={shown} />
          )}

          {scope === "all" && (without.length > 0 || viewer.isSuperAdmin) && (
            // ui-audit-ignore-next-line the owner's design for this box (30 Dec 2026)
            <section aria-labelledby="org-no-manager" className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[14px] border border-dashed border-[var(--border-input)] bg-surface px-4 py-3">
              <h2 id="org-no-manager" className="text-[14px] font-semibold text-heading">No manager set</h2>
              {without.length ? (
                <>
                  <div className="flex min-w-0 flex-wrap gap-1.5">
                    {without.slice(0, NO_MANAGER_SHOWN).map((p) => <PersonChip key={p.id} person={p} onSelect={goTo} note={tree.teamSize(p.id) ? `team of ${tree.teamSize(p.id)}` : undefined} />)}
                  </div>
                  {viewer.isSuperAdmin && !viewingAs && <p className="text-[12.5px] text-muted">Select a person to choose their manager.</p>}
                  {without.length > NO_MANAGER_SHOWN && <p className="text-[12.5px] text-muted">And {without.length - NO_MANAGER_SHOWN} more. Use the search to find them.</p>}
                </>
              ) : (
                <p className="text-[12.5px] text-muted">Everyone else has a manager.</p>
              )}
            </section>
          )}

          {left.length > 0 && (
            <section aria-labelledby="org-not-shown" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2.5 rounded-[14px] border border-border bg-surface px-4 py-3">
              <h2 id="org-not-shown" className="text-[14px] font-semibold text-heading">Not shown in the structure</h2>
              <div className="flex min-w-0 flex-wrap gap-1.5">
                {left.map((p) => <PersonChip key={p.id} person={p} onSelect={goTo} note={everyone.teamSize(p.id) ? `and ${everyone.teamSize(p.id)} under them` : undefined} />)}
              </div>
              <p className="text-[12.5px] text-muted">Only the Super Admin sees this list.{data.canChooseShown && !viewingAs && " Select a person to show them again."}</p>
            </section>
          )}
      </div>

      {!phone && (
        <aside ref={about} aria-label="Selected person" className="scroll-mb-4 rounded-[14px] border border-border bg-surface p-4 shadow-sm xl:sticky xl:top-3 xl:col-start-2 xl:row-span-2 xl:row-start-1 xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto">{panel}</aside>
      )}
      {!phone && panelOpen && theirWork && (
        <section ref={work} aria-label={`Work of ${selected.name}`} className="min-w-0 scroll-mt-4 rounded-[14px] border border-border bg-surface p-4 shadow-sm">{theirWork}</section>
      )}
      </div>

      {phone && <BottomSheet open={panelOpen} onOpenChange={setPanelOpen} title="Details"><div className={cn(s.root, "space-y-4")}>{panel}{theirWork}</div></BottomSheet>}
    </div>
  );
}
