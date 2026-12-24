/** Shared diff formatting helpers for AMC contract audit history views. */

const IGNORED_AUDIT_KEYS = new Set([
  "id",
  "created_at",
  "updated_at",
  "is_deleted",
  "metadata",
  "search_vector",
  "fts",
]);

const AMC_AUDIT_FIELD_LABELS: Record<string, string> = {
  software_name: "Software / Subscription Name",
  contract_type: "Contract Type",
  contract_status: "Status",
  vendor_id: "Vendor",
  vendor_name: "Vendor Name",
  department_id: "Department",
  department_name: "Department Name",
  cost: "Cost",
  total_cost: "Total Cost",
  currency: "Currency",
  billing_frequency: "Billing Frequency",
  start_date: "Start Date",
  expiry_date: "Expiry Date",
  auto_renewal: "Auto Renewal",
  total_licenses: "Total Licenses",
  used_licenses: "Used Licenses",
  license_type: "License Type",
  support_level: "Support Level",
  is_active: "Active Status",
  payment_terms: "Payment Terms",
  notes: "Notes / Remarks",
  implementation_status: "Implementation Status",
  sla_terms: "SLA Terms",
  escalation_contact: "Escalation Contact",
  procurement_po_number: "PO Number",
  invoice_number: "Invoice Number",
  business_criticality: "Business Criticality",
  category: "Category",
  owner_id: "Owner",
  line_item_calculation: "Line-Item Calculation",
  solution_line_items: "Solution Line Items",
  implementation_details: "Implementation Details",
};

function formatAuditScalar(val: unknown): string {
  if (val === null || val === undefined || val === "") return "None";
  if (Array.isArray(val)) {
    if (val.length === 0) return "None";
    const summarized = val
      .map((item) => {
        if (item && typeof item === "object") {
          const rec = item as Record<string, unknown>;
          const label = rec.resolutionName || rec.name || rec.software_name || rec.title;
          const total = rec.total ?? rec.amount ?? rec.rate;
          if (label && total !== undefined) return `${String(label)} (${Number(total).toLocaleString("en-IN")})`;
          if (label) return String(label);
          return JSON.stringify(rec);
        }
        return String(item);
      })
      .join(", ");
    return `${val.length} ${val.length === 1 ? "item" : "items"}: ${summarized}`;
  }
  if (typeof val === "object") {
    const rec = val as Record<string, unknown>;
    const entries = Object.entries(rec)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
    return entries.length > 0 ? entries.join(" · ") : "None";
  }
  return String(val);
}

/** Extracts human-readable field changes between two AMC audit snapshots. */
export function extractAmcAuditDiffs(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined
): Array<{ field: string; old_value: string; new_value: string }> {
  if (!before || !after) return [];
  const diffs: Array<{ field: string; old_value: string; new_value: string }> = [];
  const allKeys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)]));

  for (const key of allKeys) {
    if (IGNORED_AUDIT_KEYS.has(key)) continue;
    const bVal = before[key];
    const aVal = after[key];
    if (JSON.stringify(bVal) !== JSON.stringify(aVal)) {
      diffs.push({
        field:
          AMC_AUDIT_FIELD_LABELS[key] ||
          key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
        old_value: formatAuditScalar(bVal),
        new_value: formatAuditScalar(aVal),
      });
    }
  }
  return diffs;
}
