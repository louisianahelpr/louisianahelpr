/**
 * DEC-492 (deep audit 12-03): Declutter strike appeals and the admin tools behind them (20261215195441).
 *   appealStrike             the member's one appeal of their own active strike: a note (10 to 1,000 characters) and,
 *                            if they like, one photo (uploaded first into their own appeal folder). Admins are told.
 *   fetchStrikeAppeals       admin: appeals waiting for a decision. Null before the read is on the server (PGRST202).
 *   decideStrikeAppeal       admin: keep or remove; the member is told either way, with the admin's words.
 *   fetchMemberStrikes       admin: one member's Declutter strikes, active and past. Null before it is on the server.
 *   removeStrike             admin: remove a strike with a reason the member reads (support, not only appeals).
 * The server checks the caller every time (own strike; admin; never your own strike as admin) and audits admin writes.
 */
import { supabase } from "@/integrations/supabase/client";
import { loadAdminRpcErrorCopy, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";
import { uploadStrikeAppealPhoto } from "@/lib/declutter/handover";

/** The note the server takes: 10 to 1,000 characters once trimmed. */
export const APPEAL_NOTE_MIN = 10;
export const APPEAL_NOTE_MAX = 1000;
export const appealNoteOk = (note: string) => note.trim().length >= APPEAL_NOTE_MIN && note.trim().length <= APPEAL_NOTE_MAX;

export async function appealStrike(strikeId: string, note: string, photo: File | null): Promise<void> {
  const photoPath = photo ? await uploadStrikeAppealPhoto(strikeId, photo) : null;
  rpcData(
    await supabase.rpc("declutter_appeal_strike", { p_strike_id: strikeId, p_note: note.trim(), p_photo_path: photoPath ?? undefined }),
    (e) => rpcErrorMessage("declutter_appeal_strike", e),
  );
}

export interface StrikeAppeal {
  strike_id: string;
  user_id: string;
  member_name: string | null;
  reason: string;
  offender_side: string;
  item_title: string | null;
  given_at: string;
  expires_at: string;
  appeal_note: string | null;
  appeal_photo_path: string | null;
  appealed_at: string;
  active_strikes: number;
}

export async function fetchStrikeAppeals(includeTest = false): Promise<StrikeAppeal[] | null> {
  const res = await supabase.rpc("declutter_admin_strike_appeals", { p_include_test: includeTest });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_strike_appeals")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_strike_appeals", e) ?? null) ?? []) as StrikeAppeal[];
}

export async function decideStrikeAppeal(strikeId: string, decision: "kept" | "removed", note: string): Promise<void> {
  const res = await supabase.rpc("declutter_admin_decide_strike_appeal", { p_strike_id: strikeId, p_decision: decision, p_note: note.trim() });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_decide_strike_appeal", e) ?? null);
}

export interface MemberStrike {
  strike_id: string;
  reason: string;
  offender_side: string;
  item_title: string | null;
  given_at: string;
  expires_at: string;
  active: boolean;
  removed_at: string | null;
  removed_note: string | null;
  appealed_at: string | null;
  appeal_note: string | null;
  appeal_decision: "kept" | "removed" | null;
}

export async function fetchMemberStrikes(userId: string): Promise<MemberStrike[] | null> {
  const res = await supabase.rpc("declutter_admin_member_strikes", { p_user: userId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_admin_member_strikes")) return null;
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_member_strikes", e) ?? null) ?? []) as MemberStrike[];
}

export async function removeStrike(strikeId: string, note: string): Promise<void> {
  const res = await supabase.rpc("declutter_admin_remove_strike", { p_strike_id: strikeId, p_note: note.trim() });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  rpcData(res, (e) => admin?.rpcErrorMessage("declutter_admin_remove_strike", e) ?? null);
}
