/**
 * A NEW listing on ONE screen (owner 2026-10-29: "ai should always be doing most of the work for declutter
 * listing"). Top to bottom: the photos (Claude runs by itself on the first ones; its cover pick moves first and
 * its photo tip shows in the panel), Claude's listing as a summary card with an "Edit <field>" per row, the price
 * Free tick under Price, a few words on what the seller's settings will do (owner 2026-10-30: chosen ahead, in
 * SellerSetup and Settings; one listing's are changed in Manage after it's posted), the tax box, and ONE
 * "Post it" (useSellFlowState.onPublish).
 *
 * FTU-0855: a saved draft (?item=, `itemId`) opens on this same screen with its photos, words and price filled in,
 * not in a second five-step form. What a draft carries of its own (ways, address, keep up, make it free) is under the
 * card (SellDraftSettings), and "Save and finish later" keeps the changes without posting.
 *
 * What still blocks Post is said only once it is tapped (audit #45): IN the row that needs it (audit DC-2: with
 * drops on and no lowest price it scrolled to Price but printed the words only by the button, off screen), and the
 * screen scrolls to that row. By the button a short pointer says to fix what is marked above.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import AppPage from "@/components/AppPage";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { DECLUTTER_MIN_PHOTOS } from "@/lib/declutter/photoRules";
import { DeclutterSellSkeleton } from "./DeclutterSkeletons";
import { pickupWindowsProblem } from "./DeclutterPickupTimes";
import { SellDraftSettings } from "./SellDraftSettings";
import { StepHead } from "./DeclutterSellSteps";
import { SellForLouisianaLine } from "./SellForLouisiana";
import { SellShipAsk } from "./SellShipAsk";
import { MAX_PHOTOS, SellPhotos } from "./DeclutterSellPhotos";
import { SellerPayoutPrompt } from "./SellerPayoutPrompt";
import { SellItForMeEntry } from "./SellItForMe";
import { useSellBack } from "./useSellBack";
import { SellAiDraftPanel } from "./SellAiDraft";
import { DeclutterNotice, TaxByPosting } from "./declutterUi";
import { formProblemCode, formProblemWords, problemRow, titleIsSellers } from "./sellForm";
import { dropsValue, makeFreeValue, SellDropsLine, SellingSettingsRows, usePickupLines } from "./SellingSettingsRows";
import { SellDropsCard, SellFreeNote, SellFreeToggle, SellTaxBox } from "./SellFormParts";
import { SellBundleLine } from "./SellBundleLine";
import { KidsSafetyLine } from "./KidsSafetyLine";
import { SellProgress } from "./SellProgress";
import { SellSummaryCard, type SummaryField } from "./SellSummaryCard";
import { useSellFlowState, type SellFlow } from "./useSellFlowState";
import { photoPublicUrl } from "@/lib/declutter/api";
import { BuyerPreviewCard } from "./BuyerPreviewCard";
import { DEFAULT_DROP_PCT } from "@/lib/declutter/priceDrop";
import { ErrorState } from "@/components/ui/ErrorState";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ChevronRight, Layers } from "lucide-react";
import { ListRowLink } from "@/components/ui/ListRow";
import { wantsDraftResume } from "@/lib/guestPostDraft";
import { SellGuestSignup } from "./SellGuestSignup";
import { savedSellWork } from "@/lib/declutter/bunchSaved";
import { SELL_BUNCH_PATH, SELL_CHOOSER_PATH, SELL_MOVE_PATH } from "@/lib/declutter/sellChooser";
import { FirstSalePickup, firstSaleProblem, useFirstSale, type FirstSale } from "./FirstSalePickup";
import { anyNeeded } from "@/lib/declutter/sellerSetupSave";
// FTU-1232: event names as literals (the analytics freshness guard reads them from each track( call).
import { track } from "@/lib/analytics";
import { ConfirmSheet } from "./DeclutterConfirmSheet";
import { useLeaveGuard } from "@/hooks/useLeaveGuard";
import { WantedAnswerCard, WantedAnswerConfirm } from "./SellWantedAnswer";
import "@/lib/i18n/enSellForm";
import "@/lib/i18n/enListingParts";
import { t as tr, useLanguage } from "@/lib/i18n/language";

type Where = "photos" | SummaryField | "settings" | "pickup" | "tax";

/**
 * The first thing that blocks Post, top to bottom, and the row it belongs to. While the AI is writing, the title and
 * price it is about to fill are not problems yet (audit posting 1030 #7: tapping Post then said "Give the item a name").
 */
