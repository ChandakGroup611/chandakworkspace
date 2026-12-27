import React from "react";
import { ListPageSkeleton } from "@/components/ui/AppSkeleton";

/** Shown at once when a sidebar link is clicked, while the next page loads (Home and Tasks take a few seconds). */
export default function Loading() {
  return <ListPageSkeleton label="Loading Leadership Action Meeting" />;
}
