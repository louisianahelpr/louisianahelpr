/**
 * "What do you want to sell?" (owner 2026-10-30): the first step every Sell button opens (the section top bar's
 * "Sell an item", the Create sheet, Browse's "Sell something", the Selling tab's "More ways to sell"). Modelled on
 * Post a job's first step: the same Bodoni question and helper, and the same big cards (the shared ChoiceCard), each
 * with an icon and one line. Each card goes straight on to the flow that already exists:
 *   1. One item: the one-screen Sell flow.
 *   2. Sell a bunch: /declutter/sell?mode=bunch.
 *   3. Moving out sale: Sell a bunch with a move-out date, only while 'declutter_moving_out' is on for the viewer.
 *   4. Give it away free: the one-screen Sell flow with Free on (?free=1).
 *   5. Get help selling (FTU-0843): one sheet with Hire a local Helpr (what that means, then Post a job, pre-filled
 *      ?sellForMe=1), Ask a friend and Ask a local business.
 *   6. Post what you're looking for (FTU-1305): the Wanted form, only while 'declutter_wanted' is on for the viewer.
 * Under 18 sees the same notice as the Sell flow (the server refuses selling and buying anyway).
 * Guard: src/components/declutter/declutterSellChooser.test.tsx.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gift, History, Images, Package } from "lucide-react";
import { Link } from "react-router-dom";
import { useSellBack } from "./useSellBack";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { savedSellWork, type SavedSellWorkInfo } from "@/lib/declutter/bunchSaved";
import AppPage from "@/components/AppPage";
import { ChoiceCard } from "@/components/ui/ChoiceCard";
import { SPACE } from "@/components/ui/designScale";
import { useAgeGate } from "@/hooks/useAgeGate";
import { useFeature } from "@/hooks/useFeature";
import { NOT_ALLOWED_HELP_PATH } from "@/lib/declutter/notAllowed";
import { SELL_BUNCH_PATH, SELL_FREE_PATH, SELL_MOVE_PATH, SELL_ONE_PATH, WANTED_POST_PATH } from "@/lib/declutter/sellChooser";
import { DeclutterNotice } from "./declutterUi";
import { SellerHiddenNotice } from "./DeclutterTabHeads";
import { GetHelpSellingSheet, useGetHelpLine } from "./SellItForMe";
import { focusSheetItself } from "./focusSheetItself";
import { Sheet, SheetContent, SheetFooter, SheetHero, SheetSecondaryAction } from "@/components/ui/sheet";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { track } from "@/lib/analytics";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclSell";
import "@/lib/i18n/enSellForm";

/** FTU-1232: which way a seller picked on the chooser (a funnel step; nothing about the item). */
const picked = (choice: "one" | "bunch" | "free") => () => track("declutter_sell_chooser_pick", { choice });

const ICON = "h-5 w-5";
/** A "More ways" row (area 06b L8: they were 13px underlined links): a 48px list row at body size, never a card. */
const MORE_LINK = "flex min-h-12 w-full items-center justify-between gap-3 px-4 py-2 text-left text-ds-15 font-semibold text-foreground after:content-['›'] after:text-ds-17 after:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** FTU-1236: a "More ways" row says what it is in one muted line under its name, as the cards do. */
function MoreText({ title, line }: { title: string; line: string }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span>{title}</span>{" "}
      <span className="text-ds-13 font-normal text-muted-foreground">{line}</span>
    </span>
  );
}

/** FTU-1259: the kept bunch's line: its item count when it has items, else the plain line. */
export function keptBunchLine(k: SavedSellWorkInfo | undefined): string {
  const n = k?.bunchItems ?? 0;
  if (k?.moving) return n > 0 ? t(n === 1 ? "dsc.kept.moveLine1" : "dsc.kept.moveLineN", { n }) : t("dsc.kept.moveLine");
  return n > 0 ? t(n === 1 ? "dsc.kept.bunchLine1" : "dsc.kept.bunchLineN", { n }) : t("dsc.kept.bunchLine");
}

