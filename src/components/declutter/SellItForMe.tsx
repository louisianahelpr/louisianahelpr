/**
 * "Sell it for me" (owner order 2026-10-19 ~21Z; src/lib/declutter/sellForMe.ts).
 * A seller who doesn't want to photograph and list things picks who helps,
 * in one sheet:
 *   A. Hire a local Helpr: Post a Job, pre-filled as a Declutter Help job.
 *   B. Ask a local business: nearby shops in "Declutter and estate sale
 *      services", on the Shops Browse card. Only while the 'shops' switch is
 *      on for the viewer; otherwise the sheet offers A alone.
 * "Request a quote" opens the member's chat with that business (Shops
 * messages, Q1947) on its shop page, the message box started with "I'd like a
 * quote to help sell my items: " for them to finish and send. The card itself
 * opens the shop's page.
 * The entry shows only where Declutter shows (the 'declutter' switch).
 */
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ChevronRight, HandHelping, UserRound } from "lucide-react";
import { Sheet, SheetContent, SheetHero } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { ListRow } from "@/components/ui/ListRow";
import { ErrorState } from "@/components/ui/ErrorState";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { useFeature } from "@/hooks/useFeature";
import { useAgeGate } from "@/hooks/useAgeGate";
import { browseShops, fetchShopCardExtras } from "@/lib/shops/api";
import { shopsErrorMessage } from "@/lib/shops/errors";
import { openShopTalk } from "@/lib/shops/talk";
import { SELL_FOR_ME_SHOP_CATEGORY } from "@/lib/declutter/sellForMe";
import { ShopBrowseCard } from "@/components/shops/ShopBrowseCard";
import { categoryLabel, useShopCategories } from "@/components/shops/shopsUi";
import { useDeclutterOrigin } from "./useDeclutterOrigin";
import { focusSheetItself } from "./focusSheetItself";
import { HelprListExplainSheet } from "./HelprListExplainSheet";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";

/** At most this many businesses in the sheet, nearest first. */
const MAX_SHOPS = 6;

/** The two "who helps" rows wear the shared ListRow (Q2709, 11-05) in this card look: icon, text, chevron. */
const ROW = "gap-3 rounded-2xl border border-border bg-card px-4 py-3";

/**
 * The way in: on the Sell an item page, for a new listing. Opens the sheet. (The Selling tab's "More ways to sell"
 * opens the sell chooser instead, whose "Have a Helpr list it for me" goes straight to Post a job: owner 2026-10-30.)
 */
export function SellItForMeEntry() {
  const { t } = useLanguage();
  const declutterOn = useFeature("declutter");
  const shopsOn = useFeature("shops");
  const { underAge, explain, gatedProps } = useAgeGate();
  const [open, setOpen] = useState(false);
  const [explaining, setExplaining] = useState(false);
  // Audit 10-30 #21: with Shops off there is only one choice to make, so no sheet asks for it.
  const tap = () => {
    if (shopsOn) setOpen(true);
    else if (underAge) explain("post");
    else setExplaining(true);
  };
  if (!declutterOn) return null;
  return (
    <>
      <ListRow className={ROW} onClick={tap} data-testid="sell-it-for-me-entry" {...(shopsOn ? {} : gatedProps("post"))}>
        <HandHelping className="h-5 w-5 shrink-0" aria-hidden />
        <span className="flex-1 min-w-0">
          <span className="block font-semibold text-sm">{t("sf.sifm.title")}</span>
          <span className="block text-xs text-muted-foreground">{t("sf.sifm.sub")}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
      </ListRow>
      <SellItForMeSheet open={open} onOpenChange={setOpen} onHire={() => { setOpen(false); setExplaining(true); }} />
      <HelprListExplainSheet open={explaining} onClose={() => setExplaining(false)} />
    </>
  );
}

