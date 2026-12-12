/**
 * Payouts and refunds HELD FOR REVIEW (20261019070737): rows declutter-money took out of every
 * queue because they will not pay themselves (rejected or unusable payout account, payee
 * deleted, mixed test and real parties, a banned payee, a data defect, or a transfer that may
 * already exist). Two actions, both synchronous and audited in SQL:
 *   "Release to automatic"  back to the queue; ALWAYS with the confirmation that Stripe shows no
 *                           transfer / refund made for this row outside the app.
 *   "Mark settled by hand"  terminal at once, with the Stripe id (tr_ / po_ for a payout, re_
 *                           for a refund) or "other: how it was paid", the amount and a note.
 *                           The SQL refuses an id already recorded on any money row in the app.
 * Each row shows the payee, their payout account, the amount, the Stripe group / payment, and
 * the ids OTHER rows of the same payee already recorded, so a sibling's transfer is not reused.
 * A Shops refund (20261019071055, held because a refund was made in Stripe on its order) is
 * settled only for its WHOLE amount (the amount is fixed here; the SQL refuses any other), and
 * the SQL refuses to release a Shops row while that Stripe refund stands.
 * Q1931 (20261102043754): a Declutter delivery payout or delivery-fee refund that used its 12 tries is listed
 * here too (gave_up), with only "Mark settled by hand": send it in Stripe, then record it.
 * Q2225: before confirming a settle, "Check this id in Stripe" reads a tr_ / po_ / re_ id through
 * admin-settle-ref-lookup (read-only, audited) and shows any warning (another destination, another
 * amount, reversed, failed, another payment or group, the other Stripe mode, not found). Warnings
 * never block: the admin may still confirm.
 */
import { useEffect, useState } from "react";
import { withoutTestPeople } from "@/components/admin/seedRows";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { AdminCard } from "@/components/admin/AdminViewShell";
import { formatPriceExact } from "@/lib/format";
import { rpcErrorMessage } from "@/components/admin/adminRpcErrorCopy";
import { adminSettleHeldShopRefund } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { copyToClipboard } from "@/lib/nativeShare";
import { HELD_FOR_REVIEW_ID, heldReasonWords } from "./heldReason";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

export type HeldRow = {
  kind: "declutter" | "helpr_task" | "shop" | "declutter_refund" | "delivery_refund" | "shop_refund" | "raise_refund" | "declutter_manager";
  id: string;
  payee_id: string | null;
  payee_account?: string | null;
  amount_cents: number;
  reason: string | null;
  held_at: string | null;
  stripe_group: string | null;
  sibling_refs?: Array<{ kind: string; id: string; ref: string; amount_cents: number }> | null;
  /** Q1931: a Declutter delivery row that used its 12 tries (still 'failed'): settled by hand only, never released. */
  gave_up?: boolean;
  /** DEC-301: the sale a held Declutter payout belongs to (declutter and declutter_manager rows only). */
  order_id?: string | null;
  items?: string | null;
};

const KIND_LABEL: Record<HeldRow["kind"], string> = {
  declutter: "Declutter seller payout",
  helpr_task: "Delivery Helpr payout",
  shop: "Shop payout",
  declutter_refund: "Declutter refund",
  delivery_refund: "Delivery-fee refund",
  shop_refund: "Shops refund",
  // Q1931: a delivery pay-raise refund that used its 12 tries (always gave_up; settled with a re_ id only).
  raise_refund: "Delivery pay-raise refund",
  // Manager mode (20261101234732): the manager's share of a Declutter sale, paid to the manager.
  declutter_manager: "Declutter manager share",
};

/** Settled only for the whole amount the row owes (the SQL CHECKs it too). */
const WHOLE_AMOUNT_ONLY: ReadonlySet<HeldRow["kind"]> = new Set(["shop_refund", "raise_refund"]);

async function fetchHeld(): Promise<HeldRow[]> {
  const { data, error } = await supabase.rpc("admin_payouts_held_for_review");
  if (error) throw Object.assign(new Error(error.message), { userMessage: rpcErrorMessage("admin_payouts_held_for_review", error) ?? undefined });
  // Only rows this card knows how to act on.
  const rows = ((Array.isArray(data) ? data : []) as unknown as HeldRow[]).filter((r) => r && r.kind in KIND_LABEL && typeof r.id === "string");
  // Owner 2026-11-04: a test account's held payout never shows on a real admin screen.
  return withoutTestPeople(rows, (r) => [r.payee_id]);
}

