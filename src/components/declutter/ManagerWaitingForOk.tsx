/**
 * Manager mode (owner 11-01, 5:05 PM): the manager drafts, then SENDS IT TO THE SELLER FOR APPROVAL before it posts.
 * This is the seller's "Waiting for your OK" list on Selling: each draft her manager sent, with Send back (a note) and
 * Approve. Approve needs her own tax statements (she attests herself; the manager never does, lead 11-01 5:13 PM) and
 * posts the listing as hers (declutter_manager_approve). Nothing shows when nothing is waiting. Lazy-loaded behind
 * the declutter_manager switch (ManagerWaitingForOkGate in DeclutterHomeView).
 * DEC-516 (fix queue 12-03): the manager can only send drafts that already exist (often her own), so the intro says
 * the manager SENT them, never that the manager wrote them.
 */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatPrice } from "@/lib/declutter/distance";
import { userFacingError } from "@/lib/userFacingError";
import { approveManagerDraft, fetchWaitingDrafts, sendManagerDraftBack, useMyManagerGrants } from "@/lib/declutter/managerMode";
import { ApprovalStatements, focusApprovalStatements } from "./ApprovalStatements";
import { TaxByPosting } from "./declutterUi";
import { useTaxTick } from "./useTaxTick";
import { ErrorState } from "@/components/ui/ErrorState";
import { ApprovePickupTimesRow, useApprovePickupTimes } from "./ApprovePickupTimes";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enListForSeller";

const WAITING_DRAFTS_KEY = ["declutter", "manager-waiting"] as const;

export default function ManagerWaitingForOk({ userId }: { userId: string }) {
  const qc = useQueryClient();
  const [noteFor, setNoteFor] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const waiting = useQuery({ queryKey: [...WAITING_DRAFTS_KEY, userId], queryFn: () => fetchWaitingDrafts(userId) });
  const rows = waiting.data ?? [];
  // TICK-1 (owner 12-11): the statements are asked only of a seller who never confirmed them on an earlier listing.
  const tax = useTaxTick(rows.length > 0 ? userId : undefined);
  const mustTick = tax.askBox && !tax.attested;
  const grants = useMyManagerGrants();
  const manager = (grants.data ?? []).find((g) => g.role === "seller" && g.status === "active")?.manager_first_name || t("lfs.mw.yourManager");

  const done = () => void qc.invalidateQueries({ queryKey: ["declutter"] });
  // DEC-519: Approve publishes as her, and publishing refuses a seller with no pickup times; the card asks for them.
  const times = useApprovePickupTimes(userId);
  const approve = useMutation({
    mutationFn: async (id: string) => {
      await times.saveIfNeeded();
      return approveManagerDraft(id, { personalUse: true, notBusiness: true, notFrequent: true, keepsItem: true });
    },
    // DEC-561: declutter_manager_approve returns { result: "live" | "pending_review" }; a held one is not on sale yet.
    onSuccess: (out) => { toast(t((out as { result?: unknown } | null)?.result === "pending_review" ? "lfs.ap.approvedCheck" : "lfs.ap.approvedOne")); done(); },
    onError: (e: unknown) => toast(userFacingError(e, t("lfs.mw.approveFailed"))),
  });
  const sendBack = useMutation({
    mutationFn: (a: { id: string; note: string }) => sendManagerDraftBack(a.id, a.note),
    onSuccess: () => { toast(t("lfs.mw.sentBack", { manager })); setNoteFor(null); setNote(""); done(); },
    onError: (e: unknown) => toast(userFacingError(e, t("lfs.mw.sendBackFailed"))),
  });

  // DEC-537: a failed read used to hide the card silently.
  if (waiting.isError) return <ErrorState variant="inline" title={t("lfs.ap.loadFailed")} onRetry={() => void waiting.refetch()} />;
  if (rows.length === 0) return null;
  const busy = approve.isPending || sendBack.isPending || tax.checking;
  const tryApprove = async (id: string) => {
    if (await tax.confirm()) approve.mutate(id);
    else requestAnimationFrame(() => focusApprovalStatements("manager-waiting-tax"));
  };

  return (
    <section aria-labelledby="manager-waiting-title" data-manager-waiting="" className="rounded-[20px] border border-border bg-card p-4">
      <h2 id="manager-waiting-title" className="text-base font-semibold">{t("lfs.ap.title")}</h2>
      {/* NextStep: what the seller does now. */}
      <p className="mt-1 text-ds-13 text-muted-foreground" data-next-step="">
        {rows.length === 1 ? t("dsl.mgr.sentOne", { manager }) : t("dsl.mgr.sentMany", { manager, n: rows.length })}{" "}
        {t(!mustTick ? (rows.length === 1 ? "lfs.mw.next" : "lfs.mw.nextN") : (rows.length === 1 ? "lfs.mw.nextTick" : "lfs.mw.nextTickN"))}
      </p>
      {/* DEC-537: the same statements block as ListedForYouCard, above the rows. */}
      {tax.askBox
        ? <ApprovalStatements id="manager-waiting-tax" checked={tax.attested} onChange={tax.setAttested} free={rows.every((r) => r.price_cents === 0)} />
        : <div className="mt-3"><TaxByPosting /></div>}
      <ul className="mt-3 divide-y divide-border">
        {rows.map((r) => (
          <li key={r.item_id} className="py-3" data-waiting-draft={r.item_id}>
            {/* Green primary on the right (lead 11-01): at 375 the buttons wrap under the title, right-aligned. */}
            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
              <div className="min-w-[12rem] flex-1">
                <p className="truncate text-ds-15 font-medium">{r.title}</p>
                <p className="text-ds-13 text-muted-foreground">{r.price_cents === 0 ? t("lfs.ap.free") : formatPrice(r.price_cents)}</p>
              </div>
              <Button variant="outline" className="rounded-full" disabled={busy} onClick={() => { setNoteFor(noteFor === r.item_id ? null : r.item_id); setNote(""); }}>
                {t("lfs.mw.sendBack")}
              </Button>
              <Button className="rounded-full" disabled={busy || mustTick || !times.ready || !!times.problem} onClick={() => void tryApprove(r.item_id)}>
                {t("lfs.ap.approve")}
              </Button>
            </div>
            {noteFor === r.item_id && (
              <form className="mt-2 space-y-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) sendBack.mutate({ id: r.item_id, note: note.trim() }); }}>
                <label htmlFor={`send-back-${r.item_id}`} className="block text-ds-13 font-medium">{t("lfs.mw.noteFor", { manager })}</label>
                <Textarea id={`send-back-${r.item_id}`} className="min-h-20"
                  maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("lfs.mw.notePh")} />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="outline" className="rounded-full" onClick={() => setNoteFor(null)}>{t("lfs.mw.cancel")}</Button>
                  <Button type="submit" className="rounded-full" disabled={busy || !note.trim()}>{t("lfs.mw.send")}</Button>
                </div>
              </form>
            )}
          </li>
        ))}
      </ul>
      <ApprovePickupTimesRow p={times} id="manager-waiting" />
    </section>
  );
}