function postProblems(s: SellFlow, first: FirstSale, draft: boolean): { message: string; at: Where }[] {
  const out: { message: string; at: Where }[] = [];
  if (s.photoTotal < DECLUTTER_MIN_PHOTOS) out.push({ message: DECLUTTER_MIN_PHOTOS === 1 ? tr("sf.addPhotoOne") : tr("sf.addPhotos", { n: DECLUTTER_MIN_PHOTOS }), at: "photos" });
  const writing = s.ai.state.status === "busy";
  // DEC-322: a guest with a photo is never made to hand-type what the writer does for members. The title, details,
  // price, category, condition and size are written from the kept photos once they sign up (useSellFlowState runs the
  // writer on the brought-back listing), and only what is still missing then is marked.
  if (s.isGuest && s.photoTotal > 0) return out;
  // formProblem says the first thing wrong; each answered in turn, so all of them are marked at once (audit posting 1030 #19).
  let probe = writing ? { ...s.form, title: s.form.title.trim() || "Being written", price: s.form.price || "100", floor: s.form.floor || "1" } : s.form;
  const typed = titleIsSellers(s.form.title, s.ai.memory.current?.base.title);
  for (let code = formProblemCode(probe, typed); code; code = formProblemCode(probe, typed)) {
    // The row keys off the code, never the words (F260q: Spanish words would all land on Settings).
    // A first sale asks the address in its own Pickup box (FirstSalePickup), so the address and city are marked there.
    const row = problemRow(code);
    // A saved draft has its own ways and address (SellDraftSettings), so those are marked there too.
    const at: Where = row === "settings" && (draft || first.needs?.pickup) ? "pickup" : row;
    // A guest is asked only the owner's six (photos, title, details, price, category, condition): the size,
    // address, times and tax box come after sign-up, on this same screen (owner 11-21, guestSellDraft.ts).
    if (s.isGuest && row === "settings") break;
    out.push({ message: formProblemWords(code, probe.free), at });
    if (at === "settings" || at === "pickup") break;
    probe = at === "title" ? { ...probe, title: "Answered" } : { ...probe, price: "100", floor: "1", dropPct: DEFAULT_DROP_PCT };
  }
  // FTU-0839: the category and condition are asked until the AI answered them or the seller picked one (the "Other" /
  // "Used, some wear" starting values are never taken as the seller's answer). Marked in their rows, above Settings.
  const unanswered: { message: string; at: Where }[] = [];
  if (!writing && !s.categoryKnown) unanswered.push({ message: tr("sf.pickCategory"), at: "category" });
  if (!writing && !s.conditionKnown) unanswered.push({ message: tr(s.form.free ? "sf.pickConditionFree" : "sf.pickCondition"), at: "condition" });
  const below = out.findIndex((p) => p.at === "settings" || p.at === "pickup");
  out.splice(below === -1 ? out.length : below, 0, ...unanswered);
  // A guest has no pickup times, ways or tax box to answer yet (they come after sign-up).
  const member = !s.isGuest;
  const waysAt: Where = draft ? "pickup" : "settings";
  const times = draft ? pickupWindowsProblem(s.windows) : first.timesProblem;
  if (member && s.savedWays.length === 0 && !out.some((p) => p.at === waysAt)) out.push({ message: tr("sf.chooseWay"), at: waysAt });
  if (member && times) out.push({ message: times, at: "pickup" });
  // DEC-313: the size is not one of the owner's six, so it never blocks Post. Until it is answered it follows the
  // category and its row says it is our guess (useSellFlowState, SellSummaryCard).
  if (member && s.tax.askBox && !s.attested) out.push({ message: tr("sf.tickBox"), at: "tax" });
  return out;
}

/** What buyers will see, just above Post (audit posting 1030 #18): the cover, the title and the price. */
function BuyerPreview({ s }: { s: SellFlow }) {
  const cover = s.photos.data?.[0];
  const heldCover = cover ? null : s.held[0];
  const url = useMemo(() => (heldCover ? URL.createObjectURL(heldCover) : null), [heldCover]);
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url);
  }, [url]);
  const title = s.form.title.trim();
  if (!title || (!cover && !heldCover)) return null;
  const src = cover ? photoPublicUrl(cover.storage_path) : url;
  // Only a stored photo or a local blob: preview (CodeQL js/xss-through-dom; the PhotoProof pattern).
  return <BuyerPreviewCard src={src && (cover || src.startsWith("blob:")) ? src : null} title={title} cents={s.form.free ? 0 : (s.priceCents || null)} />;
}

/** Start over (a listing brought back from this device): a fresh form, with the seller's saved settings read again. */
export function SellOneScreen({ itemId = null }: { itemId?: string | null }) {
  const [run, setRun] = useState(0);
  return <SellOneForm key={`${itemId ?? "new"}-${run}`} itemId={itemId} onStartOver={() => setRun((r) => r + 1)} />;
}

type DraftStop = "loading" | "gone" | "failed" | "notDraft";

