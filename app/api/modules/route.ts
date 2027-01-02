import { NextRequest, NextResponse } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { supabaseAdmin } from "@/lib/supabase/service_role";
import { isModuleDisabled } from "@/lib/module-gate";

export const dynamic = "force-dynamic";

const DEFAULT_SUPABASE_URL = "https://tkovzymkubxtpcgynkgd.supabase.co";
const DEFAULT_SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InRrb3Z6eW1rdWJ4dHBjZ3lua2dkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA5ODA2MjIsImV4cCI6MjA5NjU1NjYyMn0.CHw9iXsbW8Im7Ul4hnShVEOeZLWYHEJbvc3QG0VoK68";
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const supabaseKey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY);

const DEFAULT_MODULES = [
  {
    id: "mod-task",
    code: "TASK_WORKFLOW",
    name: "Task & Workspace Management",
    description: "Core Operations, Workspace, Tasks & Ticketing",
    icon: "FolderKanban",
    route_path: "/",
    display_order: 1,
    is_active: true,
    is_default: true,
  },
  {
    id: "mod-vehicle",
    code: "VEHICLE_DESK",
    name: "Vehicle Management Desk",
    description: "Fleet, Trips & Maintenance Logistics",
    icon: "Car",
    route_path: "/vehicle",
    display_order: 2,
    is_active: true,
    is_default: false,
  },
  {
    id: "mod-design",
    code: "DESIGN_TRACKING",
    name: "Design & Drawing Tracking",
    description: "Architecture, Drawing Registers & Approvals",
    icon: "Compass",
    route_path: "/design/cockpit",
    display_order: 3,
    is_active: true,
    is_default: false,
  },
  {
    id: "mod-dashboards",
    code: "DASHBOARDS",
    name: "Dashboards",
    description: "Department budget & expense dashboards on live IN4 data",
    icon: "LineChart",
    route_path: "/dashboards",
    display_order: 4,
    is_active: true,
    is_default: false,
  },
  {
    id: "mod-meet",
    code: "CHANDAK_MEET",
    name: "Chandak Meet",
    description: "Meetings, Agendas, Points with Carry-Forward, Decisions & Action Items",
    icon: "Video",
    route_path: "/meet",
    display_order: 5,
    is_active: true,
    is_default: false,
  },
  {
    id: "mod-budget",
    code: "ORG_BUDGET",
    name: "Organization Budget",
    description: "Project, tower and department budgets, versions, cost incurred, Summary and Detail reports",
    icon: "Wallet",
    route_path: "/budget",
    display_order: 6,
    is_active: true,
    is_default: false,
  },
  {
    id: "mod-audit",
    code: "AUDIT_LENS",
    name: "Chandak Audit Lens",
    description: "Enterprise internal audit, RBI/RERA compliance, fieldwork testing, CAPA governance, and AI-assisted assurance",
    icon: "ShieldCheck",
    route_path: "/audit",
    display_order: 7,
    is_active: true,
    is_default: false,
  }
];

