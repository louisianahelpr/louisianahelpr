/**
 * "Get help selling" (FTU-0843, owner 2026-12-11; first built 2026-10-19, src/lib/declutter/sellForMe.ts).
 * A seller who wants a hand picks who helps, in one sheet, each choice with its money line:
 *   A. Hire a local Helpr: Post a Job, pre-filled as a Declutter Help job.
 *   B. Ask a friend: manager mode's setup (ManagerPanel), only while 'declutter_manager' is on for the viewer.
 *   C. Ask a local business: nearby shops in "Declutter and estate sale
 *      services", on the Shops Browse card. Only while the 'shops' switch is
 *      on for the viewer.
 * "Request a quote" opens the member's chat with that business (Shops
 * messages, Q1947) on its shop page, the message box started with "I'd like a
 * quote to help sell my items: " for them to finish and send. The card itself
 * opens the shop's page.
 * The entry shows only where Declutter shows (the 'declutter' switch).
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { Camera, ChevronRight, UserRound, Users } from "lucide-react";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ListRow } from "@/components/ui/ListRow";
import { ErrorState } from "@/components/ui/ErrorState";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { useFeature } from "@/hooks/useFeature";
import { useAgeGate } from "@/hooks/useAgeGate";
import { browseShops, fetchMyShopId } from "@/lib/shops/api";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { openShopTalk } from "@/lib/shops/talk";
import { ShopBrowseCard } from "@/components/shops/ShopBrowseCard";
import { categoryLabel } from "@/components/shops/shopsUi";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { focusSheetItself } from "./focusSheetItself";
import { HelprListRows, useHelprListRows } from "./HelprListExplainSheet";
import { Button } from "@/components/ui/button";
import { SELL_FOR_ME_PRICE_BANDS, SELL_FOR_ME_SHOP_CATEGORY, sellForMePostJobPath } from "@/lib/declutter/sellForMe";
import { ManagerPanelGate } from "./ManagerPanelGate";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";

/** FTUD-264: the first price band (SELL_FOR_ME_PRICE_BANDS), never typed by hand. */
const [FIRST_BAND] = SELL_FOR_ME_PRICE_BANDS;
const HIRE_BALLPARK = { low: `$${FIRST_BAND.low}`, high: `$${FIRST_BAND.high}`, n: FIRST_BAND.upTo };

/**
 * At most this many businesses in the sheet, nearest first. DEC-567: six stacked cards ran past a phone screen; the
 * sheet shows three and "See all on Shops" opens the rest in that Shops group.
 */
const MAX_SHOPS = 3;

/** The "who helps" rows wear the shared ListRow (Q2709, 11-05) in this card look: icon, text, chevron. */
const ROW = "gap-3 rounded-2xl border border-border bg-card px-4 py-3";

/** The line under "Get help selling": it names only the choices this viewer's sheet really has. */
export function useGetHelpLine(): string {
  const { t } = useLanguage();
  const shopsOn = useFeature("shops");
  const friendOn = useFeature("declutter_manager");
  if (friendOn) return shopsOn ? t("gh.sub") : t("gh.subFriend");
  return shopsOn ? t("gh.subBusiness") : t("sf.sifm.sub");
}

/**
 * The way in: one "Get help selling" row (FTU-0843), on the Sell an item page for a new listing, in the sell
 * chooser and in Selling Tools. It opens the one sheet below; the three old offers are its choices.
 */
export function SellItForMeEntry() {
  const { t } = useLanguage();
  const declutterOn = useFeature("declutter");
  const line = useGetHelpLine();
  const [open, setOpen] = useState(false);
  if (!declutterOn) return null;
  return (
    <>
      <ListRow className={ROW} onClick={() => setOpen(true)} data-testid="sell-it-for-me-entry">
        {/* V-231: a camera says what the helper comes to do (photos and listings). */}
        <Camera className="h-5 w-5 shrink-0" aria-hidden />
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-ds-13">{t("sf.hl.title")}</span>
          <span className="block text-ds-11 text-muted-foreground">{line}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </ListRow>
      <GetHelpSellingSheet open={open} onOpenChange={setOpen} />
    </>
  );
}

