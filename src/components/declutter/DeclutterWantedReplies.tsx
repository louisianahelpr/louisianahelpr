/**
 * Board 117 / Q2267: "Wanted near you" and the seller's "I have this" (owner approved 2026-10-21; lead-approved
 * privacy design). Every open post near the reader (a Wanted is always visible to sellers near the poster, owner
 * 2026-10-30), through declutter_wanted_browse:
 * the poster as First L., the words, "Up to", whole miles from a point snapped to a few miles. Never an address.
 * A reply is an OFFER from one of your live listings (photos and condition come from the listing), at most their
 * Wanted price and at most your listing's price; it waits for the poster in their offers like any offer.
 * Nothing listed that fits: "List it now" opens the shared sell flow, which answers this post once the new listing
 * is live (quickListHref / answerAfterListing, owner 2026-10-30).
 */
import { cleanAmount } from "@/lib/moneyInput";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { formatName } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { PhotoTileButton } from "@/components/ui/PhotoTileButton";
import { RadioCardList } from "@/components/ui/RadioCardList";
import { ErrorState } from "@/components/ui/ErrorState";
import { photoPublicUrl } from "@/lib/declutter/api";
import { FallbackImg } from "./FallbackImg";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetPrimaryAction } from "@/components/ui/sheet";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { formatPrice, itemPriceLabel } from "@/lib/declutter/distance";
import { PhotoLightbox } from "@/components/dashboard/PhotoLightbox";
import { blockWantedPoster, canAnswerWanted, dollarsToCents, fetchMyReplyListings, fetchWantedFromAlert, fetchWantedNear, pointFreeToWanted, quickListHref, replyToWanted, wantedAnswerState, type WantedNear } from "@/lib/declutter/wanted";
import { useCloseOnBack } from "@/hooks/useCloseOnBack";
import { Skeleton } from "@/components/ui/skeleton";
import { focusSheetItself } from "./focusSheetItself";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { MapPin, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { DeclutterEmptyCard } from "./DeclutterEmptyCard";
import { t, useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { CATEGORY_LABEL } from "@/lib/declutter/categoryIcons";
import { useWantedAnswerLink } from "./useWantedAnswerLink";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enDeclutter";
import "@/lib/i18n/enSellForm";

const ReportDialog = lazy(() => import("@/components/ReportDialog"));


/** The server already shortens a name; its own "A neighbor" is said in the reader's language (DBR-19). */
const formatNameOrNeighbor = (name: string) => formatName(name === "A neighbor" ? null : name, t("decl.neighbor"));
const firstName = (posterName: string) => (posterName === "A neighbor" ? "them" : posterName.split(" ")[0]);
// FTU-1311: the poster in the reader's language ("them" stays the code-side marker for "no name").
const whoWords = (who: string) => (who === "them" ? t("dsl.wr.them") : who);
const whoHas = (who: string) => (who === "them" ? t("dsl.wr.theyHave") : t("dsl.wr.nameHas", { who }));
/** DEC-419: the post closed (or its poster blocked you) while the sheet was opening. */
const postGone = (err: unknown) => {
  const e = err as { message?: unknown; designedCode?: unknown } | null;
  return e?.designedCode === "wanted_not_found" || (typeof e?.message === "string" && e.message.trim() === "wanted_not_found");
};
const money = "font-semibold tabular-nums text-[hsl(var(--burnt-sienna))]";

/**
 * Audit 10-30 #8: Report and Block on a post. A report reaches an admin. A block never cancels a job from here: when the
 * two of you share one, the server refuses and nothing changes (declutter_block_wanted_poster).
 */
function WantedPostSafety({ post, onBlocked, menu = false }: { post: WantedNear; onBlocked?: () => void; menu?: boolean }) {
  const qc = useQueryClient();
  const [reporting, setReporting] = useState(false);
  const [blocking, setBlocking] = useState(false);
  const block = useMutation({
    mutationFn: () => blockWantedPoster(post.id),
    onSuccess: () => {
      toast(t("dsl.wr.blocked"));
      setBlocking(false);
      onBlocked?.();
      void qc.invalidateQueries({ queryKey: ["declutter"] });
    },
    onError: (err) => { setBlocking(false); toast.error(declutterErrorMessage(err)); },
  });
  const quiet = "px-0 text-ds-13 font-medium text-muted-foreground underline decoration-current underline-offset-2";
  return (
    <div className={menu ? "shrink-0" : "flex gap-4"} data-wanted-safety="">
      {menu ? (
        // DEC-446 / FTU-0725 / FTU-1323: on a list card the two safety actions live behind one 44px more button.
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="iconCompact" className="shrink-0 text-muted-foreground" aria-label={t("dsl.wr.moreAria")} data-wanted-more="">
              <MoreHorizontal className="h-5 w-5" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setReporting(true)}>{t("dsl.wr.reportPost")}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setBlocking(true)}>{t("dsl.wr.blockPerson")}</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <>
          <Button type="button" variant="link" size="sm" className={quiet} onClick={() => setReporting(true)}>{t("dsl.wr.report")}</Button>
          <Button type="button" variant="link" size="sm" className={quiet} onClick={() => setBlocking(true)}>{t("dsl.wr.block")}</Button>
        </>
      )}
      {reporting && (
        <Suspense fallback={null}>
          <ReportDialog open={reporting} onClose={() => setReporting(false)} reportedType="declutter_wanted" reportedId={post.id} />
        </Suspense>
      )}
      <ConfirmSheet open={blocking} title={t("dsl.wr.blockTitle")} confirmLabel={t("dsl.wr.block")} pending={block.isPending} onConfirm={() => block.mutate()} onClose={() => setBlocking(false)} testId="wanted-block">
        {t("dsl.wr.blockBody")}
      </ConfirmSheet>
    </div>
  );
}

