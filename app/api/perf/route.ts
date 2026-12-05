import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { hasPermission } from '@/lib/permissions';
import { fetchWorkspaceDashboardData } from '@/lib/actions/workspaces';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    if (!(await hasPermission(user.id, 'SUPER_ADMIN'))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    const start = Date.now();
    const data = await fetchWorkspaceDashboardData(user.id);
    
    const execTime = Date.now() - start;
    const jsonString = JSON.stringify(data);
    const sizeKb = Buffer.byteLength(jsonString, 'utf8') / 1024;
    
    const summary = {
      executionTimeMs: execTime,
      totalSizeKb: sizeKb.toFixed(2),
      counts: {
        workspaces: data.workspaces?.length || 0,
        hierarchyRoots: data.masterHierarchy?.length || 0,
        tasks: data.prefetchTasks?.length || 0,
        stakeholders: data.prefetchStakeholders?.length || 0,
        users: data.allUsers?.length || 0,
      }
    };
    
    return NextResponse.json(summary);
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
