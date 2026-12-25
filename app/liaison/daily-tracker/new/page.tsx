import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function LogActivityPage() {
  redirect("/liaison/daily-tracker?new=1");
}
