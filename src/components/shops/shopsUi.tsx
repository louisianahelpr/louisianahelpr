/**
 * Shops: shared words and small pieces for the three screens
 * (docs/specs/local-shops-prep.md; migration 20261017061155_shops_profiles).
 * Plain words only: no codes reach the member.
 */
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enShopsBrowse";
import { wordInLang } from "@/lib/i18n/inLang";
import { BadgeCheck, FileCheck2, IdCard, Landmark, ShieldCheck, Star, Store } from "lucide-react";
import { STAR_ON_CLS } from "@/lib/starColor";
import { Link, Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/EmptyState";
import { ErrorState } from "@/components/ui/ErrorState";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogAcknowledgeAction, DialogContent, DialogDescription, DialogFooter, DialogHero } from "@/components/ui/dialog";
import AppPage from "@/components/AppPage";
import { useFeature, useFeatureStatus } from "@/hooks/useFeature";
import { useAuthReady } from "@/hooks/useAuthReady";
import { featureSwitchSettled } from "@/lib/featureSwitchQuery";
import { BrowseEmptyState } from "@/components/ui/BrowseEmptyState";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { fetchShopCategories, type ShopBadges, type ShopCategory } from "@/lib/shops/api";
import type { MsgKey } from "@/lib/i18n/en";
import { SHOPS_ERROR_COPY } from "@/lib/shops/errors";
import { fetchHasOpenShopOrder } from "@/lib/shops/orders";
import { hideUnopenedInApp } from "@/lib/hideUnopenedInApp";

export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The fixed category list (L54), from the server's shop_categories table. */
export function useShopCategories(enabled = true) {
  return useQuery({
    queryKey: ["shops", "categories"],
    queryFn: fetchShopCategories,
    enabled,
    staleTime: 60 * 60 * 1000,
  });
}

/**
 * SHO-014 (Shops audit 01#13): shop_categories holds English labels only, so a Spanish reader gets the category and
 * group by slug from the dictionary (shb.cat.<slug>, shb.group.<slug>); English, or a slug with no Spanish yet, keeps
 * the server's words.
 */
export function shopCategoryWord(slug: string, english: string): string {
  return wordInLang(`shb.cat.${slug}`, english);
}

export function categoryLabel(categories: ShopCategory[] | undefined, slug: string): string {
  const found = categories?.find((c) => c.slug === slug);
  return found ? shopCategoryWord(found.slug, found.label) : wordInLang("shb.cat.other", "Other");
}

/**
 * SHO-115: categories a new shop can't pick yet. Every rental must tick "It is not a bounce house or another
 * inflatable" (src/lib/shops/items.ts), so a Bounce houses shop has nothing it can list until inflatables are allowed
 * with a checked registration. A shop that already chose one keeps it (keep), so its saved category still shows.
 */
const CATEGORIES_NOT_OPEN_YET: ReadonlySet<string> = new Set(["bounce_houses"]);

export function pickableCategories(categories: ShopCategory[] | undefined, keep?: string | null): ShopCategory[] | undefined {
  return categories?.filter((c) => !CATEGORIES_NOT_OPEN_YET.has(c.slug) || c.slug === keep);
}

/** Category groups in the owner's order. */
export function categoryGroups(categories: ShopCategory[] | undefined): { slug: string; label: string; items: ShopCategory[] }[] {
  const out: { slug: string; label: string; items: ShopCategory[] }[] = [];
  for (const c of categories ?? []) {
    let g = out.find((x) => x.slug === c.group_slug);
    if (!g) {
      g = { slug: c.group_slug, label: wordInLang(`shb.group.${c.group_slug}`, c.group_label), items: [] };
      out.push(g);
    }
    g.items.push({ ...c, label: shopCategoryWord(c.slug, c.label) }); // SHO-049: the picker on Edit my shop too
  }
  return out;
}

// SHO-014: each badge's words come from the dictionary (shb.badge.<key>), so Español reads Spanish.
// SHO-431: and what each one means, for the "What the badges mean" sheet.
const BADGES: { key: keyof ShopBadges; label: MsgKey; meaning: MsgKey; icon: typeof IdCard }[] = [
  // SHO-424: spec O11. Computed by shop_badges on every read; its words claim no ID check.
  { key: "verified", label: "shb.badge.verified", meaning: "shb.badgeWhy.verified", icon: Store },
  { key: "id_checked", label: "shb.badge.id_checked", meaning: "shb.badgeWhy.id_checked", icon: IdCard },
  { key: "licensed", label: "shb.badge.licensed", meaning: "shb.badgeWhy.licensed", icon: BadgeCheck },
  { key: "insured", label: "shb.badge.insured", meaning: "shb.badgeWhy.insured", icon: ShieldCheck },
  { key: "permit", label: "shb.badge.permit", meaning: "shb.badgeWhy.permit", icon: FileCheck2 },
  { key: "registered", label: "shb.badge.registered", meaning: "shb.badgeWhy.registered", icon: Landmark },
];

