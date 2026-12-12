import { useState, type ReactNode } from "react";
import { withoutTestPeople } from "@/components/admin/seedRows";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useFeature } from "@/hooks/useFeature";
import { usePayoutSetupPaused } from "@/hooks/usePayoutSetupPaused";
import { unwrap } from "@/lib/supabaseResult";
import { endSentence } from "@/lib/utils";
import { userFacingError } from "@/lib/userFacingError";
import { searchDeclutterOrders, type AdminDeclutterOrder } from "@/lib/declutter/adminOrders";
import { offerCentsFromInput } from "@/lib/declutter/refundRequests";
import { formatPrice } from "@/lib/declutter/distance";
import { ADMIN_DELETED_ACCOUNT_LABEL } from "@/lib/deletedPerson";
import { rpcErrorMessage } from "@/components/admin/adminRpcErrorCopy";
import { AdminCard } from "../AdminViewShell";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { report } from "@/lib/errorLogger";
import { fetchClaimableOrders, uspsTrackingUrl } from "@/lib/declutter/adminShipping";

/**
 * Declutter shipping, the admin's hand steps (owner 11-03: the rest of a carrier claim reaches the seller BY AN ADMIN
 * BY HAND, never automatically). Shown only while declutter_shipping is on for this admin; every RPC also checks
 * the switch and the admin role itself, and writes admin_audit_log.
 *  - Record a carrier claim (declutter_admin_record_ship_claim, 20261103210119): the claim first pays what the seller
 *    still owes on that order; the rest is due to the seller.
 *  - To send by hand (declutter_admin_ship_claims_due / declutter_admin_mark_ship_claim_sent, 20261103214253):
 *    "Send $X to <seller> by hand", then "Mark sent" with the transfer id or check number. Nothing here moves money.
 *  - Ask for the item back (declutter_admin_request_return_label, 20261103212046): a return label for an order
 *    refunded as damaged or not as described; the buyer prints it from their order (ReturnLabelPanel).
 * Guard: src/components/admin/settings/DeclutterShippingClaimsCard.test.tsx.
 */
