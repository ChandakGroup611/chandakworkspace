import { getVisibleTickets } from './tickets';
import { getVisibleTasks } from './tasks';
import { getVisibleRequirements } from './requirements';
import { supabaseAdmin } from '@/lib/supabase/service_role';
import { getUserModuleAccess, hasModuleAccess, isSuperAdmin } from '@/lib/permissions/module-access';
import { hasAnyPermission, hasPermission } from '@/lib/permissions';

export interface SearchResult {
  id: string;
  type: 'TICKET' | 'TASK' | 'REQUIREMENT' | 'VEHICLE';
  title: string;
  code?: string;
  status: string;
  url: string;
  metadata: any;
}

/**
 * Enterprise Global Search
 * Strictly enforces scoped visibility by checking module/feature permissions
 * and querying authorized repositories FIRST, then filtering in memory.
 */
export async function executeGlobalSearch(userId: string, query: string): Promise<SearchResult[]> {
  const searchTerm = query.toLowerCase().trim();
  if (!searchTerm) return [];

  const superUser = await isSuperAdmin(userId);
  const [canTickets, canTasks, canReqs, canVehicleMod, canVehicleView, vehicleAccess] = await Promise.all([
    superUser || hasPermission(userId, 'TICKETS_VIEW'),
    superUser || hasAnyPermission(userId, ['TASKS_VIEW', 'WORKSPACES_VIEW']),
    superUser || hasPermission(userId, 'REQUIREMENTS_VIEW'),
    superUser || hasModuleAccess(userId, 'VEHICLE_DESK'),
    superUser || hasAnyPermission(userId, ['VEHICLES_VIEW', 'TRIPS_VIEW']),
    getUserModuleAccess(userId, 'VEHICLE_DESK'),
  ]);

  const vehicleIdsScope = Array.isArray(vehicleAccess?.scope?.vehicle_ids)
    ? (vehicleAccess!.scope!.vehicle_ids as string[])
    : null;

  const [tickets, tasks, requirements, vehiclesRes] = await Promise.all([
    canTickets
      ? getVisibleTickets(userId, 'id, title, code, description, status:status_master(status_name)')
      : Promise.resolve([]),
    canTasks
      ? getVisibleTasks(userId, 'id, subject, task_code, description, status:status_master(status_name)')
      : Promise.resolve([]),
    canReqs
      ? getVisibleRequirements(userId, 'id, title, code, objective, requirement_details, status:status_master(status_name)')
      : Promise.resolve([]),
    canVehicleMod && canVehicleView
      ? (() => {
          let vq = supabaseAdmin
            .from('vehicles')
            .select('id, registration_number, make, model, variant, status, fuel_type')
            .limit(100);
          if (!superUser && vehicleIdsScope && vehicleIdsScope.length > 0) {
            vq = vq.in('id', vehicleIdsScope);
          }
          return vq;
        })()
      : Promise.resolve({ data: [] as any[] })
  ]);

  const results: SearchResult[] = [];

  // Filter Tickets
  for (const t of (tickets as any[])) {
    const title = t.title || t.subject || '';
    const code = t.code || t.ticket_code || '';
    if (
      code.toLowerCase().includes(searchTerm) || 
      title.toLowerCase().includes(searchTerm) || 
      (t.description || '').toLowerCase().includes(searchTerm)
    ) {
      results.push({
        id: t.id,
        type: 'TICKET',
        title: title || 'Untitled Ticket',
        code: code,
        status: t.status?.status_name || 'UNKNOWN',
        url: `/tickets/${t.id}`,
        metadata: { priority: t.priority?.priority_name, department: t.department?.name }
      });
    }
  }

  // Filter Tasks
  for (const t of (tasks as any[])) {
    const title = t.title || t.subject || '';
    const code = t.code || t.task_code || '';
    if (
      code.toLowerCase().includes(searchTerm) ||
      title.toLowerCase().includes(searchTerm) || 
      (t.description || '').toLowerCase().includes(searchTerm)
    ) {
      results.push({
        id: t.id,
        type: 'TASK',
        title: title || 'Untitled Task',
        code: code,
        status: t.status?.status_name || 'UNKNOWN',
        url: `/tasks/${t.id}`,
        metadata: { priority: t.priority?.priority_name }
      });
    }
  }

  // Filter Requirements
  for (const r of (requirements as any[])) {
    const title = r.title || r.subject || '';
    const code = r.code || r.requirement_code || '';
    if (
      code.toLowerCase().includes(searchTerm) || 
      title.toLowerCase().includes(searchTerm) || 
      (r.objective || '').toLowerCase().includes(searchTerm) ||
      (r.requirement_details || '').toLowerCase().includes(searchTerm)
    ) {
      results.push({
        id: r.id,
        type: 'REQUIREMENT',
        title: title || 'Untitled Requirement',
        code: code,
        status: r.status?.status_name || 'UNKNOWN',
        url: `/requirements/${r.id}`,
        metadata: { priority: r.priority?.priority_name, analyst: r.analyst?.full_name }
      });
    }
  }

  // Filter Vehicles
  const vehicles = vehiclesRes.data || [];
  for (const v of vehicles) {
    const plate = v.registration_number || '';
    const makeModel = `${v.make || ''} ${v.model || ''}`;
    if (
      plate.toLowerCase().includes(searchTerm) ||
      makeModel.toLowerCase().includes(searchTerm) ||
      (v.variant || '').toLowerCase().includes(searchTerm) ||
      (v.fuel_type || '').toLowerCase().includes(searchTerm)
    ) {
      results.push({
        id: v.id,
        type: 'VEHICLE',
        title: `${plate} — ${makeModel}`,
        code: plate,
        status: v.status || 'IN_STOCK',
        url: `/vehicle/inventory`,
        metadata: { fuel: v.fuel_type, variant: v.variant }
      });
    }
  }

  // Return limited results to prevent massive payloads on vague searches
  return results.slice(0, 50);
}
