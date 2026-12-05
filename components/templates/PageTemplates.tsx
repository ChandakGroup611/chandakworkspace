"use client";

import React from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PageHeader, type Crumb } from "@/components/layout/PageHeader";
import { cn } from "@/lib/utils";

interface BaseTemplateProps {
  title: string;
  description?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  breadcrumbs?: Crumb[];
  actions?: React.ReactNode;
  size?: "default" | "wide" | "narrow";
  strict?: boolean;
  className?: string;
}

/** A. Canonical Listing Template: Header -> FilterBar -> (Optional) MetricStrip -> Data Surface -> Pagination */
export function ListingPageTemplate({
  filterBar,
  metrics,
  pagination,
  children,
  ...header
}: BaseTemplateProps & {
  filterBar?: React.ReactNode;
  metrics?: React.ReactNode;
  pagination?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PageContainer size={header.size} strict={header.strict} className={cn("space-y-4", header.className)}>
      <PageHeader
        title={header.title}
        description={header.description}
        icon={header.icon}
        badge={header.badge}
        breadcrumbs={header.breadcrumbs}
        actions={header.actions}
      />
      {filterBar}
      {metrics}
      <div className="min-w-0 flex-1 space-y-4">{children}</div>
      {pagination}
    </PageContainer>
  );
}

/** B. Canonical Dashboard Template: Header -> Context Filters -> Metrics/Hero -> Analytical Surface */
export function DashboardPageTemplate({
  filterBar,
  metrics,
  children,
  ...header
}: BaseTemplateProps & {
  filterBar?: React.ReactNode;
  metrics?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PageContainer size={header.size || "default"} className={cn("space-y-4", header.className)}>
      <PageHeader
        title={header.title}
        description={header.description}
        icon={header.icon}
        badge={header.badge}
        breadcrumbs={header.breadcrumbs}
        actions={header.actions}
      />
      {filterBar}
      {metrics}
      <div className="min-w-0 space-y-4">{children}</div>
    </PageContainer>
  );
}

/** C. Canonical Approval Queue Template: Header -> FilterBar -> Stage MetricStrip -> Queue */
export const ApprovalPageTemplate = ListingPageTemplate;

/** D. Canonical Create / Edit Form Template */
export function FormPageTemplate({
  footer,
  children,
  ...header
}: BaseTemplateProps & {
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PageContainer size={header.size || "narrow"} className={cn("space-y-4 pb-8", header.className)}>
      <PageHeader
        title={header.title}
        description={header.description}
        icon={header.icon}
        badge={header.badge}
        breadcrumbs={header.breadcrumbs}
        actions={header.actions}
      />
      <div className="min-w-0 space-y-4">{children}</div>
      {footer}
    </PageContainer>
  );
}

/** E. Canonical Detail Template: Header -> Summary Strip -> Tabbed Body -> Actions */
export function DetailPageTemplate({
  summary,
  tabs,
  children,
  ...header
}: BaseTemplateProps & {
  summary?: React.ReactNode;
  tabs?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <PageContainer size={header.size || "default"} className={cn("space-y-4 pb-8", header.className)}>
      <PageHeader
        title={header.title}
        description={header.description}
        icon={header.icon}
        badge={header.badge}
        breadcrumbs={header.breadcrumbs}
        actions={header.actions}
      />
      {summary}
      {tabs}
      <div className="min-w-0 space-y-4">{children}</div>
    </PageContainer>
  );
}

/** F. Canonical Configuration / Governance Template */
export const ConfigPageTemplate = DetailPageTemplate;
