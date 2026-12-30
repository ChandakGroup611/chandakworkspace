/** Authority people typed on an activity: names separated by commas, for the 1st half, the 2nd half and the full day. */
export interface AuthorityPeople {
  h1: string;
  h2: string;
  fd: string;
}
export const NO_PEOPLE: AuthorityPeople = { h1: "", h2: "", fd: "" };
export const PEOPLE_MAX = 500;

/** The names in one field, without blanks and repeats. */
export function peopleNames(text: string | null | undefined): string[] {
  const seen = new Set<string>();
  return String(text || "")
    .split(/[,;\n]/)
    .map((n) => n.replace(/\s+/g, " ").trim())
    .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
}

export const cleanPeople = (text: string | null | undefined) => peopleNames(text).join(", ");

export function readPeople(value: unknown): AuthorityPeople {
  const v = (value && typeof value === "object" ? value : {}) as Partial<Record<keyof AuthorityPeople, unknown>>;
  return { h1: cleanPeople(String(v.h1 || "")), h2: cleanPeople(String(v.h2 || "")), fd: cleanPeople(String(v.fd || "")) };
}

/** Everyone named on the activity, once. */
export const allPeople = (p: AuthorityPeople) => peopleNames([p.h1, p.h2, p.fd].join(","));

/** For lists and reports: the names, with the half they belong to only when the two halves differ. */
export function peopleText(p: AuthorityPeople): string {
  if (p.fd) return p.fd;
  if (p.h1 && p.h2 && p.h1.toLowerCase() !== p.h2.toLowerCase()) return `1st half: ${p.h1}; 2nd half: ${p.h2}`;
  return p.h1 || p.h2;
}