/** One sheet, a choice per way of getting help, each with its money line. Friend only while 'declutter_manager' is on, businesses only while Shops is. */
export function GetHelpSellingSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useLanguage();
  const shopsOn = useFeature("shops");
  const friendOn = useFeature("declutter_manager");
  // Under 18 cannot post a job (Q1586): the choice is greyed and a tap says why.
  const { underAge, explain, gatedProps } = useAgeGate();
  // FTUD-108: how hiring works folds open in this sheet, not a second sheet over it.
  const [explaining, setExplaining] = useState(false);
  const [friend, setFriend] = useState(false);
  const navigate = useNavigate();
  const helprRows = useHelprListRows();
  const close = (o: boolean) => { onOpenChange(o); if (!o) { setFriend(false); setExplaining(false); } };
  const hireHelpr = () => {
    if (underAge) {
      explain("post");
      return;
    }
    setExplaining(true);
  };
  return (
    <>
      <Sheet open={open} onOpenChange={close}>
        <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto">
          <SheetHero title={t("sf.hl.title")} />
          <div className="space-y-5" data-testid="sell-it-for-me-sheet">
            {friend ? (
              <ManagerPanelGate only="setup" startOpen onDone={() => close(false)} />
            ) : explaining ? (
              <section aria-labelledby="helpr-explain-title" className="space-y-3" data-helpr-explain="" data-testid="get-help-hire-folded">
                <h3 id="helpr-explain-title" className="font-semibold text-ds-15">{t("sf.hl.sheetTitle")}</h3>
                <HelprListRows rows={helprRows} />
                <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                  <Button type="button" variant="outline" onClick={() => setExplaining(false)}>{t("sf.hl.notNow")}</Button>
                  <Button type="button" className="btn-grad-primary" onClick={() => { close(false); navigate(sellForMePostJobPath()); }}>{t("sf.hl.postJob")}</Button>
                </div>
              </section>
            ) : (
              <>
                <p className="text-ds-13 text-muted-foreground">{t("sf.sifm.pick")}</p>
                <ListRow className={ROW} onClick={hireHelpr} data-testid="sell-for-me-hire-helpr" {...gatedProps("post")}>
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                    <UserRound className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block font-semibold text-ds-15">{t("gh.hire")}</span>
                    <span className="block text-ds-13 text-muted-foreground">{t("gh.hireMoney")}</span>
                    {/* FTUD-264 (12-11): a ballpark and "you approve each one" before the explain sheet, from the one price table. */}
                    <span className="block text-ds-13 text-muted-foreground" data-hire-ballpark="">{t("gh.hireBallpark", HIRE_BALLPARK)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                </ListRow>
                {friendOn && (
                  <ListRow className={ROW} onClick={() => setFriend(true)} data-testid="get-help-friend">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Users className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold text-ds-15">{t("gh.friend")}</span>
                      <span className="block text-ds-13 text-muted-foreground">{t("gh.friendMoney")}</span>
                    </span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </ListRow>
                )}
                {shopsOn && open && <LocalBusinesses />}
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

/**
 * Option C: nearby shops that sell things for people. With none nearby it only says so: "Hire a local Helpr" sits
 * right above, and a second "Hire a Helpr instead" button did the same thing (deep audit #34, shot 107).
 */
function LocalBusinesses() {
  const { t } = useLanguage();
  const { origin } = useDeclutterOrigin();
  const from = origin.status === "ready" ? { lat: origin.lat, lng: origin.lng } : null;
  const shops = useQuery({
    queryKey: ["shops", "browse", from?.lat ?? null, from?.lng ?? null, "category", SELL_FOR_ME_SHOP_CATEGORY],
    queryFn: () => browseShops({ lat: from?.lat ?? null, lng: from?.lng ?? null, category: SELL_FOR_ME_SHOP_CATEGORY }),
    enabled: origin.status !== "pending",
  });
  // SHO-024: the member's own shop is never offered back to them (shop_visible_to always shows an owner their shop, and
  // its "Request a quote" could only answer "This is your own shop."). Same cached read as /shops.
  const myShop = useQuery({ queryKey: ["shops", "mine"], queryFn: fetchMyShopId });
  const all = (shops.data ?? []).filter((s) => !myShop.data || s.id !== myShop.data);
  const list = all.slice(0, MAX_SHOPS);
  const moreGroup = all.length > MAX_SHOPS ? (all[0]?.group_slug ?? null) : null;
  // SHO-011: the card's cover, hours, category name and group come with the row.
  const loading = origin.status === "pending" || shops.isLoading;
  const navigate = useNavigate();
  // Q1947: "Request a quote" opens (or makes) the member's one chat with that business, on its shop page, with the
  // quote line started in the message box (?ask=quote; ShopTalk.tsx quoteDraft, msg.shop.quoteDraft).
  const ask = useMutation({
    mutationFn: (shopId: string) => openShopTalk(shopId),
    onSuccess: (talkId, shopId) => navigate(`/shops/${shopId}?talk=${talkId}&ask=quote`),
  });
  // Audit 11-30 #86 (sell-forme-375-1.png): with no business offering this near the member, the heading "Ask a local
  // business" sat over an empty "none yet" card. Then the section is not drawn: the sheet's one choice is the Helpr.
  // A failed read still shows its error with Try again.
  if (!loading && !shops.isError && list.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="sell-for-me-businesses" data-testid="sell-for-me-businesses">
      <div>
        <h3 id="sell-for-me-businesses" className="font-semibold text-ds-15">{t("sf.sifm.orBusiness")}</h3>
        <p className="text-ds-13 text-muted-foreground">{t("sf.sifm.orBusinessBody")} {t("gh.businessMoney")}</p>
      </div>
      {shops.isError ? (
        <ErrorState variant="inline" title={t("sf.sifm.loadFailed")} body={shopsErrorMessage(shops.error)} onRetry={() => void shops.refetch()} />
      ) : loading ? (
        <div role="status" aria-label={t("sf.sifm.loading")} className="space-y-2">
          <Skeleton className="aspect-[2/1] w-full rounded-2xl bg-photo-empty" />
          <Skeleton className="h-4 w-2/5" />
          <Skeleton className="h-3.5 w-3/5" />
        </div>
      ) : (
        // One card across in a phone-width sheet, two side by side once the sheet is wide (desktop).
        <ul className="grid gap-x-4 gap-y-6 sm:grid-cols-2">
          {list.map((s) => (
            <li key={s.id} className="min-w-0 space-y-2" data-testid="sell-for-me-shop">
              <ShopBrowseCard shop={s} category={s.category_label ?? categoryLabel(undefined, s.category)} group={s.group_slug ?? null} />
              <div className="flex items-center gap-2 px-0.5">
                {/* DEC-567: only the tapped pill says it is opening; the others stay put until it does. */}
                <SectionActionPill
                  variant="outline"
                  disabled={ask.isPending}
                  aria-busy={ask.isPending && ask.variables === s.id}
                  onClick={() => ask.mutate(s.id)}
                  data-testid="sell-for-me-request-quote"
                >
                  {ask.isPending && ask.variables === s.id ? t("sf.sifm.opening") : t("sf.sifm.quote")}
                </SectionActionPill>
              </div>
              {ask.isError && ask.variables === s.id && (
                <p role="alert" className="px-0.5 text-ds-13 text-destructive-ink">
                  {shopsErrorMessage(ask.error)}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {!loading && !shops.isError && all.length > MAX_SHOPS && (
        <Link
          to={moreGroup ? `/shops?group=${encodeURIComponent(moreGroup)}` : "/shops"}
          className="link-standard inline-flex min-h-11 items-center text-ds-14 font-semibold text-primary"
          data-testid="sell-for-me-see-all"
        >
          {t("sf.sifm.seeAll")}
        </Link>
      )}
    </section>
  );
}
