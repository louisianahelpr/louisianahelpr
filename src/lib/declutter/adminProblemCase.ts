/**
 * The admin's dispute screen reads for one reported Declutter problem (owner 2026-10-28 anti-lying measures AL-4
 * and AL-6): the chat and item questions (declutter_admin_problem_talk) and the order's own step facts and Helpr
 * photos (declutter_admin_problem_case). Both are admin-only (has_role admin first) and carry no names, ids or
 * addresses: who wrote a message is a side ('buyer', 'seller', 'another_member').
 */
import { supabase } from "@/integrations/supabase/client";
import { loadAdminRpcErrorCopy } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";

export interface ProblemTalkRow {
  kind: "chat" | "question" | "order_chat";
  side: "buyer" | "seller" | "another_member";
  body: string;
  said_at: string;
  answer: string | null;
  answered_at: string | null;
  removed: boolean;
  /** DEC-168 (20261208010100): an order-chat message's photo; null for words only and for the other kinds. */
  photo_path?: string | null;
}

/** The chat and the questions for one problem, oldest first. Null before the read is on the server (PGRST202). */
export async function fetchProblemTalk(problemId: string): Promise<ProblemTalkRow[] | null> {
  const res = await supabase.rpc("declutter_admin_problem_talk", { p_problem_id: problemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_problem_talk")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_problem_talk", e) ?? null) ?? []) as ProblemTalkRow[];
}

export interface ProblemCase {
  handover: string | null;
  order_status: string | null;
  slot_start: string | null;
  pickup_day: string | null;
  seller_delivery_status: string | null;
  seller_delivery_slot_start: string | null;
  seller_delivered_at: string | null;
  helpr_accepted_at: string | null;
  helpr_picked_up_at: string | null;
  helpr_pickup_photo_path: string | null;
  helpr_delivered_at: string | null;
  helpr_dropoff_photo_path: string | null;
  helpr_dropoff_distance_m: number | null;
  /** B48: the Helpr this delivery would fault (on it, or released) already has its one strike for it. Absent on an older server. */
  helpr_has_delivery_strike?: boolean | null;
  /** DEC-580 (20261209205500): the Helpr said they can't finish; the server then refuses a plain refund. Absent before. */
  helpr_stuck_at?: string | null;
}

/** The order's step facts and the Helpr's photos for one problem. Null before the read is on the server (PGRST202). */
export async function fetchProblemCase(problemId: string): Promise<ProblemCase | null> {
  const res = await supabase.rpc("declutter_admin_problem_case", { p_problem_id: problemId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_problem_case")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  const rows = (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_problem_case", e) ?? null) ?? []) as ProblemCase[];
  return rows[0] ?? null;
}

/**
 * DEC-160 (fix queue 12-03 Q1-06 review, 20261203201745): Admin > Declutter "Waiting orders". The paid porch, door and
 * meetup orders more than 24 hours past their booked time that nobody has tapped anything on (no porch photo, no
 * "Picked up", no "I got it", no no-show report) and that have no open problem. Admin only; test orders only with
 * `includeTest`. Null before the read is on the server (PGRST202).
 */
export interface WaitingOrder {
  order_id: string;
  handover: string;
  /** The item(s) as notices name them: "Crib", "Crib" and "Lamp", "Crib" and 2 more items. */
  items: string;
  buyer_name: string | null;
  seller_name: string | null;
  booked_for: string | null;
  paid_at: string | null;
  total_cents: number | null;
  /** When both sides were last nudged by the handover sweep (24 hours after the time, then weekly). */
  held_nudged_at: string | null;
  /** When staff were alerted about a quiet porch order (72 hours, owner Q2151 b). */
  porch_quiet_alerted_at: string | null;
}

export async function fetchWaitingOrders(includeTest = false): Promise<WaitingOrder[] | null> {
  const res = await supabase.rpc("declutter_admin_waiting_orders", { p_include_test: includeTest });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_waiting_orders")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_waiting_orders", e) ?? null) ?? []) as WaitingOrder[];
}