/** Payee names for the held rows (AUD31-43: a bare user id told the admin nothing). A failed read shows the ids alone. */
async function fetchPayeeNames(ids: string[]): Promise<Record<string, string>> {
  if (ids.length === 0) return {};
  // unwrap keeps the HTTP status the retry policy reads (src/lib/queryRetry.ts).
  const data = unwrap(await supabase.from("profiles").select("user_id, full_name").in("user_id", ids));
  const out: Record<string, string> = {};
  for (const p of (data ?? []) as Array<{ user_id: string; full_name: string | null }>) {
    if (p.full_name?.trim()) out[p.user_id] = p.full_name.trim();
  }
  return out;
}

const money = (cents: number) => `$${formatPriceExact(cents / 100)}`;

/** DEC-301: "Oak chair · order 1a2b3c4d…" with a link to the admin order view; null when the row names no sale. */
function SaleLine({ row }: { row: HeldRow }) {
  if (!row.order_id) return null;
  return (
    <p className="text-ds-11 text-muted-foreground break-words" data-testid="held-sale">
      {row.items ? `${row.items} · ` : ""}
      <a href={`/admin?view=declutter&find=${encodeURIComponent(row.order_id)}`} className="link-standard">order {row.order_id.slice(0, 8)}…</a>
    </p>
  );
}

/** DEC-601: the payee's name links to their admin page; the raw id sits behind a copy button. */
function PayeeLine({ row, name, loading }: { row: HeldRow; name: string | undefined; loading: boolean }) {
  if (!row.payee_id) return <p className="text-ds-11 text-muted-foreground">Payee deleted · payout account {row.payee_account ?? "none"}</p>;
  const id = row.payee_id;
  const shown = name ?? (loading ? "Loading name…" : "Name not on file");
  return (
    <p className="text-ds-11 text-muted-foreground">
      Payee <a href={`/admin?view=people&user=${encodeURIComponent(id)}`} className="link-standard">{shown}</a>
      {" "}<InlineTextButton onClick={async () => { toast((await copyToClipboard(id)) ? "Payee id copied." : "Couldn't copy. Try again."); }}>Copy id</InlineTextButton>
      {" "}· payout account {row.payee_account ?? "none"}
    </p>
  );
}

type Draft = { row: HeldRow; action: "release" | "settle"; note: string; ref: string; amount: string; confirmed: boolean };

/** Q2225: what admin-settle-ref-lookup answered for the id typed (null until asked). */
type RefCheck =
  | { state: "checking" }
  | { state: "done"; warnings: Array<{ code: string; text: string }> }
  | { state: "error"; text: string };

const LOOKUP_REF = /^\s*(tr|po|re)_[A-Za-z0-9]{6,}\s*$/;

/** "12.34" -> 1234; anything else -> null. */
function toCents(v: string): number | null {
  const m = /^\s*(\d+)(?:\.(\d{1,2}))?\s*$/.exec(v);
  if (!m) return null;
  return Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0"));
}

