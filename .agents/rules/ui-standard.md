# Chandak Workspace — UI/UX standard (one standard for every agent)

**Status:** binding for every agent and every person working on this app (Claude, Antigravity/Gemini, Copilot, Cursor, anyone).
**Adopted:** 7 Dec 2026, at the owner's request, so that two agents stop building two different UIs.
**Where it applies:** every module (Tasks, Tickets, Requirements, Design & Drawing, Fleet, Meet, Budget, AMC, IAM, Masters, Dashboards, and any new module).
**If this file and another rule disagree on how a screen looks or reads, this file wins.** Functionality rules in `.agents/AGENTS.md` (no functional regression, RBAC, approvals) still apply in full.

The app should feel like **one mobile app that also runs in Chrome**: same layout, same words, same behaviour on every module. Before building any screen, find the matching blueprint below and copy the reference implementation; do not design it again from memory.

---

## 0. Process (do this every time)

1. **Preview before changing layout or behaviour.** Show the owner a mock or screenshots (phone and laptop) and wait for "go". Text-only fixes (wording, dates, typos) do not need a preview.
2. **Reuse, don't rebuild.** Use the reference implementation and shared components listed in each section. If something is missing, extend the shared component; do not fork a module-local copy.
3. **Check at two sizes before saying done:** 390×844 (phone) and 1366×800 (laptop). No sideways page scroll; nothing hidden under the bottom bar; one look with real data.
4. **Report in plain words:** what changed, what the person will see, what was not changed.

---

## 1. Page types and their blueprints

Every screen is one of four types. Pick the type first.

| Type | Examples | Reference implementation |
|---|---|---|
| **Home / overview** | Workspace Home, Meet Home, Fleet home, Budget projects | `components/dashboard/DashboardCommandCenter.tsx` |
| **List** | Tasks, Tickets, Meet lists, Drawing register, Design tasks list | `components/meet/lists/ListFilters.tsx` + `app/meet/tasks/page.tsx` |
| **Record (detail)** | A task, a ticket, a requirement, a design task, a vehicle, a budget version | `components/tasks/TaskExecutionController.tsx` and `components/tickets/TicketWorkspaceConsole.tsx` |
| **Form** | Create / edit a record, settings | `components/ui/record/RecordForm.tsx`, `components/ui/dialog.tsx` |

Dashboards keep their charts and KPIs (see the Dashboard exception in `.agents/AGENTS.md`), but follow every wording, date, number and phone rule below.

### 1.1 Record (detail) page — the most important blueprint

A record page answers three questions in this order: **What is it? Where does it stand? What do I do next?**

```
┌──────────────────────────────────────────────────────────────┐
│ ▔▔▔▔▔ thin accent line (theme gradient) ▔▔▔▔▔                │
│ ← Back to <list>   CODE-0019 · secondary id                   │  meta line: small, muted
│ Title of the record (h1, 22–26 px, bold)        [Primary]  ⋯ │  ONE primary action, rest in "More"
│ [Status chip] [SLA / due chip]                                 │  max 2 chips
├───────────┬───────────┬───────────┬───────────┬──────────────┤
│ Owner     │ Priority  │ Due       │ Department│ Schedule bar │  fact strip: 4–5 facts, editable inline
└───────────┴───────────┴───────────┴───────────┴──────────────┘
┌────────────────────────────────────────┐ ┌───────────────────┐
│ Post an update  [status ▾] [dept ▾]    │ │ People            │  right rail (laptop) / below (phone)
│ ┌────────────────────────────────────┐ │ │ Schedule          │
│ │ write an update…                   │ │ │ Record            │
│ └────────────────────────────────────┘ │ │ (module card, ≤1) │
│ Tabs: Activity · Files · <module tab>  │ └───────────────────┘
│ Activity list (newest first)           │
└────────────────────────────────────────┘
```

Rules:
- **Own URL.** Opening a record changes the address (`/module/<id>` or `?task=<id>`), so Back, Refresh and "copy link" work. Never show a record only by setting component state.
- **No module page header above a record.** The module title bar and its list actions (Guide, Quick entry, Upload…) belong to list and home screens. A record page starts with the hero card; its only way out is the Back link.
- **Title is the biggest text on the page.** Codes and numbers go in the small meta line, never larger than the title.
- **Chips: at most two** in the hero (status, and SLA/due state). Revision numbers, counts, "auto-received" notes and similar go in the fact strip or the Record card, not as more chips.
- **Say each fact once.** If the fact strip shows it, the rail and the tabs do not repeat it.
- **Fact strip:** 4–5 facts that decide the next step (who owns it, priority, due date, department, schedule). Values a user may change are inline selects in the strip; read-only values are plain text.
- **One primary action** (the next step in the workflow). Secondary actions go in a "More" menu or the rail. Actions that close, complete, approve, reject, revoke or delete ask for confirmation with `useConfirmDialog` (`components/ui/useConfirmDialog.tsx`).
- **"Post an update" first, then tabs.** The thing people do most on the record is visible without switching tabs. Tab order: **Activity first**, then files/revisions, then module-specific tabs. Tab labels are short nouns with an optional count: `Activity (24)`, `Files (2)`, `Queries (1)`.
- **Right rail cards, in this order:** People, Schedule, Record (dates of handover, receipt, acceptance…), then at most one module-specific card. Each card has a sentence-case title and at most one text action ("Edit", "Transfer").
- **Phone:** hero, fact strip as a 2-column grid, then "Post an update", tabs, then the rail cards stacked. The primary action sits in a **sticky bottom action bar** (the task and ticket pages show how). The bottom navigation is hidden on record pages (see `MobileBottomNav.tsx`).

