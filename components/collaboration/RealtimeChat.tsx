"use client";

import React, { useEffect, useState } from 'react';
import { AppButton } from '@/components/ui/AppButton';
import { createClient } from '@/utils/supabase/client';
import { performanceGovernor, DegradationStage } from '@/utils/performance/PerformanceGovernanceEngine';
import { saveCollaborationEntity } from "@/lib/actions/collaboration";

export function RealtimeChat({ recordId, moduleType }: { recordId: string, moduleType: string }) {
  const [messages, setMessages] = useState<any[]>([]);
  const [input, setInput] = useState("");
  const supabase = createClient();

  const [degradationStage, setDegradationStage] = useState<DegradationStage>(DegradationStage.STAGE_0_NORMAL);

  useEffect(() => {
    const unsubscribe = performanceGovernor.subscribeToStageChanges((stage) => {
      setDegradationStage(stage);
    });
    return () => { unsubscribe(); };
  }, []);

  useEffect(() => {
    // If Stage 3+, we completely pause realtime listen
    if (degradationStage >= DegradationStage.STAGE_3_SEVERE) return;

    // 1. Fetch initial activity events (Audit logs & chats combined)
    async function loadHistory() {
      // activity_events.performed_by has no foreign key to user_master, so names are looked up separately.
      const { data } = await supabase
        .from('activity_events')
        .select('*')
        .eq('record_id', recordId)
        .eq('module_type', moduleType)
        .order('performed_at', { ascending: true });
      if (data) {
        const ids = Array.from(new Set(data.map((m: any) => m.performed_by).filter(Boolean)));
        const { data: people } = ids.length
          ? await supabase.from('user_master').select('id, full_name, profile_photo').in('id', ids)
          : { data: [] as any[] };
        const byId = new Map((people || []).map((p: any) => [p.id, p]));
        setMessages(data.map((m: any) => ({ ...m, performed_by: byId.get(m.performed_by) || null })));
      }
    }
    loadHistory();

    // 2. Realtime listener for optimistic UI updates (Debounced/Scoped)
    const channel = supabase.channel(`realtime_${moduleType}_${recordId}`)
      .on('postgres_changes', { 
        event: 'INSERT', 
        schema: 'public', 
        table: 'activity_events',
        filter: `record_id=eq.${recordId}`
      }, payload => {
        // Optimistically add to UI if it's a new event
        setMessages(prev => [...prev, payload.new]);
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [recordId, moduleType, supabase, degradationStage]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim()) return;

    const content = input.trim();
    setInput("");

    // Call server action or direct insert (if RLS allows)
    // Assuming we insert directly for optimistic speed
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const res = await saveCollaborationEntity('activity_events', {
      module_type: moduleType,
      record_id: recordId,
      event_type: 'CHAT',
      new_value: { content },
      performed_by: user.id
    });
    if (!res.success) throw new Error(res.error);
  }

  return (
    <div className="flex flex-col h-full relative">
      {degradationStage >= DegradationStage.STAGE_1_MILD && (
        <div className="bg-warning-soft text-warning-text text-[11px] font-semibold py-1 px-3 text-center border-b border-warning-border">
          Governance: presence & typing indicators paused
        </div>
      )}
      {degradationStage >= DegradationStage.STAGE_3_SEVERE && (
        <div className="bg-danger-soft text-danger-text text-[11px] font-semibold py-1 px-3 text-center border-b border-danger-border">
          Governance: Live Chat Stream Paused. Force Refresh to load new.
        </div>
      )}
      <div className="flex-1 overflow-y-auto p-4 space-y-4 flex flex-col">
        {messages.map((msg, i) => {
          const isChat = msg.event_type === 'CHAT' || msg.event_type === 'COMMENT';
          return (
            <div key={msg.id || i} className={`text-sm ${isChat ? 'bg-accent-soft border-border-active' : 'theme-card-structural'} rounded-lg p-3 max-w-[85%] ${isChat ? 'self-end' : 'self-start'}`}>
              <div className="flex items-center gap-2 mb-1">
                <span className="font-semibold text-xs text-muted">
                  {msg.performed_by?.full_name || 'System User'}
                </span>
                <span className="text-xs text-muted">
                  {new Date(msg.performed_at).toLocaleTimeString()}
                </span>
              </div>
              <div className="text-muted">
                {isChat ? msg.new_value?.content : (
                  <span className="text-muted italic">
                    Changed {msg.event_type} from {JSON.stringify(msg.old_value)} to {JSON.stringify(msg.new_value)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      
      <form onSubmit={handleSend} className="p-3 bg-surface border-t border-border flex gap-2">
        <input 
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type a message or @mention someone…"
          className="flex-1 theme-card-structural rounded-lg px-4 py-2 text-sm text-foreground focus:outline-none focus:border-primary"
        />
        <AppButton type="submit" className="bg-primary hover:opacity-90 text-primary-foreground px-4 py-2 rounded-lg text-sm font-semibold transition-colors">
          Send
        </AppButton>
      </form>
    </div>
  );
}
