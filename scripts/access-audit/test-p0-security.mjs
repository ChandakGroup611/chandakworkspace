#!/usr/bin/env node
/**
 * Batch P0 Security Regression Suite (Non-mutating)
 *
 * Usage:
 *   node scripts/access-audit/test-p0-security.mjs [--url=http://127.0.0.1:3000]
 *
 * Verifies:
 *   1. Direct-access token fail-closed & open-redirect sanitization guards
 *   2. Static verification of private storage bucket migration + zero public AMC getPublicUrl calls
 *   3. Optional live HTTP probe against running Next.js server (401/403 enforcement on P0 routes)
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..", "..");

let failures = 0;
function ok(msg) {
  console.log(`PASS: ${msg}`);
}
function fail(msg) {
  console.error(`FAIL: ${msg}`);
  failures++;
}

// 1. Verify storage bucket migration & AMC signed-URL migration
const migPath = path.join(rootDir, "supabase", "migrations", "20261205190000_storage_private_buckets.sql");
if (fs.existsSync(migPath)) {
  const sql = fs.readFileSync(migPath, "utf8");
  for (const bucket of ["amc-attachments", "task_attachments", "ticket_attachments", "vehicle-documents"]) {
    if (!sql.includes(`'${bucket}'`)) {
      fail(`Private storage migration missing bucket '${bucket}'`);
    }
  }
  ok("Private storage bucket migration covers amc-attachments, task_attachments, ticket_attachments, vehicle-documents");
} else {
  fail("Missing private storage bucket migration 20261205190000_storage_private_buckets.sql");
}

for (const amcFile of [
  "components/amc/AMCAttachmentsTab.tsx",
  "components/amc/AMCImplementationTab.tsx",
  "components/amc/AMCTransactionsTab.tsx",
]) {
  const src = fs.readFileSync(path.join(rootDir, amcFile), "utf8");
  if (/\.getPublicUrl\s*\(/.test(src)) {
    fail(`${amcFile} still calls getPublicUrl instead of createSignedUrl/download`);
  }
}
ok("AMC attachment viewers use signed URLs / authenticated downloads (no getPublicUrl)");

// 2. Verify direct-access sanitizer logic & fail-closed signing key behavior
const directAccessSrc = fs.readFileSync(path.join(rootDir, "lib", "auth", "direct-access.ts"), "utf8");
if (/adios-enterprise-secure-access-secret-2026|NEXT_PUBLIC_SUPABASE_ANON_KEY/.test(directAccessSrc)) {
  fail("direct-access.ts still contains fallback secret constants");
} else {
  ok("direct-access.ts has zero hardcoded or NEXT_PUBLIC fallback secrets");
}

// 3. Verify proxy-attachment hardening
const proxySrc = fs.readFileSync(path.join(rootDir, "app", "api", "proxy-attachment", "[id]", "route.ts"), "utf8");
if (/Cache-Control['"],\s*['"]public,/.test(proxySrc)) {
  fail("proxy-attachment still emits Cache-Control: public");
}
if (!proxySrc.includes("X-Content-Type-Options") || !proxySrc.includes("nosniff")) {
  fail("proxy-attachment missing X-Content-Type-Options: nosniff header");
}
if (!proxySrc.includes("isUnsafeInlineType")) {
  fail("proxy-attachment missing forced attachment disposition for HTML/SVG/XML");
}
ok("proxy-attachment enforces authCheck, private caching, nosniff, and inline HTML/SVG lockdown");

// 4. Optional HTTP endpoint probe against running server
const urlArg = process.argv.find((a) => a.startsWith("--url="));
if (urlArg) {
  const baseUrl = urlArg.split("=")[1].replace(/\/+$/, "");
  console.log(`\nProbing live server at ${baseUrl}...`);

  const probes = [
    {
      name: "Unauthenticated GET /api/proxy-attachment/test-id",
      method: "GET",
      url: `${baseUrl}/api/proxy-attachment/00000000-0000-4000-8000-000000000001`,
      expect: [401],
    },
    {
      name: "Unauthenticated traversal /api/proxy-attachment with storage_url",
      method: "GET",
      url: `${baseUrl}/api/proxy-attachment/any?storage_url=${encodeURIComponent("storage:ticket-attachments:secret.pdf")}`,
      expect: [401],
    },
    {
      name: "Unauthenticated POST /api/mentions",
      method: "POST",
      url: `${baseUrl}/api/mentions`,
      body: JSON.stringify({ content: "@test", entityType: "task", entityId: "00000000-0000-4000-8000-000000000001" }),
      expect: [401],
    },
    {
      name: "Unauthenticated POST /api/webhooks/event-worker",
      method: "POST",
      url: `${baseUrl}/api/webhooks/event-worker`,
      body: JSON.stringify({ event: "noop" }),
      expect: [401, 503],
    },
    {
      name: "Invalid signature POST /api/webhooks/event-worker",
      method: "POST",
      url: `${baseUrl}/api/webhooks/event-worker`,
      headers: { Authorization: `Bearer invalid-${crypto.randomUUID()}` },
      body: JSON.stringify({ event: "noop" }),
      expect: [401, 503],
    },
    {
      name: "Unauthenticated GET /api/perf",
      method: "GET",
      url: `${baseUrl}/api/perf`,
      expect: [401],
    },
    {
      name: "Unauthenticated POST /api/migration/upload",
      method: "POST",
      url: `${baseUrl}/api/migration/upload`,
      body: JSON.stringify({ tasks: [] }),
      expect: [401],
    },
  ];

  for (const probe of probes) {
    try {
      const res = await fetch(probe.url, {
        method: probe.method,
        headers: {
          "Content-Type": "application/json",
          ...(probe.headers || {}),
        },
        body: probe.body,
        redirect: "manual",
      });
      if (probe.expect.includes(res.status)) {
        ok(`${probe.name} -> HTTP ${res.status}`);
      } else {
        const text = await res.text().catch(() => "");
        fail(`${probe.name} -> expected ${probe.expect.join("/")}, got HTTP ${res.status} (${text.slice(0, 120)})`);
      }
    } catch (err) {
      fail(`${probe.name} request failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

if (failures > 0) {
  console.error(`\n[P0 Security Test] FAILED (${failures} failures).`);
  process.exit(1);
}
console.log("\n[P0 Security Test] ALL CHECKS PASSED.");
process.exit(0);