/** DEC-325: why a draft's form can't show: it is loading, it is gone or isn't this seller's, it didn't load, or it is
 *  no longer a draft. Never the last two while Post is running (the item turns live before the screen moves on). */
function draftStopFor({ item, priv, publishing }: SellFlow): DraftStop | null {
  if (item.isLoading || priv.isLoading) return "loading";
  if ((item.isSuccess && !item.data) || (priv.isSuccess && !priv.data)) return "gone";
  if (publishing) return null;
  if (item.isError || priv.isError) return "failed";
  return !item.data || item.data.status === "draft" ? null : "notDraft";
}

/** What shows instead of the form for each of those. */
function SellDraftStop({ s, itemId, why }: { s: SellFlow; itemId: string; why: DraftStop }) {
  const { item, priv } = s;
  if (why === "loading") return <DeclutterSellSkeleton />;
  // "Already listed" only for a listing that is up or was sold; a withdrawn or rejected one was taken down.
  const takenDown = item.data?.status === "withdrawn" || item.data?.status === "rejected";
  return (
    <AppPage title={tr("sf.sellAnItem")} backTo="/declutter?view=selling" narrow>
      {why === "gone" ? (
        <DeclutterNotice title={tr("sf.ds.draftGone")}>
          <Link to="/declutter?tab=selling" className="underline">{tr("sf.ds.draftGoneLink")}</Link>
        </DeclutterNotice>
      ) : why === "failed" ? (
        <ErrorState variant="inline" title={tr("sf.ds.draftLoadFailed")} body={tr("sf.fs.loadFailedBody")} onRetry={() => { void item.refetch(); void priv.refetch(); }} />
      ) : (
        <DeclutterNotice title={tr(takenDown ? "sf.ds.takenDown" : "sf.ds.alreadyListed")}>
          {!takenDown && <Link to={`/declutter/item/${itemId}`} className="underline">{tr("sf.ds.seeListing")}</Link>}
        </DeclutterNotice>
      )}
    </AppPage>
  );
}

