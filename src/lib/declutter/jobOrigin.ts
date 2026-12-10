/**
 * DEC-534 (fix queue 1203, Q4-49): which Declutter listings a haul-away job takes, or which purchase an "Add a Helpr"
 * setup job is for. declutter_job_origin (20261210180000) answers the job's poster and hired Helpr only; the order id
 * goes to the buyer only and item ids to the poster only. Null for anyone else, a job with no link, or before the
 * function is deployed (PGRST202: the job page then shows no line, as before).
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";

export type DeclutterJobOrigin = {
  kind: "haul_away" | "setup";
  orderId: string | null;
  items: { id: string | null; title: string }[];
};

function parse(raw: unknown): DeclutterJobOrigin | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as { kind?: unknown; order_id?: unknown; items?: unknown };
  if (o.kind !== "haul_away" && o.kind !== "setup") return null;
  const items = Array.isArray(o.items)
    ? o.items.flatMap((i) => {
        const it = i as { id?: unknown; title?: unknown };
        return typeof it?.title === "string" ? [{ id: typeof it.id === "string" ? it.id : null, title: it.title }] : [];
      })
    : [];
  return { kind: o.kind, orderId: typeof o.order_id === "string" ? o.order_id : null, items };
}

export async function fetchDeclutterJobOrigin(jobId: string): Promise<DeclutterJobOrigin | null> {
  const res = await supabase.rpc("declutter_job_origin", { p_job_id: jobId });
  if (res.error) {
    if (isMissingRpcNamed(res.error, "declutter_job_origin")) return null;
    throw res.error;
  }
  return parse(res.data);
}

/** One query key for the job page, the posted card, Book again and PaymentSuccess, so the read is shared. */
export function useDeclutterJobOrigin(jobId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["declutter", "job-origin", jobId ?? null],
    queryFn: () => fetchDeclutterJobOrigin(jobId!),
    enabled: !!jobId && enabled,
    staleTime: 5 * 60_000,
  });
}

/** Where the buyer's order opens (useLinkedOrder reads &order=). */
export const declutterOrderPath = (orderId: string) => `/declutter?tab=buying&order=${orderId}`;
