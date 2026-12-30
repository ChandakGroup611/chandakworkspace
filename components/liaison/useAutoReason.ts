"use client";

import { useEffect, useRef, useState } from "react";
import { mergeAutoReason } from "@/lib/liaison/change-reason";

/** A reason field that fills itself with what was changed. The person can add to it or write their own. */
export function useAutoReason(auto: string): [string, (v: string) => void] {
  const [reason, setReason] = useState("");
  const last = useRef("");
  useEffect(() => {
    if (last.current === auto) return;
    const before = last.current;
    last.current = auto;
    setReason((prev) => mergeAutoReason(prev, before, auto));
  }, [auto]);
  return [reason, setReason];
}
