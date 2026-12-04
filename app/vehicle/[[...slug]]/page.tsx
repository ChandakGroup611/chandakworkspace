import React from "react";
import { redirect } from "next/navigation";
import { getCachedUser } from "@/lib/auth/cached-user";
import { getUserAllowedModules } from "@/lib/actions/module-switcher";
import { 
  fetchVehicleDashboardStats, 
  fetchVehiclesList, 
  fetchDriversList, 
  fetchTripsList, 
  fetchMaintenanceList,
  fetchInsuranceVendorsListAction,
  fetchPurchaseVendorsListAction,
  fetchVehiclePartsList,
  fetchVehicleSalesListAction
} from "@/lib/actions/vehicle";
import { fetchMyFleetAccessAction } from "@/lib/actions/vehicleRbac";
import FleetDeskHost from "@/components/vehicle/FleetDeskHost";

// Each Fleet page has its own name in the browser tab and history (1 Dec 2026)
const FLEET_PAGE_NAMES: Record<string, string> = {
  dashboard: "Fleet dashboard",
  inventory: "Vehicle inventory",
  register: "Register vehicle",
  trips: "Daily trip sheets",
  drivers: "Driver roster",
  travelers: "Traveller allocations",
  sales: "Vehicle sales & disposals",
  documents: "Document vault",
  maintenance: "Service bills and job cards",
  parts: "Parts and accessories",
  vendors: "Insurance vendors",
  alerts: "Compliance and alerts",
  reports: "Fleet reports",
  "my-garage": "My assigned vehicles",
  learning: "Fleet guidelines and SOPs",
  rbac: "RBAC access policies",
  settings: "Fleet settings",
};

export async function generateMetadata({ params }: PageProps) {
  const { slug } = await params;
  const key = slug?.[0] === "new" ? "register" : slug?.[0] === "vault" ? "documents" : slug?.[0] === "disposals" ? "sales" : slug?.[0] === "insurance-vendors" ? "vendors" : (slug?.[0] || "dashboard");
  return {
    title: `${FLEET_PAGE_NAMES[key] || "Fleet"} · Chandak Workspace`,
    description: "Vehicles, drivers, trips, renewals and maintenance."
  };
}

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ slug?: string[] }>;
}

export default async function VehicleModulePage({ params }: PageProps) {
  const { user } = await getCachedUser();

  if (!user) {
    redirect("/login?next=/vehicle");
  }

  // Verify module access
  const allowed = await getUserAllowedModules(user.id);
  const hasVehicleAccess = allowed.modules.some(m => m.code === "VEHICLE_DESK");

  if (!hasVehicleAccess) {
    redirect("/no-access?module=VEHICLE_DESK");
  }

  const resolvedParams = await params;
  const slug = resolvedParams.slug || [];
  const primaryTab = slug[0] || "dashboard";

  // Always load stats, fleet directory, and lightweight master lookups (insurance vendors, purchase vendors, drivers)
  // for instant dropdown population and driver linkage across all modules.
  // Large operational ledgers (trips, maintenance, parts, sales) are pre-fetched on direct route or on-demand.
  const [
    statsRes, 
    vehiclesRes, 
    driversRes, 
    tripsRes, 
    maintRes, 
    vendorsRes, 
    purchaseVendorsRes, 
    partsRes, 
    salesRes, 
    fleetAccessRes
  ] = await Promise.all([
    fetchVehicleDashboardStats().catch(() => ({ success: false, stats: undefined })),
    fetchVehiclesList({ pageSize: 50 }).catch(() => ({ success: false, vehicles: [] })),
    fetchDriversList().catch(() => ({ success: false, drivers: [] })),
    (primaryTab === "trips" || primaryTab === "travelers" || primaryTab === "dashboard" || primaryTab === "reports") ? fetchTripsList().catch(() => ({ success: false, trips: [] })) : Promise.resolve(undefined),
    (primaryTab === "maintenance" || primaryTab === "dashboard" || primaryTab === "reports") ? fetchMaintenanceList().catch(() => ({ success: false, records: [] })) : Promise.resolve(undefined),
    (primaryTab === "vendors" || primaryTab === "register") ? fetchInsuranceVendorsListAction().catch(() => ({ success: false, vendors: [] })) : Promise.resolve(undefined),
    primaryTab === "register" ? fetchPurchaseVendorsListAction().catch(() => ({ success: false, vendors: [] })) : Promise.resolve(undefined),
    (primaryTab === "parts" || primaryTab === "dashboard" || primaryTab === "reports") ? fetchVehiclePartsList().catch(() => ({ success: false, parts: [] })) : Promise.resolve(undefined),
    primaryTab === "sales" ? fetchVehicleSalesListAction().catch(() => ({ success: false, sales: [] })) : Promise.resolve(undefined),
    fetchMyFleetAccessAction().catch(() => ({ success: false, fleetAccess: null }))
  ]);

  return (
    <FleetDeskHost 
      initialSlug={slug} 
      initialStats={statsRes?.success ? statsRes.stats : undefined}
      initialVehicles={vehiclesRes?.success ? vehiclesRes.vehicles : undefined}
      initialDrivers={driversRes?.success ? driversRes.drivers : undefined}
      initialTrips={tripsRes?.success ? tripsRes.trips : undefined}
      initialMaintenance={maintRes?.success ? maintRes.records : undefined}
      initialVendors={vendorsRes?.success ? vendorsRes.vendors : undefined}
      initialPurchaseVendors={purchaseVendorsRes?.success ? purchaseVendorsRes.vendors : undefined}
      initialParts={partsRes?.success ? partsRes.parts : undefined}
      initialSales={salesRes?.success ? salesRes.sales : undefined}
      initialFleetAccess={fleetAccessRes?.success ? fleetAccessRes.fleetAccess : undefined}
    />
  );
}
