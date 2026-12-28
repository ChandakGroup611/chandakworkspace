import { redirect } from "next/navigation";

// Liaison tasks were removed (28 Dec 2026): work is tracked on milestones and their stages.
export default function LiaisonNewTaskRemoved() {
  redirect("/liaison/milestones");
}