/** The badges a shop has earned (L47, L55, L56); each was checked by someone other than the owner. */
export function ShopBadgeList({ badges, compact = false }: { badges: ShopBadges | null | undefined; compact?: boolean }) {
  const { t: tr } = useLanguage();
  const [explaining, setExplaining] = useState(false);
  const earned = BADGES.filter((b) => badges?.[b.key]);
  if (earned.length === 0) return null;
  const pill = `inline-flex items-center gap-1 rounded-full border border-border bg-muted/60 text-foreground ${compact ? "px-2 py-0.5 text-ds-11" : "px-2.5 py-1 text-ds-11"}`;
  return (
    <>
      <ul className="flex flex-wrap gap-1.5" aria-label={tr("shb.badges")}>
        {earned.map(({ key, label, icon: Icon }) => (
          <li key={key} className={compact ? pill : "inline-flex"}>
            {compact ? (
              // A browse card is one link already, so its pills stay plain words.
              <>
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {tr(label)}
              </>
            ) : (
              // SHO-431: on the shop page each pill opens one sheet that says what every badge means and who checked it.
              <Button type="button" variant="ghost" size="wrapSm" className={`${pill} whitespace-nowrap font-normal tracking-normal [&_svg]:size-3.5`} onClick={() => setExplaining(true)} aria-haspopup="dialog">
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {tr(label)}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!compact && (
        <Dialog open={explaining} onOpenChange={setExplaining}>
          <DialogContent>
            <DialogHero title={tr("shb.badgeWhy.title")} />
            <DialogDescription asChild>
              <div className="space-y-2" data-testid="shop-badges-explained">
                <ul className="space-y-2">
                  {BADGES.map(({ key, label, meaning, icon: Icon }) => (
                    <li key={key} className="flex gap-2">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                      <span><span className="font-semibold">{tr(label)}:</span> {tr(meaning)}</span>
                    </li>
                  ))}
                </ul>
                <p>{tr("shb.badgeWhy.footer")}</p>
              </div>
            </DialogDescription>
            <DialogFooter>
              <DialogAcknowledgeAction>{tr("shb.badgeWhy.ok")}</DialogAcknowledgeAction>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

/** The words of each badge a shop has earned, in BADGES order (the member's language). */
export function earnedBadgeWords(badges: ShopBadges | null | undefined, tr: (k: MsgKey) => string): string[] {
  return BADGES.filter((b) => badges?.[b.key]).map((b) => tr(b.label));
}

/**
 * SHO-026: the phone's Browse row has no room for the badge list, so it shows ONE compact trust mark: the first earned
 * badge's icon and word, and "+n" for the rest. Nothing when none is earned. sm and up keep the full ShopBadgeList.
 */
export function ShopBadgeMark({ badges, className = "" }: { badges: ShopBadges | null | undefined; className?: string }) {
  const { t: tr } = useLanguage();
  const earned = BADGES.filter((b) => badges?.[b.key]);
  if (earned.length === 0) return null;
  const { label: firstLabel, icon: Icon } = earned[0];
  return (
    <span data-card-badge-mark="" className={`inline-flex shrink-0 items-center gap-0.5 text-foreground ${className}`}>
      <Icon className="h-3.5 w-3.5 shrink-0 text-[hsl(var(--bark))]" aria-hidden />
      <span>{tr(firstLabel)}</span>
      {earned.length > 1 && <span className="text-muted-foreground">+{earned.length - 1}</span>}
    </span>
  );
}

/** The owner's one star rating (G11), or "No reviews yet". */
export function ShopRating({ rating, count }: { rating: number | null; count: number }) {
  // SHO-014: the rating words read the dictionary (they were English in Español).
  const { t: tr } = useLanguage();
  if (!count) return <span className="text-ds-11 text-muted-foreground">{tr("shb.rating.none")}</span>;
  // Shops H9: the shop's rating shows only at 3 or more reviews (the server returns no average below that).
  if (rating == null) return <span className="text-ds-11 text-muted-foreground">{count === 1 ? tr("shb.rating.notYet1") : tr("shb.rating.notYet", { count })}</span>;
  const shown = Number(rating).toFixed(1);
  return (
    <span className="inline-flex items-center gap-1 text-ds-11">
      <Star className={`h-3.5 w-3.5 ${STAR_ON_CLS}`} aria-hidden />
      <span className="font-semibold" aria-hidden>{Number(rating).toFixed(1)}</span>
      <span className="text-muted-foreground" aria-hidden>({count})</span>
      <span className="sr-only">{count === 1 ? tr("shb.rating.sr1", { rating: shown }) : tr("shb.rating.sr", { rating: shown, count })}</span>
    </span>
  );
}

/**
 * A plain-English block in place of a control the member cannot use yet.
 * Spec v2 palette (audit 2026-10-21): no amber box. Both tones are the one
 * card surface; "warn" keeps role="alert" and marks its title with the
 * --alert ink, the one colour the spec gives problems.
 */
/**
 * `empty` (read as wholePage, so the gradient-site scan never takes it for the file's `empty` const): V-460 / V-478 (audit 12-16): a page's whole empty state (no shop yet, no orders yet). On a wide screen it
 * was 13px text in a card stretched across 1,145px; it is a centred card of readable width with a larger title.
 */
export function ShopsNotice({ title, children, tone = "info", empty: wholePage = false }: { title: string; children?: ReactNode; tone?: "info" | "warn"; empty?: boolean }) {
  return (
    <div
      role={tone === "warn" ? "alert" : "status"}
      data-shops-empty={wholePage ? "" : undefined}
      className={wholePage
        ? "mx-auto w-full max-w-xl rounded-[20px] border border-border bg-card p-5 text-ds-15 text-foreground"
        : "rounded-[20px] border border-border bg-card p-4 text-ds-13 text-foreground"}
    >
      <p className={wholePage ? "text-ds-18 font-semibold" : "font-semibold"} style={tone === "warn" ? { color: "hsl(var(--alert-ink))" } : undefined}>{title}</p>
      {children && <div className="mt-1 text-muted-foreground">{children}</div>}
    </div>
  );
}

/**
 * Renders Shops only when the hidden 'shops' switch is on for this member.
 * While the server's answer loads it renders the page's real AppPage header
 * (same title and back link) with a screen-reader status and no bones (the
 * Rentals/Quotes loading-frame pattern). A settled "off" is "Opens soon" in
 * the shared Browse empty state (Q2005: an old or shared link never lands on
 * a bare 404). Never the protection: every RPC refuses too.
 */
export function ShopsGate({ children, title, backTo, skeleton, allowOpenOrders = false }: {
  children: ReactNode; title: string; backTo?: string; skeleton?: ReactNode;
  /**
   * SHO-004 (L91: accepted orders finish when Shops is switched off): a member with an open order (held or accepted,
   * as buyer or shop) still gets the screen, under "Shops is paused for now". The order RPCs it uses need no switch.
   */
  allowOpenOrders?: boolean;
}) {
  const { t: tr } = useLanguage(); // SHO-049: the screen reader's loading line in the member's language
  const enabled = useFeature("shops");
  // SHO-006: a switch read that failed (after its retry) is "couldn't check", never "Coming soon".
  const { failed, tryAgain } = useFeatureStatus("shops");
  const { user, isReady } = useAuthReady();
  const qc = useQueryClient();
  const settled = !enabled && isReady && (!user || featureSwitchSettled(qc, "shops", user.id));
  const uid = user?.id ?? null;
  const openOrder = useQuery({
    queryKey: ["shops", "has-open-order", uid],
    queryFn: () => fetchHasOpenShopOrder(uid!),
    enabled: allowOpenOrders && settled && !!uid,
  });
  // SHO-067: a screen that already opened stays mounted when the switch turns off (typed edits and an owner's shop are
  // not swapped for "Coming soon"); a note says Shops is closed for a short time and saving is off.
  const wasOpen = useRef(false);
  if (enabled) wasOpen.current = true;
  if (enabled || wasOpen.current) {
    // One tree shape whether on or kept open, so React keeps the screen's own state when the switch turns off.
    const kept = !enabled;
    return (
      <ShopsPausedContext.Provider value={kept}>
        <ShopsKeptOpenContext.Provider value={kept}>
          {kept ? (
            <div className="fixed inset-x-0 bottom-safe-nav z-40 mx-auto w-full max-w-md px-4" data-rail-inset="" data-testid="shops-closed-kept-open">
              <ShopsNotice title={tr("shb.paused.closedTitle")}>{tr("shb.paused.closedBody")}</ShopsNotice>
            </div>
          ) : null}
          {children}
        </ShopsKeptOpenContext.Provider>
      </ShopsPausedContext.Provider>
    );
  }
  if (settled && allowOpenOrders && uid && openOrder.data === true) {
    return <ShopsPausedContext.Provider value>{children}</ShopsPausedContext.Provider>;
  }
  // A failed read is "no open order": the member sees Coming soon, as before (fails closed).
  const checking = settled && allowOpenOrders && !!uid && openOrder.isPending && openOrder.fetchStatus !== "idle";
  // After the open-order branch (Q2-04 review): a member with an open order keeps it on a failed switch read.
  if (settled && failed && !checking) return <ShopsCheckFailed title={title} backTo={backTo} sectionRoot={!!skeleton} onRetry={tryAgain} />;
  // SHO-032: the iPhone app lists no closed section and says nothing is "coming soon" (owner 10-31); an old
  // notification or a shared /shops link opened there goes Home instead.
  if (settled && !checking && hideUnopenedInApp()) return <Navigate to="/home" replace />;
  if (settled && !checking) return <ShopsOpensSoon title={title} backTo={backTo} sectionRoot={!!skeleton} />;
  // A section's own root (/shops) passes its section frame: a sub-screen's AppPage draws a back arrow there.
  if (skeleton) return <>{skeleton}</>;
  return (
    <AppPage title={title} backTo={backTo}>
      <p className="sr-only" role="status">{tr("shb.loadingMore")}</p>
    </AppPage>
  );
}

/** SHO-004: true under a ShopsGate that let an open order through while the switch is off. */
const ShopsPausedContext = createContext(false);
/** SHO-067: true when ShopsGate kept an open screen after the switch turned off (it shows its own note). */
const ShopsKeptOpenContext = createContext(false);

/** SHO-004: true when ShopsGate let an open order through with Shops switched off (the screen shows orders only). */
export function useShopsPaused(): boolean {
  return useContext(ShopsPausedContext);
}

/** SHO-004: "Shops is paused for now", shown on an order list only while ShopsGate let it through switched off. */
export function ShopsPausedNotice() {
  const paused = useShopsPaused();
  const keptOpen = useContext(ShopsKeptOpenContext);
  const { t: tt } = useLanguage();
  if (!paused || keptOpen) return null;
  return <ShopsNotice title={tt("shb.paused.title")}>{tt("shb.paused.body")}</ShopsNotice>;
}

/** The words a member sees while Shops has not opened to them (Q2005), in English; Spanish is shb.soonBody's (SHO-014). */
export const SHOPS_OPENS_SOON_BODY = "Local shops open here soon. Until then, hire help in Jobs or buy and sell in Declutter.";

/**
 * Q2005: Shops is still switched off for this member. The section's own root (/shops) keeps its section frame; a
 * sub-screen keeps its AppPage title and back link. Both show the one shared Browse empty state, in its one spot.
 */
function ShopsOpensSoon({ title, backTo, sectionRoot }: { title: string; backTo?: string; sectionRoot: boolean }) {
  // SHO-014: "Muy pronto" and its line in Español (soon.full is the menu's own word).
  const { t: tr } = useLanguage();
  const empty = (
    <BrowseEmptyState
      icon={Store}
      title={tr("soon.full")} /* the menu's word, F139 (owner's UI audit 11-09) */
      body={tr("shb.soonBody")}
      action={
        // FTU-0897: the same two ways on as Homes' Coming soon, so the two closed sections read as siblings.
        <div className="flex flex-wrap justify-center gap-2" data-shops-soon-links="">
          <Button asChild variant="outline" size="sm">
            <Link to="/jobs">{tr("shb.soon.browseJobs")}</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link to="/declutter">{tr("shb.soon.browseDeclutter")}</Link>
          </Button>
        </div>
      }
    />
  );
  // FTU-1597: a closed sub-page's back arrow went to /shops, another Coming soon (a loop); it goes home instead.
  return <ShopsGateFrame title={title} backTo={closedBackTo(backTo)} sectionRoot={sectionRoot} body={empty} />;
}

/** FTU-1597: while Shops is closed, "back to /shops" lands on the same Coming soon, so it means Home. */
export function closedBackTo(backTo: string | undefined): string | undefined {
  return backTo === "/shops" ? "/home" : backTo;
}

/**
 * The frame a ShopsGate state sits in: the section's own frame at /shops, else the sub-screen's AppPage. The state's
 * words come in as `body` (not children), so a page that renders one is read as framed by those shells
 * (shellConsistency follows a childless component to what it returns).
 */
function ShopsGateFrame({ title, backTo, sectionRoot, body }: { title: string; backTo?: string; sectionRoot: boolean; body: ReactNode }) {
  // SHO-014: the section's title in the member's language ("Tiendas"), as the dock says it.
  const { t: tr } = useLanguage();
  if (sectionRoot) {
    return (
      <SectionScreen section="shops" title={tr("nav.shops")} globalSearch={false} search={null} showAdd={false}>
        {body}
      </SectionScreen>
    );
  }
  return (
    <AppPage title={title} backTo={backTo}>
      {body}
    </AppPage>
  );
}

/**
 * SHO-006 (Shops audit 01#3): the 'shops' switch read failed, so we don't know whether Shops is open to this member.
 * Saying "Coming soon" would be false once Shops is open to everyone; this says we couldn't check and offers Try again.
 */
export function ShopsCheckFailed({ title, backTo, sectionRoot, onRetry }: { title: string; backTo?: string; sectionRoot: boolean; onRetry: () => void }) {
  const { t: tr } = useLanguage();
  return (
    <ShopsGateFrame
      title={title}
      backTo={backTo}
      sectionRoot={sectionRoot}
      body={
        <div className="flex">
          <ErrorState variant="inline" title={tr("shb.gate.failedTitle")} body={tr("shb.gate.failedBody")} onRetry={onRetry} retryLabel={tr("core.tryAgain")} />
        </div>
      }
    />
  );
}

/**
 * One group of order cards under a Shops tab (owner, 2026-10-19): the
 * section-dashboard header (uppercase title + count) over the existing cards.
 */
export function OrderGroup({ title, count, empty, children }: { title: string; count: number; empty: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2" aria-label={title}>
      <h2 className="px-1 text-ds-13 font-bold uppercase tracking-[0.06em] text-muted-foreground">
        {title}
        <span className="ml-1.5 text-foreground/70">{count}</span>
      </h2>
      {count === 0 ? <p className="px-1 text-ds-13 text-muted-foreground">{empty}</p> : <ul className="space-y-3">{children}</ul>}
    </section>
  );
}

/**
 * The one title a shop link that leads nowhere wears (shops audit 11-10 F3). Audit 12-1 #49: it said "isn't taking
 * orders right now" even for a link that never existed (/shops/not-a-shop, a random uuid), as if the shop were real
 * and only paused. shops_public_shop answers a paused shop by name (its own "is paused for now" title, S044); every
 * other dead link (closed, hidden, never existed) reads as a link that isn't working ("shb.un.title"), in the
 * member's language. The words live in enShopsBrowse/esShopsBrowse, which both screens that draw this card import
 * (PublicShopView, ShopView); shopsUi itself does not, so Declutter's SellItForMe (categories only) never loads them.
 *
 * A shop link that leads nowhere (paused, closed, no live item, never existed): the one
 * empty-state layout, not a warning box (spec v2 rebuild, audit 2026-10-21). Shops audit 11-10 F3 (lead): the
 * server's own "This shop isn't available." under a title that said the same is left out. Audit 12-1 #49: "Browse
 * shops" only while Shops is open to this viewer; otherwise /shops is "Coming soon", a loop, so a member gets Browse
 * Declutter and Go home like a signed-out visitor.
 */
export function ShopUnavailable({ body, title }: { body?: string; title?: string }) {
  const { t: tr } = useLanguage();
  const sameAsTitle = !body || body === SHOPS_ERROR_COPY.shop_not_found;
  // Design audit areas 11-18 #11: Browse shops is behind sign-in while Shops is not open to guests, so a signed-out
  // visitor met a login wall. They get Browse Declutter and Go home; a member with Shops open keeps Browse shops.
  const { user } = useAuthReady();
  const shopsOpen = useFeature("shops");
  const member = !!user && shopsOpen;
  return (
    <div className="flex" role="alert">
      <EmptyState
        variant="inline"
        icon={Store}
        title={title ?? tr("shb.un.title")}
        // Q3-47 (V-445): "Find another local shop" only where the button goes to Shops; a visitor's button can't.
        body={sameAsTitle ? tr(member ? "shb.un.body" : "shb.un.bodyGuest") : body}
        action={
          member ? (
            <div className="flex flex-col items-center gap-3 w-full" data-shop-unavailable-member="">
              <Button asChild variant="primary" size="lg" className="w-full max-w-[280px] rounded-full">
                <Link to="/shops">{tr("shb.un.browseShops")}</Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <Link to="/">{tr("shb.un.goHome")}</Link>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 w-full" data-shop-unavailable-guest="">
              <Button asChild variant="primary" size="lg" className="w-full max-w-[280px] rounded-full">
                <Link to="/declutter">{tr("shb.un.browseDeclutter")}</Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="rounded-full">
                <Link to="/">{tr("shb.un.goHome")}</Link>
              </Button>
            </div>
          )
        }
      />
    </div>
  );
}
