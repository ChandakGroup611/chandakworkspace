import crypto from "crypto";
import zlib from "zlib";
import { linkManagerFromMicrosoft, takeManager } from "@/lib/users/manager";
import { NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { unsealIdentitySecret, acquireMicrosoftGraphToken } from "@/lib/utils/meet-azure";
import {
  buildMicrosoftUpdatePayload,
  resolveOrgAlignmentFromMicrosoft,
  syncExistingUserFromMicrosoft,
} from "@/lib/auth/microsoft-graph";
import { moduleOfPath } from "@/lib/module-gate";
import { isAllowedCorporateEmail } from "@/lib/auth/domain-validation";
import {
  DEFAULT_SAML_CLAIMS,
  inspectX509Certificate,
  normalizePemCertificate,
  resolveSamlSpEndpoints,
  type SamlAuditLogEntry,
  type SamlClaimMapping,
  type SamlDefaultAuthMethod,
} from "@/lib/auth/saml-config";

const MODULE_KEY = "identity";
const CONFIG_KEY = "saml_entra_config";
const LOGS_KEY = "saml_auth_logs";
const REPLAY_KEY = "saml_assertion_replays";
const MAX_AUDIT_LOGS = 50;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const RELAY_TTL_MS = 10 * 60 * 1000;

export interface LoadedSamlRuntimeConfig {
  samlEnabled: boolean;
  preserveMicrosoft365Sso: boolean;
  defaultAuthMethod: SamlDefaultAuthMethod;
  enterpriseAppName: string;
  tenantId: string;
  idpEntityId: string;
  idpLoginUrl: string;
  idpLogoutUrl: string;
  primaryCertificatePem: string;
  secondaryCertificatePem: string;
  claims: SamlClaimMapping;
  configured: boolean;
}

export interface XmlElement {
  tagName: string;
  prefix: string;
  localName: string;
  attrs: Map<string, string>;
  nsMap: Map<string, string>;
  children: Array<XmlElement | string>;
  parent: XmlElement | null;
}

export interface VerifiedSamlIdentity {
  responseId: string;
  assertionId: string;
  inResponseTo?: string;
  issuer: string;
  nameId: string;
  tenantId: string;
  objectIdentifier: string;
  email: string;
  upn: string;
  displayName: string;
  firstName: string;
  lastName: string;
  departmentName: string;
  jobTitle: string;
  mobilePhone: string;
  businessPhone: string;
  officeLocation: string;
  companyName: string;
  employeeId: string;
  managerName: string;
  managerEmail: string;
  accountEnabled: boolean | null;
  notOnOrAfterMs: number;
}

function deriveSamlHmacKey(): Buffer {
  const master =
    process.env.IDENTITY_ENCRYPTION_KEY ||
    process.env.APP_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    "";
  if (!master) {
    throw new Error("Server signing key material is missing.");
  }
  return crypto.createHash("sha256").update(`chandak-saml-relay-v1:${master}`).digest();
}

export function sanitizeInternalPath(rawPath?: string | null): string {
  const cleaned = String(rawPath || "").trim();
  if (
    !cleaned ||
    !cleaned.startsWith("/") ||
    cleaned.startsWith("//") ||
    cleaned.startsWith("/\\") ||
    /^\/(login|register|auth\/|api\/auth\/saml\/)/.test(cleaned)
  ) {
    return "/";
  }
  return cleaned;
}

export function createSignedRelayState(payload: { requestId: string; next: string }): string {
  const data = {
    id: payload.requestId,
    next: sanitizeInternalPath(payload.next),
    exp: Date.now() + RELAY_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(data), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", deriveSamlHmacKey()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export function verifySignedRelayState(
  rawRelay?: string | null
): { valid: boolean; requestId?: string; next: string } {
  const raw = String(rawRelay || "").trim();
  if (!raw || !raw.includes(".")) {
    return { valid: false, next: sanitizeInternalPath(raw) };
  }
  const parts = raw.split(".");
  if (parts.length !== 2) return { valid: false, next: "/" };
  const [body, sig] = parts;
  try {
    const expectedSig = crypto.createHmac("sha256", deriveSamlHmacKey()).update(body).digest("base64url");
    const sigBuf = Buffer.from(sig, "utf8");
    const expBuf = Buffer.from(expectedSig, "utf8");
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return { valid: false, next: "/" };
    }
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!parsed || typeof parsed.exp !== "number" || Date.now() > parsed.exp) {
      return { valid: false, next: "/" };
    }
    return {
      valid: true,
      requestId: typeof parsed.id === "string" ? parsed.id : undefined,
      next: sanitizeInternalPath(parsed.next),
    };
  } catch {
    return { valid: false, next: "/" };
  }
}

export async function loadSamlRuntimeConfig(): Promise<LoadedSamlRuntimeConfig> {
  const { data } = await supabaseAdmin
    .from("core_module_settings")
    .select("value_json")
    .eq("module_key", MODULE_KEY)
    .eq("key", CONFIG_KEY)
    .maybeSingle();

  const raw = (data?.value_json && typeof data.value_json === "object" ? data.value_json : {}) as any;
  const tenantId = unsealIdentitySecret(raw.tenantIdEncrypted);
  const primaryCertificatePem = normalizePemCertificate(unsealIdentitySecret(raw.primaryCertificateEncrypted));
  const secondaryCertificatePem = normalizePemCertificate(unsealIdentitySecret(raw.secondaryCertificateEncrypted));
  const primaryInfo = primaryCertificatePem ? inspectX509Certificate(primaryCertificatePem) : null;

  const idpEntityId = String(raw.idpEntityId || "").trim();
  const idpLoginUrl = String(raw.idpLoginUrl || "").trim();
  const idpLogoutUrl = String(raw.idpLogoutUrl || "").trim();

  const configured = Boolean(
    tenantId &&
      idpEntityId &&
      idpLoginUrl &&
      primaryCertificatePem &&
      primaryInfo?.valid &&
      !primaryInfo.isExpired
  );

  return {
    samlEnabled: Boolean(raw.samlEnabled),
    preserveMicrosoft365Sso: raw.preserveMicrosoft365Sso !== false,
    defaultAuthMethod: raw.defaultAuthMethod || "OIDC_MICROSOFT_365",
    enterpriseAppName: String(raw.enterpriseAppName || "Chandak Workspace ERP"),
    tenantId,
    idpEntityId,
    idpLoginUrl,
    idpLogoutUrl,
    primaryCertificatePem,
    secondaryCertificatePem,
    claims: {
      objectIdentifier: raw.claims?.objectIdentifier || DEFAULT_SAML_CLAIMS.objectIdentifier,
      tenantId: raw.claims?.tenantId || DEFAULT_SAML_CLAIMS.tenantId,
      email: raw.claims?.email || DEFAULT_SAML_CLAIMS.email,
      upn: raw.claims?.upn || DEFAULT_SAML_CLAIMS.upn,
      displayName: raw.claims?.displayName || DEFAULT_SAML_CLAIMS.displayName,
      groups: raw.claims?.groups || DEFAULT_SAML_CLAIMS.groups,
    },
    configured,
  };
}

