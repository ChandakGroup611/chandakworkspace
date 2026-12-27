"use client";

/**
 * Full-page record screens for AMC contracts and subscriptions (record standard):
 *   /amc/<section>/new        → create form, full page
 *   /amc/<section>/<id>       → record page (overview mirrors the create form + tabs)
 *   /amc/<section>/<id>/edit  → the same form as create, pre-filled, full page
 * After a create the user lands on the register with the new record highlighted;
 * after an edit, back on the record page.
 */
import React, { useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { EmptyState } from "@/components/ui/feedback/States";
import ChandakLoader from "@/components/ui/ChandakLoader";
import { recordCreatedHref } from "@/components/ui/record";
import { AMCRecordForm } from "./AMCRecordForm";
import { AMCContractModal } from "./AMCContractModal";
import { SubscriptionContractModal } from "./SubscriptionContractModal";
import { ContractDetailDrawer } from "./ContractDetailDrawer";
import { AMCShell } from "./AMCShell";
import { useAMCData, amcRecordHref } from "./useAMCData";
import { BACK_BUTTON_CLASS, markReturningBack } from "@/lib/navigation/list-state";
import { usePermissions } from "@/hooks/usePermissions";

type Kind = "amc" | "subscription";
const sectionOf = (kind: Kind) => (kind === "subscription" ? "/amc/subscriptions" : "/amc/contracts");
const labelOf = (kind: Kind) => (kind === "subscription" ? "Subscriptions" : "AMC contracts");
const backLabelOf = (kind: Kind) => (kind === "subscription" ? "subscriptions" : "AMC contracts");

function Loading() {
  return (
    <div className="flex h-[50vh] items-center justify-center">
      <ChandakLoader size="lg" title="Loading…" />
    </div>
  );
}

function NotFound({ kind }: { kind: Kind }) {
  return (
    <div className="theme-card-structural mx-auto max-w-lg">
      <EmptyState
        kind="no-results"
        title="Record not found"
        description="It may have been deleted, or you may not have access to it."
        action={<Link href={sectionOf(kind)} onClick={() => markReturningBack(sectionOf(kind))} className={BACK_BUTTON_CLASS}><ArrowLeft className="h-4 w-4" aria-hidden /> Back to {backLabelOf(kind)}</Link>}
      />
    </div>
  );
}

/** Create (no id) or edit (id) as a full page. */
export function AMCRecordFormPage({ kind, id }: { kind: Kind; id?: string }) {
  const router = useRouter();
  const { hasPermission, roleCode, loading: permsLoading } = usePermissions();
  const isSuperAdmin = ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes((roleCode || "").toUpperCase()) || hasPermission("SUPER_ADMIN");
  const canAccessForm = isSuperAdmin || (id
    ? (hasPermission("AMC_UPDATE") || hasPermission("AMC_EDIT") || hasPermission("AMC_MANAGE"))
    : (hasPermission("AMC_CREATE") || hasPermission("AMC_MANAGE")));
  const { records, vendors, departments, users, loading } = useAMCData();
  const navigated = useRef(false);
  const section = sectionOf(kind);
  const record = id ? records.find((r) => r.id === id) : null;

  // The form calls onSaved(id) and then onClose(); only the first navigation counts.
  const go = (href: string) => {
    if (navigated.current) return;
    navigated.current = true;
    router.push(href);
    router.refresh();
  };
  const onSaved = (newId?: string) => {
    if (id && record) go(amcRecordHref(record));
    else if (newId) go(recordCreatedHref(section, newId));
    else go(section);
  };
  const onClose = () => go(id && record ? amcRecordHref(record) : section);

  const effectiveKind: Kind = record ? (record.contract_type === "Subscription" ? "subscription" : "amc") : kind;
  const effectiveSection = sectionOf(effectiveKind);
  const title = id
    ? `Edit ${effectiveKind === "subscription" ? "subscription" : "AMC contract"}`
    : `New ${effectiveKind === "subscription" ? "subscription" : "AMC contract"}`;
  const crumbs = [
    { label: "AMC & Subscriptions", href: "/amc" },
    { label: labelOf(effectiveKind), href: effectiveSection },
    ...(record ? [{ label: record.software_name || "Record", href: amcRecordHref(record) }] : []),
    { label: id ? "Edit" : "New" },
  ];

  let body: React.ReactNode;
  if (loading || permsLoading) body = <Loading />;
  else if (!canAccessForm) body = <NotFound kind={effectiveKind} />;
  else if (id && !record) body = <NotFound kind={effectiveKind} />;
  else {
    body = <AMCRecordForm key={record?.id || "new"} kind={effectiveKind} initialRecord={record || undefined} vendors={vendors} departments={departments} users={users} onSaved={onSaved} onClose={onClose} />;
  }

  return (
    <AMCShell title={title} breadcrumbs={crumbs} showNew={false} showNav={false} strict={false}>
      {body}
    </AMCShell>
  );
}

/** Record page: overview (mirrors the create form) + renewals, payments, history… tabs. */
export function AMCRecordViewPage({ kind, id }: { kind: Kind; id: string }) {
  const router = useRouter();
  let isLightMode = false;
  try { isLightMode = useTheme().isLight; } catch {}
  const { records, vendors, departments, users, loading, fetchRecords } = useAMCData();
  const record = records.find((r) => r.id === id);
  const section = sectionOf(kind);
  // Overview = the same form as create and edit, read-only, so a saved record looks like its entry screen.
  const readOnlyForm = record
    ? (() => {
        const props = {
          variant: "page" as const,
          isOpen: true,
          readOnly: true,
          onEdit: () => router.push(amcRecordHref(record, "/edit")),
          onClose: () => router.push(section),
          onSaved: () => fetchRecords(),
          initialRecord: record,
          vendors,
          departments,
          users,
        };
        return record.contract_type === "Subscription" ? <SubscriptionContractModal {...props} /> : <AMCContractModal {...props} />;
      })()
    : null;

  return (
    <AMCShell
      title={record?.software_name || labelOf(kind)}
      breadcrumbs={[{ label: "AMC & Subscriptions", href: "/amc" }, { label: labelOf(kind), href: section }, { label: record?.software_name || "Record" }]}
      showNew={false}
      showNav={false}
      strict={false}
      actions={
        <Link href={section} onClick={() => markReturningBack(section)} className={BACK_BUTTON_CLASS}>
          <ArrowLeft className="h-4 w-4" aria-hidden /> Back to {backLabelOf(kind)}
        </Link>
      }
    >
      {loading ? (
        <Loading />
      ) : !record ? (
        <NotFound kind={kind} />
      ) : (
        <ContractDetailDrawer
          variant="page"
          record={record}
          isOpen
          onClose={() => router.push(section)}
          onRefresh={fetchRecords}
          onOpenEditForm={(rec: any) => router.push(amcRecordHref(rec, "/edit"))}
          overview={readOnlyForm}
          isLightMode={isLightMode}
          users={users}
        />
      )}
    </AMCShell>
  );
}