type ClaimDue = { claim_id: string; order_id: string; seller_id: string; claim_ref: string; seller_due_cents: number; created_at: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_ORDER_ID = /^(?:HLP-)?([0-9a-f]{8})$/i;
const ORDER_ID_HELP = "Paste the order id, or the first 8 characters of it. Find an order shows it, with Copy order id.";
const looksLikeOrderId = (raw: string) => UUID.test(raw.trim()) || SHORT_ORDER_ID.test(raw.trim());

/**
 * DEC-603: the forms took only the full id, but every admin screen shows 8 characters. A full id passes through; the
 * 8-character reference is looked up (admin read) and used only when it matches exactly one order. Null = no single match.
 */
export async function resolveOrderId(raw: string): Promise<string | null> {
  const id = raw.trim();
  if (UUID.test(id)) return id;
  const short = SHORT_ORDER_ID.exec(id)?.[1]?.toLowerCase();
  if (!short) return null;
  const rows = (await searchDeclutterOrders(short, true)) ?? [];
  const hits = rows.filter((r) => r.order_id.toLowerCase().startsWith(short));
  return hits.length === 1 ? hits[0].order_id : null;
}
const DUE_KEY = ["admin", "declutter-ship-claims-due"] as const;

async function fetchClaimsDue(includeTest = false): Promise<{ rows: ClaimDue[]; names: Record<string, string>; accounts: Record<string, string> }> {
  const res = await supabase.rpc("declutter_admin_ship_claims_due");
  let rows: ClaimDue[];
  try {
    rows = (unwrap(res) ?? []) as ClaimDue[];
  } catch (thrown) {
    const words = rpcErrorMessage("declutter_admin_ship_claims_due", thrown);
    if (words && thrown instanceof Error && Object.isExtensible(thrown)) Object.assign(thrown, { userMessage: words });
    throw thrown;
  }
  // Owner 2026-11-04: a test seller's claim never shows on a real admin screen. FTUD-207/218: the page's one
  // "Show test accounts on this page" switch brings them back, like every other Declutter card.
  if (!includeTest) rows = await withoutTestPeople(rows, (r) => [r.seller_id]);
  const ids = [...new Set(rows.map((r) => r.seller_id).filter(Boolean))];
  if (ids.length === 0) return { rows, names: {}, accounts: {} };
  const profs = unwrap(await supabase.from("profiles").select("user_id, full_name").in("user_id", ids)) ?? [];
  const names: Record<string, string> = {};
  for (const p of profs as { user_id: string; full_name: string | null }[]) if (p.full_name) names[p.user_id] = p.full_name;
  // FTUD-61: each seller's Stripe payout account, for the "Open their payout account" link. Read on its own, so a refused
  // read only drops the link (the row still says to find them in Stripe), never the list.
  const accounts: Record<string, string> = {};
  const acc = await supabase.from("profiles").select("user_id, stripe_account_id").in("user_id", ids);
  if (acc.error) report(acc.error, { tags: { source: "DeclutterShippingClaimsCard.accounts" } });
  for (const p of (acc.data ?? []) as { user_id: string; stripe_account_id: string | null }[]) if (p.stripe_account_id) accounts[p.user_id] = p.stripe_account_id;
  return { rows, names, accounts };
}

const FAILED = "That didn't go through. Try again.";

/**
 * FTUD-213 (12-11): Record a claim and Request a return label acted on one tap, with boxes that had no label. Each box
 * has a visible label now, and the button first shows the order (item, buyer, seller) and asks to confirm, with the
 * dollars, before anything is saved. UI only: the RPCs are unchanged.
 */
type Preview = { id: string; order: AdminDeclutterOrder | null };

async function previewOrder(raw: string): Promise<Preview | null> {
  const id = await resolveOrderId(raw).catch(() => null);
  if (!id) return null;
  const rows = await searchDeclutterOrders(id.slice(0, 8), true).catch(() => null);
  return { id, order: (rows ?? []).find((r) => r.order_id === id) ?? null };
}

function OrderPreview({ p, ask, busy, confirmLabel, onConfirm, onCancel }: {
  p: Preview; ask: string; busy: boolean; confirmLabel: string; onConfirm: () => void; onCancel: () => void;
}) {
  return (
    <div className="space-y-2 rounded-ds-sm border border-border p-3" data-order-preview={p.id}>
      {p.order ? (
        <p className="text-ds-13 [overflow-wrap:anywhere]">
          {p.order.items}. Buyer: {endSentence(p.order.buyer_name ?? ADMIN_DELETED_ACCOUNT_LABEL)} Seller: {endSentence(p.order.seller_name ?? ADMIN_DELETED_ACCOUNT_LABEL)} Order {p.id.slice(0, 8)}.
        </p>
      ) : (
        <p className="text-ds-13">We couldn't show order {p.id.slice(0, 8)} here. Check it in Find an order before you confirm.</p>
      )}
      <p className="text-ds-13 font-medium">{ask}</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" disabled={busy} onClick={onCancel}>Cancel</Button>
        <Button size="sm" disabled={busy} onClick={onConfirm}>{confirmLabel}</Button>
      </div>
    </div>
  );
}

function Field({ htmlFor, label, children }: { htmlFor: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-ds-12 font-medium">{label}</label>
      {children}
    </div>
  );
}

export function DeclutterShippingClaimsCard({ includeTest = false }: { includeTest?: boolean } = {}) {
  const on = useFeature("declutter_shipping");
  // FTUD-61: "Record claim" on a listed order fills the form below with it.
  const [claimFor, setClaimFor] = useState<{ orderId: string; n: number } | null>(null);
  if (!on) return null;
  return (
    <AdminCard title="Shipping claims and returns" subtitle="Carrier claims are sent to the seller by hand. Nothing here moves money by itself.">
      <div className="space-y-6">
        <ClaimsDue includeTest={includeTest} />
        <ClaimableOrders onPick={(orderId) => setClaimFor((c) => ({ orderId, n: (c?.n ?? 0) + 1 }))} />
        <RecordClaim key={claimFor?.n ?? 0} initialOrderId={claimFor?.orderId ?? ""} />
        <ReturnLabelRequest />
      </div>
    </AdminCard>
  );
}

function ClaimsDue({ includeTest }: { includeTest: boolean }) {
  // While payout setup is paused (switch payout_setup) no seller can add a bank, so "message them to add a bank" can't happen.
  const setupPaused = usePayoutSetupPaused();
  const due = useQuery({ queryKey: [...DUE_KEY, includeTest ? "with-test" : "real-only"], queryFn: () => fetchClaimsDue(includeTest) });
  const qc = useQueryClient();
  const [marking, setMarking] = useState<string | null>(null);
  const [ref, setRef] = useState("");
  const [saving, setSaving] = useState(false);

  const markSent = async (claimId: string) => {
    const sent = ref.trim();
    if (!sent) {
      toast.error("Say how you sent it: the transfer id or check number.");
      return;
    }
    setSaving(true);
    const { data, error } = await supabase.rpc("declutter_admin_mark_ship_claim_sent", { p_claim_id: claimId, p_sent_ref: sent });
    setSaving(false);
    if (error) {
      toast.error(rpcErrorMessage("declutter_admin_mark_ship_claim_sent", error) ?? userFacingError(error, FAILED));
      return;
    }
    const result = (data as { result?: string } | null)?.result;
    if (result !== "sent" && result !== "already_sent") {
      toast.error(FAILED);
      return;
    }
    toast("Marked sent. The seller was told.");
    setMarking(null);
    setRef("");
    void qc.invalidateQueries({ queryKey: DUE_KEY });
  };

  return (
    <section className="space-y-2" data-testid="ship-claims-due">
      <h3 className="text-ds-14 font-semibold">To send by hand</h3>
      {due.isPending ? (
        <p className="text-ds-13 text-muted-foreground">Loading…</p>
      ) : due.isError ? (
        <>
          <ReportErrorScreen source="DeclutterShippingClaimsCard" title="Couldn't load the claims to send." />
          <p className="text-ds-13 text-destructive-ink" role="alert">
            Couldn't load the claims to send. {(due.error as { userMessage?: string }).userMessage ?? ""}
          </p>
        </>
      ) : due.data.rows.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">Nothing to send. Every recorded claim is settled.</p>
      ) : (
        due.data.rows.map((c) => (
          <div key={c.claim_id} className="rounded-ds-sm border border-border p-3 space-y-2" data-claim-due={c.claim_id}>
            <p className="text-ds-14 font-medium [overflow-wrap:anywhere]">
              Send {formatPrice(c.seller_due_cents)} to {due.data.names[c.seller_id] ?? ADMIN_DELETED_ACCOUNT_LABEL} by hand
            </p>
            <p className="text-ds-12 text-muted-foreground [overflow-wrap:anywhere]">
              Claim {c.claim_ref} · order {c.order_id.slice(0, 8)} · recorded {new Date(c.created_at).toLocaleDateString()}
            </p>
            {due.data.names[c.seller_id] ? (
              <div className="text-ds-12 space-y-1" data-send-how="">
                <p className="font-medium">How to send it</p>
                <ol className="list-decimal space-y-0.5 pl-5">
                  <li>
                    Open their payout account in Stripe:{" "}
                    {due.data.accounts[c.seller_id] ? (
                      <a href={`https://dashboard.stripe.com/connect/accounts/${encodeURIComponent(due.data.accounts[c.seller_id])}`} target="_blank" rel="noopener noreferrer" className="link-standard" data-payout-account-link="">
                        {due.data.names[c.seller_id]}'s Stripe account
                      </a>
                    ) : (
                      <span>search Stripe Connect for {endSentence(due.data.names[c.seller_id])} {setupPaused
                        ? "They haven't set up payouts yet, and payout setup is paused for everyone, so this can't be sent until it opens again."
                        : "They haven't set up payouts yet, so message them to add a bank first."}</span>
                    )}
                  </li>
                  <li>Send a transfer of {formatPrice(c.seller_due_cents)} to that account from the Louisiana Helpr balance.</li>
                  <li>Copy the transfer id (it starts with tr_), tap Mark sent and paste it. The seller is told.</li>
                </ol>
              </div>
            ) : (
              <p className="text-ds-12" data-send-deleted="">
                This seller deleted their account, so there's nowhere to send it. Tap Mark sent and write "Seller deleted their account" so it leaves this list.
              </p>
            )}
            {marking === c.claim_id ? (
              <div className="space-y-2">
                <Input aria-label="Transfer id or check number" placeholder="Transfer id or check number" value={ref} maxLength={200} onChange={(e) => setRef(e.target.value)} />
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm" disabled={saving} onClick={() => setMarking(null)}>Cancel</Button>
                  <Button size="sm" disabled={saving} onClick={() => void markSent(c.claim_id)}>Mark sent</Button>
                </div>
              </div>
            ) : (
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => { setMarking(c.claim_id); setRef(""); }}>Mark sent</Button>
              </div>
            )}
          </div>
        ))
      )}
    </section>
  );
}

