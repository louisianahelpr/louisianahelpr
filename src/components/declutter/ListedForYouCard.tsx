/**
 * LEAD-LIST-FOR-SELLER (owner 10-31 ~10:30 PM): listings a hired Helpr wrote on the seller's account wait here, on
 * Selling, for the seller's OK. Approve one, or all at once; only then does a listing go live, through the normal
 * publish path (declutter_approve_listed_for_me runs declutter_publish_item as the seller) and the photo check after
 * it. "Not this one" keeps it off sale. "Edit before approving" (DEC-522 review) makes it her own draft and opens her
 * sell form on it, so a wrong price, title, description or photo is fixed before it goes up. Nothing shows when
 * nothing is waiting.
 */
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPrice } from "@/lib/declutter/distance";
import { photoPublicUrl, requestAiCheckWithRetry } from "@/lib/declutter/api";
import { squarePhotoUrl } from "@/lib/declutter/photoSizes";
import { approveListedForMe, declineListedForMe, editListedForMe, fetchListedForMe, LISTED_FOR_ME_KEY, type ApprovalResult, type ListedForMe } from "@/lib/declutter/listForSeller";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { CATEGORY_LABEL, CONDITION_LABEL, TaxByPosting } from "./declutterUi";
import { useTaxTick } from "./useTaxTick";
import { ApprovalStatements, focusApprovalStatements } from "./ApprovalStatements";
import { ErrorState } from "@/components/ui/ErrorState";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { FallbackImg } from "./FallbackImg";
import { PhotoPlaceholder } from "@/components/ui/PhotoPlaceholder";
import { categoryIcon } from "@/lib/declutter/categoryIcons";
import { ApprovePickupTimesRow, useApprovePickupTimes } from "./ApprovePickupTimes";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enListForSeller";
import { t } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";

const KEY = LISTED_FOR_ME_KEY;

/** Why one approval stayed waiting, in the words publishing already uses. */
function waitingWhy(r: ApprovalResult): string {
  return rpcErrorMessage("declutter_publish_item", { message: r.error ?? "" }) ?? t("lfs.ap.notYet");
}

/** "$40 · drops each evening, never below $25" or "$40 · price stays the same" (DEC-522: "Lowest $25" said neither). */
export function listedPriceLine(r: Pick<ListedForMe, "price_cents" | "floor_price_cents" | "drops_on">): string {
  if (r.price_cents === 0) return t("lfs.ap.free");
  const price = formatPrice(r.price_cents);
  const drops = r.drops_on ?? (r.floor_price_cents != null && r.floor_price_cents > 0 && r.floor_price_cents < r.price_cents);
  return drops && r.floor_price_cents != null
    ? t("lfs.ap.drops", { price, floor: formatPrice(r.floor_price_cents) })
    : t("lfs.ap.steady", { price });
}

/** Category · condition · size-free town line, from what the Helpr typed. Empty parts are left out. */
function listedFacts(r: ListedForMe): string {
  const parts: string[] = [];
  if (r.category) parts.push(CATEGORY_LABEL[r.category] ? t(`decl.cat.${r.category}` as MsgKey) : t("decl.cat.other"));
  if (r.condition_stars && CONDITION_LABEL[r.condition_stars]) parts.push(t(`decl.cond.${r.condition_stars}` as MsgKey));
  if (r.area_label) parts.push(r.area_label);
  if (r.photo_count != null) parts.push(r.photo_count === 1 ? t("lfs.ap.photo1") : t("lfs.ap.photos", { n: r.photo_count }));
  return parts.join(" · ");
}