function SellItForMeSheet({ open, onOpenChange, onHire }: { open: boolean; onOpenChange: (open: boolean) => void; onHire: () => void }) {
  const { t } = useLanguage();
  const shopsOn = useFeature("shops");
  // Under 18 cannot post a job (Q1586): the choice is greyed and a tap says why.
  const { underAge, explain, gatedProps } = useAgeGate();
  const hireHelpr = () => {
    if (underAge) {
      explain("post");
      return;
    }
    onHire();
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" floor onOpenAutoFocus={focusSheetItself} className="max-h-[90dvh] overflow-y-auto">
        <SheetHero title={t("sf.sifm.title")} />
        <div className="space-y-5" data-testid="sell-it-for-me-sheet">
          <p className="text-sm text-muted-foreground">
            {t("sf.sifm.pick")}
          </p>
          <ListRow className={ROW} onClick={hireHelpr} data-testid="sell-for-me-hire-helpr" {...gatedProps("post")}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
              <UserRound className="h-5 w-5" aria-hidden />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-ds-15">{t("sf.sifm.hire")}</span>
              <span className="block text-ds-13 text-muted-foreground">
                {t("sf.sifm.hireBody")}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </ListRow>
          {shopsOn && open && <LocalBusinesses />}
        </div>
      </SheetContent>
    </Sheet>
  );
}

/**
 * Option B: nearby shops that sell things for people. With none nearby it only says so: "Hire a local Helpr" sits
 * right above, and a second "Hire a Helpr instead" button did the same thing (deep audit #34, shot 107).
 */
function LocalBusinesses() {
  const { t } = useLanguage();
  const { origin } = useDeclutterOrigin();
  const from = origin.status === "ready" ? { lat: origin.lat, lng: origin.lng } : null;
  const categories = useShopCategories();
  const shops = useQuery({
    queryKey: ["shops", "browse", from?.lat ?? null, from?.lng ?? null, "category", SELL_FOR_ME_SHOP_CATEGORY],
    queryFn: () => browseShops({ lat: from?.lat ?? null, lng: from?.lng ?? null, category: SELL_FOR_ME_SHOP_CATEGORY }),
    enabled: origin.status !== "pending",
  });
  const list = (shops.data ?? []).slice(0, MAX_SHOPS);
  const ids = list.map((s) => s.id);
  const extras = useQuery({
    queryKey: ["shops", "browse-extras", ids.join(",")],
    queryFn: () => fetchShopCardExtras(ids),
    enabled: shops.isSuccess && ids.length > 0,
  });
  const loading = origin.status === "pending" || shops.isLoading || categories.isLoading || (ids.length > 0 && extras.isLoading);
  const navigate = useNavigate();
  // Q1947: "Request a quote" opens (or makes) the member's one chat with that business, on its shop page, with the
  // quote line started in the message box (?ask=quote; ShopTalk.tsx quoteDraft, msg.shop.quoteDraft).
  const ask = useMutation({
    mutationFn: (shopId: string) => openShopTalk(shopId),
    onSuccess: (talkId, shopId) => navigate(`/shops/${shopId}?talk=${talkId}&ask=quote`),
  });
  const group = categories.data?.find((c) => c.slug === SELL_FOR_ME_SHOP_CATEGORY)?.group_slug ?? null;
  // Audit 11-30 #86 (sell-forme-375-1.png): with no business offering this near the member, the heading "Or ask a local
  // business" sat over an empty "none yet" card. Then the section is not drawn: the sheet's one choice is the Helpr.
  // A failed read still shows its error with Try again.
  if (!loading && !shops.isError && list.length === 0) return null;

  return (
    <section className="space-y-3" aria-labelledby="sell-for-me-businesses" data-testid="sell-for-me-businesses">
      <div>
        <h3 id="sell-for-me-businesses" className="font-semibold text-ds-15">{t("sf.sifm.orBusiness")}</h3>
        <p className="text-ds-13 text-muted-foreground">{t("sf.sifm.orBusinessBody")}</p>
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
              <ShopBrowseCard shop={s} category={categoryLabel(categories.data, s.category)} group={group} extras={extras.data?.get(s.id)} />
              <div className="flex items-center gap-2 px-0.5">
                <SectionActionPill
                  variant="outline"
                  disabled={ask.isPending}
                  onClick={() => ask.mutate(s.id)}
                  data-testid="sell-for-me-request-quote"
                >
                  {t("sf.sifm.quote")}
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
    </section>
  );
}