const CLAIMABLE_KEY = ["admin", "declutter-claimable-orders"] as const;
const PROBLEM_WORDS: Record<string, string> = { not_received: "Lost in the mail", damaged: "Damaged", not_as_described: "Not as described" };

/**
 * FTUD-61: the shipped orders refunded as lost or damaged with no claim recorded yet (declutter_admin_claimable_orders,
 * the same rule the record RPC applies; test sellers left out), each with "Record claim", plus where to file the claim.
 */
function ClaimableOrders({ onPick }: { onPick: (orderId: string) => void }) {
  const list = useQuery({ queryKey: CLAIMABLE_KEY, queryFn: () => fetchClaimableOrders(false) });
  // Before the read is on the server the section stays hidden.
  if (list.data === null) return null;
  return (
    <section className="space-y-2" data-testid="ship-claimable-orders">
      <h3 className="text-ds-14 font-semibold">Lost or damaged, no claim yet</h3>
      <p className="text-ds-12 text-muted-foreground">
        File the claim first: sign in to EasyPost at easypost.com, find the shipment by its tracking code and file a claim there. When the carrier pays it, tap Record claim and enter the claim number and amount.
      </p>
      {list.isPending ? (
        <p className="text-ds-13 text-muted-foreground">Loading…</p>
      ) : list.isError ? (
        <p className="text-ds-13 text-destructive-ink" role="alert">Couldn't load these orders. {(list.error as { userMessage?: string }).userMessage ?? ""}</p>
      ) : list.data.length === 0 ? (
        <p className="text-ds-13 text-muted-foreground">No shipped orders are waiting for a claim.</p>
      ) : (
        <ul className="space-y-2">
          {list.data.map((o) => (
            <li key={o.order_id} className="rounded-ds-sm border border-border p-3 space-y-1" data-claimable-order={o.order_id}>
              <p className="text-ds-14 font-medium [overflow-wrap:anywhere]">{o.items}</p>
              <p className="text-ds-12 text-muted-foreground [overflow-wrap:anywhere]">
                {PROBLEM_WORDS[o.problem_reason ?? ""] ?? "Refunded"} · {formatPrice(o.total_cents)} · seller {o.seller_name ?? ADMIN_DELETED_ACCOUNT_LABEL} · order {o.order_id.slice(0, 8)}
                {o.refunded_at ? ` · refunded ${new Date(o.refunded_at).toLocaleDateString()}` : ""}
              </p>
              {o.tracking_code ? (
                <p className="text-ds-12">Tracking: <a href={uspsTrackingUrl(o.tracking_code)} target="_blank" rel="noopener noreferrer" className="link-standard break-all">{o.tracking_code}</a></p>
              ) : null}
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => onPick(o.order_id)}>Record claim</Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function RecordClaim({ initialOrderId = "" }: { initialOrderId?: string }) {
  const qc = useQueryClient();
  const [orderId, setOrderId] = useState(initialOrderId);
  const [claimRef, setClaimRef] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const cents = offerCentsFromInput(amount);

  const check = async () => {
    if (!looksLikeOrderId(orderId)) return void toast.error(ORDER_ID_HELP);
    if (!claimRef.trim()) return void toast.error("Enter the claim number from the carrier.");
    if (cents == null) return void toast.error("Enter the amount the claim paid, above $0.");
    if (!note.trim()) return void toast.error("Say what the claim was for.");
    setSaving(true);
    const p = await previewOrder(orderId);
    setSaving(false);
    if (!p) return void toast.error("No single order starts with that. Check it in Find an order.");
    setPreview(p);
  };

  const record = async () => {
    if (!preview || cents == null) return;
    const id = preview.id;
    setSaving(true);
    const { data, error } = await supabase.rpc("declutter_admin_record_ship_claim", { p_order_id: id, p_claim_ref: claimRef.trim(), p_amount_cents: cents, p_note: note.trim() });
    setSaving(false);
    if (error) {
      toast.error(rpcErrorMessage("declutter_admin_record_ship_claim", error) ?? userFacingError(error, FAILED));
      return;
    }
    const r = data as { result?: string; debt_paid_cents?: number; seller_due_cents?: number } | null;
    if (r?.result !== "recorded" && r?.result !== "already_recorded") {
      toast.error(FAILED);
      return;
    }
    const owedPaid = r.debt_paid_cents ?? 0;
    const due = r.seller_due_cents ?? 0;
    const first = r.result === "already_recorded" ? "This claim was already recorded." : "Claim recorded.";
    const paid = owedPaid > 0 ? ` ${formatPrice(owedPaid)} paid what the seller owed on this order.` : "";
    const rest = due > 0 ? ` Send ${formatPrice(due)} to the seller by hand (listed above).` : " Nothing is left to send.";
    toast(`${first}${paid}${rest}`);
    setPreview(null);
    setOrderId(""); setClaimRef(""); setAmount(""); setNote("");
    void qc.invalidateQueries({ queryKey: DUE_KEY });
    void qc.invalidateQueries({ queryKey: CLAIMABLE_KEY });
  };

  return (
    <section className="space-y-2" data-testid="ship-claim-record">
      <h3 className="text-ds-14 font-semibold">Record a carrier claim</h3>
      <p className="text-ds-12 text-muted-foreground">For a shipped order refunded as lost or broken in the mail, once the carrier pays the claim. Pick one from the list above, or paste its order id.</p>
      <Field htmlFor="dcl-claim-order" label="Order id"><Input id="dcl-claim-order" placeholder="Order id or its first 8 characters" value={orderId} onChange={(e) => { setOrderId(e.target.value); setPreview(null); }} /></Field>
      <Field htmlFor="dcl-claim-ref" label="Claim number"><Input id="dcl-claim-ref" placeholder="From the carrier" value={claimRef} maxLength={200} onChange={(e) => setClaimRef(e.target.value)} /></Field>
      <Field htmlFor="dcl-claim-amount" label="Amount the claim paid"><Input id="dcl-claim-amount" placeholder="Like 24.50" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setPreview(null); }} /></Field>
      <Field htmlFor="dcl-claim-note" label="What the claim was for"><Textarea id="dcl-claim-note" placeholder="Like: lamp broken in the mail" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="text-ds-13 resize-none" /></Field>
      {preview && cents != null ? (
        <OrderPreview p={preview} busy={saving} ask={`Record a ${formatPrice(cents)} claim on this order? It first pays what the seller owes on it; the rest is sent to them by hand.`}
          confirmLabel={`Record ${formatPrice(cents)}`} onConfirm={() => void record()} onCancel={() => setPreview(null)} />
      ) : (
        <div className="flex justify-end">
          <Button size="sm" disabled={saving} onClick={() => void check()}>Record claim</Button>
        </div>
      )}
    </section>
  );
}

function ReturnLabelRequest() {
  const [orderId, setOrderId] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const [preview, setPreview] = useState<Preview | null>(null);

  const check = async () => {
    if (!looksLikeOrderId(orderId)) return void toast.error(ORDER_ID_HELP);
    if (!note.trim()) return void toast.error("Say why the item should come back.");
    setSaving(true);
    const p = await previewOrder(orderId);
    setSaving(false);
    if (!p) return void toast.error("No single order starts with that. Check it in Find an order.");
    setPreview(p);
  };

  const ask = async () => {
    if (!preview) return;
    const id = preview.id;
    setSaving(true);
    const { data, error } = await supabase.rpc("declutter_admin_request_return_label", { p_order_id: id, p_note: note.trim() });
    setSaving(false);
    if (error) {
      toast.error(rpcErrorMessage("declutter_admin_request_return_label", error) ?? userFacingError(error, FAILED));
      return;
    }
    const r = data as { result?: string; state?: string } | null;
    if (r?.result === "requested") {
      toast("Return label asked for. The buyer is told when it's ready to print.");
    } else if (r?.result === "already_requested") {
      toast(r.state === "failed" ? "A return label was already asked for and couldn't be made. Arrange this return by hand." : "A return label was already asked for on this order.");
    } else {
      toast.error(FAILED);
      return;
    }
    setPreview(null);
    setOrderId(""); setNote("");
  };

  return (
    <section className="space-y-2" data-testid="return-label-request">
      <h3 className="text-ds-14 font-semibold">Request a return label</h3>
      <p className="text-ds-12 text-muted-foreground">For a delivered order refunded as damaged or not as described. The seller pays for the label; the buyer prints it from their order.</p>
      <Field htmlFor="dcl-return-order" label="Order id for the return"><Input id="dcl-return-order" placeholder="Order id or its first 8 characters" value={orderId} onChange={(e) => { setOrderId(e.target.value); setPreview(null); }} /></Field>
      <Field htmlFor="dcl-return-note" label="Why the item should come back"><Textarea id="dcl-return-note" placeholder="Like: not as described" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className="text-ds-13 resize-none" /></Field>
      {preview ? (
        <OrderPreview p={preview} busy={saving} ask="Ask for a return label on this order? The seller pays for the label, and the buyer is told when it's ready to print."
          confirmLabel="Yes, ask for the label" onConfirm={() => void ask()} onCancel={() => setPreview(null)} />
      ) : (
        <div className="flex justify-end">
          <Button size="sm" disabled={saving} onClick={() => void check()}>Request a return label</Button>
        </div>
      )}
    </section>
  );
}
