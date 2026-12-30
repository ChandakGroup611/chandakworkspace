"use client";

/**
 * New / edit page for AMC contracts and subscriptions.
 * One vendor agreement, many lines. Each line has its own dates, renewal period,
 * auto-renew choice and owner. Long form split into section tabs; the open tab is highlighted.
 * Every field of the earlier AMC and subscription forms is kept, with the same names in the database.
 */
import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, ChevronDown, ChevronUp, Download, Eye, FileText, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "react-toastify";
import { AppButton } from "@/components/ui/AppButton";
import { AppInput } from "@/components/ui/AppInput";
import { AppBadge } from "@/components/ui/AppBadge";
import { FormSection, FormGrid, FormField, AppSelect, AppTextarea, ChoiceRow, AppSwitch } from "@/components/ui/form/Form";
import { CustomPaymentMilestoneManager, type PaymentMilestone } from "@/components/amc/CustomPaymentMilestoneManager";
import { confirmAction } from "@/components/ui/feedback/confirm";
import { cn } from "@/lib/utils";
import { todayIST } from "@/lib/utils/date-utils";
import { calculateAmcMonthlyBreakdown } from "@/lib/amc/cost-calc";
import {
  LINE_TYPES, RENEWAL_PERIODS, REMINDER_DAY_OPTIONS, DEFAULT_RULES, type AmcLine, type RenewalRules,
  lineId, normaliseLines, linesForSave, priceLine, lineTaxable, lineGst, lineEnd, lineStart, endFromStart, inr, dmy, addDays,
} from "@/lib/amc/lines";
import {
  deleteAMCAttachment, listAMCAttachments, resolveAMCAttachmentUrl, saveAMCEntity, uploadAMCAttachment, type AMCExistingAttachment,
} from "@/lib/actions/amc-client";

type Kind = "amc" | "subscription";
type TabId = "agreement" | "purchase" | "lines" | "rules" | "payments" | "support" | "compliance" | "documents";

const toDate = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : "";
};
const parse = <T,>(v: unknown, fb: T): T => {
  if (v === null || v === undefined) return fb;
  if (typeof v === "string") { try { return (JSON.parse(v) as T) ?? fb; } catch { return fb; } }
  return v as T;
};

interface Attachment { id: string; docName: string; file: File | null }

