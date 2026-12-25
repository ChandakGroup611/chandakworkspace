/**
 * Leadership Action Meeting: one working-day calculation for tasks, projects, reports and messages
 * (spec of 24 Dec 2026). Pure functions, used on the server and in the browser.
 *
 * Rule: Sundays off, and chosen Saturdays of the month off (default the 2nd and 3rd); a company's
 * holidays off too. The weekly-off pattern carries an "effective from" date, so a change applies
 * from that date and leaves earlier dates counted as they were.
 */

export interface WeeklyOff {
  /** First date (YYYY-MM-DD) this pattern applies to. */
  from: string;
  sunday: boolean;
  /** Which Saturdays of the month are off: 1 to 5. */
  saturdays: number[];
}

export interface HodCalendar {
  patterns: WeeklyOff[];
  /** Holiday dates (YYYY-MM-DD) of the company whose calendar this is. */
  holidays: string[];
}

export const DEFAULT_WEEKLY_OFF: WeeklyOff[] = [{ from: "2000-01-01", sunday: true, saturdays: [2, 3] }];

const toUTC = (d: string) => Date.parse(`${d}T00:00:00Z`);
const fromUTC = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function patternFor(day: string, patterns: WeeklyOff[]): WeeklyOff {
  let p = patterns[0] || DEFAULT_WEEKLY_OFF[0];
  for (const x of [...patterns].sort((a, b) => a.from.localeCompare(b.from))) if (x.from <= day) p = x;
  return p;
}

export function isWorkingDay(day: string, cal: HodCalendar, holidaySet?: Set<string>): boolean {
  const ms = toUTC(day);
  const dow = new Date(ms).getUTCDay();
  const p = patternFor(day, cal.patterns);
  if (dow === 0 && p.sunday) return false;
  if (dow === 6) {
    const nth = Math.floor((new Date(ms).getUTCDate() - 1) / 7) + 1;
    if (p.saturdays.includes(nth)) return false;
  }
  return !(holidaySet || new Set(cal.holidays)).has(day);
}

/**
 * Working days from `today` to `due`, signed: positive is days left (after today, up to and
 * including the due date), negative is days late (after the due date, up to and including today),
 * 0 when due today.
 */
export function workingDayGap(today: string, due: string, cal: HodCalendar): number {
  if (due === today) return 0;
  const set = new Set(cal.holidays);
  const [a, b, sign] = due > today ? [today, due, 1] : [due, today, -1];
  let n = 0;
  for (let ms = toUTC(a) + 86400000; ms <= toUTC(b); ms += 86400000) if (isWorkingDay(fromUTC(ms), cal, set)) n++;
  return n * sign;
}

/** Working days from start to due, counting both ends. */
export function workingDuration(start: string, due: string, cal: HodCalendar): number {
  if (due < start) return 0;
  const set = new Set(cal.holidays);
  let n = 0;
  for (let ms = toUTC(start); ms <= toUTC(due); ms += 86400000) if (isWorkingDay(fromUTC(ms), cal, set)) n++;
  return n;
}

/** Normalises a stored weekly_off value; anything unreadable falls back to the default. */
export function readWeeklyOff(v: unknown): WeeklyOff[] {
  if (!Array.isArray(v)) return DEFAULT_WEEKLY_OFF;
  const out = v
    .filter((x) => x && typeof x === "object" && /^\d{4}-\d{2}-\d{2}$/.test(String((x as WeeklyOff).from)))
    .map((x) => ({
      from: String((x as WeeklyOff).from),
      sunday: (x as WeeklyOff).sunday !== false,
      saturdays: Array.isArray((x as WeeklyOff).saturdays) ? (x as WeeklyOff).saturdays.map(Number).filter((n) => n >= 1 && n <= 5) : [],
    }));
  return out.length ? out : DEFAULT_WEEKLY_OFF;
}

/**
 * Standard suggestions to start a company's holiday list from: national days and the main
 * Maharashtra festivals. Festival dates follow the lunar calendar and change every year, so each
 * year is listed on its own. Taken from public holiday listings (officeholidays.com, Dec 2026);
 * check them against the state's official notification before relying on them.
 */
export const HOLIDAY_SUGGESTIONS: Record<string, { date: string; name: string }[]> = {
  "2026": [
    { date: "2026-01-26", name: "Republic Day" },
    { date: "2026-02-15", name: "Maha Shivratri" },
    { date: "2026-02-19", name: "Chhatrapati Shivaji Maharaj Jayanti" },
    { date: "2026-03-03", name: "Holi (Dhulivandan)" },
    { date: "2026-03-19", name: "Gudi Padwa" },
    { date: "2026-03-21", name: "Ramzan Id" },
    { date: "2026-03-26", name: "Ram Navami" },
    { date: "2026-04-03", name: "Good Friday" },
    { date: "2026-04-14", name: "Dr. Babasaheb Ambedkar Jayanti" },
    { date: "2026-05-01", name: "Maharashtra Day" },
    { date: "2026-05-28", name: "Bakri Id" },
    { date: "2026-08-15", name: "Independence Day" },
    { date: "2026-09-14", name: "Ganesh Chaturthi" },
    { date: "2026-10-02", name: "Gandhi Jayanti" },
    { date: "2026-10-20", name: "Dussehra" },
    { date: "2026-11-08", name: "Diwali (Laxmi Pujan)" },
    { date: "2026-11-10", name: "Diwali (Balipratipada)" },
    { date: "2026-11-24", name: "Guru Nanak Jayanti" },
    { date: "2026-12-25", name: "Christmas" },
  ],
  "2027": [
    { date: "2027-01-26", name: "Republic Day" },
    { date: "2027-02-19", name: "Chhatrapati Shivaji Maharaj Jayanti" },
    { date: "2027-03-10", name: "Ramzan Id" },
    { date: "2027-03-23", name: "Holi (Dhulivandan)" },
    { date: "2027-03-26", name: "Good Friday" },
    { date: "2027-04-07", name: "Gudi Padwa" },
    { date: "2027-04-14", name: "Dr. Babasaheb Ambedkar Jayanti" },
    { date: "2027-05-01", name: "Maharashtra Day" },
    { date: "2027-05-17", name: "Bakri Id" },
    { date: "2027-08-15", name: "Independence Day" },
    { date: "2027-09-04", name: "Ganesh Chaturthi" },
    { date: "2027-10-02", name: "Gandhi Jayanti" },
    { date: "2027-10-09", name: "Dussehra" },
    { date: "2027-10-29", name: "Diwali (Laxmi Pujan)" },
    { date: "2027-11-14", name: "Guru Nanak Jayanti" },
    { date: "2027-12-25", name: "Christmas" },
  ],
};
