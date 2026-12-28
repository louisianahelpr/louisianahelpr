import { supabase } from "@/integrations/supabase/client";
import { fetchJobOfferTargets } from "@/lib/jobOfferTargets";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { jobAwaitsBankPayment } from "@/lib/pendingBankPayment";
import { NEVER_PAID_STATUSES } from "@/lib/neverPaidStatuses";
import { OFFER_RESPONSE_WINDOWS } from "@/lib/offerResponseWindow";
import { report } from "@/lib/errorLogger";

/**
 * JPO-04 / JPO-19 / JPO-20: ONE rule for a post that was started and not paid.
 *
 *   What is kept: the job itself, exactly as it was sent to the payment page, for 7 days (sweep_unpaid_job_drafts): its
 *   words, day, price, photos, video, pets, notes, the Helpr it was offered to, and the Declutter items or order it is
 *   tied to. The words are also kept as a draft on the device and on the account, for the same 7 days.
 *   Coming back (Stripe's back link, the "Finish posting your job" email, "isn't posted yet" on the first screen) opens
 *   THAT job. Unchanged, it is that job that gets paid; changed, it is posted fresh with the same photos.
 *   Whatever could not be brought back is said on the page.
 */
export interface UnpaidPost {
  /** Open and never paid, so paying for it finishes this same post. False: only a copy can be made of it. */
  payable: boolean;
  offerTo: string | null;
  offerHours: number | null;
  petIds: string[];
  /** Declutter items this job hauls away, and the Declutter order it was added to. */
  itemIds: string[];
  orderId: string | null;
  photos: string[];
  video: string | null;
}

export interface UnpaidPostRow {
  status?: string | null;
  payment_status?: string | null;
  stripe_payment_intent_id?: string | null;
  photos?: string[] | null;
  scope_video_url?: string | null;
  direct_offer_status?: string | null;
  direct_offer_expires_at?: string | null;
  created_at?: string | null;
}

const neverPaid = (row: UnpaidPostRow) => row.payment_status == null || (NEVER_PAID_STATUSES as readonly string[]).includes(row.payment_status);

/** Paid, held, or a bank payment on its way: there is nothing left to finish, and opening it to pay would charge twice. */
export function alreadyPosted(row: UnpaidPostRow): boolean {
  return !neverPaid(row) || jobAwaitsBankPayment(row as Parameters<typeof jobAwaitsBankPayment>[0]);
}

/** The window the poster picked (expiry minus creation), as one the picker offers. */
function offerHoursOf(row: UnpaidPostRow): number | null {
  const hours = (Date.parse(row.direct_offer_expires_at ?? "") - Date.parse(row.created_at ?? "")) / 3_600_000;
  if (!Number.isFinite(hours)) return null;
  const near = OFFER_RESPONSE_WINDOWS.map((w) => Number(w.value)).find((w) => Math.abs(w - hours) < 0.5);
  return near ?? null;
}

async function linkedTo(jobId: string): Promise<{ itemIds: string[]; orderId: string | null }> {
  const { data, error } = await supabase.rpc("declutter_job_origin", { p_job_id: jobId });
  if (error) {
    if (isMissingRpcNamed(error, "declutter_job_origin")) return { itemIds: [], orderId: null };
    // Never paid for without its items: the caller tells the poster it could not be opened.
    throw new Error(error.message);
  }
  const o = (data ?? null) as { kind?: string; order_id?: string | null; items?: Array<{ id?: string | null }> } | null;
  return {
    itemIds: o?.kind === "haul_away" ? (o.items ?? []).flatMap((i) => (typeof i?.id === "string" ? [i.id] : [])) : [],
    orderId: o?.kind === "setup" ? o.order_id ?? null : null,
  };
}

async function petsOn(jobId: string): Promise<string[]> {
  const { data, error } = await supabase.from("job_pets" as never).select("pet_id").eq("job_id", jobId);
  if (error) {
    report(error, { severity: "warning", tags: { source: "unpaidPost.pets" }, context: { job_id: jobId } });
    return [];
  }
  return ((data ?? []) as unknown as Array<{ pet_id: string }>).map((p) => p.pet_id);
}

/** Everything about an unpaid job that is not a plain column of its row. */
export async function readUnpaidPost(jobId: string, row: UnpaidPostRow): Promise<UnpaidPost> {
  const offered = row.direct_offer_status === "pending";
  const [links, petIds, targets] = await Promise.all([
    linkedTo(jobId),
    petsOn(jobId),
    offered ? fetchJobOfferTargets([jobId]) : Promise.resolve(new Map<string, string>()),
  ]);
  // Review F4: a failed read answers with an empty map. Opened without its Helpr, an offer meant for one person would be
  // paid for as a post for everyone, so it does not open: the caller says so and offers Try again.
  if (offered && !targets.get(jobId)) throw new Error("offer_target_unread");
  return {
    payable: row.status === "open" && neverPaid(row),
    offerTo: targets.get(jobId) ?? null,
    offerHours: offered ? offerHoursOf(row) : null,
    petIds,
    ...links,
    photos: (row.photos ?? []).filter((p) => typeof p === "string" && p.length > 0),
    video: row.scope_video_url ?? null,
  };
}

/** The photos and video a job already carries (a reload of its finish link), or null when it can't be read. */
export async function readKeptMedia(jobId: string): Promise<{ photos: string[]; video: string | null } | null> {
  const { data, error } = await supabase.from("jobs").select("photos, scope_video_url").eq("id", jobId).maybeSingle();
  if (error) {
    report(error, { severity: "warning", tags: { source: "unpaidPost.media" }, context: { job_id: jobId } });
    return null;
  }
  return data ? { photos: data.photos ?? [], video: data.scope_video_url ?? null } : null;
}
