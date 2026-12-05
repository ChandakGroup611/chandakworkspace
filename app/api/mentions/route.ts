import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { canAccessTask, canAccessTicket } from '@/lib/permissions';
import { handleMentions, markMentionsReadForTask } from '@/lib/actions/notifications';

export async function POST(req: Request) {
  try {
    const cookieStore = await cookies();
    const supabase = createClient(cookieStore);
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json();
    const { _action } = body;

    if (_action === 'mark_read') {
      const { taskId } = body;
      if (!taskId) return NextResponse.json({ ok: false, error: 'missing_taskId' }, { status: 400 });
      if (!(await canAccessTask(user.id, String(taskId)))) {
        return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
      }
      await markMentionsReadForTask(String(taskId));
      return NextResponse.json({ ok: true });
    }

    const { taskId, ticketId, messageId, mentionedUserIds, isAll, entityType } = body;
    const resolvedId = String(taskId || ticketId || '').trim();
    const resolvedType: 'task' | 'ticket' = entityType === 'ticket' || (ticketId && !taskId) ? 'ticket' : 'task';

    if (!resolvedId || !messageId) {
      return NextResponse.json({ ok: false, error: 'missing_fields' }, { status: 400 });
    }

    const allowed =
      resolvedType === 'ticket'
        ? await canAccessTicket(user.id, resolvedId)
        : await canAccessTask(user.id, resolvedId);
    if (!allowed) {
      return NextResponse.json({ ok: false, error: 'Forbidden' }, { status: 403 });
    }

    // Never trust client-supplied senderId; always bind to authenticated session user
    await handleMentions(
      resolvedId,
      String(messageId),
      Array.isArray(mentionedUserIds) ? mentionedUserIds : [],
      !!isAll,
      user.id,
      resolvedType
    );
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error('Mentions route error', e);
    return NextResponse.json({ ok: false, error: e.message || 'unknown' }, { status: 500 });
  }
}
