import { redirect } from "next/navigation";

export default function AmcSettingsRbacRedirect() {
  // AMC roles and permissions are managed in IAM controls.
  redirect("/iam");
}
