/**
 * The Stripe subscription checkout return on a profile (moved out of UserProfile.tsx, a god component, on 2026-12-03).
 */
import { useEffect, useState } from "react";
import type { SetURLSearchParams } from "react-router-dom";

export function useProReturn(searchParams: URLSearchParams, setSearchParams: SetURLSearchParams) {
  // Handle Stripe subscription checkout return. The confirmation used to be
  // a toast on the suppressed channel, so completing (or cancelling) checkout
  // landed back here in total silence. One-shot inline banner; the param is
  // stripped so a refresh doesn't repeat it.
  const [proReturn, setProReturn] = useState<"success" | "cancel" | null>(null);
  useEffect(() => {
    const pro = searchParams.get("pro");
    if (!pro) return;
    if (pro === "success" || pro === "cancel") setProReturn(pro);
    const next = new URLSearchParams(searchParams);
    next.delete("pro");
    setSearchParams(next, { replace: true });
  }, []);
  return proReturn;
}
