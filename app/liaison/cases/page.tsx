import { redirect } from "next/navigation";

/**
 * Cases merged into Milestones (14 Dec 2026, owner's decision: "I want milestone, not case").
 * One list, one name. Old links keep their filters. A record still opens at /liaison/cases/<id>.
 */
export default async function LiaisonCasesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = new URLSearchParams(Object.entries(sp).filter(([, v]) => typeof v === "string" && v) as [string, string][]).toString();
  redirect("/liaison/milestones" + (q ? `?${q}` : ""));
}
