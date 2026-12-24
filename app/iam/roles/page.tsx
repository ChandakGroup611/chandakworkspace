import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/**
 * Legacy /iam/roles route consolidated onto the Universal RBAC Console (/rbac).
 */
export default function LegacyIamRolesRedirect() {
  redirect("/rbac");
}
