export function computeNextDate(
  baseIso: string,
  intervalType: "WEEKLY" | "MONTHLY" | "CUSTOM",
  intervalDays = 7,
  customIso?: string | null,
  monthlyAnchorIso?: string | null
): string {
  if (intervalType === "CUSTOM" && customIso) {
    const parsed = new Date(customIso);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  const base = new Date(baseIso);
  if (intervalType === "MONTHLY") {
    const istOffsetMs = 330 * 60000;
    const ist = new Date(base.getTime() + istOffsetMs);
    const anchor = new Date(monthlyAnchorIso || baseIso);
    const anchorDay = new Date(anchor.getTime() + istOffsetMs).getUTCDate();
    const year = ist.getUTCFullYear();
    const targetMonth = ist.getUTCMonth() + 1;
    const daysInTarget = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
    const clampedDay = Math.min(anchorDay, daysInTarget);
    const nextIst = Date.UTC(year, targetMonth, clampedDay, ist.getUTCHours(), ist.getUTCMinutes(), ist.getUTCSeconds());
    return new Date(nextIst - istOffsetMs).toISOString();
  }

  const days = Math.max(1, intervalType === "WEEKLY" ? intervalDays || 7 : intervalDays || 1);
  return new Date(base.getTime() + days * 86400000).toISOString();
}