function SellOneForm({ itemId, onStartOver }: { itemId: string | null; onStartOver: () => void }) {
  const s = useSellFlowState(itemId);
  const navigate = useNavigate();
  // Ease batch (owner-approved 11-20): a first sale's address and times are asked here, not on a screen before this one.
  const first = useFirstSale(s);
  const [settingUp, setSettingUp] = useState(false);
  const [setupNote, setSetupNote] = useState<string | null>(null);
  // Sell buttons open this screen straight away now; kept Sell a bunch work is offered from here (LEAD-BUNCH-DRAFT-KEEP).
  const kept = useQuery({ queryKey: ["declutter", "saved-sell-work", s.user?.id], queryFn: () => savedSellWork(s.user!.id), enabled: !!s.user?.id, staleTime: 0 });
  useLanguage(); // re-render in the member's language when it changes or loads (F260q)
  const leaveNew = useSellBack();
  // DSE-07: a saved draft with changes asks before any way out drops them (a new listing is kept on the device instead).
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const askToLeave = useCallback((to: string | null) => setLeaveTo(to ?? "/declutter?tab=selling"), []);
  useLeaveGuard(s.draftUnsaved && !s.publishing && !s.saving && leaveTo === null && !leaving, askToLeave);
  const goBack = itemId ? () => (s.draftUnsaved && !s.saving ? askToLeave(null) : navigate("/declutter?tab=selling")) : leaveNew;
  const { user, underAge, form, held, setHeld, photos, uploading, aiAsk, ai, savedWays, windows, autoFreeWanted } = s;
  // LEAD-POST-PLACES (owner 2026-10-31): with saved places, each shows with its own days and hours, not one area.
  // FTU-1229: with no times saved yet, the Pickup box (FirstSalePickup) shows the starting times and owns their Change,
  // so the row keeps the saved place but leaves the times out (they were said twice).
  const pickup = usePickupLines(savedWays, form.areaLabel, first.needs?.times ? [] : windows, !!user);
  // FTU-1778: a seller with no saved selling settings yet: the rows are starting choices (SELLER_DEFAULTS), not theirs.
  const starting = !!first.needs?.defaults;
  const firstSale = !!(first.needs && anyNeeded(first.needs));
  // Owner 11-21: a guest's Post opens the sign-up step (SellGuestSignup) instead of posting.
  const [askSignup, setAskSignup] = useState(false);
  // Back from sign-up (?resume=draft): the kept listing is on screen, so it opens at what Post still needs.
  const [params] = useSearchParams();
  const resuming = !!user && wantsDraftResume(params);
  const resumed = useRef(false);
  const [open, setOpen] = useState<SummaryField | null>(null);
  const [tried, setTried] = useState(false);
  // DEC-316: "Start over" asks first, as Sell a bunch's does.
  const [askStartOver, setAskStartOver] = useState(false);
  // DEC-320: before any photo the listing card is folded to its heading; the first photo or "Fill it in myself" opens it.
  const [filling, setFilling] = useState(false);
  // FTUD-88: a guest tapped "Fill it in myself" on the writer offer.
  const [guestSelfFill, setGuestSelfFill] = useState(false);
  useEffect(() => {
    if (s.photoTotal > 0) setFilling(true);
  }, [s.photoTotal]);
  // Post was tapped while the AI was still writing ("ai") or while the first-sale reads were out ("setup").
  // FTU-0838: a listing the AI wrote never posts by itself. When the writing ends the screen goes to "Your listing" and
  // asks the seller to check the title and price, then tap Post it again. Only the first-sale wait posts by itself.
  // DSE-03: "photos": tapped while photos are still being prepared; it posts by itself once they are all in.
  const [postWhenWritten, setPostWhenWritten] = useState<"ai" | "setup" | "photos" | null>(null);
  const [checkWritten, setCheckWritten] = useState(false);
  // Also while the first-sale reads are out (FirstSalePickup): a saved setup is never overwritten by a guess.
  const writing = ai.state.status === "busy" || !first.settled;
  const aiDone = ai.state.status === "done";
  const postNow = useRef<() => void>(() => {});
  useEffect(() => {
    if (!postWhenWritten || (postWhenWritten === "photos" ? uploading > 0 : writing)) return;
    // After this commit's own effects: the lowest price follows the AI's price in one (useSellerDefaultsPrefill).
    const t = setTimeout(() => {
      setPostWhenWritten(null);
      if (postWhenWritten !== "ai") {
        postNow.current();
        return;
      }
      // The AI failed: its panel says so; nothing posts and there is nothing written to check.
      if (!aiDone) return;
      setCheckWritten(true);
      document.getElementById("sell-summary-head")?.scrollIntoView?.({ block: "start" });
    }, 0);
    return () => clearTimeout(t);
  }, [postWhenWritten, writing, aiDone, uploading]);

  // FTU-1232: the screen's steps are recorded (open, photos, the AI's answer, Post tapped or blocked, setup, sign-up).
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current || (!user && !s.isGuest)) return;
    opened.current = true;
    track("declutter_sell_opened", { entry: itemId ? "draft" : form.free ? "free" : "one", guest: s.isGuest, resumed: resuming });
    if (resuming) track("declutter_sell_guest_resumed", {});
  }, [user, s.isGuest, form.free, resuming, itemId]);
  const aiStatus = ai.state.status;
  useEffect(() => {
    if (aiStatus === "done") track("declutter_sell_ai_done", {});
    else if (aiStatus === "error") track("declutter_sell_ai_error", {});
  }, [aiStatus]);

  useEffect(() => {
    if (resumed.current || !resuming || !s.keptWork.restored || !first.settled) return;
    resumed.current = true;
    requestAnimationFrame(() => (document.querySelector('[data-sell-row="pickup"]') ?? document.querySelector('[data-sell-row="tax"]') ?? document.querySelector("[data-tax-by-posting]"))?.scrollIntoView?.({ block: "center" }));
  }, [resuming, s.keptWork.restored, first.settled]);

  if (!user && (itemId || !s.isGuest)) return null;
  if (underAge) {
    return (
      <AppPage title={tr("sf.sellAnItem")} backTo="/declutter" narrow>
        <DeclutterNotice tone="warn" title={tr("sf.underAgeTitle")}>
          {tr("sf.underAgeBody")}
        </DeclutterNotice>
      </AppPage>
    );
  }

  const draftStop = itemId ? draftStopFor(s) : null;
  if (itemId && draftStop) return <SellDraftStop s={s} itemId={itemId} why={draftStop} />;

  // A saved draft asks its own pickup (SellDraftSettings), so a failed setup read never holds it up.
  if (first.failed && !itemId) {
    return (
      <AppPage title={tr("sf.sellAnItem")} onBack={goBack} narrow>
        <ErrorState variant="inline" title={tr("sf.fs.loadFailed")} body={tr("sf.fs.loadFailedBody")} onRetry={first.reload} />
      </AppPage>
    );
  }

  const problems = postProblems(s, first, !!itemId);
  // S-F2: a draft with its own ways and address, from a seller whose setup is saved, isn't asked for them again.
  const draftAsksPickup = !!itemId && !(first.settled && !first.failed && !!first.needs && !anyNeeded(first.needs)
    && savedWays.length > 0 && !!form.pickupAddress.trim() && !!form.areaLabel.trim() && !pickupWindowsProblem(windows));
  // DEC-320: a signed-in member with no photo and nothing brought back sees the card folded (a guest has no AI, so theirs stays open).
  const folded = !itemId && !filling && !s.isGuest && s.photoTotal === 0 && !s.keptWork.restored;
  // Photos still being prepared are on their way, so "Add a photo" is not a problem yet (Post waits for them).
  const bad = problems.find((p) => !(p.at === "photos" && uploading > 0)) ?? null;
  // DEC-322: photos in and nothing typed yet, so sign-up is where the writing happens.
  // FTUD-88: a guest who chose "Fill it in myself" signs up to post, not to have it written.
  const guestCta = s.photoTotal > 0 && !form.title.trim() && !guestSelfFill ? "sf.gu.ctaWrite" : "sf.gu.cta";
  /** The words for what blocks Post, shown in the row they belong to once Post was tapped. */
  const problemAt = (at: Where): ReactNode => {
    const here = tried ? problems.find((p) => p.at === at) : null;
    return here ? <p role="alert" className="text-ds-13 font-semibold text-destructive-ink" data-testid="sell-form-problem" data-problem-at={at}>{here.message}</p> : null;
  };
  const post = async () => {
    setFilling(true);
    setCheckWritten(false);
    track("declutter_sell_post_tapped", { guest: s.isGuest });
    if (bad) {
      track("declutter_sell_post_blocked", { at: bad.at, guest: s.isGuest });
      setTried(true);
      if (bad.at === "title" || bad.at === "price" || bad.at === "size" || bad.at === "category" || bad.at === "condition") setOpen(bad.at);
      requestAnimationFrame(() => document.querySelector(`[data-sell-row="${bad.at}"]`)?.scrollIntoView?.({ block: "center" }));
      return;
    }
    if (uploading > 0) {
      setTried(false);
      setPostWhenWritten("photos");
      return;
    }
    if (s.isGuest) {
      setTried(false);
      setAskSignup(true);
      track("declutter_sell_guest_signup_shown", {});
      // On the device now, not after the save delay: the next tap may leave for sign-up.
      void s.keptWork.saveNow();
      requestAnimationFrame(() => document.querySelector("[data-sell-guest-signup]")?.scrollIntoView?.({ block: "center" }));
      return;
    }
    if (writing) {
      setTried(false);
      setPostWhenWritten(ai.state.status === "busy" ? "ai" : "setup");
      return;
    }
    // TICK-1: tapped before the server said if they confirmed the statements before. A first listing is asked now.
    if (!(await s.tax.confirm())) {
      setTried(true);
      requestAnimationFrame(() => document.querySelector('[data-sell-row="tax"]')?.scrollIntoView?.({ block: "center" }));
      return;
    }
    // A first sale: its address, times and settings are saved first (the setup screen's saveSellerSetup), then it posts.
    if (!itemId && first.needs && anyNeeded(first.needs)) {
      setSettingUp(true);
      setSetupNote(null);
      try {
        await first.save();
        track("declutter_sell_setup_saved", {});
      } catch (err) {
        // Said in the Pickup box (the exact-spot note there already says "I'm at this address" for an inexact one).
        setSetupNote(firstSaleProblem(err));
        requestAnimationFrame(() => document.querySelector('[data-sell-row="pickup"]')?.scrollIntoView?.({ block: "center" }));
        return;
      } finally {
        setSettingUp(false);
      }
    }
    void s.onPublish();
  };
  postNow.current = () => void post();

  /** What the open Price row holds under the price box. */
  const priceExtras = (): ReactNode => {
    if (itemId) return <div className="space-y-3 pt-1"><SellFreeToggle s={s} />{!form.free && <SellDropsCard s={s} />}</div>;
    if (form.free) return <div className="pt-1"><SellFreeNote /></div>;
    return (
      <div className="space-y-2 pt-1">
        {/* FTU-1696: what happens to the price each evening is said with the price, not in the settings rows below. */}
        {!s.isGuest && <SellDropsLine value={dropsValue(form, starting)} firstSale={firstSale} changeTo="/declutter/settings?from=sell" control={starting ? (
          <Switch aria-label={tr("lp.dropsSwitch")} checked={form.drops} onCheckedChange={(v) => s.set("drops", v === true)} data-sell-row-drops={form.drops ? "on" : "off"} />
        ) : undefined} />}
        <SellBundleLine />
      </div>
    );
  };

  return (
    // Audit 11-10 F341: a giveaway keeps its title on a phone too, so the first heading there is not just "Show it off".
    // Deep audit 11-22 #12: the back arrow sat alone on its own row over "Show it off". Selling now reads like giving
    // away ("<- Give it away"): the arrow beside the page's title at every width, the step head below it.
    <AppPage title={tr(form.free ? "sf.giveItAway" : "sf.sellAnItem")} onBack={goBack} narrow>
      <div className="space-y-6" data-sell-one-screen="">
        {/* FTUD-12: who selling here is for, before any photo or sign-up. */}
        <SellForLouisianaLine />
        {/* DEC-413: which Wanted post this listing answers; after Post the seller sees the offer and says Send. */}
        {s.answer && <WantedAnswerCard answer={s.answer} />}
        {s.answer && <WantedAnswerConfirm answer={s.answer} offer={s.answerOffer} sending={s.answerSending} onSend={(c) => void s.sendAnswer(c)} onSkip={s.skipAnswer} />}
        {s.freeChoice && (
          // Area 06 H1 (11-18): "Give away free" with a priced draft kept on this device asks, never opens the draft.
          <div role="status" className="space-y-3 rounded-[20px] border border-border bg-card p-4" data-sell-free-or-draft="">
            <p className="text-ds-14 font-semibold text-foreground">{tr("sf.freeOrDraft")}</p>
            <p className="text-ds-13 text-muted-foreground">{tr("sf.freeOrDraftSub")}</p>
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={s.freeChoice.continueDraft}>{tr("sf.continueDraft")}</Button>
              <Button type="button" size="sm" className="rounded-full" onClick={s.freeChoice.startFree}>{tr("sf.startFree")}</Button>
            </div>
          </div>
        )}
        {s.keptWork.restored && !s.freeChoice && (
          <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] border border-border bg-card p-4" data-sell-kept="">
            <p className="min-w-0 flex-1 text-ds-14 font-semibold text-foreground">{tr(resuming ? "sf.gu.back" : "sf.kept")}</p>
            <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setAskStartOver(true)}>{tr("sf.startOver")}</Button>
          </div>
        )}
        <ConfirmSheet open={askStartOver} title={tr("lp.bv.startOverQ")} confirmLabel={tr("sf.startOver")} cancelLabel={tr("sf.keepMyListing")} plain
          onConfirm={() => { setAskStartOver(false); void s.keptWork.finish().then(onStartOver); }} onClose={() => setAskStartOver(false)} testId="sell-start-over">
          {tr("sf.startOverBody")}
        </ConfirmSheet>
        {/* FTU-0141 / FTU-1678 (fix queue 12-03 Q1-14 review): back from a sign-up confirmed in another browser
            (?resume=draft) with no listing kept here. It is still on the device where it was started; say so instead
            of an empty form with no word. */}
        {resuming && s.keptWork.nothingKept && !s.keptWork.restored && !s.freeChoice && (
          <p role="status" className="rounded-[20px] border border-border bg-card p-4 text-ds-14 text-foreground" data-sell-resume-not-here="">{tr("sf.gu.notHere")}</p>
        )}
        <ConfirmSheet open={leaveTo !== null} onClose={() => setLeaveTo(null)} title={tr("sf.ds.leaveQ")} confirmLabel={tr("sf.ds.leave")} cancelLabel={tr("sf.ds.keepEditing")} testId="leave-draft" plain
          onConfirm={() => { const to = leaveTo; setLeaving(true); setLeaveTo(null); if (to) navigate(to); }}>
          {tr("sf.ds.leaveBody")}
        </ConfirmSheet>
        {s.keptWork.note && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink" data-sell-not-kept="">{s.keptWork.note}</p>}

        <section className="space-y-4" aria-labelledby="sell-step" data-sell-row="photos">
          <StepHead title={tr("sf.showItOff")} sub={tr(s.isGuest ? "sf.gu.photosSub" : DECLUTTER_MIN_PHOTOS === 1 ? "sf.photosSubOne" : "sf.photosSub", { n: DECLUTTER_MIN_PHOTOS, max: MAX_PHOTOS })} />
          <SellPhotos
            uploaded={photos.data ?? []}
            held={held}
            onFiles={(f) => {
              track("declutter_sell_photo_added", { n: f.length, guest: s.isGuest });
              void s.onFiles(f);
            }}
            onRemoveUploaded={(photoId) => void s.onRemovePhoto(photoId)}
            onReorderUploaded={(from, to) => void s.reorderUploaded(from, to)}
            onRemoveHeld={(i) => setHeld((h) => h.filter((_, j) => j !== i))}
            uploading={uploading}
            heldFailed={s.failedHeld > 0}
            refusedNote={s.refusedNote}
            onMakeCover={s.makeCover}
            onReorderHeld={s.reorderHeld}
            coverUndo={s.coverUndo ? s.undoCover : null}
            free={form.free}
            tipDone={ai.state.status === "done" || s.keptWork.restored || !!itemId}
            aiPanel={aiAsk || ai.state.status !== "idle" ? <SellAiDraftPanel state={ai.state} onRun={() => void ai.run()} oneScreen free={form.free} onSkip={ai.skip} /> : null}
          />
          {/* FTU-1790: the photo problem sits right under the photos, never under the Sell it for me card. */}
          {problemAt("photos")}
        </section>

        <SellSummaryCard
          s={s}
          fold={folded ? { onOpen: () => setFilling(true) } : null}
          selfFill={guestSelfFill}
          onSelfFill={() => setGuestSelfFill(true)}
          open={open}
          setOpen={setOpen}
          problems={{ title: problemAt("title"), price: problemAt("price"), category: problemAt("category"), condition: problemAt("condition"), size: problemAt("size") }}
          // LEAD-FREE-MOVE (owner 2026-10-31): "Give it away free" is a choice on the sell chooser's first screen
          // (?free=1), not a tick on the Price row; a free listing's row says what free means and offers "Charge for it".
          // LEAD-OFFERS-CHOICE part (2): a priced listing's row has its own Accept offers switch.
          // A saved draft was saved with its own free tick and price drops, so it has them here instead of the settings rows.
          priceExtras={priceExtras()}
          // What will happen, before Post (owner 2026-11-01): the seller's settings as rows of this card, one Change to
          // Settings. The choices themselves are made ahead (owner 2026-10-30).
          moreProblem={!!problemAt("settings")}
          settingsRows={s.isGuest || itemId ? null : (
            <SellingSettingsRows
              pickup={pickup}
              drops={null}
              makeFree={form.free ? null : makeFreeValue(autoFreeWanted)}
              problem={problemAt("settings")}
              // FTU-1778: no saved settings yet, so these are starting choices (the drops switch is in the Price row).
              starting={starting}
              // FTU-1229: on a first listing (no address, no times saved) the Pickup box owns the times until the first
              // post, so the row doesn't say them a second time. Change comes back here.
              // DEC-312: either one missing is enough, since the Pickup box then shows that part.
              hidePickup={!!(first.needs?.pickup || first.needs?.times)}
              hideHead={firstSale}
              changeTo="/declutter/settings?from=sell"
              stays={tr(s.keepUpWanted ? "lp.lifeKeepUp" : "lp.life")}
            />
          )}
        />

        <KidsSafetyLine category={form.category} seller />

        {itemId && <SellDraftSettings s={s} itemId={itemId} asked={draftAsksPickup} problem={problemAt("pickup")} />}

        {!itemId && first.needs && !folded && (
          <FirstSalePickup s={s} needs={first.needs} saved={pickup}
            problem={<>{problemAt("pickup")}{setupNote && <p role="alert" className="text-ds-13 font-semibold text-destructive-ink" data-first-sale-problem="">{setupNote}</p>}</>} />
        )}

        {/* FTUD-3: a small item's one-time "Can you mail it?" (hidden unless declutter_shipping is on). */}
        {!folded && !itemId && <SellShipAsk s={s} />}

        {!s.isGuest && !folded && s.tax.askBox && <div className="space-y-2" data-sell-row="tax"><SellTaxBox s={s} />{problemAt("tax")}</div>}

        <BuyerPreview s={s} />
        {s.failedHeld > 0 && (
          <div role="alert" className="space-y-3 rounded-[20px] border border-border bg-card p-4" data-photo-trouble="">
            <p className="text-ds-15 font-semibold text-foreground">{s.failedHeld === 1 ? tr("sf.onePhotoFailed") : tr("sf.photosFailed", { n: s.failedHeld })}. {tr("sf.notUpYet")}</p>
            {s.photoFailure && <p className="text-ds-14 text-muted-foreground [overflow-wrap:anywhere]">{s.photoFailure}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" size="sm" className="rounded-full" disabled={uploading > 0} onClick={() => void s.onPublish()}>{tr("sf.tryAgain")}</Button>
              {s.photoCount > 0 && (
                <Button type="button" size="sm" variant="outline" className="rounded-full" disabled={uploading > 0} onClick={() => void s.onPublish({ withoutFailed: true })}>
                  {s.photoCount === 1 ? tr("sf.postWithOne") : tr("sf.postWith", { n: s.photoCount })}
                </Button>
              )}
            </div>
          </div>
        )}
        {/* LEAD-POST-SLOW (owner 2026-10-31: "Post it does nothing"): the pointer by the button names what blocks Post, so a
            tap whose marked row is out of sight is never a tap that did nothing. */}
        {tried && bad && <p className="text-ds-13 font-semibold text-destructive-ink" data-testid="sell-form-pointer">{tr("sf.notPosted", { problem: bad.message })}</p>}
        {postWhenWritten && (
          <div className="flex flex-wrap items-center justify-between gap-2" role="status" data-post-when-written="">
            <p className="min-w-0 flex-1 text-ds-14 text-foreground">{postWhenWritten !== "photos" ? tr("sf.stillWriting") : uploading === 1 ? tr(s.isGuest ? "sf.addingOneThenOn" : "sf.addingOneThenPost") : tr(s.isGuest ? "sf.addingThenOn" : "sf.addingThenPost", { n: uploading })}</p>
            {/* FTUD-89: the seller can stop waiting for the writer and post what they filled in (a missing line is
                marked as usual). The setup wait stays: it is what keeps a saved setup from being overwritten. */}
            {postWhenWritten === "ai" && ai.state.status === "busy" && (
              <Button type="button" size="sm" className="btn-grad-primary rounded-full" data-post-it-now="" onClick={() => { ai.skip(); setPostWhenWritten("setup"); }}>{tr("sf.postItNow")}</Button>
            )}
            <Button type="button" size="sm" variant="outline" className="rounded-full" onClick={() => setPostWhenWritten(null)}>{tr("sf.dontPostYet")}</Button>
          </div>
        )}
        {checkWritten && !postWhenWritten && <p role="status" className="text-ds-14 font-semibold text-foreground" data-check-written="">{tr("sf.checkWritten")}</p>}
        {/* Owner 2026-11-01: while it goes up, a clear in-progress view (Uploading photos -> Checking -> Live), not only a
            greyed button; the done view after is unchanged. */}
        {s.publishing && <SellProgress title={tr("sf.posting")} rows={[{ name: form.title.trim() || tr("sf.yourItem"), step: s.postStage }]} note={s.postStep ? `${s.postStep}. ${tr("sf.keepOpen")}` : tr("sf.keepOpen")} />}
        {/* The sign-up step takes the button's place once asked for: one next step on screen, not two. */}
        {/* V-227: a guest is told, before the button, that what they typed is kept through sign-up. */}
        {s.isGuest && !askSignup && <p className="text-ds-14 text-muted-foreground" data-sell-guest-kept="">{tr("sf.gu.keepNote")}</p>}
        {!s.isGuest && !s.tax.askBox && <TaxByPosting />}
        {s.isGuest && askSignup ? <SellGuestSignup onCreate={s.finishAsGuest} /> : (
        <Button type="button" className="w-full rounded-full" disabled={s.publishing || s.saving || !!postWhenWritten || settingUp || s.tax.checking} onClick={() => void post()}>
          {s.publishing ? (s.postStep ?? tr("sf.postingShort")) : settingUp ? tr("sf.fs.saving") : s.isGuest ? tr(guestCta) : tr("sf.postIt")}
        </Button>
        )}
        {itemId && (
          <Button type="button" variant="outline" className="w-full rounded-full" disabled={s.publishing || s.saving || ai.state.status === "busy"} onClick={() => void s.saveForLater().then((all) => { if (!all) setTried(true); })} data-sell-save-draft="">
            {s.saving && !s.publishing ? tr("sf.ds.saving") : tr("sf.ds.finishLater")}
          </Button>
        )}
        <p role="status" className="sr-only" data-post-step="">{s.publishing ? s.postStep : ""}</p>
        {/* FTU-1253 / V-233: the other ways out sit under Post (the payouts prompt stays last), not above the form: "Sell it for me" (owner 2026-10-19:
            a new listing only) and More ways as the same card row, so neither is a small link floating between cards.
            FTUD-90: guests see the other ways too, and saved Sell-several work adds its Continue link. */}
        {!itemId && s.photoTotal === 0 && !s.keptWork.restored && (
          <div className="space-y-2" data-sell-other-ways="">
            {!s.isGuest && kept.data?.bunch && (
              <Button asChild variant="link" size="wrapSm" className="justify-start px-0 text-left font-semibold text-[hsl(var(--sage-ink))]">
                <Link to={kept.data.moving ? SELL_MOVE_PATH : SELL_BUNCH_PATH} data-sell-continue-bunch="">{tr("sf.continueBunch")}</Link>
              </Button>
            )}
            <ListRowLink to={SELL_CHOOSER_PATH} data-sell-more-ways="" className="gap-3 rounded-2xl border border-border bg-card px-4 py-3">
              <Layers className="h-5 w-5 shrink-0" aria-hidden />
              <span className="flex-1 min-w-0">
                <span className="block font-semibold text-ds-13">{tr(form.free ? "sf.moreWaysFree" : "sf.moreWays")}</span>
                <span className="block text-ds-11 text-muted-foreground">{tr(form.free ? "sf.moreWaysFreeSub" : "sf.moreWaysSub")}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
            </ListRowLink>
          </div>
        )}
        {!itemId && !form.free && ai.state.status !== "done" && !s.keptWork.restored && <SellItForMeEntry />}
        {/* Payouts: only once money is owed (owner 2026-10-27, list first, set up at first sale); never on a give-away,
            which earns nothing (audit 1110 F340). Audit 11-10 F327: under Post it, not over the form: it arrives after
            its reads and pushed the whole form down (layout shift 0.169). */}
        {!form.free && !s.isGuest && <SellerPayoutPrompt />}
      </div>
    </AppPage>
  );
}