export function AMCRecordForm({
  kind, initialRecord, vendors, departments, users, onSaved, onClose, readOnly = false, onEdit,
}: {
  kind: Kind;
  initialRecord?: any;
  vendors: any[];
  departments: any[];
  users: any[];
  onSaved: (id?: string) => void;
  onClose: () => void;
  /** Saved-record overview: every field shown, nothing editable, Edit opens the edit page. */
  readOnly?: boolean;
  onEdit?: () => void;
}) {
  const isEdit = Boolean(initialRecord?.id);
  const [activeKind, setActiveKind] = useState<Kind>(() => {
    const raw = String(initialRecord?.contract_type || "").toLowerCase();
    if (isEdit && raw) return raw === "subscription" ? "subscription" : "amc";
    return kind;
  });
  const isSub = activeKind === "subscription";
  const [showAllSections, setShowAllSections] = useState(false);
  useEffect(() => {
    try {
      setShowAllSections(window.localStorage.getItem("amc_form_all_sections") === "1");
    } catch { /* ignore */ }
  }, []);
  const toggleShowAll = (checked: boolean) => {
    setShowAllSections(checked);
    try {
      window.localStorage.setItem("amc_form_all_sections", checked ? "1" : "0");
    } catch { /* ignore */ }
  };
  const switchKind = (next: Kind) => {
    if (isEdit || readOnly || next === activeKind) return;
    setActiveKind(next);
    setContractType(next === "subscription" ? "Subscription" : "AMC");
    if (tab === "support" && next === "subscription") setTab("compliance");
    if (tab === "compliance" && next === "amc") setTab("support");
  };
  const today = todayIST();

  // Agreement
  const [softwareName, setSoftwareName] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [status, setStatus] = useState("Active");
  const [contractType, setContractType] = useState(isSub ? "Subscription" : "AMC");
  const [showVendor, setShowVendor] = useState(readOnly);
  const [vendorContactName, setVendorContactName] = useState("");
  const [vendorContactEmail, setVendorContactEmail] = useState("");
  const [vendorContactPhone, setVendorContactPhone] = useState("");
  const [taxGst, setTaxGst] = useState("");
  const [taxPan, setTaxPan] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNo, setBankAccountNo] = useState("");
  const [bankIfsc, setBankIfsc] = useState("");

  // Purchase order and term
  const [poNumber, setPoNumber] = useState("");
  const [poDate, setPoDate] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(today);
  const [putToUseDate, setPutToUseDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [renewalPeriodType, setRenewalPeriodType] = useState("Yearly");
  const [billingFrequency, setBillingFrequency] = useState("Yearly");
  const [currency, setCurrency] = useState("INR");
  const [cost, setCost] = useState("");
  const [autoRenewal, setAutoRenewal] = useState(false);
  const [notifyBeforeDays, setNotifyBeforeDays] = useState("30");
  const [totalLicenses, setTotalLicenses] = useState("");
  const [usedLicenses, setUsedLicenses] = useState("");

  // Lines
  const [isLineItemWise, setIsLineItemWise] = useState(false);
  const [lines, setLines] = useState<AmcLine[]>([]);
  const [coTerm, setCoTerm] = useState(false);
  const [additionalApi, setAdditionalApi] = useState("");
  const [additionalApiAmount, setAdditionalApiAmount] = useState("");

  // Renewal rules
  const [rules, setRules] = useState<RenewalRules>({ ...DEFAULT_RULES });

  // Payment plan
  const [paymentTerms, setPaymentTerms] = useState("");
  const [milestoneType, setMilestoneType] = useState<"percent_wise" | "phase_wise">("phase_wise");
  const [milestones, setMilestones] = useState<PaymentMilestone[]>([]);
  const [advanceAmount, setAdvanceAmount] = useState("");
  const [advanceDate, setAdvanceDate] = useState(today);
  const [advanceRef, setAdvanceRef] = useState("");

  // Support (AMC)
  const [supportTier, setSupportTier] = useState("Standard");
  const [slaUptime, setSlaUptime] = useState("99.5");
  const [slaTat, setSlaTat] = useState("4 Hours");
  const [specifications, setSpecifications] = useState("");
  const [notes, setNotes] = useState("");

  // Compliance (subscription)
  const [licenseKey, setLicenseKey] = useState("");
  const [dataClassification, setDataClassification] = useState("Internal");
  const [complianceStatus, setComplianceStatus] = useState<string[]>([]);
  const [dpaSigned, setDpaSigned] = useState(false);

  // Documents
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [existing, setExisting] = useState<AMCExistingAttachment[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);

  const [tab, setTab] = useState<TabId>("agreement");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorTab, setErrorTab] = useState<TabId | null>(null);

  useEffect(() => {
    let alive = true;
    const r = initialRecord;
    if (r) {
      setSoftwareName(r.software_name || "");
      setVendorId(r.vendor_id || "");
      setDepartmentId(r.department_id || "");
      setAssignedTo(r.assigned_to || "");
      setStatus(r.status || "Active");
      setContractType(r.contract_type || (isSub ? "Subscription" : "AMC"));
      const contact = parse<Record<string, any>>(r.vendor_contact_json, {});
      setVendorContactName(contact.name || ""); setVendorContactEmail(contact.email || ""); setVendorContactPhone(contact.phone || "");
      const tax = parse<Record<string, any>>(r.taxation_json, {});
      setTaxGst(tax.gstNumber || ""); setTaxPan(tax.panNumber || "");
      const bank = parse<Record<string, any>>(r.bank_details_json, {});
      setBankName(bank.bankName || ""); setBankAccountNo(bank.accountNo || ""); setBankIfsc(bank.ifsc || "");
      setPoNumber(r.po_number || ""); setPoDate(toDate(r.po_date));
      setPurchaseDate(toDate(r.purchase_date)); setPutToUseDate(toDate(r.put_to_use_date)); setExpiryDate(toDate(r.expiry_date));
      setRenewalPeriodType(r.renewal_period_type || "Yearly");
      setBillingFrequency(r.billing_frequency || "Yearly");
      setCurrency(r.currency || "INR");
      setCost(r.cost !== null && r.cost !== undefined ? String(r.cost) : "");
      setAutoRenewal(Boolean(r.auto_renewal));
      setNotifyBeforeDays(r.notify_before_days ? String(r.notify_before_days) : "30");
      setTotalLicenses(r.total_licenses != null ? String(r.total_licenses) : "");
      setUsedLicenses(r.used_licenses != null ? String(r.used_licenses) : "");
      const ls = normaliseLines(r.solution_line_items);
      setLines(ls);
      setIsLineItemWise(Boolean(r.is_line_item_wise ?? ls.some((l) => l.isLineItemWise)));
      setCoTerm(Boolean(r.co_term));
      setAdditionalApi(r.additional_api || "");
      setAdditionalApiAmount(r.additional_api_amount != null ? String(r.additional_api_amount) : "");
      setRules({ ...DEFAULT_RULES, ...(parse<RenewalRules>(r.renewal_rules, {}) || {}) });
      setPaymentTerms(r.payment_terms || "");
      const pt = parse<Record<string, any> | null>(r.payment_terms_json, null);
      setMilestoneType(pt?.customType === "percent_wise" ? "percent_wise" : "phase_wise");
      setMilestones(Array.isArray(pt?.milestones) ? pt!.milestones : []);
      setSupportTier(r.support_tier || "Standard");
      setSlaUptime(r.sla_uptime != null ? String(r.sla_uptime) : "99.5");
      setSlaTat(r.sla_tat || "4 Hours");
      setSpecifications(r.specifications || "");
      setNotes(r.notes || "");
      setLicenseKey(r.license_key || "");
      setDataClassification(r.data_classification || "Internal");
      setComplianceStatus(Array.isArray(r.compliance_status) ? r.compliance_status : []);
      setDpaSigned(Boolean(r.dpa_signed));
      setAttachments([]);
      if (r.id) {
        setLoadingFiles(true);
        listAMCAttachments(r.id).then((res) => { if (alive) setExisting(res.success ? res.attachments : []); }).finally(() => { if (alive) setLoadingFiles(false); });
      }
    } else {
      setAttachments([
        { id: "po", docName: "Purchase Order", file: null },
        { id: "ag", docName: isSub ? "Agreement / Invoice" : "Agreement", file: null },
      ]);
    }
    return () => { alive = false; };
  }, [initialRecord, isSub]);

  // Vendor details follow the vendor picked (only fill blanks)
  useEffect(() => {
    if (!vendorId) return;
    const v = vendors.find((x) => x.id === vendorId);
    if (!v) return;
    setVendorContactName((p) => p || v.contact_person || v.contact_name || "");
    setVendorContactEmail((p) => p || v.email || "");
    setVendorContactPhone((p) => p || v.phone || v.mobile || "");
    setTaxGst((p) => p || v.gst_number || "");
    setTaxPan((p) => p || v.pan_number || "");
  }, [vendorId, vendors]);

  /* ---------------------------------------------------------------- lines */
  const linesTotal = useMemo(() => lines.filter((l) => l.lineStatus !== "Cancelled").reduce((s, l) => s + (Number(l.netAmount) || 0), 0), [lines]);
  const taxableTotal = useMemo(() => lines.filter((l) => l.lineStatus !== "Cancelled").reduce((s, l) => s + lineTaxable(l), 0), [lines]);
  const gstTotal = useMemo(() => lines.filter((l) => l.lineStatus !== "Cancelled").reduce((s, l) => s + lineGst(l), 0), [lines]);
  const totalValue = isLineItemWise && lines.length > 0 ? +linesTotal.toFixed(2) : parseFloat(cost) || 0;

  const addLine = () => {
    const start = purchaseDate || today;
    const period = isSub ? billingFrequency : renewalPeriodType || "Yearly";
    setLines((prev) => [...prev, priceLine({
      id: lineId(), resolutionName: "", remark: "", lineType: isSub ? "Subscription" : "AMC / support",
      qty: 1, rate: 0, discount: 0, cgstPercent: 9, sgstPercent: 9, igstPercent: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, netAmount: 0,
      startDate: start, endDate: coTerm && expiryDate ? expiryDate : endFromStart(start, period), renewalPeriodType: period,
      autoRenew: false, ownerId: assignedTo, departmentId, licenseKey: "", lineStatus: "Active", isLineItemWise: true,
    } as AmcLine)]);
    setIsLineItemWise(true);
  };
  const updateLine = (id: string, patch: Partial<AmcLine>) => {
    setLines((prev) => prev.map((l) => {
      if (l.id !== id) return l;
      const next = { ...l, ...patch } as AmcLine;
      // A new start or period moves the end date unless it was typed by hand in the same change
      if (("startDate" in patch || "renewalPeriodType" in patch) && !("endDate" in patch) && !coTerm) {
        const e = endFromStart(lineStart(next), next.renewalPeriodType);
        if (e) next.endDate = e;
      }
      return priceLine(next);
    }));
  };
  const removeLine = async (id: string) => {
    const l = lines.find((x) => x.id === id);
    if (isEdit && l && (l.resolutionName || l.netAmount)) {
      const ok = await confirmAction({ title: `Remove ${l.resolutionName || "this line"}?`, description: "Use Not renewing on the Renewals tab to keep its history instead.", confirmLabel: "Remove", tone: "danger" });
      if (!ok) return;
    }
    setLines((prev) => prev.filter((x) => x.id !== id));
  };
  // Co-term: every line ends on the contract end date
  useEffect(() => {
    if (!coTerm || !expiryDate) return;
    setLines((prev) => prev.map((l) => (lineEnd(l) === expiryDate ? l : { ...l, endDate: expiryDate })));
  }, [coTerm, expiryDate]);

  // With lines, the contract term follows the lines
  const lineMinStart = useMemo(() => lines.map(lineStart).filter(Boolean).sort()[0] || "", [lines]);
  const lineMaxEnd = useMemo(() => lines.filter((l) => l.lineStatus !== "Cancelled").map(lineEnd).filter(Boolean).sort().pop() || "", [lines]);

  /* ---------------------------------------------------------------- milestones */
  const addMilestone = () => setMilestones((p) => [...p, { id: lineId(), phaseName: `Milestone ${p.length + 1}`, percentage: 0, amount: 0, amountReleased: 0, status: "Pending", targetDate: "" }]);
  const updateMilestone = (id: string, field: keyof PaymentMilestone, value: any) => setMilestones((p) => p.map((m) => {
    if (m.id !== id) return m;
    const u = { ...m, [field]: value };
    if (field === "percentage" && totalValue > 0) u.amount = +((totalValue * (parseFloat(value) || 0)) / 100).toFixed(2);
    else if (field === "amount" && totalValue > 0) u.percentage = +(((parseFloat(value) || 0) / totalValue) * 100).toFixed(2);
    return u;
  }));

  /* ---------------------------------------------------------------- documents */
  const isPoDoc = (t: string) => /purchase\s*order|\bpo\b/i.test(t);
  const isAgreementDoc = (t: string) => (isSub ? /agreement|contract|sign\s*off|invoice|msa|sow/i : /agreement|contract|sign\s*off|msa|sow/i).test(t);
  const docLabels = [...attachments.filter((a) => a.file).flatMap((a) => [a.docName, a.file?.name || ""]), ...existing.flatMap((f) => [f.fileType, f.name, f.displayName])];
  const hasPo = docLabels.some(isPoDoc);
  const hasAgreement = docLabels.some(isAgreementDoc);

  const openExisting = async (f: AMCExistingAttachment, download: boolean) => {
    let url = download ? f.downloadUrl : f.viewUrl;
    if (!url) {
      const res = await resolveAMCAttachmentUrl(f.filePath, download);
      if (!res.success || !res.url) { toast.error(res.error || "Couldn't open the file."); return; }
      url = res.url;
    }
    if (download) { const a = document.createElement("a"); a.href = url; a.download = f.displayName || f.name; document.body.appendChild(a); a.click(); a.remove(); }
    else window.open(url, "_blank", "noopener,noreferrer");
  };
  const removeExisting = async (f: AMCExistingAttachment) => {
    const ok = await confirmAction({ title: `Remove ${f.displayName || f.name}?`, description: "The file is removed from this record.", confirmLabel: "Remove", tone: "danger" });
    if (!ok) return;
    const res = await deleteAMCAttachment({ id: f.id, filePath: f.filePath });
    if (!res.success) { toast.error(res.error || "Couldn't remove the file."); return; }
    setExisting((p) => p.filter((x) => x.filePath !== f.filePath));
    toast.success("File removed");
  };

  /* ---------------------------------------------------------------- tabs */
  const tabs: { id: TabId; label: string }[] = isSub
    ? [
        { id: "agreement", label: "Tool and owner" },
        { id: "purchase", label: "Plan and billing" },
        { id: "lines", label: "Lines" },
        { id: "rules", label: "Renewal rules" },
        { id: "payments", label: "Payment plan" },
        { id: "compliance", label: "Compliance" },
        { id: "documents", label: "Documents" },
      ]
    : [
        { id: "agreement", label: "Agreement" },
        { id: "purchase", label: "Purchase order" },
        { id: "lines", label: "Lines" },
        { id: "rules", label: "Renewal rules" },
        { id: "payments", label: "Payment plan" },
        { id: "support", label: "Support and coverage" },
        { id: "documents", label: "Documents" },
      ];
  const idx = tabs.findIndex((t) => t.id === tab);
  const missing: Partial<Record<TabId, number>> = {
    agreement: [softwareName.trim(), vendorId, departmentId, assignedTo].filter((x) => !x).length,
    purchase: purchaseDate ? 0 : 1,
    lines: lines.filter((l) => !l.resolutionName.trim() || !lineStart(l) || !lineEnd(l)).length,
    documents: isEdit ? 0 : [hasPo, hasAgreement].filter((x) => !x).length,
  };

  const fail = (msg: string, t: TabId) => { setErrorMsg(msg); setErrorTab(t); setTab(t); window.scrollTo({ top: 0, behavior: "smooth" }); };

  /* ---------------------------------------------------------------- save */
  const save = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMsg(null); setErrorTab(null);
    const label = isSub ? "Subscription" : "Contract";
    if (!softwareName.trim()) return fail(`${isSub ? "Software / tool name" : "Contract name"} is required.`, "agreement");
    if (!vendorId) return fail("Vendor is required.", "agreement");
    if (!departmentId) return fail("Department is required.", "agreement");
    if (!assignedTo) return fail(`${label} owner is required.`, "agreement");
    if (vendorContactEmail.trim() && !vendorContactEmail.includes("@")) { setShowVendor(true); return fail("Enter a valid vendor contact email.", "agreement"); }
    if (!purchaseDate) return fail("Start date is required.", "purchase");
    if (expiryDate && expiryDate < purchaseDate) return fail("End date can't be before the start date.", "purchase");
    for (const [i, l] of lines.entries()) {
      const n = l.resolutionName.trim() || `Line ${i + 1}`;
      if (!l.resolutionName.trim()) return fail(`Line ${i + 1}: enter the item or software.`, "lines");
      if (!lineStart(l) || !lineEnd(l)) return fail(`${n}: enter its start and end dates.`, "lines");
      if (lineEnd(l) < lineStart(l)) return fail(`${n}: end date can't be before its start date.`, "lines");
      if ((Number(l.qty) || 0) <= 0) return fail(`${n}: quantity must be at least 1.`, "lines");
    }
    if (rules.needs_approval && !rules.approver_id) return fail("Pick who approves renewals, or turn approval off.", "rules");
    if (!isEdit && (!hasPo || !hasAgreement)) return fail(`Upload both the purchase order and the ${isSub ? "agreement or invoice" : "signed agreement"}.`, "documents");
    const adv = parseFloat(advanceAmount) || 0;
    if (adv < 0) return fail("Advance can't be negative.", "payments");

    // Contract dates follow the lines when there are lines
    const start = lines.length ? (lineMinStart && lineMinStart < purchaseDate ? lineMinStart : purchaseDate) : purchaseDate;
    const end = coTerm ? expiryDate || lineMaxEnd : lines.length ? (lineMaxEnd > (expiryDate || "") ? lineMaxEnd : expiryDate) : expiryDate;
    const period = isSub ? billingFrequency : renewalPeriodType;
    const mb = calculateAmcMonthlyBreakdown({ cost: totalValue, purchaseDate: start, expiryDate: end, billingFrequency: period });
    const totalLic = parseInt(totalLicenses) || 0;
    const usedLic = parseInt(usedLicenses) || 0;

    const payload: Record<string, any> = {
      software_name: softwareName.trim(),
      solution_name: lines.map((l) => l.resolutionName).filter(Boolean).join(", ") || null,
      contract_type: isSub ? "Subscription" : contractType || "AMC",
      vendor_id: vendorId,
      department_id: departmentId,
      assigned_to: assignedTo,
      status,
      purchase_date: start,
      expiry_date: end || null,
      put_to_use_date: putToUseDate || null,
      po_number: poNumber || null,
      po_date: poDate || null,
      cost: totalValue,
      monthly_amortized_cost: mb.monthlyCost > 0 ? mb.monthlyCost : null,
      currency,
      payment_terms: paymentTerms || null,
      payment_terms_json: { customType: milestoneType, milestones },
      is_line_item_wise: isLineItemWise && lines.length > 0,
      solution_line_items: linesForSave(lines, isLineItemWise && lines.length > 0),
      co_term: coTerm,
      renewal_rules: {
        reminder_days: (rules.reminder_days || []).slice().sort((a, b) => b - a),
        notice_days: Number(rules.notice_days) || 0,
        price_uplift_pct: Number(rules.price_uplift_pct) || 0,
        needs_approval: Boolean(rules.needs_approval),
        approver_id: rules.needs_approval ? rules.approver_id || null : null,
      },
      notes,
      vendor_contact_json: { name: vendorContactName, email: vendorContactEmail, phone: vendorContactPhone },
      taxation_json: { gstNumber: taxGst, panNumber: taxPan },
      bank_details_json: { bankName, accountNo: bankAccountNo, ifsc: bankIfsc },
      cost_center_id: initialRecord?.cost_center_id || null,
      renewal_alert_days: (rules.reminder_days || []).slice().sort((a, b) => b - a),
      notify_before_days: Math.max(...(rules.reminder_days?.length ? rules.reminder_days : [parseInt(notifyBeforeDays) || 30])),
    };
    if (isSub) {
      Object.assign(payload, {
        billing_frequency: billingFrequency,
        renewal_period_type: billingFrequency,
        auto_renewal: autoRenewal,
        total_licenses: totalLic || (lines.length ? lines.reduce((s, l) => s + (Number(l.qty) || 0), 0) : null) || null,
        used_licenses: usedLic || null,
        cost_per_license: totalLic > 0 && totalValue > 0 ? +(totalValue / totalLic).toFixed(2) : null,
        license_key: licenseKey || null,
        data_classification: dataClassification || null,
        compliance_status: complianceStatus,
        dpa_signed: dpaSigned,
      });
    } else {
      Object.assign(payload, {
        renewal_period_type: renewalPeriodType || null,
        auto_renewal: autoRenewal,
        support_tier: supportTier || null,
        sla_uptime: parseFloat(slaUptime) || null,
        sla_tat: slaTat || null,
        specifications: specifications || null,
        additional_api: additionalApi || null,
        additional_api_amount: additionalApiAmount ? parseFloat(additionalApiAmount) : null,
      });
    }

    setSaving(true);
    try {
      const res = await saveAMCEntity("software_amc", payload, initialRecord?.id);
      if (!res.success) throw new Error(res.error);
      const id: string | undefined = initialRecord?.id || res.data?.id;
      if (id) {
        for (const a of attachments) {
          if (!a.file) continue;
          const up = await uploadAMCAttachment(id, a.file, a.docName || "Contract document");
          if (!up.success) toast.warning(`Saved, but ${a.file.name} didn't upload: ${up.error}`);
        }
        if (adv > 0) {
          const { addAmcLedgerEntry } = await import("@/lib/actions/amc-lines");
          const r = await addAmcLedgerEntry({ amcId: id, kind: "ADVANCE", amount: adv, date: advanceDate || today, reference: advanceRef || undefined, paidBy: assignedTo || undefined, description: "Advance paid" });
          if (!r.success) toast.warning(`Saved, but the advance wasn't recorded: ${r.error}`);
        }
      }
      toast.success(isEdit ? `${label} updated` : `${label} created`);
      onSaved(id);
    } catch (err: any) {
      setErrorMsg(err?.message || "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  /* ---------------------------------------------------------------- render */
  const sym = currency === "USD" ? "$" : currency === "EUR" ? "€" : "₹";
  const userOpts = users.map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>);
  const deptOpts = departments.map((d) => <option key={d.id} value={d.id}>{d.name || d.department_name}</option>);

  return (
    <form onSubmit={(e) => { if (readOnly) { e.preventDefault(); return; } return save(e); }} className="space-y-4" noValidate>
      {errorMsg && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg border border-danger-border bg-danger-soft p-3 text-[13px] text-danger-text">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Unified Record type + View preference */}
      <div className="theme-card-structural flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[12px] font-semibold text-muted">Record type</span>
          {isEdit || readOnly ? (
            <AppBadge variant="neutral">{isSub ? "Subscription" : "AMC contract"}</AppBadge>
          ) : (
            <div className="inline-flex rounded-lg border border-border bg-sunken p-0.5" role="group" aria-label="Record type">
              <button
                type="button"
                aria-pressed={!isSub}
                onClick={() => switchKind("amc")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                  !isSub ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
                )}
              >
                AMC contract
              </button>
              <button
                type="button"
                aria-pressed={isSub}
                onClick={() => switchKind("subscription")}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
                  isSub ? "bg-primary text-primary-foreground shadow-sm" : "text-subtle hover:text-foreground"
                )}
              >
                Subscription
              </button>
            </div>
          )}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-[12.5px] font-medium text-foreground select-none">
          <input
            type="checkbox"
            className="h-4 w-4 accent-primary"
            checked={showAllSections}
            onChange={(e) => toggleShowAll(e.target.checked)}
          />
          <span>Show all sections on one page</span>
        </label>
      </div>

      {/* Section tabs: the open one is highlighted, each shows what is still required */}
      <div role="tablist" aria-label="Form sections" className="theme-card-structural flex flex-wrap gap-1 p-1.5">
        {tabs.map((t, i) => {
          const on = !showAllSections && t.id === tab;
          const need = missing[t.id] || 0;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => {
                setTab(t.id);
                if (showAllSections) {
                  document.getElementById(`amc-sec-${t.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
              }}
              className={cn(
                "inline-flex items-center gap-2 rounded-md px-3 py-2 text-[13px] transition-colors",
                on ? "bg-accent-soft font-semibold text-accent-soft-text" : "text-subtle hover:bg-surface-hover hover:text-foreground",
                errorTab === t.id && !on && "ring-1 ring-danger-border"
              )}
            >
              <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold tabular", on ? "bg-primary text-primary-foreground" : "bg-sunken text-subtle")}>{i + 1}</span>
              {t.label}
              {need > 0 && !readOnly && <span className="text-[11px] font-medium text-warning-text">{need} to fill</span>}
            </button>
          );
        })}
      </div>

      <fieldset disabled={readOnly} className={cn("contents", readOnly && "cw-readonly")}>
      {(showAllSections || tab === "agreement") && (
        <div id="amc-sec-agreement" className="scroll-mt-4">
        <FormSection title={isSub ? "Tool and owner" : "Agreement"} description="Who it is from and who looks after it." actions={
          <AppButton type="button" variant="ghost" size="sm" onClick={() => setShowVendor((v) => !v)} leftIcon={showVendor ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}>
            {showVendor ? "Hide vendor details" : "Vendor details"}
          </AppButton>
        }>
          <FormGrid cols={2}>
            <FormField label={isSub ? "Software / tool name" : "Contract name"} required full>
              <AppInput value={softwareName} onChange={(e) => setSoftwareName(e.target.value)} placeholder={isSub ? "e.g. AutoCAD LT, Microsoft 365" : "e.g. IN4 ERP annual support"} />
            </FormField>
            <FormField label="Vendor" required>
              <AppSelect value={vendorId} onChange={(e) => setVendorId(e.target.value)} placeholder="Choose a vendor">
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.vendor_name || v.name}</option>)}
              </AppSelect>
            </FormField>
            <FormField label="Department" required>
              <AppSelect value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} placeholder="Choose a department">{deptOpts}</AppSelect>
            </FormField>
            <FormField label={isSub ? "Subscription owner" : "Contract owner"} required hint="Gets the renewal reminders. Each line can have its own owner.">
              <AppSelect value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} placeholder="Choose a person">{userOpts}</AppSelect>
            </FormField>
            <FormField label="Status">
              <AppSelect value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="Active">Active</option>
                {isSub ? <option value="Trial">Trial / evaluating</option> : <option value="Draft">Draft</option>}
                <option value="Under Review">Under review</option>
                <option value="Expired">Expired</option>
                <option value="Terminated">{isSub ? "Terminated / cancelled" : "Terminated"}</option>
              </AppSelect>
            </FormField>
          </FormGrid>
          {showVendor && (
            <div className="mt-5 border-t border-border pt-4">
              <FormGrid cols={3}>
                <FormField label="Contact person"><AppInput value={vendorContactName} onChange={(e) => setVendorContactName(e.target.value)} /></FormField>
                <FormField label="Contact email"><AppInput type="email" value={vendorContactEmail} onChange={(e) => setVendorContactEmail(e.target.value)} /></FormField>
                <FormField label="Contact phone"><AppInput value={vendorContactPhone} onChange={(e) => setVendorContactPhone(e.target.value)} /></FormField>
                <FormField label="GST number"><AppInput value={taxGst} onChange={(e) => setTaxGst(e.target.value)} /></FormField>
                <FormField label="PAN"><AppInput value={taxPan} onChange={(e) => setTaxPan(e.target.value)} /></FormField>
                <FormField label="Bank name"><AppInput value={bankName} onChange={(e) => setBankName(e.target.value)} /></FormField>
                <FormField label="Bank account number"><AppInput value={bankAccountNo} onChange={(e) => setBankAccountNo(e.target.value)} /></FormField>
                <FormField label="Bank IFSC"><AppInput value={bankIfsc} onChange={(e) => setBankIfsc(e.target.value)} /></FormField>
              </FormGrid>
            </div>
          )}
        </FormSection>
        </div>
      )}

      {(showAllSections || tab === "purchase") && (
        <div id="amc-sec-purchase" className="scroll-mt-4">
        <FormSection title={isSub ? "Plan and billing" : "Purchase order and term"} description={lines.length ? "With lines, the start and end follow the earliest and latest line." : undefined}>
          <FormGrid cols={3}>
            <FormField label="PO number"><AppInput value={poNumber} onChange={(e) => setPoNumber(e.target.value)} placeholder="e.g. PO-2026-0891" /></FormField>
            <FormField label="PO date"><AppInput type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} /></FormField>
            <FormField label="Currency">
              <AppSelect value={currency} onChange={(e) => setCurrency(e.target.value)}>
                <option value="INR">INR (₹)</option><option value="USD">USD ($)</option><option value="EUR">EUR (€)</option>
              </AppSelect>
            </FormField>
            <FormField label="Start date" required><AppInput type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} /></FormField>
            {!isSub && <FormField label="Put-to-use date"><AppInput type="date" value={putToUseDate} onChange={(e) => setPutToUseDate(e.target.value)} /></FormField>}
            <FormField label={isSub ? "Next renewal / end date" : "End date"} hint={coTerm ? "All lines end on this date (co-term)." : undefined}>
              <AppInput type="date" value={expiryDate} min={purchaseDate || undefined} onChange={(e) => setExpiryDate(e.target.value)} />
            </FormField>
            <FormField label={isSub ? "Billing frequency" : "Renews every"} hint="Default for new lines.">
              <AppSelect value={isSub ? billingFrequency : renewalPeriodType} onChange={(e) => (isSub ? setBillingFrequency(e.target.value) : setRenewalPeriodType(e.target.value))}>
                {RENEWAL_PERIODS.filter((p) => p.months > 0 || !isSub).map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                {!isSub && renewalPeriodType === "Multi-Year" && <option value="Multi-Year">Multi-year (custom)</option>}
              </AppSelect>
            </FormField>
            <FormField label={`Total value (${sym})`} hint={isLineItemWise && lines.length ? "Worked out from the lines." : undefined}>
              <AppInput type="number" step="0.01" min="0" value={isLineItemWise && lines.length ? String(totalValue) : cost} disabled={isLineItemWise && lines.length > 0} onChange={(e) => setCost(e.target.value)} />
            </FormField>
            {isSub && (
              <>
                <FormField label="Total seats"><AppInput type="number" min="0" value={totalLicenses} onChange={(e) => setTotalLicenses(e.target.value)} placeholder={lines.length ? String(lines.reduce((s, l) => s + (Number(l.qty) || 0), 0)) : ""} /></FormField>
                <FormField label="Seats in use"><AppInput type="number" min="0" value={usedLicenses} onChange={(e) => setUsedLicenses(e.target.value)} /></FormField>
              </>
            )}
          </FormGrid>
          <div className="mt-4 border-t border-border pt-4">
            <AppSwitch checked={autoRenewal} onCheckedChange={setAutoRenewal} label={lines.length ? "Auto-renew the contract (no lines)" : "Auto-renew"} description={lines.length ? "With lines, auto-renew is set on each line in Lines." : "Renews on the end date by itself and raises the renewal invoice."} disabled={lines.length > 0} />
          </div>
        </FormSection>
        </div>
      )}

      {(showAllSections || tab === "lines") && (
        <div id="amc-sec-lines" className="scroll-mt-4">
        <FormSection
          title="Lines"
          description={isSub ? "Each purchase from this vendor is a line, with its own seats, dates and renewal." : "Each software, service or add-on from this vendor is a line. Lines renew on their own dates."}
          actions={<AppButton type="button" variant="outline" size="sm" onClick={addLine} leftIcon={<Plus className="h-3.5 w-3.5" />}>Add line</AppButton>}
        >
          <div className="mb-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-border p-3">
              <AppSwitch checked={isLineItemWise} onCheckedChange={setIsLineItemWise} label="Price by line" description="Total value is the sum of the lines." />
            </div>
            <div className="rounded-lg border border-border p-3">
              <AppSwitch checked={coTerm} onCheckedChange={(v) => { setCoTerm(v); if (v && !expiryDate && lineMaxEnd) setExpiryDate(lineMaxEnd); }} label="Co-term all lines" description="Every line ends on the contract end date. Lines added mid-term are charged pro-rata." />
            </div>
          </div>

          {lines.length === 0 ? (
            <div className="rounded-lg border border-border bg-sunken p-6 text-center text-[13px] text-muted">
              No lines yet. The contract is billed as one amount.
              <div className="mt-3"><AppButton type="button" variant="outline" size="sm" onClick={addLine} leftIcon={<Plus className="h-3.5 w-3.5" />}>Add line</AppButton></div>
            </div>
          ) : (
            <div className="space-y-3">
              {lines.map((l, i) => {
                const cancelled = l.lineStatus === "Cancelled";
                const next = lineEnd(l) ? addDays(lineEnd(l), 1) : "";
                return (
                  <div key={l.id} className={cn("overflow-hidden rounded-lg border border-border", cancelled && "opacity-60")}>
                    <div className="flex items-center justify-between gap-3 border-b border-border bg-sunken px-4 py-2">
                      <span className="text-[13px] font-semibold text-heading">Line {i + 1}{l.resolutionName ? ` · ${l.resolutionName}` : ""}</span>
                      <div className="flex items-center gap-2">
                        {cancelled ? <AppBadge variant="neutral">Not renewing</AppBadge> : next && l.renewalPeriodType !== "One time" ? <AppBadge variant="info">{l.autoRenew ? "Auto-renews" : "Renews"} on {dmy(next)}</AppBadge> : null}
                        <AppButton type="button" variant="ghost" size="icon-sm" aria-label={`Remove line ${i + 1}`} onClick={() => removeLine(l.id)}><X className="h-4 w-4" /></AppButton>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-3 p-4 md:grid-cols-12">
                      <FormField label={isSub ? "Software / plan" : "Item / software"} required className="col-span-2 md:col-span-4">
                        <AppInput value={l.resolutionName} onChange={(e) => updateLine(l.id, { resolutionName: e.target.value })} placeholder={isSub ? "e.g. AutoCAD LT" : "e.g. IN4 ERP annual support"} />
                      </FormField>
                      <FormField label="Line type" className="col-span-2 md:col-span-2">
                        <AppSelect value={String(l.lineType || "")} onChange={(e) => updateLine(l.id, { lineType: e.target.value })} placeholder="Choose">
                          {LINE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                        </AppSelect>
                      </FormField>
                      <FormField label={isSub ? "Seats" : "Quantity"} required className="md:col-span-1">
                        <AppInput type="number" min="1" value={l.qty} onChange={(e) => updateLine(l.id, { qty: Number(e.target.value) })} className="text-right tabular" />
                      </FormField>
                      <FormField label={`Rate (${sym})`} required className="md:col-span-2">
                        <AppInput type="number" min="0" step="0.01" value={l.rate} onChange={(e) => updateLine(l.id, { rate: Number(e.target.value) })} className="text-right tabular" />
                      </FormField>
                      <FormField label={`Discount (${sym})`} className="md:col-span-1">
                        <AppInput type="number" min="0" step="0.01" value={l.discount || ""} onChange={(e) => updateLine(l.id, { discount: Number(e.target.value) })} className="text-right tabular" />
                      </FormField>
                      <div className="col-span-2 flex flex-col gap-1.5 md:col-span-2">
                        <span className="text-[13px] font-medium text-subtle">Net</span>
                        <span className="flex h-[var(--control-h,36px)] items-center justify-end text-[14px] font-semibold tabular text-heading">{inr(l.netAmount, currency)}</span>
                      </div>

                      <FormField label="CGST %" className="md:col-span-1"><AppInput type="number" min="0" value={l.cgstPercent || ""} onChange={(e) => updateLine(l.id, { cgstPercent: Number(e.target.value) })} className="text-right tabular" /></FormField>
                      <FormField label="SGST %" className="md:col-span-1"><AppInput type="number" min="0" value={l.sgstPercent || ""} onChange={(e) => updateLine(l.id, { sgstPercent: Number(e.target.value) })} className="text-right tabular" /></FormField>
                      <FormField label="IGST %" className="md:col-span-1"><AppInput type="number" min="0" value={l.igstPercent || ""} onChange={(e) => updateLine(l.id, { igstPercent: Number(e.target.value) })} className="text-right tabular" /></FormField>
                      <FormField label="Start date" required className="md:col-span-2"><AppInput type="date" value={lineStart(l)} onChange={(e) => updateLine(l.id, { startDate: e.target.value })} /></FormField>
                      <FormField label="End date" required className="md:col-span-2"><AppInput type="date" value={lineEnd(l)} min={lineStart(l) || undefined} disabled={coTerm} onChange={(e) => updateLine(l.id, { endDate: e.target.value })} /></FormField>
                      <FormField label="Renews every" className="col-span-2 md:col-span-2">
                        <AppSelect value={l.renewalPeriodType || "Yearly"} onChange={(e) => updateLine(l.id, { renewalPeriodType: e.target.value, ...(e.target.value === "One time" ? { autoRenew: false } : {}) })}>
                          {RENEWAL_PERIODS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                        </AppSelect>
                      </FormField>
                      <div className="col-span-2 flex items-end md:col-span-3">
                        <ChoiceRow label="Auto-renew" description="Renews by itself on the end date" checked={Boolean(l.autoRenew)} disabled={cancelled || l.renewalPeriodType === "One time"} onChange={(e) => updateLine(l.id, { autoRenew: e.target.checked })} className="w-full rounded-md border border-border px-3 py-2" />
                      </div>

                      <FormField label="Line owner" className="col-span-2 md:col-span-3">
                        <AppSelect value={l.ownerId || ""} onChange={(e) => updateLine(l.id, { ownerId: e.target.value })}>
                          <option value="">Same as contract owner</option>{userOpts}
                        </AppSelect>
                      </FormField>
                      <FormField label="Department / cost centre" className="col-span-2 md:col-span-3">
                        <AppSelect value={l.departmentId || ""} onChange={(e) => updateLine(l.id, { departmentId: e.target.value })}>
                          <option value="">Same as contract</option>{deptOpts}
                        </AppSelect>
                      </FormField>
                      <FormField label="Licence key / account ID" className="col-span-2 md:col-span-3">
                        <AppInput value={l.licenseKey || ""} onChange={(e) => updateLine(l.id, { licenseKey: e.target.value })} />
                      </FormField>
                      <FormField label="Remark" className="col-span-2 md:col-span-3">
                        <AppInput value={l.remark} onChange={(e) => updateLine(l.id, { remark: e.target.value })} />
                      </FormField>
                    </div>
                  </div>
                );
              })}
              <div className="flex flex-wrap items-start justify-between gap-4 pt-1">
                <AppButton type="button" variant="outline" size="sm" onClick={addLine} leftIcon={<Plus className="h-3.5 w-3.5" />}>Add line</AppButton>
                <dl className="grid grid-cols-[auto_140px] gap-x-6 gap-y-1 text-right text-[13px]">
                  <dt className="text-muted">Taxable value</dt><dd className="tabular font-medium">{inr(taxableTotal, currency)}</dd>
                  <dt className="text-muted">GST</dt><dd className="tabular font-medium">{inr(gstTotal, currency)}</dd>
                  <dt className="font-semibold text-heading">Total value</dt><dd className="tabular text-[15px] font-bold text-heading">{inr(linesTotal, currency)}</dd>
                </dl>
              </div>
            </div>
          )}

          {!isSub && (
            <div className="mt-5 border-t border-border pt-4">
              <FormGrid cols={2}>
                <FormField label="Additional API / add-on"><AppInput value={additionalApi} onChange={(e) => setAdditionalApi(e.target.value)} /></FormField>
                <FormField label={`Add-on amount (${sym})`}><AppInput type="number" min="0" value={additionalApiAmount} onChange={(e) => setAdditionalApiAmount(e.target.value)} /></FormField>
              </FormGrid>
            </div>
          )}
        </FormSection>
        </div>
      )}

      {(showAllSections || tab === "rules") && (
        <div id="amc-sec-rules" className="scroll-mt-4">
        <FormSection title="Renewal rules" description="Apply to every line of this contract.">
          <FormGrid cols={2}>
            <div className="flex flex-col gap-1.5 md:col-span-full">
              <span className="text-[13px] font-medium text-subtle">Remind the owner before each end date</span>
              <div className="flex flex-wrap gap-2">
                {REMINDER_DAY_OPTIONS.map((d) => {
                  const on = (rules.reminder_days || []).includes(d);
                  return (
                    <label key={d} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px]", on ? "border-primary bg-accent-soft text-accent-soft-text" : "border-border")}>
                      <input type="checkbox" className="h-4 w-4" checked={on} onChange={(e) => setRules((r) => ({ ...r, reminder_days: e.target.checked ? [...(r.reminder_days || []), d] : (r.reminder_days || []).filter((x) => x !== d) }))} />
                      {d === 1 ? "1 day" : `${d} days`}
                    </label>
                  );
                })}
              </div>
              <span className="text-xs text-muted">An in-app notice goes to the line owner at 8 am on each of these days.</span>
            </div>
            <FormField label="Notice period to cancel (days)" hint="The Renewals tab shows the last day to tell the vendor.">
              <AppInput type="number" min="0" value={rules.notice_days ?? 0} onChange={(e) => setRules((r) => ({ ...r, notice_days: Number(e.target.value) }))} />
            </FormField>
            <FormField label="Expected price change at renewal (%)" hint="Used for the renewal cost forecast and auto-renew invoices.">
              <AppInput type="number" step="0.1" value={rules.price_uplift_pct ?? 0} onChange={(e) => setRules((r) => ({ ...r, price_uplift_pct: Number(e.target.value) }))} />
            </FormField>
          </FormGrid>
          <div className="mt-4 space-y-3 border-t border-border pt-4">
            <AppSwitch checked={Boolean(rules.needs_approval)} onCheckedChange={(v) => setRules((r) => ({ ...r, needs_approval: v }))} label="Renewal needs approval" description="The approver is told before each renewal. Auto-renew still runs on the end date." />
            {rules.needs_approval && (
              <FormGrid cols={2}>
                <FormField label="Approver" required>
                  <AppSelect value={rules.approver_id || ""} onChange={(e) => setRules((r) => ({ ...r, approver_id: e.target.value }))} placeholder="Choose a person">{userOpts}</AppSelect>
                </FormField>
              </FormGrid>
            )}
          </div>
        </FormSection>
        </div>
      )}

      {(showAllSections || tab === "payments") && (
        <div id="amc-sec-payments" className="scroll-mt-4">
        <>
          <FormSection title="Payment plan" description="How the value is paid. Invoices and payments are tracked on the record's Payments and advances tab.">
            <FormGrid cols={2}>
              <FormField label="Payment terms">
                <AppSelect value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="Choose">
                  {["100% Advance", "Annually", "Half-Yearly", "Quarterly", "Monthly", "Post-Payment", "Milestone based"].map((p) => <option key={p} value={p}>{p}</option>)}
                  {paymentTerms && !["100% Advance", "Annually", "Half-Yearly", "Quarterly", "Monthly", "Post-Payment", "Milestone based"].includes(paymentTerms) && <option value={paymentTerms}>{paymentTerms}</option>}
                </AppSelect>
              </FormField>
            </FormGrid>
            <div className="mt-4">
              <CustomPaymentMilestoneManager
                customType={milestoneType}
                onCustomTypeChange={setMilestoneType}
                milestones={milestones}
                onAddMilestone={addMilestone}
                onUpdateMilestone={updateMilestone}
                onRemoveMilestone={(id) => setMilestones((p) => p.filter((m) => m.id !== id))}
                totalBaseAmount={totalValue}
                currencySymbol={sym}
              />
            </div>
          </FormSection>
          {!isEdit && (
            <FormSection title="Advance paid" description="If money was paid before the first invoice. It is kept open until it is adjusted against an invoice.">
              <FormGrid cols={3}>
                <FormField label={`Amount (${sym})`}><AppInput type="number" min="0" step="0.01" value={advanceAmount} onChange={(e) => setAdvanceAmount(e.target.value)} /></FormField>
                <FormField label="Paid on"><AppInput type="date" value={advanceDate} max={today} onChange={(e) => setAdvanceDate(e.target.value)} /></FormField>
                <FormField label="UTR / cheque number"><AppInput value={advanceRef} onChange={(e) => setAdvanceRef(e.target.value)} /></FormField>
              </FormGrid>
            </FormSection>
          )}
        </>
        </div>
      )}

      {(showAllSections || tab === "support") && !isSub && (
        <div id="amc-sec-support" className="scroll-mt-4">
        <FormSection title="Support and coverage">
          <FormGrid cols={3}>
            <FormField label="Support tier">
              <AppSelect value={supportTier} onChange={(e) => setSupportTier(e.target.value)}>
                <option value="Standard">Standard (9x5)</option><option value="Silver">Silver</option><option value="Gold">Gold</option><option value="24x7 Platinum">24x7 Platinum</option>
              </AppSelect>
            </FormField>
            <FormField label="Uptime promised (%)"><AppInput type="number" step="0.1" value={slaUptime} onChange={(e) => setSlaUptime(e.target.value)} /></FormField>
            <FormField label="Fix time"><AppInput value={slaTat} onChange={(e) => setSlaTat(e.target.value)} placeholder="e.g. 4 Hours" /></FormField>
            <FormField label="What's covered" full><AppTextarea rows={3} value={specifications} onChange={(e) => setSpecifications(e.target.value)} placeholder="Maintenance scope, visits and escalation" /></FormField>
            <FormField label="Notes" full><AppTextarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
          </FormGrid>
        </FormSection>
        </div>
      )}

      {(showAllSections || tab === "compliance") && isSub && (
        <div id="amc-sec-compliance" className="scroll-mt-4">
        <FormSection title="Compliance">
          <FormGrid cols={2}>
            <FormField label="Licence key / account ID"><AppInput value={licenseKey} onChange={(e) => setLicenseKey(e.target.value)} /></FormField>
            <FormField label="Data classification">
              <AppSelect value={dataClassification} onChange={(e) => setDataClassification(e.target.value)}>
                <option value="Public">Public</option><option value="Internal">Internal (standard)</option><option value="Confidential">Confidential</option><option value="Restricted">Restricted / PII</option>
              </AppSelect>
            </FormField>
            <div className="flex flex-col gap-1.5 md:col-span-full">
              <span className="text-[13px] font-medium text-subtle">Security certifications</span>
              <div className="flex flex-wrap gap-2">
                {["SOC 2 Type II", "ISO 27001", "GDPR Compliant", "HIPAA"].map((s) => (
                  <label key={s} className={cn("flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-[13px]", complianceStatus.includes(s) ? "border-primary bg-accent-soft text-accent-soft-text" : "border-border")}>
                    <input type="checkbox" className="h-4 w-4" checked={complianceStatus.includes(s)} onChange={(e) => setComplianceStatus((p) => (e.target.checked ? [...p, s] : p.filter((x) => x !== s)))} />
                    {s}
                  </label>
                ))}
              </div>
            </div>
            <div className="md:col-span-full"><AppSwitch checked={dpaSigned} onCheckedChange={setDpaSigned} label="Data processing agreement signed" /></div>
            <FormField label="Remarks" full><AppTextarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></FormField>
          </FormGrid>
        </FormSection>
        </div>
      )}

      </fieldset>

      {(showAllSections || tab === "documents") && (
        <div id="amc-sec-documents" className="scroll-mt-4">
        <FormSection
          title="Documents"
          description={isEdit ? undefined : `Upload the purchase order and the ${isSub ? "agreement or invoice" : "signed agreement"}. Both are needed to create.`}
          actions={readOnly ? undefined : <AppButton type="button" variant="outline" size="sm" onClick={() => setAttachments((p) => [...p, { id: lineId(), docName: "Contract document", file: null }])} leftIcon={<Plus className="h-3.5 w-3.5" />}>Add file</AppButton>}
        >
          {isEdit && !loadingFiles && (
            <div className="mb-3"><AppBadge variant={hasPo && hasAgreement ? "success" : "warning"}>{hasPo && hasAgreement ? "Purchase order and agreement on file" : "Purchase order or agreement missing"}</AppBadge></div>
          )}
          {!readOnly && <div className="space-y-2">
            {attachments.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2.5">
                <AppInput value={a.docName} onChange={(e) => setAttachments((p) => p.map((x) => (x.id === a.id ? { ...x, docName: e.target.value } : x)))} placeholder="Document name" className="min-w-[180px] flex-1" aria-label="Document name" />
                <input type="file" aria-label={`File for ${a.docName}`} onChange={(e) => { const f = e.target.files?.[0] || null; setAttachments((p) => p.map((x) => (x.id === a.id ? { ...x, file: f } : x))); }} className="min-w-0 flex-1 text-[13px] text-muted file:mr-2 file:h-8 file:rounded file:border-0 file:bg-sunken file:px-3 file:text-[13px] file:font-medium file:text-foreground" />
                {(isEdit || attachments.length > 2) && (
                  <AppButton type="button" variant="ghost" size="icon-sm" aria-label="Remove row" onClick={() => setAttachments((p) => p.filter((x) => x.id !== a.id))}><X className="h-4 w-4" /></AppButton>
                )}
              </div>
            ))}
          </div>}
          {readOnly && !loadingFiles && existing.length === 0 && <p className="text-[13px] text-muted">No files on this record.</p>}
          {loadingFiles ? <p className="mt-3 text-[13px] text-muted">Loading files…</p> : existing.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-2 text-[13px] font-medium text-heading">On file ({existing.length})</p>
              <div className="space-y-2">
                {existing.map((f) => (
                  <div key={f.filePath} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2 text-[13px]">
                    <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-muted" aria-hidden /><AppBadge variant="neutral">{f.fileType}</AppBadge><span className="truncate">{f.displayName}</span></span>
                    <span className="flex items-center gap-1">
                      <AppButton type="button" variant="outline" size="sm" onClick={() => openExisting(f, false)} leftIcon={<Eye className="h-3.5 w-3.5" />}>View</AppButton>
                      <AppButton type="button" variant="ghost" size="sm" onClick={() => openExisting(f, true)} leftIcon={<Download className="h-3.5 w-3.5" />}>Download</AppButton>
                      {!readOnly && <AppButton type="button" variant="ghost" size="icon-sm" aria-label={`Remove ${f.displayName}`} onClick={() => removeExisting(f)}><Trash2 className="h-4 w-4 text-danger-text" /></AppButton>}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </FormSection>
        </div>
      )}

      <div className="theme-card-structural sticky bottom-0 z-[var(--z-sticky)] flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <span className="text-[13px] text-muted">
          Total {inr(totalValue, currency)}{lines.length ? ` · ${lines.length} line${lines.length === 1 ? "" : "s"}` : ""}{lineMaxEnd || expiryDate ? ` · ends ${dmy(coTerm ? expiryDate : lineMaxEnd || expiryDate)}` : ""}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          {!showAllSections && (
            <div className="flex items-center gap-2">
              {idx > 0 && (
                <AppButton type="button" variant="outline" size="sm" onClick={() => setTab(tabs[idx - 1].id)} leftIcon={<ArrowLeft className="h-4 w-4" />}>
                  {tabs[idx - 1].label}
                </AppButton>
              )}
              {idx < tabs.length - 1 && (
                <AppButton type="button" variant="outline" size="sm" onClick={() => setTab(tabs[idx + 1].id)} rightIcon={<ArrowRight className="h-4 w-4" />}>
                  Next: {tabs[idx + 1].label}
                </AppButton>
              )}
            </div>
          )}
          {readOnly ? (
            onEdit ? <AppButton type="button" variant="primary" onClick={onEdit} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit</AppButton> : null
          ) : (
            <div className="flex items-center gap-2">
              <AppButton type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</AppButton>
              <AppButton type="submit" variant="primary" disabled={saving} leftIcon={saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}>
                {saving ? "Saving…" : isEdit ? "Save changes" : isSub ? "Create subscription" : "Create contract"}
              </AppButton>
            </div>
          )}
        </div>
      </div>
    </form>
  );
}

