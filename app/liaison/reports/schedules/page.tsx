import { redirect } from "next/navigation";

/** Email reports moved to Liaison settings. */
export default function LiaisonReportSchedulesMoved() {
  redirect("/liaison/settings#email-reports");
}
