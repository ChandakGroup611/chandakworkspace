/**
 * Dates in Design & Drawing read like the rest of the app (1 Dec 2026): "01 Dec 2026" instead of
 * "2026-12-01". Anything that is not a date is shown as it is; empty shows "—".
 */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function designDate(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  const s = String(value);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (!m) return s;
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${m[3]} ${month} ${m[1]}` : s;
}