export async function recordSamlRuntimeEvent(params: {
  actor: string;
  event: string;
  outcome: SamlAuditLogEntry["outcome"];
  detail: string;
  authSuccess?: boolean;
  failureReason?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  try {
    const [{ data: logRow }, { data: cfgRow }] = await Promise.all([
      supabaseAdmin
        .from("core_module_settings")
        .select("value_json")
        .eq("module_key", MODULE_KEY)
        .eq("key", LOGS_KEY)
        .maybeSingle(),
      params.authSuccess !== undefined || params.failureReason
        ? supabaseAdmin
            .from("core_module_settings")
            .select("value_json")
            .eq("module_key", MODULE_KEY)
            .eq("key", CONFIG_KEY)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const existingLogs: SamlAuditLogEntry[] = Array.isArray((logRow?.value_json as any)?.entries)
      ? (logRow?.value_json as any).entries
      : [];
    const nextLogs: SamlAuditLogEntry[] = [
      {
        id: crypto.randomUUID(),
        timestamp: now,
        actor: params.actor,
        protocol: "SAML 2.0" as const,
        event: params.event,
        outcome: params.outcome,
        detail: params.detail,
      },
      ...existingLogs,
    ].slice(0, MAX_AUDIT_LOGS);

    const writes: Promise<any>[] = [
      Promise.resolve(
        supabaseAdmin.from("core_module_settings").upsert(
          {
            module_key: MODULE_KEY,
            key: LOGS_KEY,
            value_json: { entries: nextLogs },
            updated_at: now,
          },
          { onConflict: "module_key,key" }
        )
      ),
    ];

    if (cfgRow?.value_json && typeof cfgRow.value_json === "object") {
      const cfg = { ...(cfgRow.value_json as Record<string, any>) };
      if (params.authSuccess === true) {
        cfg.lastSuccessfulSamlAuthAt = now;
      } else if (params.authSuccess === false) {
        cfg.lastFailedSamlAuthAt = now;
        cfg.lastFailureReason = params.failureReason || params.detail;
      }
      writes.push(
        Promise.resolve(
          supabaseAdmin.from("core_module_settings").upsert(
            {
              module_key: MODULE_KEY,
              key: CONFIG_KEY,
              value_json: cfg,
              updated_at: now,
            },
            { onConflict: "module_key,key" }
          )
        )
      );
    }

    await Promise.all(writes);
  } catch {
    // Telemetry updates never break SAML login
  }
}

export function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_, entity) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x") || entity.startsWith("#X")) {
      const cp = Number.parseInt(entity.slice(2), 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    }
    if (entity.startsWith("#")) {
      const cp = Number.parseInt(entity.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : "";
    }
    return `&${entity};`;
  });
}

function escapeC14nText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#xD;");
}

function escapeC14nAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");
}

function splitQualifiedName(name: string): { prefix: string; localName: string } {
  const idx = name.indexOf(":");
  if (idx === -1) return { prefix: "", localName: name };
  return { prefix: name.slice(0, idx), localName: name.slice(idx + 1) };
}

/**
 * Strict XML DOM parser for SAML 2.0 payloads. Rejects DTD/ENTITY declarations to block XXE.
 */
export function parseXmlDocument(xmlInput: string): XmlElement {
  const xml = String(xmlInput || "").replace(/^\uFEFF/, "");
  if (!xml.trim()) {
    throw new Error("Empty SAML XML payload.");
  }
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new Error("Unsafe DTD/ENTITY declaration rejected in SAML XML.");
  }

  let pos = 0;
  const len = xml.length;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;

  const parseAttributes = (rawAttrText: string): { attrs: Map<string, string>; localNs: Map<string, string> } => {
    const attrs = new Map<string, string>();
    const localNs = new Map<string, string>();
    const attrRegex = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m: RegExpExecArray | null;
    while ((m = attrRegex.exec(rawAttrText)) !== null) {
      const name = m[1];
      const rawVal = m[2] !== undefined ? m[2] : m[3] || "";
      const val = decodeXmlEntities(rawVal);
      if (name === "xmlns") {
        localNs.set("", val);
      } else if (name.startsWith("xmlns:")) {
        localNs.set(name.slice(6), val);
      } else {
        attrs.set(name, val);
      }
    }
    return { attrs, localNs };
  };

  while (pos < len) {
    const lt = xml.indexOf("<", pos);
    if (lt === -1) {
      const trailing = xml.slice(pos);
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(decodeXmlEntities(trailing));
      } else if (trailing.trim()) {
        throw new Error("Malformed trailing character data in SAML XML.");
      }
      break;
    }

    if (lt > pos) {
      const text = xml.slice(pos, lt);
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(decodeXmlEntities(text));
      } else if (text.trim()) {
        throw new Error("Malformed leading character data in SAML XML.");
      }
    }

    if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt + 4);
      if (end === -1) throw new Error("Unterminated XML comment.");
      pos = end + 3;
      continue;
    }

    if (xml.startsWith("<?", lt)) {
      const end = xml.indexOf("?>", lt + 2);
      if (end === -1) throw new Error("Unterminated XML processing instruction.");
      pos = end + 2;
      continue;
    }

    if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt + 9);
      if (end === -1) throw new Error("Unterminated CDATA section.");
      if (stack.length > 0) {
        stack[stack.length - 1].children.push(xml.slice(lt + 9, end));
      }
      pos = end + 3;
      continue;
    }

    if (xml.startsWith("</", lt)) {
      const gt = xml.indexOf(">", lt + 2);
      if (gt === -1) throw new Error("Unterminated closing XML tag.");
      const closeName = xml.slice(lt + 2, gt).trim();
      const top = stack.pop();
      if (!top || top.tagName !== closeName) {
        throw new Error(`Mismatched closing XML tag </${closeName}>.`);
      }
      pos = gt + 1;
      continue;
    }

    // Find end of start tag respecting quoted attribute values
    let cursor = lt + 1;
    let quote: string | null = null;
    while (cursor < len) {
      const ch = xml[cursor];
      if (quote) {
        if (ch === quote) quote = null;
      } else {
        if (ch === '"' || ch === "'") quote = ch;
        else if (ch === ">") break;
      }
      cursor++;
    }
    if (cursor >= len) throw new Error("Unterminated opening XML tag.");

    let inner = xml.slice(lt + 1, cursor);
    const selfClosing = inner.endsWith("/");
    if (selfClosing) inner = inner.slice(0, -1);

    const nameMatch = inner.match(/^([^\s/]+)([\s\S]*)$/);
    if (!nameMatch) throw new Error("Invalid XML opening tag.");
    const tagName = nameMatch[1];
    const attrText = nameMatch[2] || "";
    const { prefix, localName } = splitQualifiedName(tagName);
    const { attrs, localNs } = parseAttributes(attrText);

    const parent = stack.length > 0 ? stack[stack.length - 1] : null;
    const nsMap = new Map<string, string>(parent ? parent.nsMap : []);
    for (const [k, v] of localNs.entries()) {
      if (k === "" && v === "") nsMap.delete("");
      else nsMap.set(k, v);
    }

    const elem: XmlElement = {
      tagName,
      prefix,
      localName,
      attrs,
      nsMap,
      children: [],
      parent,
    };

    if (parent) {
      parent.children.push(elem);
    } else if (!root) {
      root = elem;
    } else {
      throw new Error("Multiple root elements in SAML XML.");
    }

    if (!selfClosing) {
      stack.push(elem);
    }
    pos = cursor + 1;
  }

  if (stack.length > 0 || !root) {
    throw new Error("Truncated or unclosed XML document.");
  }
  return root;
}

