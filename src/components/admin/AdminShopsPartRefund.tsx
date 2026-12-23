/**
 * SHO-301 (owner 2026-12-22): "Refund part…" on an order an admin is looking at (Admin > Shops orders and Find a shop
 * or order). The admin types the part of the item price to give back; shops_admin_refund_part_preview (20261223110909)
 * answers what the buyer gets with its share of the fee and the tax, and shop-checkout admin_partial_refund sends it.
 * An amount this order already gave back is the same refund again (a form opened anew after a dropped connection) until
 * the admin ticks that it is one more. After a part, all that is left of the item price can go back too.
 * The shop keeps the rest of its pay. Mounted only once the button is pressed, so a list of orders reads nothing extra.
 */
import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { adminRefundPart, type AdminPartReason } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { rpcErrorMessage } from "./adminRpcErrorCopy";
import { parseDollarsToCents } from "./adminShopsOrdersWords";

const REASONS: ReadonlyArray<{ value: AdminPartReason; label: string }> = [
  { value: "damaged", label: "Something came damaged" },
  { value: "missing", label: "Something was missing" },
  { value: "not_as_described", label: "Not as described" },
  { value: "late", label: "It was late" },
  { value: "other", label: "Something else" },
];

interface PartPreview {
  /** Why no part can go back on this order now, or null. */
  blocked: string | null;
  refund_cents: number;
  premium_cents: number;
  tax_cents: number;
  items_left_cents: number;
  /** How many refunds of exactly this amount the order already has, and when the newest was. */
  same_amount_count?: number;
  same_amount_at?: string | null;
}

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** null while the RPC is not deployed yet (PGRST202): the form then says so instead of sending blind. */
async function fetchPreview(orderId: string, itemsCents: number): Promise<PartPreview | null> {
  const { data, error } = await supabase.rpc("shops_admin_refund_part_preview", { p_order_id: orderId, p_items_cents: itemsCents });
  if (error && isMissingRpcNamed(error, "shops_admin_refund_part_preview")) return null;
  if (error) throw Object.assign(new Error(error.message), error, { userMessage: rpcErrorMessage("shops_admin_refund_part_preview", error) ?? undefined });
  return data as unknown as PartPreview;
}

export function PartRefund({ orderId, onDone }: { orderId: string; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  // What the last part refund did, kept on the order until the form is opened again.
  const [sent, setSent] = useState<string | null>(null);
  if (!open) {
    return (
      <>
        <Button type="button" size="sm" variant="outline" onClick={() => { setSent(null); setOpen(true); }}>Refund part…</Button>
        {sent && <p className="w-full text-sm text-foreground" role="status" data-testid="admin-shops-part-refund-sent">{sent}</p>}
      </>
    );
  }
  return <PartRefundForm orderId={orderId} onClose={() => setOpen(false)} onSent={(line) => { setSent(line); onDone?.(); setOpen(false); }} />;
}

function PartRefundForm({ orderId, onClose, onSent }: { orderId: string; onClose: () => void; onSent: (line: string) => void }) {
  const ids = useId();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState<AdminPartReason>("damaged");
  const [note, setNote] = useState("");
  // One id per refund: a second press, or a retry after a dropped connection, is the SAME refund on the server.
  const [requestId] = useState(() => crypto.randomUUID());
  // The count of same-amount refunds the admin ticked "one more" for: a newer one since then unticks it.
  const [onTopOf, setOnTopOf] = useState(0);
  const cents = parseDollarsToCents(amount);
  const preview = useQuery({
    queryKey: ["admin-shops-part-refund-preview", orderId, cents],
    queryFn: () => fetchPreview(orderId, cents as number),
    enabled: cents !== null,
    retry: false,
    // A form opened again must ask again: a saved answer would not know about the refund just made.
    gcTime: 0,
    meta: { persist: false },
  });
  const p = preview.data;
  const before = p?.blocked === null ? p.same_amount_count ?? 0 : 0;
  const more = before > 0 && onTopOf === before;
  const ready = cents !== null && !!p && p.blocked === null && note.trim().length > 0 && (before === 0 || more);
  const send = useMutation({
    mutationFn: () => adminRefundPart(orderId, cents ?? 0, reason, note.trim(), requestId, ...(more ? [onTopOf] : [])),
    onSuccess: (r) => {
      if (r.already) {
        onSent(`This order already had a refund for that amount: ${money(r.refundCents)} to the buyer.${r.pending ? " The card refund goes out in a few minutes." : ""} No second refund was made.`);
        return;
      }
      const from = r.shopShareFrom === "next_pay" ? " The shop’s share comes out of its next pay." : " The shop’s pay for this order is lower by its share.";
      onSent(`${r.pending ? "Saved. The card refund goes out in a few minutes" : "Refund sent"}: ${money(r.refundCents)} to the buyer.${from}`);
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  return (
    <form
      className="grid w-full gap-3 rounded-lg border border-border p-3 text-sm text-foreground sm:grid-cols-2"
      data-testid="admin-shops-part-refund"
      onSubmit={(e) => { e.preventDefault(); if (ready && !send.isPending) send.mutate(); }}
    >
      <div className="space-y-1">
        <Label htmlFor={`${ids}-amount`}>Item price to give back ($)</Label>
        <Input id={`${ids}-amount`} value={amount} inputMode="decimal" autoComplete="off" onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-reason`}>Why</Label>
        <Select value={reason} onValueChange={(v) => setReason(v as AdminPartReason)}>
          <SelectTrigger id={`${ids}-reason`}><SelectValue /></SelectTrigger>
          <SelectContent>
            {REASONS.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${ids}-note`}>Note for our records (required)</Label>
        <Textarea id={`${ids}-note`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="sm:col-span-2 text-muted-foreground" role="status" data-testid="admin-shops-part-refund-preview">
        {cents === null ? "Type an amount to see what the buyer gets back."
          : preview.isPending ? "Working it out…"
            : preview.isError ? shopsErrorMessage(preview.error)
              : p == null ? "This isn’t ready yet. Try again in a few minutes."
                : p.blocked !== null ? shopsErrorMessage(new Error(p.blocked))
                  : `Buyer gets ${money(p.refund_cents)} back: ${money(cents)} of the price, ${money(p.premium_cents)} of the fee and ${money(p.tax_cents)} of the tax. The shop is paid ${money(cents)} less.${p.items_left_cents > cents ? ` ${money(p.items_left_cents - cents)} of the item price is left after this.` : " That is all that is left of the item price."} The shop’s delivery price is not part of this.`}
      </p>
      {before > 0 && cents !== null && (
        <div className="space-y-2 sm:col-span-2" data-testid="admin-shops-part-refund-again">
          <p>
            {`This order already had ${before === 1 ? "a refund" : `${before} refunds`} of ${money(cents)} of the item price${p?.same_amount_at ? `, ${before === 1 ? "on" : "the last on"} ${new Date(p.same_amount_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}` : ""}. If you are trying again after a problem, it went through. Close this form.`}
          </p>
          <Label htmlFor={`${ids}-again`} className="flex min-h-11 items-center gap-2">
            <Checkbox id={`${ids}-again`} checked={more} onCheckedChange={(v) => setOnTopOf(v === true ? before : 0)} />
            This is one more refund, on top of that
          </Label>
        </div>
      )}
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="button" size="sm" variant="outline" disabled={send.isPending} onClick={onClose}>Close</Button>
        <Button type="submit" size="sm" disabled={!ready || send.isPending}>{send.isPending ? "Sending…" : "Refund this part"}</Button>
      </div>
    </form>
  );
}
