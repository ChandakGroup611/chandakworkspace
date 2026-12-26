"use client";

import React, { createContext, useContext } from "react";
import { PRIORITIES, TASK_STATUSES } from "@/lib/hod-meet/constants";

type Lists = { statuses: string[]; priorities: string[]; fields?: { id: string; label: string }[]; reasonStatuses?: string[] };
const Ctx = createContext<Lists>({ statuses: [...TASK_STATUSES], priorities: [...PRIORITIES] });

/** The admin-edited status and priority lists, for every picker in Leadership Action Meeting. */
export function HodListsProvider({ lists, children }: { lists: Lists; children: React.ReactNode }) {
  return <Ctx.Provider value={lists}>{children}</Ctx.Provider>;
}

export const useHodLists = () => useContext(Ctx);

/** Statuses that ask for a reason: none unless an admin turned the option on in Settings. */
export const useReasonStatuses = (): string[] => useContext(Ctx).reasonStatuses || [];

/** The list plus the current value when it was taken off the list, so old tasks still show it. */
export const withCurrent = (list: string[], current?: string | null) => (current && !list.includes(current) ? [...list, current] : list);