/**
 * Implements W3C Exclusive XML Canonicalization (http://www.w3.org/2001/10/xml-exc-c14n#)
 * for XMLDSig Digest and SignedInfo verification.
 */
export function canonicalizeExclusiveC14n(
  rootElem: XmlElement,
  options?: { inclusivePrefixes?: string[]; skipElement?: XmlElement | null }
): string {
  const inclusiveSet = new Set(
    (options?.inclusivePrefixes || [])
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
  );
  const skipElement = options?.skipElement || null;

  const renderElement = (
    elem: XmlElement,
    renderedNs: Map<string, string>,
    isSubtreeRoot: boolean
  ): string => {
    if (skipElement && elem === skipElement) return "";

    const utilizedPrefixes = new Set<string>();
    utilizedPrefixes.add(elem.prefix);

    for (const attrName of elem.attrs.keys()) {
      const { prefix } = splitQualifiedName(attrName);
      if (prefix && prefix !== "xml") {
        utilizedPrefixes.add(prefix);
      }
    }

    for (const incPrefix of inclusiveSet) {
      if (incPrefix === "#default") utilizedPrefixes.add("");
      else if (elem.nsMap.has(incPrefix)) utilizedPrefixes.add(incPrefix);
    }

    const nsToEmit: Array<[string, string]> = [];
    const nextRenderedNs = new Map(renderedNs);

    for (const prefix of utilizedPrefixes) {
      if (prefix === "" && !elem.nsMap.has("")) {
        if (renderedNs.has("") && renderedNs.get("") !== "") {
          nsToEmit.push(["", ""]);
          nextRenderedNs.set("", "");
        }
        continue;
      }
      const uri = elem.nsMap.get(prefix);
      if (uri === undefined) continue;
      if (renderedNs.get(prefix) !== uri) {
        nsToEmit.push([prefix, uri]);
        nextRenderedNs.set(prefix, uri);
      }
    }

    nsToEmit.sort((a, b) => {
      if (a[0] === "" && b[0] !== "") return -1;
      if (a[0] !== "" && b[0] === "") return 1;
      return a[0].localeCompare(b[0]);
    });

    const attrList: Array<{ name: string; value: string; nsUri: string; local: string }> = [];
    for (const [name, value] of elem.attrs.entries()) {
      const { prefix, localName } = splitQualifiedName(name);
      const nsUri =
        prefix === "xml"
          ? "http://www.w3.org/XML/1998/namespace"
          : prefix
          ? elem.nsMap.get(prefix) || ""
          : "";
      attrList.push({ name, value, nsUri, local: localName });
    }

    attrList.sort((a, b) => {
      if (a.nsUri !== b.nsUri) return a.nsUri < b.nsUri ? -1 : 1;
      return a.local < b.local ? -1 : a.local > b.local ? 1 : 0;
    });

    let out = `<${elem.tagName}`;
    for (const [prefix, uri] of nsToEmit) {
      const nsAttr = prefix === "" ? "xmlns" : `xmlns:${prefix}`;
      out += ` ${nsAttr}="${escapeC14nAttr(uri)}"`;
    }
    for (const attr of attrList) {
      out += ` ${attr.name}="${escapeC14nAttr(attr.value)}"`;
    }
    out += ">";

    for (const child of elem.children) {
      if (typeof child === "string") {
        out += escapeC14nText(child);
      } else {
        out += renderElement(child, nextRenderedNs, false);
      }
    }

    out += `</${elem.tagName}>`;
    return out;
  };

  return renderElement(rootElem, new Map<string, string>(), true);
}

function childElements(elem: XmlElement, localName?: string, nsUri?: string): XmlElement[] {
  const list: XmlElement[] = [];
  for (const child of elem.children) {
    if (typeof child === "string") continue;
    if (localName && child.localName !== localName) continue;
    if (nsUri) {
      const childNs = child.nsMap.get(child.prefix) || "";
      if (childNs !== nsUri) continue;
    }
    list.push(child);
  }
  return list;
}

function textContent(elem: XmlElement): string {
  let out = "";
  for (const c of elem.children) {
    out += typeof c === "string" ? c : textContent(c);
  }
  return out;
}

function collectAllIds(elem: XmlElement, idMap: Map<string, number>) {
  const idVal = elem.attrs.get("ID") || elem.attrs.get("Id") || elem.attrs.get("id");
  if (idVal) {
    idMap.set(idVal, (idMap.get(idVal) || 0) + 1);
  }
  for (const child of elem.children) {
    if (typeof child !== "string") collectAllIds(child, idMap);
  }
}

function hashAlgorithmFromUri(uri: string): string {
  const clean = uri.toLowerCase();
  if (clean.includes("sha256")) return "sha256";
  if (clean.includes("sha512")) return "sha512";
  if (clean.includes("sha384")) return "sha384";
  if (clean.endsWith("#sha1")) return "sha1";
  throw new Error(`Unsupported XML digest algorithm: ${uri}`);
}

function signatureAlgorithmFromUri(uri: string): string {
  const clean = uri.toLowerCase();
  if (clean.includes("rsa-sha256")) return "RSA-SHA256";
  if (clean.includes("rsa-sha512")) return "RSA-SHA512";
  if (clean.includes("rsa-sha384")) return "RSA-SHA384";
  if (clean.includes("rsa-sha1")) return "RSA-SHA1";
  throw new Error(`Unsupported XML signature algorithm: ${uri}`);
}

/**
 * Verifies an enveloped XMLDSig signature strictly bound to `targetElement`
 * against trusted X.509 PEM certificates sealed on the server.
 */