export function ListedForYouCard({ userId }: { userId?: string }) {
  const qc = useQueryClient();
  // DEC-519: every reason a listing stayed waiting, on its own row (was: only the first, as a toast).
  const [why, setWhy] = useState<Record<string, string>>({});
  // FTU-1183: Approve stays tappable; tapped before the box is ticked, it says so and shows the box.
  const [need, setNeed] = useState(false);
  // DEC-530: "Not this one" asks first; the listing and its photos are removed and the Helpr is told.
  const [asking, setAsking] = useState<ListedForMe | null>(null);
  // DEC-554: "Remove all" asks once, then removes each one (a Helpr can send up to 100).
  const [askingAll, setAskingAll] = useState(false);
  // FTUD-353: the row whose "..." choices (Edit before approving, Not this one) are open.
  const [moreFor, setMoreFor] = useState<string | null>(null);
  const listed = useQuery({ queryKey: KEY, queryFn: fetchListedForMe });
  const rows = listed.data ?? [];
  const times = useApprovePickupTimes(userId);
  // TICK-1 (owner 12-11): the statements are asked only of a seller who never confirmed them on an earlier listing.
  const tax = useTaxTick(rows.length > 0 ? userId : undefined);

  const approve = useMutation({
    mutationFn: async (ids: string[]) => {
      // DEC-519: a seller with no pickup times saved can't publish (pickup_windows_required). The times shown on the
      // card are saved first, the same way the one Sell screen does it.
      await times.saveIfNeeded();
      return approveListedForMe(ids);
    },
    onSuccess: (out) => {
      const up = out.filter((r) => r.status);
      for (const r of up) void requestAiCheckWithRetry(r.item_id);
      const stuck = out.filter((r) => r.error);
      // DEC-561: an item the photo check holds is not "on sale now" yet.
      const heldForCheck = up.length === 1 && up[0].status === "pending_review";
      if (up.length) toast(heldForCheck ? t("lfs.ap.approvedCheck") : up.length === 1 ? t("lfs.ap.approvedOne") : t("lfs.ap.approvedN", { n: up.length }));
      setWhy(Object.fromEntries(stuck.map((r) => [r.item_id, waitingWhy(r)])));
      if (stuck.length) toast(stuck.length === 1 ? waitingWhy(stuck[0]) : t("lfs.ap.someWaiting", { n: stuck.length }));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (e: Error & { userMessage?: string }) => toast(e.userMessage ?? declutterErrorMessage(e)),
  });
  // DEC-522 review: "Edit before approving" makes the listing her own draft and opens her sell form on it.
  const navigate = useNavigate();
  const edit = useMutation({
    mutationFn: (id: string) => editListedForMe(id).then(() => id),
    onSuccess: (id) => {
      toast(t("lfs.ap.editing"));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      navigate(`/declutter/sell?item=${id}`);
    },
    onError: (e: Error & { userMessage?: string }) => toast(e.userMessage ?? t("lfs.ap.editFailed")),
  });
  const decline = useMutation({
    mutationFn: (id: string) => declineListedForMe(id),
    onSuccess: () => { toast(t("lfs.ap.removed")); void qc.invalidateQueries({ queryKey: ["declutter"] }); },
    onSettled: () => setAsking(null),
    onError: (e: Error & { userMessage?: string }) => toast(e.userMessage ?? t("lfs.ap.removeFailed")),
  });

  const declineAll = useMutation({
    mutationFn: async (ids: string[]) => { for (const id of ids) await declineListedForMe(id); },
    onSuccess: () => toast(t("lfs.ap.removedAll")),
    onSettled: () => { setAskingAll(false); void qc.invalidateQueries({ queryKey: ["declutter"] }); },
    onError: (e: Error & { userMessage?: string }) => toast(e.userMessage ?? t("lfs.ap.removeFailed")),
  });

  // DEC-537: a failed read used to hide the card, though the seller was just told listings wait for her OK.
  if (listed.isError) return <ErrorState variant="inline" title={t("lfs.ap.loadFailed")} onRetry={() => void listed.refetch()} />;
  if (rows.length === 0) return null;
  const who = rows[0].helpr_first_name || t("lfs.ap.yourHelpr");
  const busy = approve.isPending || decline.isPending || declineAll.isPending || edit.isPending || tax.checking;
  const canApprove = times.ready && !times.problem;
  const tryApprove = async (ids: string[]) => {
    if (!(await tax.confirm())) {
      setNeed(true);
      requestAnimationFrame(() => focusApprovalStatements("listed-for-you-tax"));
      return;
    }
    approve.mutate(ids);
  };

  return (
    <section aria-labelledby="listed-for-you-title" data-listed-for-you="" className="rounded-[20px] border border-border bg-card p-4">
      <h2 id="listed-for-you-title" className="text-base font-semibold">{t("lfs.ap.title")}</h2>
      <p className="mt-1 text-ds-13 text-muted-foreground">
        {rows.length === 1 ? t("lfs.ap.wroteOne", { who }) : t("lfs.ap.wroteN", { who, n: rows.length })}
      </p>
      {/* DEC-537 / FTU-1183: the seller's statements come first, above the rows, not under every one of them. */}
      {tax.askBox
        ? <ApprovalStatements id="listed-for-you-tax" checked={tax.attested} onChange={tax.setAttested} need={need} free={rows.every((r) => r.price_cents === 0)} />
        : <div className="mt-3"><TaxByPosting /></div>}
      {/* FTUD-86: the pickup times sit at the top, before anything goes on sale, not below every Approve button. */}
      <ApprovePickupTimesRow p={times} id="listed-for-you" />
      <ul className="mt-3 divide-y divide-border">
        {rows.map((r) => (
          <li key={r.item_id} className="py-3" data-listed-row={r.item_id}>
            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
              {/* DEC-522: the cover photo and what the Helpr wrote, and a way to open it, before it goes up under her name. */}
              <Link to={`/declutter/item/${r.item_id}?preview=buyer`} className="flex min-w-[12rem] flex-1 items-start gap-3 rounded-xl" data-listed-open="">
                <span className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-photo-empty" aria-hidden>
                  {/* DA-15: the one missing-photo look, the category icon, under the photo as on every card. */}
                  <PhotoPlaceholder icon={categoryIcon(r.category)} seed={r.category} className="absolute inset-0 h-full w-full" iconClassName="h-6 w-6" />
                  {r.cover_path && (
                    <FallbackImg src={squarePhotoUrl(photoPublicUrl(r.cover_path), 112) ?? photoPublicUrl(r.cover_path)} retrySrc={photoPublicUrl(r.cover_path)}
                      alt="" loading="lazy" decoding="async" className="relative h-14 w-14 object-cover" data-listed-thumb="" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ds-15 font-medium text-foreground" title={r.title}>{r.title}</span>
                  <span className="block text-ds-13 text-muted-foreground" data-listed-price="">{listedPriceLine(r)}</span>
                  {listedFacts(r) && <span className="block truncate text-ds-13 text-muted-foreground" title={listedFacts(r)} data-listed-facts="">{listedFacts(r)}</span>}
                  {r.description && <span className="mt-0.5 line-clamp-2 block text-ds-13 text-foreground" title={r.description} data-listed-description="">{r.description}</span>}
                  <span className="mt-0.5 block text-ds-13 font-semibold text-[hsl(var(--sage-ink))] underline underline-offset-2">{t("lfs.ap.see")}</span>
                </span>
              </Link>
              {/* FTUD-353 (12-11): three buttons wrapped into a wall; the row has ONE Approve, and "..." shows the rest. */}
              <Button className="rounded-full" disabled={busy || !canApprove} onClick={() => void tryApprove([r.item_id])}>
                {t("lfs.ap.approve")}
              </Button>
              <Button variant="ghost" size="icon" className="shrink-0 rounded-full" aria-label={t("lfs.ap.more", { title: r.title })}
                aria-expanded={moreFor === r.item_id} onClick={() => setMoreFor((m) => (m === r.item_id ? null : r.item_id))} data-listed-more="">
                <MoreHorizontal className="h-5 w-5" aria-hidden />
              </Button>
            </div>
            {moreFor === r.item_id && (
              <div className="mt-2 flex flex-wrap justify-end gap-2" data-listed-more-choices="">
              <Button variant="outline" className="rounded-full" disabled={busy} aria-label={t("lfs.ap.editAria", { title: r.title })}
                onClick={() => edit.mutate(r.item_id)} data-listed-edit="">
                {t("lfs.ap.edit")}
              </Button>
              <Button variant="outline" className="rounded-full" disabled={busy} onClick={() => setAsking(r)}>
                {t("lfs.ap.notThis")}
              </Button>
              </div>
            )}
            {why[r.item_id] && <p role="alert" className="mt-2 text-ds-13 font-medium text-destructive-ink" data-listed-why="">{why[r.item_id]}</p>}
          </li>
        ))}
      </ul>
      {rows.length > 1 && (
        <Button className="mt-3 w-full rounded-full" disabled={busy || !canApprove} onClick={() => void tryApprove(rows.map((r) => r.item_id))}>
          {t("lfs.ap.approveAll", { n: rows.length })}
        </Button>
      )}
      {rows.length > 1 && (
        <Button variant="ghost" className="mt-1 w-full rounded-full" disabled={busy} onClick={() => setAskingAll(true)} data-listed-decline-all="">
          {t("lfs.ap.declineAll", { n: rows.length })}
        </Button>
      )}
      <ConfirmSheet open={askingAll} title={t("lfs.ap.declineAllQ", { n: rows.length })} confirmLabel={t("lfs.ap.declineAllConfirm", { n: rows.length })} pending={declineAll.isPending} destructive plain
        testId="listed-decline-all" onConfirm={() => declineAll.mutate(rows.map((r) => r.item_id))} onClose={() => setAskingAll(false)}>
        {t("lfs.ap.declineAllBody", { who })}
      </ConfirmSheet>
      <ConfirmSheet open={!!asking} title={t("lfs.ap.removeQ", { title: asking?.title ?? "" })} confirmLabel={t("lfs.ap.removeConfirm")} pending={decline.isPending} destructive plain
        testId="listed-decline" onConfirm={() => asking && decline.mutate(asking.item_id)} onClose={() => setAsking(null)}>
        {t("lfs.ap.removeBody", { who: asking?.helpr_first_name || who })}
      </ConfirmSheet>
    </section>
  );
}
