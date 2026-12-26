import type { PostgrestError } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";
import { t } from "@/lib/i18n/language";
import { loadModule } from "@/lib/loadModule";
// The refusal copy (about 100 KB raw) loads only when the server refuses, not with every screen that can ask
// (AUD31-60/66, the /home cut). Guard: src/test/homeLoadsSectionReadsLazily.test.ts.
const lifecycleErrors = () => loadModule(() => import("@/lib/lifecycleErrors"));
import { unwrapMutation, isWriteRejected } from "@/lib/mutationResult";
import { unwrap } from "@/lib/supabaseResult";
import { isCancelledEntry, type SettledJob } from "@/lib/blockQuote";

export type { SettledJob };

/**
 * The raw result, `status` included: unwrap() copies it onto the error it
 * throws, and without it the read-retry policy cannot tell a refused read from
 * a failing server (Q1182, src/lib/queryRetry.ts).
 */
type BlockRows = { data: { blocker_id: string; blocked_id: string }[] | null; error: PostgrestError | null; status: number };
/**
 * How long a SUCCESSFUL read is reused. A signed-in boot mounts the dashboard
 * feed and the nav badge within a second of each other; sharing only while a
 * read was in flight was timing-dependent (prod-audit runs 36213595709 and
 * 36214629782 measured 1 and 2 boot reads for the same walk). Two seconds
 * covers the boot and nothing a person does.
 */
export const BLOCK_READ_REUSE_MS = 2_000;
/**
 * An in-flight read is joined only while it is younger than this. A request
 * that hangs (dropped connection) must not capture every later caller: past
 * this, the next caller asks afresh, exactly as it did before sharing existed
 * (found by the second lh-silent-failure review of Q330).
 */
export const BLOCK_READ_JOIN_MAX_MS = 10_000;
type HeldRead<T> = { read: Promise<T>; startedAt: number; settledAt: number | null };
type HeldReads<T> = Map<string, HeldRead<T>>;
const rowReads: HeldReads<BlockRows> = new Map();
/** The members the caller's lists hide (my_closed_chat_partners), held by the same rule. */
type HiddenIds = { data: string[] | null; error: PostgrestError | null; status: number };
const hiddenReads: HeldReads<HiddenIds> = new Map();

/**
 * The `user_blocks` rows `currentUserId` made (SEC-07, 12-25: the database shows a member only their own blocks, never
 * who blocked them; the filter still names both sides because the boot prefetch and older apps send the same request).
 * The raw `{ data, error }` result, read ONCE for everyone who asks within the same
 * moment (Q330): callers share an in-flight read, and a successful read is
 * reused for BLOCK_READ_REUSE_MS after it lands. It never outlives that:
 *   - a successful blockUser / unblockUser drops it at once, so the person
 *     who blocked never sees their own block late (found by the
 *     lh-silent-failure review of this change);
 *   - a failed read is never reused: the next caller asks again and gets its
 *     own error (getBlockedUserIds throws; the dashboard feed fails closed
 *     too, see Q573).
 * The one thing that can arrive up to 2 s later than before is a block made
 * by the OTHER person, well inside the time realtime takes to say so. A read
 * that hangs is joined for at most BLOCK_READ_JOIN_MAX_MS.
 */
function forgetBlockRead(userId: string): void {
  rowReads.delete(userId);
  hiddenReads.delete(userId);
}

function sharedRead<T extends { error: unknown }>(blockReads: HeldReads<T>, currentUserId: string, now: number, ask: () => PromiseLike<T>): Promise<T> {
  const held = blockReads.get(currentUserId);
  if (
    held &&
    (held.settledAt === null ? now - held.startedAt <= BLOCK_READ_JOIN_MAX_MS : now - held.settledAt <= BLOCK_READ_REUSE_MS)
  ) {
    return held.read;
  }
  const entry: HeldRead<T> = { read: Promise.resolve(null as unknown as T), startedAt: now, settledAt: null };
  entry.read = Promise.resolve(ask()).then(
      (res) => {
        // Only its OWN entry: after a block dropped it, a newer read may hold the slot.
        if (blockReads.get(currentUserId) === entry) {
          if (res.error) blockReads.delete(currentUserId);
          else entry.settledAt = Date.now();
        }
        return res;
      },
      (err: unknown) => {
        if (blockReads.get(currentUserId) === entry) blockReads.delete(currentUserId);
        throw err;
      },
    );
  blockReads.set(currentUserId, entry);
  return entry.read;
}

export function readUserBlockRows(currentUserId: string, now: number = Date.now()): Promise<BlockRows> {
  return sharedRead(rowReads, currentUserId, now, () =>
    supabase
      .from("user_blocks")
      .select("blocker_id, blocked_id")
      .or(`blocker_id.eq.${currentUserId},blocked_id.eq.${currentUserId}`)
      .then(({ data, error, status }) => ({ data, error, status })),
  );
}

/**
 * Every held block read, for every member, dropped. The admin previews call it when they open and when they close
 * (previewParts.ts forgetSharedReads): a read the preview answered from its sample must never be reused by the real
 * app, and a real read must never be drawn inside the preview.
 */
export function forgetAllBlockReads(): void {
  rowReads.clear();
  hiddenReads.clear();
}

/** Test-only. */
export function __resetBlockReadsForTests(): void {
  forgetAllBlockReads();
}

/**
 * The members this person's lists hide: everyone they blocked, and anyone they have messages with who blocked them, so
 * that chat closes on both sides. The server never says which of the two it is, when, or why (SEC-07, migration
 * 20261226052633), and names nobody they have not talked to: jobs and Declutter items across a block are hidden in the
 * database, so no list needs those names.
 */