export async function GET(request: NextRequest) {
  try {
    const supabase = createServerClient(
      supabaseUrl,
      supabaseKey,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll() {},
        },
      }
    );

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json(
        { error: "Unauthorized", modules: [], defaultModule: null, hasExplicitDefault: false, activeModuleCode: null, isAdmin: false },
        { status: 401 }
      );
    }
    const targetUserId = user.id;

    let userProfile = null;
    let isAdmin = false;
    const assignedModuleCodes = new Set<string>();
    const assignedModuleIds = new Set<string>();
    let defaultModuleCode: string | null = null;
    let defaultModuleId: string | null = null;

    const { data: profile } = await supabaseAdmin
      .from("user_master")
      .select("id, full_name, email, role_id, role:roles(code)")
      .eq("id", targetUserId)
      .maybeSingle();

    userProfile = profile;
    let rawRoleCode = (profile?.role as any)?.code || "";
    if (!rawRoleCode && profile?.role_id) {
      const { data: fallbackRole } = await supabaseAdmin
        .from("roles")
        .select("code")
        .eq("id", profile.role_id)
        .maybeSingle();
      if (fallbackRole?.code) {
        rawRoleCode = fallbackRole.code;
      }
    }
    const roleCode = String(rawRoleCode || "").toUpperCase();
    const { hasPermission } = await import("@/lib/permissions");
    const hasSuperAdminPerm = await hasPermission(targetUserId, "SUPER_ADMIN");
    isAdmin = ["SUPER_ADMIN", "ROLE_SUPER_ADMIN"].includes(roleCode) && hasSuperAdminPerm;

    // Query BOTH unified user_module_access AND legacy user_modules
    const [umaRes, legacyRes] = await Promise.all([
      supabaseAdmin
        .from("user_module_access")
        .select("module_code, is_default, scope")
        .eq("user_id", targetUserId),
      supabaseAdmin
        .from("user_modules")
        .select("module_id, is_default, module:modules_master(code)")
        .eq("user_id", targetUserId)
    ]);

    if (umaRes.data && umaRes.data.length > 0) {
      for (const row of umaRes.data) {
        const scopeType = String((row.scope as any)?.type || "all").toLowerCase();
        if (row.module_code && scopeType !== "none") {
          assignedModuleCodes.add(row.module_code);
          if (row.is_default) defaultModuleCode = row.module_code;
        }
      }
    } else if (legacyRes.data && legacyRes.data.length > 0) {
      for (const row of legacyRes.data) {
        if (row.module_id) assignedModuleIds.add(row.module_id);
        const code = (row.module as any)?.code;
        if (code) assignedModuleCodes.add(code);
        if (row.is_default) {
          defaultModuleId = row.module_id;
          if (code && !defaultModuleCode) defaultModuleCode = code;
        }
      }
    }

    // Fetch active modules from modules_master
    const { data: fetchedModules } = await supabaseAdmin
      .from("modules_master")
      .select("*")
      .eq("is_active", true)
      .order("display_order", { ascending: true });

    const allActive = fetchedModules && fetchedModules.length > 0 ? fetchedModules : DEFAULT_MODULES;

    const ALLOWED_CORE_MODULE_CODES = new Set(["TASK_WORKFLOW", "VEHICLE_DESK", "DESIGN_TRACKING", "DASHBOARDS", "CHANDAK_MEET", "ORG_BUDGET", "AUDIT_LENS", "AMC", "LIAISON", "HOD_MEET"]);

    // Strict Authorization: Non-admins only see modules they are explicitly assigned
    const allowedModules = allActive
      .filter(m => {
        if (!ALLOWED_CORE_MODULE_CODES.has(m.code)) return false;
        if (isModuleDisabled(m.code)) return false;
        if (isAdmin) {
          if (assignedModuleCodes.size > 0 || assignedModuleIds.size > 0) {
            return assignedModuleCodes.has(m.code) || assignedModuleIds.has(m.id) || assignedModuleIds.has(m.code);
          }
          return true;
        }
        if (assignedModuleCodes.size === 0 && assignedModuleIds.size === 0) return false;
        return assignedModuleCodes.has(m.code) || assignedModuleIds.has(m.id) || assignedModuleIds.has(m.code);
      })
      .map(m => {
        let route = m.route_path;
        if (m.code === "TASK_WORKFLOW" && (!route || route === "/workspaces/tasks")) route = "/";
        if (m.code === "VEHICLE_DESK" && (!route || route === "/vehicle/dashboard")) route = "/vehicle";
        if (m.code === "DESIGN_TRACKING" && (!route || route === "/design/dashboard" || route === "/design/matrix")) route = "/design/cockpit";
        if (m.code === "DASHBOARDS" && !route) route = "/dashboards";
        if (m.code === "CHANDAK_MEET" && !route) route = "/meet";
        if (m.code === "ORG_BUDGET" && !route) route = "/budget";
        if (m.code === "AUDIT_LENS" && !route) route = "/audit";
        if (m.code === "AMC" && !route) route = "/amc";
        if (m.code === "LIAISON" && !route) route = "/liaison";
        if (m.code === "HOD_MEET" && !route) route = "/leadership-action-meeting";
        
        const isThisDefault = defaultModuleCode 
          ? defaultModuleCode === m.code
          : defaultModuleId 
            ? (defaultModuleId === m.id || defaultModuleId === m.code)
            : false;

        return {
          ...m,
          route_path: route,
          is_default: isThisDefault
        };
      });

    // Resolve explicit default module strictly from authorized modules
    const defaultModule =
      allowedModules.find(m => m.is_default) ||
      allowedModules[0] ||
      null;
    const hasExplicitDefault = Boolean(defaultModuleCode || defaultModuleId);

    const activeCookie = request.cookies.get("active_module")?.value;
    const isValidActive = activeCookie && allowedModules.some(m => m.code === activeCookie);
    const activeModuleCode = isValidActive ? activeCookie : (defaultModule?.code || allowedModules[0]?.code || "");

    return NextResponse.json({
      modules: allowedModules,
      defaultModule,
      hasExplicitDefault,
      activeModuleCode,
      isAdmin,
      userFullName: userProfile?.full_name,
      userEmail: userProfile?.email
    }, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "Pragma": "no-cache",
        "Expires": "0"
      }
    });
  } catch (err: any) {
    console.error("[API /api/modules] GET error:", err);
    return NextResponse.json({
      error: "Failed to resolve modules",
      modules: [],
      defaultModule: null,
      hasExplicitDefault: false,
      activeModuleCode: "",
      isAdmin: false
    }, { status: 500 });
  }
}