### 1.2 List page

```
Title (h1)                                  [Primary action]
One-line description (optional, ≤ 1 line)
[⌕ Search ……………………………]  [Filters · 2]          ← phone: Filters opens a bottom sheet
[Not started ✕] [High ✕] [Reset]                    ← filters in use as removable chips
12 tasks                                   [Export]  ← count, then secondary actions
Table (laptop)  /  one card per row (phone)
Show 25 more · 25 of 120
```

- Filters live in the URL (shareable, Back works). Use `ListFilters` (Meet) or the same pattern.
- On phones: never stack more than search + one Filters button above the list. The dropdowns go into a `BottomSheet` (`components/ui/BottomSheet.tsx`) with "Show results".
- Tables on laptop; **cards on phones** (code + title, status chip, 2–4 key figures, one action). Never squeeze a table into 390 px.
- One primary action per page (usually "New …"). Do not repeat it in the toolbar and in the empty state on the same screen.
- Empty state: one icon, one sentence, one action.

### 1.3 Home / overview page

- Greeting or page title, then **at most one row of quick actions** (one primary).
- Number tiles: a short label, the figure, one muted line of context. **All tiles in a row are the same size.** Two columns on phones.
- Sections as cards with a sentence-case title and a "View all →" link; never a second copy of the module navigation.

### 1.4 Forms and dialogs

- **Full form page for important or core workflows (mandatory):** Any important page or multi-field/core operational workflow (logging daily activity, creating/editing tasks, milestones, drawings, budgets, vehicles, approval workflows) **MUST be a dedicated full form page** with its own URL, `PageHeader` + `← Back`, and spacious named form sections across **100% of the page width** (`Cancel` + primary `Save` footer), never a cramped popup/modal card. Do **not** add an unnecessary side Summary column that squeezes data-entry fields. Reserve dialogs strictly for quick 1–3 field confirmations or lightweight master entries.
- Label above control. Labels in sentence case: `Registration number`, `Due date`.
- Group long forms into named sections (`Basic information`, `Documents`), not numbered boxes.
- Dialogs: `components/ui/dialog.tsx` (becomes a bottom sheet on phones, see `app/styles/app-feel.css`). Footer: Cancel (secondary) + one primary verb ("Save", "Send", "Upload").

---

## 2. Words

- **Sentence case everywhere**: page titles, headings, card titles, buttons, tabs, labels, table headings, menu items, browser tab names. `Drawing register`, not `Drawing Register`; `Accept and complete`, not `Accept & Complete`.
  Keep capitals only for proper nouns, product/module names used as names (`Chandak Meet`), and acronyms (`SLA`, `GST`, `RERA`, `CTC`, `MoM`).
- **No ALL-CAPS labels**, eyebrows or table headings (no `text-transform: uppercase` on text people read).
- **Plain words, no system jargon.** Replace:
  | Don't write | Write |
  |---|---|
  | Field-to-field audit log & activity stream | Activity |
  | Field diffs | Changes |
  | Sender scope / Receiver scope | Sent by / Received by |
  | Department scope | Departments |
  | Pending action / Next action | Next step |
  | Auto-received on view | Received when opened |
  | View inline / Open tab | View / Open in new tab |
  | Unrestricted bypass active | Full access |
  | Dept, Qty, Amt, Desc, 1× | Department, Quantity, Amount, Description, once / 2 times |