export function verifyEnvelopedSignatureOnElement(
  targetElement: XmlElement,
  signatureElement: XmlElement,
  trustedCertsPem: string[],
  idCounts: Map<string, number>
): { valid: boolean; reason?: string } {
  const targetId = targetElement.attrs.get("ID") || targetElement.attrs.get("Id") || "";
  if (!targetId) {
    return { valid: false, reason: "Signed SAML element is missing an ID attribute." };
  }
  if ((idCounts.get(targetId) || 0) !== 1) {
    return { valid: false, reason: "Duplicate XML ID detected in SAML payload (XSW rejected)." };
  }

  const dsNs = "http://www.w3.org/2000/09/xmldsig#";
  const signedInfo = childElements(signatureElement, "SignedInfo", dsNs)[0] || childElements(signatureElement, "SignedInfo")[0];
  const sigValueEl = childElements(signatureElement, "SignatureValue", dsNs)[0] || childElements(signatureElement, "SignatureValue")[0];
  if (!signedInfo || !sigValueEl) {
    return { valid: false, reason: "Malformed XMLDSig Signature block." };
  }

  const c14nEl = childElements(signedInfo, "CanonicalizationMethod")[0];
  const sigMethodEl = childElements(signedInfo, "SignatureMethod")[0];
  const references = childElements(signedInfo, "Reference");
  if (!c14nEl || !sigMethodEl || references.length !== 1) {
    return { valid: false, reason: "SignedInfo must contain exactly one Reference." };
  }

  const reference = references[0];
  const refUri = reference.attrs.get("URI") || "";
  if (refUri !== `#${targetId}`) {
    return { valid: false, reason: `Signature Reference URI (${refUri}) does not match target ID (#${targetId}).` };
  }

  const transformsEl = childElements(reference, "Transforms")[0];
  const transforms = transformsEl ? childElements(transformsEl, "Transform") : [];
  let hasEnveloped = false;
  let refInclusivePrefixes: string[] = [];
  for (const t of transforms) {
    const alg = t.attrs.get("Algorithm") || "";
    if (alg.includes("enveloped-signature")) {
      hasEnveloped = true;
    } else if (alg.includes("xml-exc-c14n#")) {
      const incEl = childElements(t, "InclusiveNamespaces")[0];
      const prefixList = incEl?.attrs.get("PrefixList") || "";
      refInclusivePrefixes = prefixList.split(/\s+/).filter(Boolean);
    }
  }
  if (!hasEnveloped) {
    return { valid: false, reason: "Enveloped signature transform is required." };
  }

  const digestMethodEl = childElements(reference, "DigestMethod")[0];
  const digestValueEl = childElements(reference, "DigestValue")[0];
  if (!digestMethodEl || !digestValueEl) {
    return { valid: false, reason: "Missing DigestMethod or DigestValue in Signature." };
  }

  const digestAlg = hashAlgorithmFromUri(digestMethodEl.attrs.get("Algorithm") || "");
  const expectedDigest = Buffer.from(textContent(digestValueEl).replace(/\s+/g, ""), "base64");
  const canonicalTarget = canonicalizeExclusiveC14n(targetElement, {
    inclusivePrefixes: refInclusivePrefixes,
    skipElement: signatureElement,
  });
  const actualDigest = crypto.createHash(digestAlg).update(canonicalTarget, "utf8").digest();

  if (actualDigest.length !== expectedDigest.length || !crypto.timingSafeEqual(actualDigest, expectedDigest)) {
    return { valid: false, reason: "XML digest mismatch on signed SAML element." };
  }

  const signedInfoIncEl = childElements(c14nEl, "InclusiveNamespaces")[0];
  const signedInfoPrefixes = (signedInfoIncEl?.attrs.get("PrefixList") || "").split(/\s+/).filter(Boolean);
  const canonicalSignedInfo = canonicalizeExclusiveC14n(signedInfo, {
    inclusivePrefixes: signedInfoPrefixes,
  });

  const sigAlg = signatureAlgorithmFromUri(sigMethodEl.attrs.get("Algorithm") || "");
  const sigBytes = Buffer.from(textContent(sigValueEl).replace(/\s+/g, ""), "base64");

  for (const certPem of trustedCertsPem) {
    const info = inspectX509Certificate(certPem);
    if (!info?.valid || info.isExpired) continue;
    try {
      const verifier = crypto.createVerify(sigAlg);
      verifier.update(canonicalSignedInfo, "utf8");
      if (verifier.verify(certPem, sigBytes)) {
        return { valid: true };
      }
    } catch {
      // Try next configured certificate (rotation support)
    }
  }

  return { valid: false, reason: "XML signature verification failed against configured Entra X.509 certificate(s)." };
}

function getClaimValues(assertion: XmlElement): Map<string, string[]> {
  const map = new Map<string, string[]>();
  const attrStmt = childElements(assertion, "AttributeStatement")[0];
  if (!attrStmt) return map;

  for (const attr of childElements(attrStmt, "Attribute")) {
    const name = attr.attrs.get("Name") || attr.attrs.get("FriendlyName") || "";
    if (!name) continue;
    const vals = childElements(attr, "AttributeValue")
      .map((v) => textContent(v).trim())
      .filter(Boolean);
    if (vals.length > 0) {
      map.set(name.toLowerCase(), vals);
      const short = name.split("/").pop()?.toLowerCase();
      if (short && !map.has(short)) {
        map.set(short, vals);
      }
    }
  }
  return map;
}

function pickClaim(claims: Map<string, string[]>, ...keys: string[]): string {
  for (const k of keys) {
    if (!k) continue;
    const vals = claims.get(k.toLowerCase());
    if (vals && vals.length > 0) return vals[0];
  }
  return "";
}

function normalizeIssuer(value: string): string {
  return value.trim().replace(/\/+$/, "").toLowerCase();
}