export function HeldForReview() {
  const qc = useQueryClient();
  const { data: rows, isLoading, error } = useQuery({ queryKey: ["admin", "payouts-held-for-review"], queryFn: fetchHeld });
  // SHO-456: a link from the Shops queue lands here; the list loads after the page, so jump once it has.
  useEffect(() => {
    if (!isLoading && window.location.hash === `#${HELD_FOR_REVIEW_ID}`) {
      document.getElementById(HELD_FOR_REVIEW_ID)?.scrollIntoView({ block: "start" });
    }
  }, [isLoading]);
  const payeeIds = Array.from(new Set((rows ?? []).map((r) => r.payee_id).filter((v): v is string => !!v))).sort();
  const { data: names, isLoading: namesLoading } = useQuery({
    queryKey: ["admin", "payouts-held-for-review", "payee-names", payeeIds],
    queryFn: () => fetchPayeeNames(payeeIds),
    enabled: payeeIds.length > 0,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [refCheck, setRefCheck] = useState<RefCheck | null>(null);

  const checkRef = async (d: Draft) => {
    setRefCheck({ state: "checking" });
    const cents = toCents(d.amount);
    const { data, error: err } = await supabase.functions.invoke("admin-settle-ref-lookup", {
      body: { kind: d.row.kind, id: d.row.id, ref: d.ref.trim(), ...(cents && cents > 0 ? { amount_cents: cents } : {}) },
    });
    const warnings = (data as { warnings?: Array<{ code: string; text: string }> } | null)?.warnings;
    if (err || !Array.isArray(warnings)) {
      setRefCheck({ state: "error", text: "Couldn't check this id in Stripe. Check it by hand before you confirm." });
      return;
    }
    setRefCheck({ state: "done", warnings });
  };

  const submit = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      // A Shops refund settled with a Stripe refund id is checked WITH Stripe first (shop-checkout); the RPC takes only "other: ...".
      if (draft.action === "settle" && draft.row.kind === "shop_refund" && !/^\s*other:/i.test(draft.ref)) {
        try {
          await adminSettleHeldShopRefund(draft.row.id, draft.ref.trim(), draft.note);
        } catch (e) {
          toast.error(shopsErrorMessage(e));
          return;
        }
        toast.success("Marked settled by hand.");
        setDraft(null);
        await qc.invalidateQueries({ queryKey: ["admin", "payouts-held-for-review"] });
        return;
      }
      const { error: err } = draft.action === "release"
        ? await supabase.rpc("admin_payout_release",
          { p_kind: draft.row.kind, p_id: draft.row.id, p_note: draft.note, p_confirm_no_transfer: draft.confirmed })
        : await supabase.rpc("admin_payout_settle_by_hand",
          { p_kind: draft.row.kind, p_id: draft.row.id, p_ref: draft.ref, p_amount_cents: toCents(draft.amount) ?? 0, p_note: draft.note });
      if (err) {
        toast.error(
          (draft.action === "release" ? rpcErrorMessage("admin_payout_release", err) : rpcErrorMessage("admin_payout_settle_by_hand", err))
            ?? "That didn't go through. Try again.",
        );
        return;
      }
      toast.success(draft.action === "release" ? "Released to the automatic queue." : "Marked settled by hand.");
      setDraft(null);
      await qc.invalidateQueries({ queryKey: ["admin", "payouts-held-for-review"] });
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = (d: Draft) => !busy && !!d.note.trim() && (d.action === "release"
    ? d.confirmed
    : !!d.ref.trim() && (toCents(d.amount) ?? 0) > 0 && d.confirmed);

  return (
    <AdminCard id={HELD_FOR_REVIEW_ID} title="Held for review"
      subtitle="These won't pay themselves. Check Stripe first. Release one once the cause is fixed, or pay it by hand and mark it settled.">
      {/* FTUD-299: what "check Stripe" means, in two steps, with the page to open. */}
      <div className="space-y-0.5 text-ds-11 text-muted-foreground" data-testid="held-howto">
        <p>1. Open <a href="https://dashboard.stripe.com/connect/transfers" target="_blank" rel="noreferrer" className="link-standard">Transfers in Stripe</a> and search the payee's email or the amount to see if this money already went out.</p>
        <p>2. Nothing there: fix the reason below, then tap Release to automatic. Already sent: tap Mark settled by hand and paste its id (it starts with tr_).</p>
      </div>
      {isLoading && <p className="text-ds-11 text-muted-foreground" data-testid="held-loading">Loading…</p>}
      {error && <p className="text-ds-11 text-destructive-ink" role="alert">{(error as { userMessage?: string }).userMessage ?? "Couldn't load the held payouts."}</p>}
      {!isLoading && !error && (rows ?? []).length === 0 && <p className="text-ds-11 text-muted-foreground">Nothing is held for review.</p>}
      <ul className="mt-2 space-y-2">
        {(rows ?? []).map((r) => (
          <li key={`${r.kind}-${r.id}`} className="rounded-xl border border-border p-3 text-ds-13" data-testid="held-row">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{KIND_LABEL[r.kind]} · {money(r.amount_cents)}</span>
              <span className="text-ds-11 text-muted-foreground">{r.stripe_group ?? "no Stripe group"}</span>
            </div>
            <SaleLine row={r} />
            <PayeeLine row={r} name={r.payee_id ? names?.[r.payee_id] : undefined} loading={namesLoading} />
            <p className="text-ds-11 text-muted-foreground break-words">{heldReasonWords(r.reason)}</p>
            {(r.sibling_refs ?? []).length > 0 && (
              <p className="text-ds-11" data-testid="held-siblings">
                Already used by this payee's other payouts (never reuse): {(r.sibling_refs ?? []).map((s) => `${s.ref} (${money(s.amount_cents)})`).join(", ")}
              </p>
            )}
            <div className="mt-1 flex flex-wrap gap-2">
              {!r.gave_up && (
                <Button size="sm" variant="outline" onClick={() => setDraft({ row: r, action: "release", note: "", ref: "", amount: "", confirmed: false })}>Release to automatic</Button>
              )}
              <Button size="sm" variant="outline"
                onClick={() => { setRefCheck(null); setDraft({ row: r, action: "settle", note: "", ref: "", amount: (r.amount_cents / 100).toFixed(2), confirmed: false }); }}>
                Mark settled by hand
              </Button>
            </div>
            {draft && draft.row.id === r.id && draft.row.kind === r.kind && (
              <div className="mt-2 space-y-2">
                {draft.action === "settle" && (
                  <>
                    <Input aria-label="Stripe id" placeholder={r.kind === "raise_refund" ? "re_..." : r.kind.endsWith("refund") ? "re_... or other: how it was refunded" : "tr_... / po_... or other: how it was paid"}
                      value={draft.ref} onChange={(e) => { setRefCheck(null); setDraft({ ...draft, ref: e.target.value }); }} />
                    {LOOKUP_REF.test(draft.ref) && (
                      <div className="space-y-1">
                        <Button size="sm" variant="outline" disabled={refCheck?.state === "checking"} onClick={() => checkRef(draft)}>
                          {refCheck?.state === "checking" ? "Checking…" : "Check this id in Stripe"}
                        </Button>
                        {refCheck?.state === "done" && refCheck.warnings.length === 0 && (
                          <p className="text-ds-11 text-muted-foreground" data-testid="settle-ref-ok">Stripe shows this id matches the row.</p>
                        )}
                        {refCheck?.state === "done" && refCheck.warnings.length > 0 && (
                          <ul className="list-disc pl-4 text-ds-11 text-destructive-ink" role="alert" data-testid="settle-ref-warnings">
                            {refCheck.warnings.map((w) => <li key={w.code}>{w.text}</li>)}
                          </ul>
                        )}
                        {refCheck?.state === "error" && (
                          <p className="text-ds-11 text-destructive-ink" role="alert">{refCheck.text}</p>
                        )}
                      </div>
                    )}
                    <Input aria-label="Amount" inputMode="decimal" value={draft.amount} readOnly={WHOLE_AMOUNT_ONLY.has(r.kind)}
                      onChange={(e) => setDraft({ ...draft, amount: e.target.value })} />
                    {WHOLE_AMOUNT_ONLY.has(r.kind) && (
                      <p className="text-ds-11 text-muted-foreground">This refund is settled only for its whole amount.</p>
                    )}
                  </>
                )}
                <Textarea aria-label="Note" placeholder="Why" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
                <label className="flex min-h-11 items-start gap-2 text-ds-11">
                  <input type="checkbox" className="h-[18px] w-[18px] min-h-0 min-w-0 shrink-0" style={{ accentColor: "hsl(var(--primary))" }} checked={draft.confirmed} onChange={(e) => setDraft({ ...draft, confirmed: e.target.checked })} />
                  {draft.action === "release"
                    ? "I confirmed in Stripe that no transfer or refund for this row was made outside the app"
                    : "I checked this Stripe id (or payment) is for this row: the right payee and amount"}
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
                  <Button size="sm" disabled={!canSubmit(draft)} onClick={submit}>
                    {draft.action === "release" ? "Release" : "Mark settled"}
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </AdminCard>
  );
}