function IHaveThisSheet({ post, userId, onClose, startItemId = null }: { post: WantedNear | null; userId: string; onClose: () => void; startItemId?: string | null }) {
  useLanguage(); // FTU-1311: every word below in the reader's language
  const qc = useQueryClient();
  const navigate = useNavigate();
  const webDesktop = useIsWebDesktop(); // FTU-0724: the same desktop dialog as the other Wanted and Free sheets
  // Any listing of yours for sale now can answer (audit W7); the server also checks it is inside the post's distance.
  const mine = useQuery({ queryKey: ["declutter", "reply-listings", userId, post?.id ?? null], queryFn: () => fetchMyReplyListings(userId, post!.id), enabled: !!post });
  // Audit 10-30 #12: only what Send would take is a choice; the sheet says why the others aren't.
  const listings = (mine.data ?? []).filter((i) => canAnswerWanted(i) && !i.refuses);
  // DEC-430 (owner pick Q25b): a free listing in reach answers by telling them it's free (no offer, no price).
  const freeOnes = (mine.data ?? []).filter((i) => !canAnswerWanted(i) && i.refuses !== "too_far");
  const tellFree = useMutation({
    mutationFn: (it: { id: string; title: string }) => pointFreeToWanted(post!.id, it.id),
    onSuccess: (_v, it) => {
      toast(t("dsl.wr.toldFree", { who: whoWords(who), title: it.title }));
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      clearPick();
      onClose();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const tooFar = (mine.data ?? []).filter((i) => canAnswerWanted(i) && i.refuses === "too_far");
  const hasOffer = (mine.data ?? []).filter((i) => canAnswerWanted(i) && i.refuses === "open_offer");
  const [bigPhoto, setBigPhoto] = useState<number | null>(null);
  const photos = post?.photo_paths?.length ? post.photo_paths : post?.photo_path ? [post.photo_path] : [];
  const [itemId, setItemId] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const item = listings.find((i) => i.id === itemId) ?? null;
  const limit = post && item ? Math.min(post.max_price_cents, item.current_price_cents) : null;
  const cents = dollarsToCents(price);
  const tooHigh = cents !== null && limit !== null && cents > limit;
  const who = post ? firstName(post.poster_name) : "";
  // Audit 10-30 #6: every way out of the sheet clears the pick, or the next post opens with this listing and price.
  const clearPick = () => { setItemId(null); setPrice(""); };
  const send = useMutation({
    mutationFn: () => replyToWanted(post!.id, itemId!, cents!),
    onSuccess: () => {
      toast(t("dsl.wr.sent", { has: whoHas(who) }));
      clearPick();
      void qc.invalidateQueries({ queryKey: ["declutter"] });
      onClose();
    },
    onError: (err) => toast.error(declutterErrorMessage(err)),
  });
  const pick = (id: string) => {
    setItemId(id);
    const it = listings.find((i) => i.id === id);
    if (post && it) setPrice(String(Math.min(post.max_price_cents, it.current_price_cents) / 100));
  };
  // Audit 10-30 #5: from the seller's alert, their listing is already picked (when it can still answer).
  const startAt = post && startItemId && listings.some((i) => i.id === startItemId) ? startItemId : null;
  useEffect(() => {
    if (startAt) pick(startAt);
    // pick is rebuilt each render; the listing it was asked for is the trigger.
  }, [startAt]);
  // DEC-419: a post that closed while the sheet opened says so and the sheet closes; no "List it now" for a gone post.
  const gone = mine.isError && postGone(mine.error);
  useEffect(() => {
    if (!gone) return;
    toast(t("dsl.wr.closed"));
    onClose();
    // onClose is the parent's setter pair; the read failing as gone is the trigger.
  }, [gone]);
  // DEC-427 / FTU-1308: with nothing that can answer (and a read that worked), the footer's main button is "List it now".
  // DEC-430: a free listing answers with its own button in the body, so the footer still offers List it now.
  const listFirst = !!post && mine.isSuccess && listings.length === 0;
  const listNow = () => { if (post) { clearPick(); navigate(quickListHref(post)); } };
  useCloseOnBack(!!post, () => { if (!send.isPending) { clearPick(); onClose(); } }); // FTU-1326: phone Back closes the sheet
  return (
    <Sheet open={!!post} onOpenChange={(o) => { if (!o && !send.isPending) { clearPick(); onClose(); } }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page max-h-[90dvh] overflow-y-auto ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-i-have-this="">
        <SheetHero title={t("dsl.wr.sheetTitle")} />
        {post && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-border bg-card px-4 py-3">
              <p className="text-ds-12 font-semibold uppercase tracking-wide text-[hsl(var(--sage-ink))]">{t("dsl.wr.wanted")}</p>
              <p className="text-ds-15 font-semibold [overflow-wrap:anywhere]">{post.what}</p>
              <p className="text-ds-13 text-muted-foreground">
                {formatNameOrNeighbor(post.poster_name)} · {t("dsl.wr.upTo")} <span className={money}>{formatPrice(post.max_price_cents)}</span> · {t("dsl.wr.aboutMi", { miles: post.miles })}
              </p>
              {/* Audit 10-30 #19: every photo the poster added, each tap opens the shared full-screen viewer. */}
              {photos.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2" aria-label={t("dsl.wr.photos")} data-wanted-sheet-photos="">
                  {photos.map((p, i) => (
                    <li key={p}>
                      <PhotoTileButton className="block h-20 w-20 rounded-xl" aria-label={t("dsl.wr.seePhoto", { n: i + 1, what: post.what })} onClick={() => setBigPhoto(i)}>
                        <FallbackImg src={photoPublicUrl(p)} alt="" className="h-full w-full bg-photo-empty object-cover" />
                      </PhotoTileButton>
                    </li>
                  ))}
                </ul>
              )}
              <PhotoLightbox photos={photos.map((p) => photoPublicUrl(p))} lightboxIndex={bigPhoto} setLightboxIndex={setBigPhoto} />
              <WantedPostSafety post={post} onBlocked={() => { clearPick(); onClose(); }} />
            </div>
            {mine.isError ? (
              // DEC-419 / FTU-1308: a failed read is an error with Retry, never "Nothing listed yet?".
              <ErrorState variant="inline" title={t("dsl.wr.loadErr")} body={declutterErrorMessage(mine.error)} onRetry={() => void mine.refetch()} />
            ) : mine.isLoading ? (
              <p className="text-ds-14 text-muted-foreground" role="status" data-wanted-reply-loading="">{t("dsl.wr.loading")}</p>
            ) : listings.length === 0 && freeOnes.length > 0 ? null : listings.length === 0 ? (
              // DEC-419 (folded): listings that can't answer this one are not "nothing listed". DEC-430: a free one below
              // can answer, so neither line shows then.
              <p className="text-ds-14" data-wanted-reply-none="">{t((mine.data ?? []).length > 0 ? "dsl.wr.noneFit" : "dsl.wr.noneListed", { who: whoWords(who) })}</p>
            ) : (
              // Audit W1: the shared radio cards (labels wrap, nothing wider than the sheet), not hand-built rows.
              <div className="min-w-0 space-y-2">
                <p className="text-ds-15 font-semibold" id="wanted-reply-pick">{t("dsl.wr.which")}</p>
                <RadioCardList
                  label={t("dsl.wr.which")}
                  value={itemId ?? ""}
                  onChange={(v) => pick(v)}
                  options={listings.map((it) => ({ value: it.id, label: it.title, sub: <span className={money}>{itemPriceLabel(it.current_price_cents)}</span> }))}
                />
              </div>
            )}
            {item && (
              <div className="space-y-1">
                <label htmlFor="wanted-reply-price" className="block text-ds-15 font-semibold">{t("dsl.wr.yourPrice")}</label>
                <div className="flex h-12 items-center gap-1 rounded-2xl border border-input glass-field px-4 focus-within:ring-2 focus-within:ring-ring">
                  <span aria-hidden className={money}>$</span>
                  <input id="wanted-reply-price" inputMode="decimal" className={`w-full min-w-0 bg-transparent outline-none focus-visible:outline-none focus-visible:ring-0 ${money}`}
                    value={price} onChange={(e) => setPrice(cleanAmount(e.target.value))} />
                </div>
                <p className={`text-ds-13 ${tooHigh ? "text-destructive-ink" : "text-muted-foreground"}`} role={tooHigh ? "alert" : undefined}>
                  {t("dsl.wr.limit", { price: formatPrice(limit!) })}
                </p>
                {/* DEC-413: said before Send when the offer is under this listing's own lowest price (price drops on). */}
                {cents !== null && !tooHigh && item.floor_price_cents != null && cents < item.floor_price_cents && (
                  <p className="text-ds-13 font-semibold text-destructive-ink" role="alert" data-reply-under-floor="">
                    {t("sf.wa.underFloor", { floor: formatPrice(item.floor_price_cents) })}
                  </p>
                )}
                {cents !== null && !tooHigh && (
                  // Sellers keep the whole price; the buyer pays the buyer's fee (spec v2 §9.11). No pronouns.
                  <p className="rounded-xl px-3 py-2 text-ds-13 text-foreground" style={{ background: "hsl(var(--burnt-sienna) / 0.08)" }} data-reply-note="">
                    {t("dsl.wr.keep")} <strong className="tabular-nums text-[hsl(var(--sienna-ink))]">{formatPrice(cents)}</strong>. {who === "them" ? t("dsl.wr.ifAcceptsThem") : t("dsl.wr.ifAccepts", { who })}
                  </p>
                )}
                {/* A3-80: before Send, how long the buyer has and what happens to the listing meanwhile. The reply is an
                    offer with 48 hours to answer (declutter_reply_to_wanted); anyone taking the item voids every open
                    offer on it (declutter_take_item). */}
                <p className="text-ds-13 text-muted-foreground" data-reply-meanwhile="">
                  {t("dsl.wr.meanwhile", { has: whoHas(who), price: formatPrice(item.current_price_cents) })}
                </p>
                {/* FTUD-254: the server's 10-a-day answer limit (reply_rate_limited), said before Send. */}
                <p className="text-ds-13 text-muted-foreground" data-reply-daily-limit="">{t("dsl.wr.dailyLimit")}</p>
              </div>
            )}
            {mine.isSuccess && freeOnes.length > 0 && (
              <div className="space-y-2" data-wanted-free-ones="">
                <p className="text-ds-13 text-muted-foreground" data-wanted-free-note="">{t("dsl.wr.freeNote")}</p>
                <ul className="space-y-2">
                  {freeOnes.map((it) => (
                    <li key={it.id} className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-2">
                      <span className="min-w-0 text-ds-14 font-semibold [overflow-wrap:anywhere]">{it.title}</span>
                      <Button type="button" size="sm" variant="outline" className="shrink-0 rounded-full" disabled={tellFree.isPending}
                        onClick={() => tellFree.mutate(it)} data-wanted-tell-free={it.id}>{t("dsl.wr.tellFree")}</Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {tooFar.length > 0 && (
              <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]" data-wanted-too-far="">{t("dsl.wr.tooFar", { list: tooFar.map((i) => i.title).join(", ") })}</p>
            )}
            {hasOffer.length > 0 && (
              <p className="text-ds-13 text-muted-foreground [overflow-wrap:anywhere]" data-wanted-has-offer="">{t("dsl.wr.hasOffer", { list: hasOffer.map((i) => i.title).join(", ") })}</p>
            )}
            {/* DEC-427: with listings to pick, a new listing is the quiet way out, last in the body. */}
            {mine.isSuccess && listings.length > 0 && (
              <Link to={quickListHref(post)} className="link-standard inline-flex min-h-11 items-center text-ds-14 font-semibold" data-quick-list="">
                {t("dsl.wr.listNew")}
              </Link>
            )}
          </div>
        )}
        <SheetFooter>
          {listFirst ? (
            // DEC-427 / FTU-1308: the real next step is the main button; no "Send" that can never be pressed.
            <SheetPrimaryAction onClick={listNow} data-quick-list="">{t("dsl.wr.listNow")}</SheetPrimaryAction>
          ) : (
            <SheetPrimaryAction disabled={!item || cents === null || cents < 100 || tooHigh || send.isPending} onClick={() => send.mutate()}>
              {cents !== null && item && !tooHigh ? t("dsl.wr.sendTo", { who: who === "them" ? t("dsl.wr.theBuyer") : who, price: formatPrice(cents) }) : t("dsl.wr.send")}
            </SheetPrimaryAction>
          )}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** DEC-435: the card's foot: the outcome of the reader's own answer (if any) and the I have this / Answer again button. */
function WantedAnswerOutcome({ post, onAnswer }: { post: WantedNear; onAnswer: () => void }) {
  const { t: tr } = useLanguage();
  const { outcome, canAnswer } = wantedAnswerState(post);
  return (
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
      {outcome && (
        <span className="text-ds-13 text-muted-foreground" data-wanted-answer-outcome={outcome}>
          {tr(outcome === "answered" ? "dsl.wr.answered" : (`dsl.wr.ans.${outcome}` as MsgKey))}
        </span>
      )}
      {canAnswer && (
        <Button type="button" size="sm" onClick={onAnswer}>{tr(outcome ? "dsl.wr.answerAgain" : "dsl.wr.title")}</Button>
      )}
    </div>
  );
}

/** DEC-425 / V-221 / FTU-0715 / FTU-1305: the Wanted tab says what it is for and how both sides work, above its button. */
export function WantedIntro() {
  const { t: tr } = useLanguage();
  return (
    <div className="space-y-1" data-wanted-intro="">
      <p className="text-ds-15 font-semibold text-foreground">{tr("dsl.wh.intro")}</p>
      <p className="text-ds-14 text-muted-foreground">{tr("dsl.wh.intro2")}</p>
    </div>
  );
}

/** DEC-431: with no known area only the seller's alert link works (it uses the listing's own area); the list needs `at`. */
export function WantedNearSection({ at, userId, where }: { at: { lat: number; lng: number } | null; userId: string; where?: ReactNode }) {
  // Audit 11-30 #41: the section's head, loading, error and empty card in the member's language (enDeclSell dsl.wh.*).
  const { t: tr } = useLanguage();
  const near = useQuery({ queryKey: ["declutter", "wanted-near", at?.lat, at?.lng], queryFn: () => fetchWantedNear(at!), enabled: !!at });
  const [replying, setReplying] = useState<WantedNear | null>(null);
  // FTUD-246: a category filter once the posts near you span more than one category.
  const [cat, setCat] = useState<string | null>(null);
  const nearCats = [...new Set((near.data ?? []).map((w) => w.category).filter((c) => !!CATEGORY_LABEL[c]))];
  const shownNear = (near.data ?? []).filter((w) => !cat || w.category === cat);
  // Audit 10-30 #5: the seller's alert opens I have this on that post, with their listing picked.
  const [params, setParams] = useSearchParams();
  const answerId = params.get("answer");
  const answerItem = params.get("item");
  const [startItemId, setStartItemId] = useState<string | null>(null);
  const fromAlert = useQuery({
    queryKey: ["declutter", "wanted-from-alert", answerId, answerItem],
    queryFn: () => fetchWantedFromAlert(answerId!, answerItem!),
    enabled: !!answerId && !!answerItem,
  });
  useEffect(() => {
    if (!answerId || !answerItem || fromAlert.isLoading) return;
    if (fromAlert.data && !fromAlert.data.replied) {
      setStartItemId(answerItem);
      setReplying(fromAlert.data);
    } else if (fromAlert.data?.replied) {
      toast(tr("dsl.wh.alreadyAnswered"));
    } else {
      toast.error(fromAlert.isError ? declutterErrorMessage(fromAlert.error) : tr("dsl.wr.alertGone"));
    }
    // Used up once read, so Back or a reload doesn't open it again.
    const next = new URLSearchParams(params);
    next.delete("answer");
    next.delete("item");
    setParams(next, { replace: true });
  }, [answerId, answerItem, fromAlert.isLoading, fromAlert.data, fromAlert.isError, fromAlert.error, params, setParams]);
  // Fix queue 1203 FTU-1325: ?answer with no ?item (a profile's I have this) opens the sheet with nothing picked.
  useWantedAnswerLink(at ? near : { data: undefined, isLoading: true, isError: false }, setReplying, { gone: tr("dsl.wh.answerGone"), alreadyAnswered: tr("dsl.wh.alreadyAnswered") });
  // The Wanted tab is a hub (owner 2026-10-30): this section always stands, with its own empty state and error.
  if (!at) return <IHaveThisSheet post={replying} userId={userId} startItemId={startItemId} onClose={() => { setReplying(null); setStartItemId(null); }} />;
  return (
    <section className="space-y-2" aria-labelledby="wanted-near-title" data-wanted-near="">
      <h2 id="wanted-near-title" className="text-base font-semibold">{tr("dsl.wh.near")}</h2>
      {where}
      <p className="text-ds-14 text-muted-foreground" data-wanted-near-sub="">{tr("dsl.wh.nearSub")}</p>
      {near.isError ? (
        <ErrorState variant="inline" title={tr("dsl.wh.nearErr")} body={declutterErrorMessage(near.error)} onRetry={() => void near.refetch()} />
      ) : near.isLoading ? (
        // DEC-443: two card-height rows hold the place, not a text line the list then pushes down.
        <div className="space-y-2" role="status" aria-busy="true" data-wanted-near-bones="">
          <span className="sr-only">{tr("dsl.wh.nearLoading")}</span>
          <Skeleton className="h-20 w-full rounded-2xl" aria-hidden />
          <Skeleton className="h-20 w-full rounded-2xl" aria-hidden />
        </div>
      ) : (near.data ?? []).length === 0 ? (
        <DeclutterEmptyCard icon={MapPin} title={tr("dsl.wh.nearNone")} data-wanted-near-empty=""
          // V-222: an empty list is not a dead end; the way on is what is already for sale.
          action={<Link to="/declutter" className="link-standard inline-flex min-h-11 items-center text-ds-13 font-semibold" data-wanted-browse-link="">{tr("dsl.wh.browseMeanwhile")} →</Link>}>
          {tr("dsl.wh.nearNoneBody")}
        </DeclutterEmptyCard>
      ) : (
      <>
      {nearCats.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label={tr("dsl.wr.catFilter")} data-wanted-near-cats="">
          {[null, ...nearCats].map((c) => (
            <ToggleChip key={c ?? "all"} pressed={cat === c} onClick={() => setCat(c)} data-wanted-near-cat={c ?? "all"}>
              {c === null ? tr("dsl.wr.allCats") : tr(`decl.cat.${c}` as MsgKey)}
            </ToggleChip>
          ))}
        </div>
      )}
      <ul className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3" data-wanted-near-list="">
        {shownNear.map((w) => (
          <li key={w.id} className="rounded-2xl border border-border bg-card px-4 py-3">
            {/* FTU-1320: the more button sits top right and the reply button drops to its own row, so the title keeps the width. */}
            <div className="flex items-start gap-x-3">
            {/* Owner 2026-10-30: the post's first photo of what they're looking for (20261030064727). */}
            {w.photo_path && (
              <FallbackImg src={photoPublicUrl(w.photo_path)} alt={w.what} className="h-14 w-14 shrink-0 rounded-xl bg-photo-empty object-cover" data-wanted-near-photo="" />
            )}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 break-words text-ds-15 font-semibold" title={w.what}>{w.what}</p>
              <p className="text-ds-13 text-muted-foreground">
                {tr("dsl.wr.upToCap")} <span className={money}>{formatPrice(w.max_price_cents)}</span> · {formatNameOrNeighbor(w.poster_name)} · {tr("dsl.wr.mi", { miles: w.miles })}
              </p>
            </div>
            <WantedPostSafety post={w} menu />
            </div>
            <div className="mt-2 flex justify-end">
              {/* DEC-435 (owner pick Q25a): the reader's own answer says how it went; after a no or a timeout they
                  may answer again with another listing. */}
              <WantedAnswerOutcome post={w} onAnswer={() => setReplying(w)} />
            </div>
          </li>
        ))}
      </ul>
      </>
      )}
      <IHaveThisSheet post={replying} userId={userId} startItemId={startItemId} onClose={() => { setReplying(null); setStartItemId(null); }} />
    </section>
  );
}