export async function getBlockedUserIds(currentUserId: string): Promise<Set<string>> {
  let result: HiddenIds = await sharedRead(hiddenReads, currentUserId, Date.now(), () =>
    supabase.rpc("my_closed_chat_partners").then(({ data, error, status }) => ({ data, error, status })),
  );
  // Between this app's release and the database's: the rows, as before. A block then hides both sides there too.
  if (isMissingRpcNamed(result.error, "my_closed_chat_partners")) {
    const rows = await readUserBlockRows(currentUserId);
    result = { ...rows, data: rows.data?.map((r) => (r.blocker_id === currentUserId ? r.blocked_id : r.blocker_id)) ?? null };
  }

  // FAIL CLOSED. Returning an empty set on error reads as "nobody is blocked",
  // so a failed read silently un-blocks every harassment block the user has
  // set: blocked people reappear in the inbox, the nav badge, the applicant
  // list and the desktop rail. Throwing (unwrap) keeps the caller's error
  // path — and its existing loading/error UI — in charge of what to show.
  if (result.error) report(result.error, { severity: "warning", tags: { source: "userBlocks.getBlockedUserIds" } });
  return new Set(unwrap(result) ?? []);
}

/**
 * Quickly check if two specific users are blocked in either direction.
 */
export async function areUsersBlocked(userA: string, userB: string): Promise<boolean> {
  const { data, error } = await supabase.rpc("are_users_blocked", {
    _user_a: userA,
    _user_b: userB,
  });
  if (error) return false;
  return !!data;
}

/**
 * Block a user, settling any live shared job through the REAL cancellation
 * path — server-side, in a single transaction.
 *
 * This used to insert the block and then write `jobs` FROM THE BROWSER:
 * status='cancelled', cancellation_fee: 0, cancellation_fee_status: null, and
 * no call to the consequence ladder at all. The escrow was never actually at
 * risk — void-cancelled-payments recomputes the fee from budget/date_needed/
 * cancelled_at and ignores the persisted column — but the row lied to every
 * reader of it, and the reliability STRIKE was skipped outright, which made
 * "block the Helpr" a one-tap late cancel with no consequence.
 *
 * `block_user_and_settle` owns all of it now: same fee ladder, the other
 * party notified, the strike recorded through
 * apply_cancellation_violation_consequence.
 *
 * There is deliberately NO client-side fallback. A client-side cancel is the
 * exact thing being removed, so if the RPC is unavailable (PGRST202 during the
 * merge→deploy window) the block is reported as failed rather than half-done.
 */
export async function blockUser(
  blockerId: string,
  blockedId: string,
  reason?: string,
): Promise<{ ok: boolean; cancelledJobIds: string[]; settled: SettledJob[]; error?: string }> {
  // The server takes the blocker from auth.uid(), never from the client; the
  // id is used here only to drop this user's held block read.
  // `p_reason` is OMITTED rather than passed as null when blank. The SQL
  // declares `p_reason text DEFAULT NULL` and the body coalesces it to '', so
  // omitting is byte-for-byte the same call — and it is expressible in the
  // generated `Args` (`p_reason?: string`), which an explicit null is not.
  const { data, error } = await supabase.rpc("block_user_and_settle", {
    p_blocked: blockedId,
    p_reason: reason?.trim() || undefined,
  });

  if (error) {
    report(error, { severity: "warning", tags: { source: "userBlocks.blockUserAndSettle" } });
    await import("@/lib/i18n/enMessages");
    const message =
      isMissingRpcNamed(error, "block_user_and_settle")
        ? t("msg.blk.unavailable")
        // audit-1201 #193 (12-02): never the raw database text ("cannot execute INSERT in a read-only
        // transaction", a bare "not_authenticated"). An unmapped error gets the plain sentence; the raw
        // error is in report() above.
        : ((await lifecycleErrors())?.rpcErrorMessage("block_user_and_settle", error) ?? t("msg.blk.failed"));
    return { ok: false, cancelledJobIds: [], settled: [], error: message };
  }

  const settled = ((data as { settled?: SettledJob[] } | null)?.settled ?? []) as SettledJob[];
  // The blocked person reaches the blocker's list only through blocker_id, so
  // the blocker's read is the one that must not be joined (Q330 shared read).
  forgetBlockRead(blockerId);
  return { ok: true, cancelledJobIds: settled.filter(isCancelledEntry).map((s) => s.job_id), settled };
}

/**
 * Lift a block. Returns false — and reports — unless a row actually went away.
 *
 * The `.select("id")` is load-bearing. A DELETE matching zero rows is
 * `{ data: [], error: null }`, so `return !error` reported SUCCESS for a delete
 * RLS refused, or one whose ids no longer matched. For a harassment control
 * that is wrong in both directions at once: the caller drops the person off the
 * blocked list and tells the user they are reconnected, while the block is
 * still in force on the server and every list keeps filtering them out. Unlike
 * the `getBlockedUserIds` read above, there is no fail-closed reading of a
 * silent no-op here — it has to be observed.
 */
export async function unblockUser(blockerId: string, blockedId: string): Promise<boolean> {
  try {
    unwrapMutation(
      await supabase
        .from("user_blocks")
        .delete()
        .eq("blocker_id", blockerId)
        .eq("blocked_id", blockedId)
        .select("id"),
      { action: "unblock this person", context: { blockerId, blockedId } },
    );
    forgetBlockRead(blockerId);
    return true;
  } catch (err) {
    // unwrapMutation already reported the zero-row rejection; this covers the
    // transport / RLS error that unwrap() rethrows unreported.
    if (!isWriteRejected(err)) {
      report(err, { severity: "warning", tags: { source: "userBlocks.unblockUser" } });
    }
    return false;
  }
}
