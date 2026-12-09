import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

/** The sections whose Browse names itself under the title until the member has used it (FTU-0167). */
export type NewcomerSection = "jobs" | "declutter";

/**
 * FTU-0167 (fix queue 12-03): has this member used the section yet? Jobs: a job they posted or were hired on, or an
 * application. Declutter: an item they listed, or an order they placed. Head-only counts, asked together, and only
 * from the lazy SectionNewcomerLine chunk (never on first paint). A failed read throws (unwrap), so the line stays
 * hidden rather than guessing.
 */
export async function fetchSectionUsed(section: NewcomerSection, userId: string): Promise<boolean> {
  const head = { count: "exact" as const, head: true };
  const reads =
    section === "jobs"
      ? await Promise.all([
          supabase.from("jobs").select("id", head).or(`customer_id.eq.${userId},helper_id.eq.${userId}`),
          supabase.from("applications").select("id", head).eq("helper_id", userId),
        ])
      : await Promise.all([
          supabase.from("declutter_items").select("id", head).eq("seller_id", userId),
          supabase.from("declutter_orders").select("id", head).eq("buyer_id", userId),
        ]);
  return reads.some((r) => (unwrap({ data: r.count, error: r.error, status: r.status }) ?? 0) > 0);
}