- **Buttons are verbs** (`Upload revision`, `Mark received`, `Raise query`). No "Click here", no "Submit" when a specific verb exists.
- **Show the title once** per screen (no repeat of the page title as the first card's title).
- **No explanatory paragraphs** on working screens; one line at most. Longer help goes in the module guide.
- **Browser tab name:** `<Screen or record> · Chandak Workspace` (e.g. `Drawing register · Chandak Workspace`, `Greenairy · Budget details · Chandak Workspace`).

## 3. Dates, times, numbers, money

- **Dates:** `07 Dec 2026`. **Date and time:** `07 Dec 2026, 5:53 pm`. Use `formatTenantDate` from `lib/utils/date-utils.ts` (add `{ withTime: true }` for time). Never show `2026-12-07` or `07/12/2026` on screen. CSV/Excel exports keep the format their templates use.
- **"Today" is the India date:** `todayIST()` from `lib/utils/date-utils.ts`. Never `new Date().toISOString().slice(0, 10)` (that is UTC: a day behind until 5:30 am).
- **Money:** always with `₹` and its unit on every figure: `₹1,203.45 Cr`, `₹12.5 L`, `₹4,500`. A figure in crores without "Cr" is a bug.
- **Missing values:** `—`. **Never invent a value** to fill a gap (no today's date for "never submitted", no sample text, no fake file sizes, no fake history). If it was not recorded, say so: `Not submitted yet`.
- Numbers in tables and tiles use tabular figures (`tabular-nums`).

## 4. Look

- **Type scale (minimums):** body 14 px (13.5 ok in dense tables), secondary text 12.5 px, labels 12 px, nothing readable below 11 px. Record title 22–26 px; page title 22–24 px; card title 15–16 px.
- **Colour by meaning only** (see Color Hierarchy in `.agents/AGENTS.md`): primary for the one main action and active states; success / warning / danger / info for status; everything else neutral.
- **Cards:** rounded (theme radius tokens), soft shadow, no nested cards inside cards inside cards.
- **Icons:** one per heading or button at most; never decorative icon rows.

## 5. Phone (390 px) — app behaviour

- Bottom navigation for the module (max 4 tabs + More); hidden on record pages, which use a sticky bottom action bar instead.
- Dialogs and filter panels open as **bottom sheets**.
- Tap targets ≥ 40 px; inputs 16 px font (no iOS zoom).
- Rows of tabs or chips that don't fit **swipe sideways inside their row** (`flex-shrink: 0` on items, `overflow-x: auto` on the row); words never squeeze into each other.
- No sideways page scroll, ever. Wide tables scroll inside their own card, or become cards.
- Primary action within thumb reach (bottom bar or first row of the page).

## 6. Behaviour

- **One primary action per screen or group.**
- **Confirm** before anything that closes, completes, approves, rejects, revokes, transfers or deletes; say what will happen in the confirm text.
- **After an action:** one short toast (`Design marked received`), the page updates in place; no full reload.
- **Empty, loading and error states** for every list and panel: skeleton while loading (`components/ui/AppSkeleton.tsx`), one sentence + one action when empty, a plain message + retry on error.
- **Keep what the user typed** when something fails.

---

## 6a. Sign-in standard (owner, 8 Dec 2026 — enterprise level: one smooth move, nothing jumps)

The journey is: open the app → login page → ONE hand-off screen → gold opening → first page. Keep it that way.

1. **One hand-off.** The moment sign-in succeeds (password, Microsoft code, invite), the login form is replaced by the dark "Signing you in…" screen (`.cw-handoff`, `app/login/page.tsx` `beginHandoff()`); the gold opening on the next page carries on from it. Never show the form again while moving on, never a white flash, never two navigations.
2. **No refresh on sign-in pages.** Nothing may call `router.refresh()`, reload, or re-theme `/login`, `/register` or `/auth/*` on an auth event. The page that signs someone in is the only thing that moves them on.
3. **Refresh only for real access changes, once.** Live listeners (`components/providers/PermissionsProvider.tsx`) react only to the signed-in person's own rows, ignore activity-time columns (`last_login_at`, `last_active_at`, …), ignore `SIGNED_IN` for the same person (page load, tab focus), and merge bursts into one refresh. Never subscribe a refresh to a whole table of all users.
4. **Clean addresses.** `?next=` never carries a sign-in code, an error or another sign-in page; a leftover `?code=` is removed once the session is set.
5. **Microsoft first** on every screen size; then "or"; then email and password.
6. **Plain messages, never codes.** Every sign-in error, notice and session message is one plain sentence with what to do next ("You signed in on another device, so this one was signed out."). No "Authentication failed: <code>", no "Please".
7. **Fits one screen** on a 360 × 640 phone and a laptop without scrolling; login uses `h-dvh`.
8. **No surprise prompts.** Browser permission requests (notifications) only after the person asks, never blocking the form; nothing on the login page smaller than 12 px.
9. **Test it the way people use it**: password and Microsoft, phone and laptop, after sign-out and after "signed in on another device" — count the page loads (one hand-off, one landing) before calling it done.

## 7. Checklist before reporting a UI change as done

- [ ] Matches the blueprint for its page type (section 1); reference implementation reused.
- [ ] Record pages: own URL, no module header above, title biggest, ≤ 2 chips, each fact once, one primary action, Activity first, sticky action bar on phone.
- [ ] Lists: search + Filters (sheet on phone), chips for filters in use, cards on phone.
- [ ] Sentence case; no ALL CAPS; no jargon from the table in section 2; title once; browser tab name set.
- [ ] Dates `07 Dec 2026`; India "today"; money with ₹ and unit; nothing invented.
- [ ] Checked at 390×844 and 1366×800 with real data; no sideways scroll; nothing under the bottom bar.
- [ ] Preview shown and "go" received if layout or behaviour changed; no functionality changed without approval.

---

## 8. Owner decisions (keep these; don't reverse them without the owner)

- **Design & Drawing status names — "keep Drawing" (7 Dec 2026).** On screen the coordination statuses read **"Drawing received"** and **"Drawing coordination completed"**. The workflow codes `DESIGN_RECEIVED` and `DESIGN_ACCEPTED` stay in the data, but they are shown with those same two names, and status filters treat each pair as one status. Use `statusLabel()` / `canonicalStatus()` from `Design_Tracking/src/utils/coordinationStatus.ts` wherever a coordination status is shown or filtered; never show "Design received" or "Design accepted" as separate statuses.
- **All modules screen — cards (owner, 21 Dec 2026; replaces the 7 Dec 3D skyline).** `/select-module` is a grid of module cards in the app's theme colours (light and dark follow the theme), each with its module icon on a raised tile, a gentle 3D tilt on hover and a lifted selected card; an Open bar and the "Jump straight in" shortcuts sit under the grid, and the page fits one laptop screen. Each module's short name, tagline and colour live in **`lib/module-look.ts`**; the same colours tint module icons in the module switcher. **When you add a new module:** add one entry to `MODULE_LOOK`, its lucide icon to `getModuleMeta()` in `app/select-module/page.tsx` and to `ICONS` in `components/layout/ModuleSwitcher.tsx`, its route to the fallback routes, and its shortcuts to `SHORTCUTS`. Until then it still appears with a neutral icon and its database name.
- **Loader — the 40-years badge (owner, 21 Dec 2026; reverses the 7 Dec pyramid rotation).** Always use `ChandakLoader` (`components/ui/ChandakLoader.tsx`): the Chandak 40-years badge inside a turning ring in the theme colour. The badge is the sharp vector `public/chandak-40-badge.svg`, drawn through the `.cw-badge` CSS mask so it takes any colour; never use the blurry `chandak-40-icon.png` for it. It is the ONE loader for every module: page loads (`loading.tsx` → `ListPageSkeleton`/`DetailPageSkeleton`/`HomePageSkeleton`, which now render it), tables and cards (`AppTableSkeleton`, `AppCardSkeleton`), and any panel, modal or tab that is loading (`<ChandakLoader size="sm" />` or `"md"`). Never draw a spinner or grey placeholder blocks of your own; a small spinner is allowed only inside a button. Don't bring back the rotating pyramid styles.
- **Opening screen (7 Dec 2026; 40-years badge since 22 Dec 2026).** After every sign-in (password or Microsoft) and when the installed app is launched, the Chandak 40-years badge appears in shiny gold on dark navy inside a turning gold ring (no pyramid), then the slogan **"PROMISES MADE. PROMISES KEPT."** on one line in spaced capitals (Chandak logo style — the one place where all-caps is the owner's choice). Code: `components/layout/BootSplash.tsx` + `.cw-boot`/`.gp-*` in `app/styles/loader.css`; the app icon and phone splash are the gold 40-years badge on dark navy (`public/app-icon-40-*`, made from `public/chandak-40-badge.svg`).
- **Universal hidden scrollbars & sidebar behaviour (7 Dec & 14 Dec 2026).** Every scrollable surface across the entire app (pages, sidebars, option lists, dropdowns, filter bars, tab rows, tables, drawers, and modals) must stay smoothly scrollable via mouse wheel, trackpad, keyboard, and touch while **never displaying visible scrollbars** across any theme or module (enforced globally in `app/globals.css`). Keep the desktop sidebar top collapse/expand arrow clearly highlighted (`h-[26px] w-[26px]`, brand primary, centered on the 56px topbar divider so it never overlaps the logo) with its hover tooltip, and keep the sidebar minimize/maximize width transition slow and smooth (`duration-700`).
- **Important workflows must be full form pages, never modal cards (16 Dec 2026).** Any important page or core operational workflow (e.g., logging daily activity, creating/editing tasks, milestones, drawings, budgets, vehicles, approval workflows) MUST open as a dedicated full form page with its own URL, `PageHeader` + `Back`, and clean full-width named sections (`Cancel` + primary `Save` action) without a side Summary panel squeezing inputs. Modals/dialogs are restricted strictly to short confirmations or lightweight 1–3 field edits.