export function validateAndExtractSamlResponse(params: {
  samlResponseBase64: string;
  config: LoadedSamlRuntimeConfig;
  expectedSpEntityId: string;
  expectedAcsUrls: string[];
  expectedRequestId?: string;
}): { ok: true; identity: VerifiedSamlIdentity } | { ok: false; code: string; error: string } {
  const { samlResponseBase64, config, expectedSpEntityId, expectedAcsUrls, expectedRequestId } = params;

  let xml = "";
  try {
    xml = Buffer.from(samlResponseBase64, "base64").toString("utf8");
  } catch {
    return { ok: false, code: "saml-malformed", error: "Invalid Base64 SAMLResponse encoding." };
  }

  let doc: XmlElement;
  try {
    doc = parseXmlDocument(xml);
  } catch (err: any) {
    return { ok: false, code: "saml-malformed", error: err?.message || "Invalid SAMLResponse XML." };
  }

  if (doc.localName !== "Response") {
    return { ok: false, code: "saml-malformed", error: `Unexpected root XML element <${doc.tagName}>.` };
  }

  const responseId = doc.attrs.get("ID") || "";
  const inResponseTo = doc.attrs.get("InResponseTo") || undefined;
  const destination = doc.attrs.get("Destination") || "";

  if (destination) {
    const normalizedDest = destination.trim().replace(/\/+$/, "").toLowerCase();
    const matchesAcs = expectedAcsUrls.some((u) => u.trim().replace(/\/+$/, "").toLowerCase() === normalizedDest);
    if (!matchesAcs) {
      return { ok: false, code: "saml-destination-mismatch", error: `SAML Destination mismatch (${destination}).` };
    }
  }

  if (expectedRequestId && inResponseTo && expectedRequestId !== inResponseTo) {
    return { ok: false, code: "saml-request-mismatch", error: "SAML InResponseTo does not match SP AuthnRequest ID." };
  }

  // Check Status -> StatusCode
  const statusEl = childElements(doc, "Status")[0];
  const statusCodeEl = statusEl ? childElements(statusEl, "StatusCode")[0] : undefined;
  const statusValue = statusCodeEl?.attrs.get("Value") || "";
  if (statusValue !== "urn:oasis:names:tc:SAML:2.0:status:Success") {
    const statusMsgEl = statusEl ? childElements(statusEl, "StatusMessage")[0] : undefined;
    return {
      ok: false,
      code: "saml-idp-rejected",
      error: `IdP returned non-success SAML status (${statusValue || "unknown"})${statusMsgEl ? `: ${textContent(statusMsgEl)}` : ""}.`,
    };
  }

  if (childElements(doc, "EncryptedAssertion").length > 0) {
    return {
      ok: false,
      code: "saml-encrypted-unsupported",
      error: "Encrypted SAML assertions require SP decryption configuration; configure Entra Token Encryption = None (signed assertion).",
    };
  }

  const samlAssertionNs = "urn:oasis:names:tc:SAML:2.0:assertion";
  const assertions = childElements(doc, "Assertion", samlAssertionNs);
  if (assertions.length !== 1) {
    return {
      ok: false,
      code: "saml-malformed",
      error: `Expected exactly 1 SAML Assertion, found ${assertions.length}.`,
    };
  }
  const assertion = assertions[0];
  const assertionId = assertion.attrs.get("ID") || "";

  const idCounts = new Map<string, number>();
  collectAllIds(doc, idCounts);

  const trustedCerts = [config.primaryCertificatePem, config.secondaryCertificatePem].filter(Boolean);
  if (trustedCerts.length === 0) {
    return { ok: false, code: "saml-not-configured", error: "No trusted Entra X.509 signing certificate configured." };
  }

  const respSigs = childElements(doc, "Signature");
  const assertSigs = childElements(assertion, "Signature");
  if (respSigs.length === 0 && assertSigs.length === 0) {
    return { ok: false, code: "saml-invalid-signature", error: "SAML Response contains no XMLDSig signature." };
  }

  let verifiedAny = false;
  for (const sig of respSigs) {
    const res = verifyEnvelopedSignatureOnElement(doc, sig, trustedCerts, idCounts);
    if (!res.valid) {
      return { ok: false, code: "saml-invalid-signature", error: res.reason || "Invalid Response XML signature." };
    }
    verifiedAny = true;
  }
  for (const sig of assertSigs) {
    const res = verifyEnvelopedSignatureOnElement(assertion, sig, trustedCerts, idCounts);
    if (!res.valid) {
      return { ok: false, code: "saml-invalid-signature", error: res.reason || "Invalid Assertion XML signature." };
    }
    verifiedAny = true;
  }
  if (!verifiedAny) {
    return { ok: false, code: "saml-invalid-signature", error: "Unable to verify SAML signature." };
  }

  // Verify Issuer matches Entra IdP Entity ID
  const assertionIssuerEl = childElements(assertion, "Issuer")[0] || childElements(doc, "Issuer")[0];
  const issuer = assertionIssuerEl ? textContent(assertionIssuerEl).trim() : "";
  if (!issuer || normalizeIssuer(issuer) !== normalizeIssuer(config.idpEntityId)) {
    return {
      ok: false,
      code: "saml-issuer-mismatch",
      error: `Untrusted SAML Issuer (${issuer || "empty"}). Expected ${config.idpEntityId}.`,
    };
  }

  // Verify Conditions (NotBefore, NotOnOrAfter, AudienceRestriction)
  const nowMs = Date.now();
  const conditions = childElements(assertion, "Conditions")[0];
  if (!conditions) {
    return { ok: false, code: "saml-malformed", error: "SAML Assertion is missing Conditions." };
  }
  const notBeforeStr = conditions.attrs.get("NotBefore");
  const notOnOrAfterStr = conditions.attrs.get("NotOnOrAfter");
  if (notBeforeStr) {
    const nbMs = Date.parse(notBeforeStr);
    if (Number.isNaN(nbMs) || nowMs + CLOCK_SKEW_MS < nbMs) {
      return { ok: false, code: "saml-expired", error: "SAML Assertion is not valid yet (NotBefore check failed)." };
    }
  }
  let notOnOrAfterMs = nowMs + 5 * 60_000;
  if (notOnOrAfterStr) {
    const noaMs = Date.parse(notOnOrAfterStr);
    if (Number.isNaN(noaMs) || nowMs - CLOCK_SKEW_MS >= noaMs) {
      return { ok: false, code: "saml-expired", error: "SAML Assertion has expired." };
    }
    notOnOrAfterMs = noaMs;
  }

  const audRestrictions = childElements(conditions, "AudienceRestriction");
  const audiences = audRestrictions.flatMap((ar) =>
    childElements(ar, "Audience").map((a) => textContent(a).trim())
  );
  const expectedEntNorm = normalizeIssuer(expectedSpEntityId);
  if (audiences.length === 0 || !audiences.some((a) => normalizeIssuer(a) === expectedEntNorm)) {
    return {
      ok: false,
      code: "saml-audience-mismatch",
      error: `SAML Audience mismatch (${audiences.join(", ") || "none"}). Expected ${expectedSpEntityId}.`,
    };
  }

  // Subject + NameID + SubjectConfirmationData
  const subjectEl = childElements(assertion, "Subject")[0];
  const nameIdEl = subjectEl ? childElements(subjectEl, "NameID")[0] : undefined;
  const nameId = nameIdEl ? textContent(nameIdEl).trim() : "";

  const subjectConf = subjectEl ? childElements(subjectEl, "SubjectConfirmation")[0] : undefined;
  const subjectConfData = subjectConf ? childElements(subjectConf, "SubjectConfirmationData")[0] : undefined;
  if (subjectConfData) {
    const confNotOnOrAfter = subjectConfData.attrs.get("NotOnOrAfter");
    if (confNotOnOrAfter) {
      const cMs = Date.parse(confNotOnOrAfter);
      if (Number.isNaN(cMs) || nowMs - CLOCK_SKEW_MS >= cMs) {
        return { ok: false, code: "saml-expired", error: "SAML SubjectConfirmationData has expired." };
      }
    }
    const confRecipient = subjectConfData.attrs.get("Recipient");
    if (confRecipient) {
      const recNorm = confRecipient.trim().replace(/\/+$/, "").toLowerCase();
      if (!expectedAcsUrls.some((u) => u.trim().replace(/\/+$/, "").toLowerCase() === recNorm)) {
        return { ok: false, code: "saml-destination-mismatch", error: `SAML Recipient mismatch (${confRecipient}).` };
      }
    }
    const confInResp = subjectConfData.attrs.get("InResponseTo");
    if (expectedRequestId && confInResp && confInResp !== expectedRequestId) {
      return { ok: false, code: "saml-request-mismatch", error: "SAML SubjectConfirmation InResponseTo mismatch." };
    }
  }

  // Extract Entra Claims & Enforce Tenant Isolation
  const claims = getClaimValues(assertion);
  const claimedTenant = pickClaim(
    claims,
    config.claims.tenantId,
    DEFAULT_SAML_CLAIMS.tenantId,
    "tenantid"
  );
  if (!claimedTenant || claimedTenant.toLowerCase() !== config.tenantId.toLowerCase()) {
    return {
      ok: false,
      code: "saml-tenant-mismatch",
      error: `Entra Tenant ID mismatch (${claimedTenant || "missing"}).`,
    };
  }

  const objectIdentifier = pickClaim(
    claims,
    config.claims.objectIdentifier,
    DEFAULT_SAML_CLAIMS.objectIdentifier,
    "objectidentifier"
  );
  const email = (
    pickClaim(claims, config.claims.email, DEFAULT_SAML_CLAIMS.email, "emailaddress", "mail") ||
    (nameId.includes("@") ? nameId : "")
  ).toLowerCase();
  const upn = (
    pickClaim(claims, config.claims.upn, DEFAULT_SAML_CLAIMS.upn, "upn") ||
    (nameId.includes("@") ? nameId : "")
  ).toLowerCase();

  const firstName = pickClaim(claims, "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname", "givenname");
  const lastName = pickClaim(claims, "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname", "surname");
  const displayName =
    pickClaim(
      claims,
      config.claims.displayName,
      DEFAULT_SAML_CLAIMS.displayName,
      "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name",
      "displayname",
      "name"
    ) || [firstName, lastName].filter(Boolean).join(" ");

  const departmentName = pickClaim(
    claims,
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/department",
    "http://schemas.microsoft.com/identity/claims/department",
    "department"
  );
  const jobTitle = pickClaim(
    claims,
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/title",
    "http://schemas.microsoft.com/identity/claims/jobtitle",
    "jobtitle",
    "title"
  );
  const mobilePhone = pickClaim(
    claims,
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/mobilephone",
    "mobilephone",
    "mobile"
  );
  const businessPhone = pickClaim(
    claims,
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/otherphone",
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/homephone",
    "telephonenumber",
    "businessphone"
  );
  const officeLocation = pickClaim(
    claims,
    "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/locality",
    "physicaldeliveryofficename",
    "officelocation"
  );
  const companyName = pickClaim(claims, "companyname", "company");
  const employeeId = pickClaim(claims, "employeeid");
  const rawManager = pickClaim(
    claims,
    "manager",
    "http://schemas.microsoft.com/identity/claims/manager",
    "managername",
    "managerdisplayname",
    "reportingmanager"
  );
  const rawManagerEmail = pickClaim(
    claims,
    "manageremail",
    "managermail",
    "managerupn",
    "http://schemas.microsoft.com/identity/claims/manageremail"
  );
  const managerEmail = rawManagerEmail && rawManagerEmail.includes("@")
    ? rawManagerEmail.trim().toLowerCase()
    : rawManager && rawManager.includes("@")
      ? rawManager.trim().toLowerCase()
      : "";
  const managerName = rawManager && !rawManager.includes("@")
    ? rawManager.trim()
    : "";
  const rawActiveStatus = pickClaim(
    claims,
    "accountenabled",
    "http://schemas.microsoft.com/identity/claims/accountenabled",
    "active",
    "isactive",
    "isenabled",
    "userstatus",
    "status",
    "enabled"
  );
  const normStatus = String(rawActiveStatus || "").trim().toLowerCase();
  const accountEnabled: boolean | null =
    ["true", "1", "yes", "active", "enabled"].includes(normStatus)
      ? true
      : ["false", "0", "no", "inactive", "disabled", "suspended"].includes(normStatus)
        ? false
        : null;

  if (!objectIdentifier && !email && !upn) {
    return {
      ok: false,
      code: "saml-missing-claims",
      error: "Entra SAML assertion did not include objectidentifier, email, or upn claims.",
    };
  }

  return {
    ok: true,
    identity: {
      responseId,
      assertionId,
      inResponseTo,
      issuer,
      nameId,
      tenantId: claimedTenant,
      objectIdentifier,
      email,
      upn,
      displayName,
      firstName,
      lastName,
      departmentName,
      jobTitle,
      mobilePhone,
      businessPhone,
      officeLocation,
      companyName,
      employeeId,
      managerName,
      managerEmail,
      accountEnabled,
      notOnOrAfterMs,
    },
  };
}

