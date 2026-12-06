/**
 * SHO-298 (fix queue 1203, Q2-05): the refund tools of Admin > Shops orders, kept here so the screen stays under the
 * component size line.
 *
 *   OrderIdTools      the FULL order id (never an 8-character piece) with Copy, and "Record a Stripe refund for this
 *                     order", which fills the hand-refund form below with this order's id.
 *   RecordHandRefund  shop-checkout admin_record_hand_refund (moved here unchanged but for the prefilled order id).
 *   useRefundPreview  shops_admin_refund_preview (20261206202338): what each fault choice sends back to the buyer.
 */
import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { copyToClipboard } from "@/lib/nativeShare";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { adminRecordHandRefund, type AdminRefundReason } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { rpcErrorMessage } from "./adminRpcErrorCopy";
import { HAND_OUTCOME } from "./adminShopsOrdersWords";

/** The full order id, a Copy button and the button that fills the hand-refund form with it. */
export function OrderIdTools({ orderId, onRecord }: { orderId: string; onRecord: (orderId: string) => void }) {
  const copy = async () => {
    if (await copyToClipboard(orderId)) toast.success("Order id copied.");
    else toast.error("We couldn't copy it. Select the id and copy it by hand.");
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground" data-testid="admin-shops-order-id">
      <span className="font-mono [overflow-wrap:anywhere] select-all">Order {orderId}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => void copy()}>Copy id</Button>
      <Button type="button" size="sm" variant="outline" onClick={() => onRecord(orderId)}>Record a Stripe refund for this order</Button>
    </div>
  );
}

/** Each fault choice's refund in cents, or null for a choice the server could not price. */
export type RefundPreview = Partial<Record<AdminRefundReason, number | null>>;

/** shops_admin_refund_preview; null while it is not deployed (PGRST202), so the dialog just shows no amounts. */
export async function fetchRefundPreview(orderId: string): Promise<RefundPreview | null> {
  const { data, error } = await supabase.rpc("shops_admin_refund_preview", { p_order_id: orderId });
  if (error && isMissingRpcNamed(error, "shops_admin_refund_preview")) return null;
  if (error) throw Object.assign(new Error(error.message), error, { userMessage: rpcErrorMessage("shops_admin_refund_preview", error) ?? undefined });
  return (data ?? {}) as RefundPreview;
}

export function useRefundPreview(orderId: string | null) {
  return useQuery({
    queryKey: ["admin-shops-refund-preview", orderId],
    queryFn: () => fetchRefundPreview(orderId as string),
    enabled: !!orderId,
    meta: { persist: false },
  });
}

/** "Buyer gets $20.12 back", or nothing when the amount is not known. */
export function refundBackWords(cents: number | null | undefined): string {
  return typeof cents === "number" ? `Buyer gets $${(cents / 100).toFixed(2)} back.` : "";
}

/** "12.34" or "$12.34" -> 1234 cents; anything else -> null. */
function parseDollarsToCents(text: string): number | null {
  const m = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  return cents > 0 ? cents : null;
}

/** `initialOrderId`: filled in by a row's "Record a Stripe refund for this order" (the parent remounts it by key). */
export function RecordHandRefund({ onDone, initialOrderId = "" }: { onDone: () => void; initialOrderId?: string }) {
  const ids = useId();
  const [orderId, setOrderId] = useState(initialOrderId);
  const [refundId, setRefundId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const cents = parseDollarsToCents(amount);
  const save = useMutation({
    mutationFn: () => adminRecordHandRefund(orderId.trim(), refundId.trim(), cents ?? 0, note.trim()),
    onSuccess: (outcome) => {
      toast.success(HAND_OUTCOME[outcome] ?? "Recorded.");
      setOrderId(""); setRefundId(""); setAmount(""); setNote("");
      onDone();
    },
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const ready = /^[0-9a-f-]{36}$/i.test(orderId.trim()) && /^(re|pyr)_[A-Za-z0-9]+$/.test(refundId.trim()) && cents !== null
    && note.trim().length > 0 && note.length <= 500;
  return (
    <form
      className="grid gap-3 sm:grid-cols-2"
      data-testid="admin-shops-hand-refund"
      onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}
    >
      <div className="space-y-1">
        <Label htmlFor={`${ids}-order`}>Order id</Label>
        <Input id={`${ids}-order`} value={orderId} onChange={(e) => setOrderId(e.target.value)} autoComplete="off" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-refund`}>Stripe refund id (re_…)</Label>
        <Input id={`${ids}-refund`} value={refundId} onChange={(e) => setRefundId(e.target.value)} autoComplete="off" autoFocus={!!initialOrderId} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${ids}-amount`}>Amount refunded ($)</Label>
        <Input id={`${ids}-amount`} value={amount} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${ids}-note`}>Note (required)</Label>
        <Textarea id={`${ids}-note`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="sm:col-span-2">
        <Button type="submit" size="sm" disabled={!ready || save.isPending}>{save.isPending ? "Saving…" : "Record the refund"}</Button>
      </div>
    </form>
  );
}