/** FTU-1259: the kept one item's line: its title (or "Untitled") and how many photos. */
export function keptOneLine(k: SavedSellWorkInfo | undefined): string {
  const title = k?.oneTitle || t("dsc.kept.untitled");
  const n = k?.onePhotos ?? 0;
  return n === 0 ? title : t(n === 1 ? "dsc.kept.onePhoto1" : "dsc.kept.onePhotoN", { title, n });
}

/** Both kinds of kept work: which one to go back to (the chooser's one Continue row opens this). */
function KeptWorkSheet({ open, onClose, bunchTo, bunchLine, oneLine }: { open: boolean; onClose: () => void; bunchTo: string; bunchLine: string; oneLine: string }) {
  const webDesktop = useIsWebDesktop();
  return (
    <Sheet open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent side="bottom" floor={!webDesktop} onOpenAutoFocus={focusSheetItself}
        className={`bg-premium-page ${webDesktop ? "sm:max-w-[520px]" : ""}`} data-kept-work="">
        <SheetHero title={t("dsc.continue")} />
        <div className="mt-2 flex flex-col gap-3">
          <ChoiceCard compact data-kept-choice="bunch" to={bunchTo} icon={<Images className={ICON} />} title={bunchTo === SELL_MOVE_PATH ? t("dsc.kept.move") : t("dsc.kept.bunch")} line={bunchLine} />
          <ChoiceCard compact data-kept-choice="one" to={SELL_ONE_PATH} icon={<Package className={ICON} />} title={t("dsc.one")} line={oneLine} />
        </div>
        <SheetFooter className="mt-4">
          <SheetSecondaryAction onClick={onClose}>{t("dsc.notNow")}</SheetSecondaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export default function DeclutterSellChooser() {
  useLanguage(); // FTU-1305: the Wanted link's words are in both languages
  const { underAge } = useAgeGate();
  const movingOut = useFeature("declutter_moving_out");
  const wanted = useFeature("declutter_wanted");
  const helpLine = useGetHelpLine();
  const [gettingHelp, setGettingHelp] = useState(false);
  const goBack = useSellBack();
  // LEAD-BUNCH-DRAFT-KEEP (owner 10-31): work kept on this device is offered first, so leaving never feels like losing it.
  const { user } = useCurrentUser();
  const kept = useQuery({ queryKey: ["declutter", "saved-sell-work", user?.id], queryFn: () => savedSellWork(user!.id), enabled: !!user?.id, staleTime: 0 });
  const [choosingKept, setChoosingKept] = useState(false);
  const bunchTo = kept.data?.moving ? SELL_MOVE_PATH : SELL_BUNCH_PATH;
  // FTU-1259: each kept row names what it holds (the item's title and photos, the bunch's item count), not "Your one item."
  const bunchLine = keptBunchLine(kept.data);
  const oneLine = keptOneLine(kept.data);
  // One kind kept: the row goes straight back to it. Both: it opens KeptWorkSheet to pick one.
  const continueTo = kept.data?.bunch && kept.data.one ? { to: undefined } : kept.data?.bunch ? { to: bunchTo }
    : kept.data?.one ? { to: SELL_ONE_PATH } : null;
  return (
    // Deep audit 11-22 #12: one title beside the back arrow ("<- Sell something") at every width; a phone showed the
    // arrow alone on its own row, and 1440 showed "<- Sell" with a second "Sell something" under it.
    <AppPage title={t("dsc.title")} onBack={goBack} narrow>
      <div className="space-y-5" data-sell-chooser="">
        {/* FTUD-172: a seller whose listings are hidden from buyers hears it before listing more. */}
        {user?.id && <SellerHiddenNotice userId={user.id} />}
        {underAge ? (
          <DeclutterNotice tone="warn" title={t("sf.underAgeTitle")}>
            {t("sf.underAgeBody")}
          </DeclutterNotice>
        ) : (
          // Owner pick 5 (11-08; lead decision, NOT camera-first because of bulk upload): + Sell opens a SHORT chooser of
          // three: One item (photos first), Several at once (the bunch flow) and Give away free. Moving sale, a Helpr
          // listing it and a Wanted post sit in one small "More ways" row under them (they were three more cards).
          <section className={`flex flex-col ${SPACE.cardGap}`} aria-label={t("dsc.title")}>
            {/* Audit 11-10 F324: "How many things?" did not fit Give away free; the question now fits all three cards.
                Deep audit 11-22 #12: the title is the page's own (beside the arrow); only the question stays here. */}
            {!continueTo && <p className="text-ds-14 text-muted-foreground">{t("dsc.ask")}</p>}
            {/* LEAD-BUNCH-DRAFT-KEEP (owner 10-31): kept work is ONE compact row first; both kinds kept, it opens a small choice. */}
            {continueTo && (
              <ChoiceCard slim data-sell-choice="continue" to={continueTo.to} onClick={continueTo.to ? undefined : () => setChoosingKept(true)}
                icon={<History className="h-4 w-4" />} title={t("dsc.continue")} />
            )}
            <ChoiceCard data-sell-choice="one" onClick={picked("one")} to={SELL_ONE_PATH} icon={<Package className={ICON} />} title={t("dsc.one")} line={t("dsc.oneLine")} />
            <ChoiceCard data-sell-choice="bunch" onClick={picked("bunch")} to={SELL_BUNCH_PATH} icon={<Images className={ICON} />} title={t("dsc.bunch")} line={t("dsc.bunchLine")} />
            <ChoiceCard data-sell-choice="free" onClick={picked("free")} to={SELL_FREE_PATH} icon={<Gift className={ICON} />} title={t("dsc.free")} line={t("dsc.freeLine")} />
            <nav aria-label={t("dsc.moreWays")} data-sell-other="" className="flex flex-col overflow-hidden rounded-2xl border border-border bg-card divide-y divide-border">
              {/* Area 06b L8: the label heads a short list of rows (was a row of 13px links). Polish audit 11-27 #64: a
                  heading, so no colon. */}
              <span className="w-full px-4 pb-1 pt-3 text-ds-13 font-semibold text-muted-foreground">{t("dsc.moreWays")}</span>
              {/* FTU-1236 (fix queue 12-03 Q3-43): each row has a line saying what it is; the Wanted row says it's for buying. */}
              {/* FTUD-90: a guest is shown the moving sale too (the switch reads false signed out; the move screen asks them to
                  sign up, and every move call checks the switch on the server). */}
              {(movingOut || !user) && <Link data-sell-choice="move" to={SELL_MOVE_PATH} className={MORE_LINK}><MoreText title={t("dsc.more.move")} line={t("dsc.more.moveLine")} /></Link>}
              <button type="button" data-sell-choice="helpr" onClick={() => setGettingHelp(true)} className={MORE_LINK}><MoreText title={t("sf.hl.title")} line={helpLine} /></button>
              {wanted && <Link data-sell-choice="wanted" to={WANTED_POST_PATH} className={MORE_LINK}><MoreText title={t("dsl.wh.post")} line={t("dsc.more.wantedLine")} /></Link>}
            </nav>
            <GetHelpSellingSheet open={gettingHelp} onOpenChange={setGettingHelp} />
            <KeptWorkSheet open={choosingKept} onClose={() => setChoosingKept(false)} bunchTo={bunchTo} bunchLine={bunchLine} oneLine={oneLine} />
            {/* FTUD-171: the not-allowed list before anything is posted, not only after a flag. */}
            <p className="text-ds-13 text-muted-foreground">
              <Link to={NOT_ALLOWED_HELP_PATH} className="font-semibold text-foreground underline underline-offset-2" data-sell-not-allowed="">{t("dsc.notAllowed")}</Link>
            </p>
          </section>
        )}
      </div>
    </AppPage>
  );
}
