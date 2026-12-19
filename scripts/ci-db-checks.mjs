import fs from "node:fs";
import path from "node:path";

const migrationsDir = path.join(process.cwd(), "supabase", "migrations");
const files = fs
  .readdirSync(migrationsDir)
  .filter((f) => f.endsWith(".sql") && !f.endsWith("_down.sql"))
  .sort();

const seenVersions = new Map();
for (const file of files) {
  const match = file.match(/^(\d{14})_([a-z0-9_]+)\.sql$/i);
  if (!match) {
    console.error(`Invalid migration filename format: ${file}`);
    process.exit(1);
  }
  const version = match[1];
  if (seenVersions.has(version)) {
    console.error(`Duplicate migration timestamp ${version}: ${seenVersions.get(version)} and ${file}`);
    process.exit(1);
  }
  seenVersions.set(version, file);
}
console.log(`Migration filename & uniqueness check passed (${files.length} files).`);

// Load .env.local if running locally without env vars
const supaUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const srKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (supaUrl && srKey) {
  const requiredTables = [
    "dmac_drawings",
    "dmac_drawing_revisions",
    "dmac_approval_delegations",
    "dms_documents",
    "dms_folders",
    "dms_shares",
    "dms_share_policy",
    "dms_document_folder_tags",
    "notification_rules",
  ];
  for (const t of requiredTables) {
    const res = await fetch(`${supaUrl}/rest/v1/${t}?select=*&limit=1`, {
      headers: { apikey: srKey, Authorization: `Bearer ${srKey}` },
    });
    if (!res.ok) {
      console.error(`DB table health check failed for ${t}: HTTP ${res.status}`);
      process.exit(1);
    }
  }

  const projectColumn = await fetch(
    `${supaUrl}/rest/v1/dmac_approval_delegations?select=project_id&limit=0`,
    { headers: { apikey: srKey, Authorization: `Bearer ${srKey}` } }
  );
  if (!projectColumn.ok) {
    console.error(`DB migration check failed for dmac_approval_delegations.project_id: HTTP ${projectColumn.status}`);
    process.exit(1);
  }

  const probeUserId = "00000000-0000-0000-0000-000000000001";
  const actingFor = await fetch(`${supaUrl}/rest/v1/rpc/fn_dmac_acting_for`, {
    method: "POST",
    headers: {
      apikey: srKey,
      Authorization: `Bearer ${srKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_user: probeUserId, p_project_id: probeUserId }),
  });
  if (!actingFor.ok) {
    console.error(`DB migration check failed for fn_dmac_acting_for(uuid, uuid): HTTP ${actingFor.status}`);
    process.exit(1);
  }
  const actingForResult = await actingFor.json();
  if (!Array.isArray(actingForResult) || actingForResult.length !== 1 || actingForResult[0] !== probeUserId) {
    console.error("DB migration check returned an unexpected result for fn_dmac_acting_for(uuid, uuid).");
    process.exit(1);
  }

  console.log(`Live Supabase schema check passed (${requiredTables.length} DMAC/DMS tables, project-scoped delegation column and RPC healthy).`);
} else {
  console.log("Skipping live Supabase REST check (env secrets not provided).");
}