/** Rejects replayed SAML Assertion IDs cleanly until their NotOnOrAfter window passes. */
export async function consumeSamlAssertionId(assertionId: string, expiresAtMs: number): Promise<boolean> {
  if (!assertionId) return false;
  const now = Date.now();
  try {
    const { data } = await supabaseAdmin
      .from("core_module_settings")
      .select("value_json")
      .eq("module_key", MODULE_KEY)
      .eq("key", REPLAY_KEY)
      .maybeSingle();

    const entries: Record<string, number> =
      data?.value_json && typeof data.value_json === "object" ? { ...(data.value_json as Record<string, number>) } : {};

    // Purge expired IDs
    for (const [id, exp] of Object.entries(entries)) {
      if (typeof exp !== "number" || exp < now - CLOCK_SKEW_MS) {
        delete entries[id];
      }
    }

    if (entries[assertionId]) {
      return false;
    }
    entries[assertionId] = expiresAtMs + CLOCK_SKEW_MS;

    // Cap stored keys cleanly
    const keys = Object.keys(entries);
    if (keys.length > 250) {
      keys
        .sort((a, b) => (entries[a] || 0) - (entries[b] || 0))
        .slice(0, keys.length - 250)
        .forEach((k) => delete entries[k]);
    }

    await supabaseAdmin.from("core_module_settings").upsert(
      {
        module_key: MODULE_KEY,
        key: REPLAY_KEY,
        value_json: entries,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "module_key,key" }
    );
    return true;
  } catch {
    // Allow fallback if settings row temporarily unreachable
    return true;
  }
}

export function buildSamlAuthnRequestUrl(params: {
  idpLoginUrl: string;
  spEntityId: string;
  acsUrl: string;
  nextPath: string;
}): { redirectUrl: string; requestId: string } {
  const requestId = `_cw_${crypto.randomUUID()}`;
  const issueInstant = new Date().toISOString();

  const authnXml =
    `<samlp:AuthnRequest xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ` +
    `xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ` +
    `ID="${requestId}" ` +
    `Version="2.0" ` +
    `IssueInstant="${issueInstant}" ` +
    `Destination="${params.idpLoginUrl}" ` +
    `ProtocolBinding="urn:oasis:names:tc:SAML:2.0:bindings:HTTP-POST" ` +
    `AssertionConsumerServiceURL="${params.acsUrl}">` +
    `<saml:Issuer>${params.spEntityId}</saml:Issuer>` +
    `<samlp:NameIDPolicy Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress" AllowCreate="true" />` +
    `</samlp:AuthnRequest>`;

  const deflated = zlib.deflateRawSync(Buffer.from(authnXml, "utf8"));
  const samlRequest = deflated.toString("base64");
  const relayState = createSignedRelayState({ requestId, next: params.nextPath });

  const target = new URL(params.idpLoginUrl);
  target.searchParams.set("SAMLRequest", samlRequest);
  target.searchParams.set("RelayState", relayState);

  return { redirectUrl: target.toString(), requestId };
}

/**
 * Links SAML identity to existing active user_master account (zero duplicate creation, zero RBAC mutation)
 * and updates sync metadata cleanly before minting a Supabase SSR session.
 */
