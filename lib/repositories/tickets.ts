import { supabaseAdmin } from '@/lib/supabase/service_role';
import { hasPermission } from '@/lib/permissions';

// =========================================================================
// REPOSITORY LAYER: TICKETS
// 
// This layer is responsible for optimized data fetching.
// Filtering MUST happen inside the DB query using explicit backend scopes.
// =========================================================================

export async function getVisibleTickets(
  userId: string,
  customSelect?: string,
  filters?: { searchQuery?: string, status_id?: string, priority_id?: string, scope_id?: string },
  options?: { limit?: number; offset?: number; page?: number }
) {
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!userId || !uuidRegex.test(userId)) {
    return [];
  }

  // Ticket managers (TICKETS_MANAGE) see all tickets, as before 19 Nov; others see their own / their team's.
  const canViewAll = (await hasPermission(userId, 'SUPER_ADMIN')) || (await hasPermission(userId, 'TICKETS_MANAGE'));

  const defaultSelect = `
      *,
      creator:user_master!fk_tickets_creator(full_name, profile_photo),
      assignee:user_master!fk_tickets_assignee(full_name, profile_photo),
      department:departments(name),
      priority:priority_master(priority_name, priority_color),
      status:status_master(status_name, status_color, is_terminal)
  `;

  const maxLimit = Math.min(options?.limit || 1000, 1000);
  const offset = options?.offset ?? (options?.page ? (options.page - 1) * maxLimit : 0);

  let query = supabaseAdmin
    .from('tickets')
    .select(customSelect || defaultSelect, { count: 'exact' })
    .eq('is_deleted', false)
    .order('created_at', { ascending: false })
    .range(offset, offset + maxLimit - 1);

  if (!canViewAll) {
    // Determine explicitly assigned boundaries (SELF, ASSIGNED, QUEUE_OWNER)
    let explicitOrFilters = [
      `creator_id.eq.${userId}`,
      `assignee_id.eq.${userId}`,
      `queue_owner_id.eq.${userId}`
    ];

    // Determine MANAGER boundaries (subordinates & managed departments)
    const [{ data: subordinates }, { data: managedDepts }] = await Promise.all([
      supabaseAdmin
        .from('user_master')
        .select('id')
        .eq('manager_id', userId)
        .eq('is_deleted', false),
      supabaseAdmin
        .from('departments')
        .select('id')
        .eq('manager_id', userId)
        .eq('is_deleted', false),
    ]);

    if (subordinates && subordinates.length > 0) {
      const subIds = subordinates.map(s => s.id).join(',');
      explicitOrFilters.push(`creator_id.in.(${subIds})`);
      explicitOrFilters.push(`assignee_id.in.(${subIds})`);
      explicitOrFilters.push(`queue_owner_id.in.(${subIds})`);
    }
    if (managedDepts && managedDepts.length > 0) {
      const deptIds = managedDepts.map(d => d.id).join(',');
      explicitOrFilters.push(`department_id.in.(${deptIds})`);
    }

    // Apply strict boundaries via OR
    query = query.or(explicitOrFilters.join(','));
  }

  if (filters) {
    if (filters.status_id && filters.status_id !== "ALL") {
      query = query.eq('status_id', filters.status_id);
    }
    if (filters.priority_id && filters.priority_id !== "ALL") {
      query = query.eq('priority_id', filters.priority_id);
    }
    if (filters.scope_id && filters.scope_id !== "ALL") {
      const { data: scope } = await supabaseAdmin.from('ticket_scopes').select('code').eq('id', filters.scope_id).single();
      if (scope) {
        const typeStr = scope.code === 'ERP' ? 'ERP/SOFTWARE' : scope.code;
        query = query.or(`scope_type.eq.${typeStr},scope_type.eq.${scope.code}`);
      }
    }
    if (filters.searchQuery) {
      query = query.or(`title.ilike.%${filters.searchQuery}%,code.ilike.%${filters.searchQuery}%`);
    }
  }

  const { data, error } = await query;

  if (error) {
    console.error('Error fetching visible tickets:', error);
    throw new Error(`Failed to fetch tickets: ${error.message} (Hint: ${error.hint || 'none'}, Details: ${error.details || 'none'})`);
  }

  return data;
}

export async function createTicket(payload: any) {
  const { data, error } = await supabaseAdmin
    .from('tickets')
    .insert([payload])
    .select()
    .single();

  if (error) throw error;
  return data;
}