const MODULE_ROUTE_MAP: Record<string, string> = {
  TASK_WORKFLOW: "/",
  VEHICLE_DESK: "/vehicle",
  DESIGN_TRACKING: "/design/cockpit",
  DASHBOARDS: "/dashboards",
  CHANDAK_MEET: "/meet",
  ORG_BUDGET: "/budget",
  AUDIT_LENS: "/audit",
  AMC: "/amc",
  LIAISON: "/liaison",
  HOD_MEET: "/leadership-action-meeting",
};

export async function POST(request: NextRequest) {
  let targetCode = "";
  try {
    const supabase = createServerClient(
      supabaseUrl,
      supabaseKey,
      {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll() {},
        },
      }
    );
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const { moduleCode, setAsDefault } = body || {};

    if (!moduleCode || typeof moduleCode !== "string" || !MODULE_ROUTE_MAP[moduleCode]) {
      return NextResponse.json({ success: false, error: "Invalid moduleCode" }, { status: 400 });
    }
    targetCode = moduleCode;

    const { getUserModuleEntitlements } = await import("@/lib/permissions/module-access");
    const entitlements = await getUserModuleEntitlements(user.id);
    const hasRestrictedAssignments = entitlements.assignedModules.size > 0;
    const isEntitled = entitlements.isSuperAdmin
      ? (!hasRestrictedAssignments || entitlements.assignedModules.has(targetCode as any))
      : entitlements.assignedModules.has(targetCode as any);

    if (!isEntitled) {
      return NextResponse.json({ success: false, error: "Forbidden: Module not assigned" }, { status: 403 });
    }

    const redirectUrl = MODULE_ROUTE_MAP[targetCode] || "/no-access";

    // If setAsDefault is requested, save ONLY against existing assigned rows
    if (setAsDefault) {
      try {
        const { data: mod } = await supabaseAdmin
          .from("modules_master")
          .select("id")
          .eq("code", targetCode)
          .maybeSingle();

        await supabaseAdmin
          .from("user_module_access")
          .update({ is_default: false })
          .eq("user_id", user.id);

        await supabaseAdmin
          .from("user_module_access")
          .update({ is_default: true })
          .eq("user_id", user.id)
          .eq("module_code", targetCode);

        if (mod?.id) {
          await supabaseAdmin
            .from("user_modules")
            .update({ is_default: false })
            .eq("user_id", user.id);

          await supabaseAdmin
            .from("user_modules")
            .update({ is_default: true })
            .eq("user_id", user.id)
            .eq("module_id", mod.id);
        }
      } catch (dbErr) {
        console.warn("[API /api/modules] DB default update error:", dbErr);
      }
    }

    const response = NextResponse.json({
      success: true,
      redirectUrl,
      moduleCode: targetCode
    });

    response.cookies.set("active_module", targetCode, {
      path: "/",
      maxAge: 60 * 60 * 24 * 30, // 30 days
      sameSite: "lax",
      httpOnly: false,
    });
    // Mark module chosen in this browser session (persisted for 30 days)
    response.cookies.set("module_chosen", "1", {
      path: "/",
      maxAge: 60 * 60 * 24 * 30, // 30 days
      sameSite: "lax",
      httpOnly: false
    });

    return response;
  } catch (err: any) {
    console.error("[API /api/modules] POST error:", err);
    return NextResponse.json({
      success: false,
      error: "Failed to switch module"
    }, { status: 500 });
  }
}