export async function completeSamlSignInResponse(params: {
  request: Request;
  redirectOrigin: string;
  identity: VerifiedSamlIdentity;
  nextPath: string;
}): Promise<NextResponse> {
  const { request, redirectOrigin, identity, nextPath } = params;

  // 1. Lookup existing user strictly (OID -> microsoft_id, fallback to email / upn)
  let userRecord: any = null;
  if (identity.objectIdentifier) {
    const { data: byOid } = await supabaseAdmin
      .from("user_master")
      .select("*")
      .eq("microsoft_id", identity.objectIdentifier)
      .maybeSingle();
    if (byOid) userRecord = byOid;
  }

  if (!userRecord && (identity.email || identity.upn)) {
    let query = supabaseAdmin.from("user_master").select("*");
    if (identity.email && identity.upn && identity.email !== identity.upn) {
      query = query.or(`email.ilike.${identity.email},user_principal_name.ilike.${identity.upn}`);
    } else if (identity.email) {
      query = query.ilike("email", identity.email);
    } else {
      query = query.ilike("user_principal_name", identity.upn);
    }
    const { data: byMail } = await query.maybeSingle();
    if (byMail) userRecord = byMail;
  }

  if (!userRecord) {
    await recordSamlRuntimeEvent({
      actor: identity.email || identity.upn || identity.objectIdentifier,
      event: "SAML user lookup rejected",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: "Account not registered in user_master",
      detail: `No matching ERP account for OID=${identity.objectIdentifier || "-"}, email=${identity.email || "-"}`,
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=not-registered`, { status: 303 });
  }

  if (userRecord.is_deleted) {
    await recordSamlRuntimeEvent({
      actor: userRecord.email || identity.email,
      event: "SAML login blocked (deleted user)",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: "User account is deleted",
      detail: "Blocked SAML login for soft-deleted user account.",
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=account-deleted`, { status: 303 });
  }

  if (userRecord.is_active === false) {
    await recordSamlRuntimeEvent({
      actor: userRecord.email || identity.email,
      event: "SAML login blocked (disabled user)",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: "User account is disabled",
      detail: "Blocked SAML login for deactivated user account.",
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=account-disabled`, { status: 303 });
  }

  const candidateEmail = identity.email || userRecord.email || identity.upn;
  if (!isAllowedCorporateEmail(candidateEmail)) {
    await recordSamlRuntimeEvent({
      actor: candidateEmail || identity.objectIdentifier,
      event: "SAML login blocked (non-corporate domain)",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: "Non-@chandakgroup.com email blocked",
      detail: `Blocked SAML sign-in for non-corporate domain: ${candidateEmail || "-"}.`,
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=invalid-domain`, { status: 303 });
  }

  // 2. Safely update profile & link keys ONLY (never mutate role_id, user_roles, user_modules, user_module_access)
  const nowIso = new Date().toISOString();
  const {
    departmentId: resolvedDepartmentId,
    designationId: resolvedDesignationId,
    managerId: resolvedManagerId,
  } = await resolveOrgAlignmentFromMicrosoft({
    departmentName: identity.departmentName || undefined,
    jobTitle: identity.jobTitle || undefined,
    managerEmail: identity.managerEmail || undefined,
    managerName: identity.managerName || undefined,
    currentDeptId: userRecord.department_id,
    currentDesigId: userRecord.designation_id,
    currentManagerId: userRecord.manager_id,
    excludeUserId: userRecord.id,
  });

  const profileUpdates = buildMicrosoftUpdatePayload({
    nowIso,
    lastLogin: true,
    fullName: identity.displayName || undefined,
    firstName: identity.firstName || undefined,
    lastName: identity.lastName || undefined,
    msId: identity.objectIdentifier || undefined,
    upn: identity.upn || undefined,
    jobTitle: identity.jobTitle || undefined,
    departmentName: identity.departmentName || undefined,
    officeLocation: identity.officeLocation || undefined,
    mobilePhone: identity.mobilePhone || undefined,
    businessPhone: identity.businessPhone || undefined,
    companyName: identity.companyName || undefined,
    employeeId: identity.employeeId || undefined,
    msManagerName: identity.managerName || undefined,
    msManagerEmail: identity.managerEmail || undefined,
    resolvedDepartmentId,
    existingDepartmentId: userRecord.department_id,
    resolvedDesignationId,
    existingDesignationId: userRecord.designation_id,
    resolvedManagerId,
    existingManagerId: userRecord.manager_id,
  });

  const newManagerId = takeManager(profileUpdates);

  // If matched by immutable Entra OID and user's verified email changed in Microsoft, sync safely when unique
  let effectiveUserEmail = String(userRecord.email || identity.email).trim();
  if (
    identity.objectIdentifier &&
    identity.email &&
    identity.email !== String(userRecord.email || "").toLowerCase().trim()
  ) {
    const { data: emailConflict } = await supabaseAdmin
      .from("user_master")
      .select("id")
      .ilike("email", identity.email)
      .neq("id", userRecord.id)
      .maybeSingle();

    if (!emailConflict) {
      profileUpdates.email = identity.email;
      effectiveUserEmail = identity.email;
      await supabaseAdmin.auth.admin
        .updateUserById(userRecord.id, { email: identity.email, email_confirm: true })
        .catch(() => {});
    }
  }

  // Sync active/inactive status explicitly whenever SAML assertion provides it
  if (identity.accountEnabled === false) {
    profileUpdates.is_active = false;
    profileUpdates.ms_account_enabled = false;
    await supabaseAdmin.from("user_master").update(profileUpdates).eq("id", userRecord.id);
    await supabaseAdmin.auth.admin.signOut(userRecord.id, "global").catch(() => {});
    await recordSamlRuntimeEvent({
      actor: userRecord.email || identity.email,
      event: "SAML login blocked (inactive in IdP)",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: "User account marked inactive/disabled in SAML assertion",
      detail: "Synced is_active=false in user_master and revoked active sessions.",
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=account-disabled`, { status: 303 });
  }
  if (identity.accountEnabled === true) {
    profileUpdates.is_active = true;
    profileUpdates.ms_account_enabled = true;
  }

  await supabaseAdmin.from("user_master").update(profileUpdates).eq("id", userRecord.id);
  const linkedManagerId = await linkManagerFromMicrosoft(userRecord.id, newManagerId);

  // Best-effort app-only Microsoft Graph enrichment (non-blocking 2.5s budget)
  try {
    await Promise.race([
      (async () => {
        const tokenRes = await acquireMicrosoftGraphToken().catch(() => null);
        if (tokenRes?.token) {
          await syncExistingUserFromMicrosoft(
            {
              id: userRecord.id,
              email: effectiveUserEmail,
              user_principal_name: identity.upn || userRecord.user_principal_name,
              microsoft_id: identity.objectIdentifier || userRecord.microsoft_id,
              department_id: resolvedDepartmentId || userRecord.department_id,
              designation_id: resolvedDesignationId || userRecord.designation_id,
              manager_id: linkedManagerId || userRecord.manager_id,
            },
            tokenRes.token
          );
        }
      })(),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch {
    // Non-blocking enrichment
  }

  // 3. Resolve Role + Module Entitlements (exact match to app/auth/callback/route.ts)
  let isSuperAdmin = false;
  if (userRecord.role_id) {
    const { data: roleData } = await supabaseAdmin
      .from("roles")
      .select("code")
      .eq("id", userRecord.role_id)
      .maybeSingle();
    const roleCode = String(roleData?.code || "").toUpperCase();
    isSuperAdmin = ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(roleCode);
  }

  const [{ data: userModuleRows }, { data: umaRows }] = await Promise.all([
    supabaseAdmin
      .from("user_modules")
      .select("module_id, is_default, module:modules_master(id, code, route_path, is_active)")
      .eq("user_id", userRecord.id),
    supabaseAdmin
      .from("user_module_access")
      .select("module_code, scope, is_default")
      .eq("user_id", userRecord.id),
  ]);

  const assignedModules: { code: string; route: string; is_default: boolean }[] = [];
  const seenModCodes = new Set<string>();
  const resolveRouteForCode = (code: string, fallbackRoute?: string | null) => {
    let route = fallbackRoute || "/";
    if (code === "TASK_WORKFLOW" && (route === "/workspaces/tasks" || !route)) route = "/";
    if (code === "VEHICLE_DESK" && (!route || route === "/vehicle/dashboard")) route = "/vehicle";
    if (code === "DESIGN_TRACKING" && (!route || route === "/design/dashboard")) route = "/design/matrix";
    if (code === "DASHBOARDS" && !route) route = "/dashboards";
    return route;
  };

  for (const row of userModuleRows || []) {
    const mod = row.module as any;
    if (mod && mod.is_active && !seenModCodes.has(mod.code)) {
      seenModCodes.add(mod.code);
      assignedModules.push({
        code: mod.code,
        route: resolveRouteForCode(mod.code, mod.route_path),
        is_default: Boolean(row.is_default),
      });
    }
  }
  for (const row of umaRows || []) {
    const code = String((row as any).module_code || "");
    const scopeType = String((row as any).scope?.type || "all").toLowerCase();
    if (!code || scopeType === "none" || seenModCodes.has(code)) continue;
    seenModCodes.add(code);
    assignedModules.push({
      code,
      route: resolveRouteForCode(code, null),
      is_default: Boolean((row as any).is_default),
    });
  }

  let destination = "/select-module";
  let activeModuleCode = "TASK_WORKFLOW";

  if (!isSuperAdmin) {
    if (userRecord.is_workspace_user === false || assignedModules.length === 0) {
      await recordSamlRuntimeEvent({
        actor: userRecord.email || identity.email,
        event: "SAML login blocked (not invited / no active module access)",
        outcome: "Rejected",
        authSuccess: false,
        failureReason:
          userRecord.is_workspace_user === false
            ? "Account is directory-only (not invited as a Workspace user)"
            : "User has 0 active module entitlements",
        detail: "Denied SAML login because user is not an invited Workspace user with active module access.",
      });
      return NextResponse.redirect(`${redirectOrigin}/login?error=no-module-access`, { status: 303 });
    } else if (assignedModules.length === 1) {
      destination = assignedModules[0].route;
      activeModuleCode = assignedModules[0].code;
    } else {
      const explicitDefault = assignedModules.find((m) => m.is_default);
      if (explicitDefault) {
        destination = explicitDefault.route;
        activeModuleCode = explicitDefault.code;
      } else {
        destination = "/select-module";
        activeModuleCode = assignedModules[0].code;
      }
    }
  } else {
    const explicitDefault = assignedModules.find((m) => m.is_default);
    if (explicitDefault) {
      destination = explicitDefault.route;
      activeModuleCode = explicitDefault.code;
    } else {
      destination = "/select-module";
      activeModuleCode = "TASK_WORKFLOW";
    }
  }

  const safeNext = sanitizeInternalPath(nextPath);
  if (destination === "/select-module" && safeNext !== "/" && !safeNext.startsWith("/select-module")) {
    destination = `/select-module?next=${encodeURIComponent(safeNext)}`;
  } else if (safeNext !== "/" && safeNext !== "/select-module") {
    const requestedMod = moduleOfPath(safeNext);
    const allowedNext =
      isSuperAdmin || requestedMod === null || assignedModules.some((m) => m.code === requestedMod);
    if (allowedNext) {
      destination = safeNext;
      if (requestedMod) activeModuleCode = requestedMod;
    }
  }

  // 4. Mint native Supabase SSR session cookies
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.redirect(`${redirectOrigin}/login?error=saml-failed`, { status: 303 });
  }

  const response = NextResponse.redirect(`${redirectOrigin}${destination}`, { status: 303 });
  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        const cookieHeader = request.headers.get("cookie") || "";
        return cookieHeader
          .split(";")
          .map((c) => {
            const [name, ...val] = c.trim().split("=");
            return { name, value: val.join("=") };
          })
          .filter((c) => c.name);
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const userEmail = effectiveUserEmail || String(userRecord.email || identity.email).trim();
  const { data: linkData, error: linkErr } = await supabaseAdmin.auth.admin.generateLink({
    type: "magiclink",
    email: userEmail,
  });

  if (linkErr || !linkData?.properties?.hashed_token) {
    await recordSamlRuntimeEvent({
      actor: userEmail,
      event: "SAML session mint failed",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: linkErr?.message || "Failed to generate Supabase session link",
      detail: `generateLink failed for ${userEmail}.`,
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=saml-failed`, { status: 303 });
  }

  const { data: verifyData, error: verifyErr } = await supabase.auth.verifyOtp({
    token_hash: linkData.properties.hashed_token,
    type: "magiclink",
  });

  if (verifyErr || !verifyData?.session) {
    await recordSamlRuntimeEvent({
      actor: userEmail,
      event: "SAML session verification failed",
      outcome: "Rejected",
      authSuccess: false,
      failureReason: verifyErr?.message || "Failed to verify OTP session",
      detail: `verifyOtp failed for ${userEmail}.`,
    });
    return NextResponse.redirect(`${redirectOrigin}/login?error=saml-failed`, { status: 303 });
  }

  response.cookies.set("active_module", activeModuleCode, {
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
    sameSite: "lax",
    httpOnly: false,
  });
  if (destination.startsWith("/select-module")) {
    response.cookies.set("module_chosen", "", { path: "/", maxAge: 0 });
  } else {
    response.cookies.set("module_chosen", "1", { path: "/", sameSite: "lax", httpOnly: false });
  }

  await recordSamlRuntimeEvent({
    actor: userEmail,
    event: "SAML login succeeded",
    outcome: "Success",
    authSuccess: true,
    detail: `Signed in ${userEmail} via Microsoft Entra SAML 2.0 (redirected to ${destination}).`,
  });

  return response;
}

export function getPublicSamlSpEndpointsForOrigin(request: Request) {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host");
  const isLocal = process.env.NODE_ENV === "development";
  const redirectOrigin = forwardedHost && !isLocal ? `https://${forwardedHost}` : url.origin;
  const canonicalSp = resolveSamlSpEndpoints();
  return {
    redirectOrigin,
    canonicalSp,
    originSp: resolveSamlSpEndpoints(redirectOrigin),
  };
}
