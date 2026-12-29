import { addDaysYYYYMMDD, toISTDateString } from "@/lib/utils/date-utils";

export interface VersionEnd {
  case_id: string;
  version_no: number;
  end_date: string | null;
  target_date?: string | null;
  approved_at: string | null;
  created_at?: string | null;
}

const dayNo = (d: string) => Math.floor(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) / 86400000);

/**
 * The largest shift of any open milestone at the end of each of the last weeks, from the saved
 * versions: its end date in the version in force that day against its end date in its first version.
 * `now` is today's figure, worked out by the caller. A week before the first version counts as 0.
 */
export function weeklyDrift(versions: VersionEnd[], today: string, now: number, weeks = 6): { label: string; days: number; isCurrent?: boolean }[] {
  const byCase = new Map<string, { day: string; end: string; no: number }[]>();
  for (const v of versions) {
    const end = v.end_date || v.target_date;
    const at = v.approved_at || v.created_at;
    if (!end || !at) continue;
    const list = byCase.get(v.case_id) || [];
    list.push({ day: toISTDateString(at) || at.slice(0, 10), end, no: Number(v.version_no) });
    byCase.set(v.case_id, list);
  }
  for (const list of byCase.values()) list.sort((a, b) => a.no - b.no);
  return Array.from({ length: weeks }, (_, i) => weeks - 1 - i).map((w) => {
    if (w === 0) return { label: "Now", days: now, isCurrent: true };
    const day = addDaysYYYYMMDD(today, -7 * w) || today;
    let days = 0;
    for (const list of byCase.values()) {
      const inForce = list.filter((v) => v.day <= day).pop();
      if (inForce) days = Math.max(days, dayNo(inForce.end) - dayNo(list[0].end));
    }
    return { label: `W-${w}`, days, isCurrent: false };
  });
}
