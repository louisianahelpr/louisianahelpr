/**
 * BUY-16 (audit 10-30, High). Owner 10-30: "Guests see Declutter Browse and item pages; sign up to buy or offer; no
 * seller full name or address." Every Declutter link, shared listings and "Post to Facebook" included, went to the
 * login wall. A signed-out visitor now reads a listing while Declutter is open to everyone (features_open_to_everyone,
 * the landing's own answer); the server reads are the anon policies of 20261031060656_declutter_guest_read.sql.
 * While Declutter is not open to everyone, a guest still gets the login wall, as before. A read that FAILED (H2, audit
 * 11-08) shows the page: the wall is only for a definite "not open".
 */
import { REPORT_BACK_PARAM } from "@/lib/declutter/reportBack";
import { guestSaveHref, rememberPendingDeclutterSave } from "@/lib/declutter/guestSave";
import { useRef, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Flag, Star } from "lucide-react";
import { fetchGuestSellerCard, fetchGuestSellerFirstName, pickupsLabel } from "@/lib/declutter/api";
import { memberSinceLabel } from "@/lib/declutter/memberSince";
import { Link, Navigate, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/Notice";
import { StickyActionBar } from "@/components/ui/StickyActionBar";
import { HelprMark } from "@/components/HelprMark";
import { useSectionsOpen } from "@/components/landing/useSectionsOpen";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { useOfflineBannerOffset } from "@/lib/offlineBannerLayout";
import { DESKTOP_BAR_PAD_TOP } from "@/lib/desktopBar";
import { useMarkGuestTopBarOn } from "@/lib/guestTopBar";
import { useGuestPublicFrame } from "@/hooks/useGuestPublicFrame";
import { enGuest } from "@/lib/i18n/enGuest";
import { OLD_DECLUTTER_VIEWS, type OldDeclutterView } from "@/lib/declutter/tabs";
import { wordInLang } from "@/lib/i18n/inLang";
import { avatarInitials } from "@/lib/avatarImage";
import { track, AhaEvent } from "@/lib/analytics";

/** The way-in words that are boot words (enCore), so the public header needs no extra chunk. */
const CORE_GUEST = { "g.logIn": "Log in", "g.signUp": "Join free" } as const;
/** A guest word in the reader's language (design audit r2 #37), English from enGuest or enCore. */
const gw = (k: keyof typeof enGuest | keyof typeof CORE_GUEST) =>
  wordInLang(k, k in CORE_GUEST ? CORE_GUEST[k as keyof typeof CORE_GUEST] : enGuest[k as keyof typeof enGuest]);

function here(location: { pathname: string; search: string }): string {
  return encodeURIComponent(location.pathname + location.search);
}

/**
 * Exec review 12-07 E10: a guest on a free item saw only "Sign up to ask for it", so nothing said asking is a request
 * and the giver picks who gets it (not first come, first served). Members read it in free.rulesLine. One quiet line in
 * the price block (never under the sticky button: polish audit 11-27 #5). The giver's first name is the same read
 * (and query key) ItemPickupBlock and DeclutterQuestions already make for a guest, so no new request.
 */
export function DeclutterGuestFreeHow({ itemId }: { itemId: string }) {
  const name = useQuery({ queryKey: ["declutter", "guest-seller", itemId], queryFn: () => fetchGuestSellerFirstName(itemId) });
  const giver = name.data?.trim() || gw("g.theGiver");
  const line = wordInLang("g.freeHow", enGuest["g.freeHow"], { giver }).replace("{giver}", giver);
  return <p data-guest-free-how="" className="text-ds-13 text-muted-foreground">{line}</p>;
}

/**
 * DEC-056 (deep audit 12-03): most item views are guests, and a paid item said nothing about how buying works: offer or
 * Buy now, paying in the app, when the seller is paid, and the refund window. Three short rows, guests only.
 */
export function DeclutterGuestBuyHow({ offers }: { offers: boolean }) {
  const rows = [gw(offers ? "g.buyHow.offer" : "g.buyHow.buy"), gw("g.buyHow.pay"), gw("g.buyHow.wrong")];
  return (
    <section data-guest-buy-how="" aria-labelledby="guest-buy-how" className="space-y-1">
      <h2 id="guest-buy-how" className="text-base font-semibold">{gw("g.buyHow.head")}</h2>
      <ul className="list-disc space-y-0.5 pl-5 text-ds-13 text-muted-foreground">
        {rows.map((r) => <li key={r}>{r}</li>)}
      </ul>
    </section>
  );
}

/**
 * F359o (audit 11-10): the seller was reading their OWN listing when the session ended (sign-out elsewhere, token
 * expiry). The page quietly turned into the guest view ("Signing up is free..."), as if they had never had an
 * account. Remember that this viewer owned the listing earlier in this page view; once signed out, say so instead.
 */
export function useSignedOutOwner(ownListing: boolean, signedIn: boolean): boolean {
  const ownedBefore = useRef(false);
  if (ownListing) ownedBefore.current = true;
  return !signedIn && ownedBefore.current;
}

/** F359o: what the signed-out seller sees in place of the guest join line; Log in brings them back here. */
export function DeclutterSignedOutOwner() {
  const location = useLocation();
  return (
    <div data-signed-out-owner="" role="status" className="space-y-2 rounded-2xl border border-border bg-card p-3 text-ds-13">
      <p>{gw("g.signedOut")}</p>
      <Button asChild size="sm">
        <Link to={`/login?redirect=${here(location)}`}>{gw("g.logIn")}</Link>
      </Button>
    </div>
  );
}

/** DeclutterGate's signed-out branch: the page while Declutter is open to everyone, the login wall otherwise. */
export function DeclutterGuestGate({ children, skeleton }: { children: ReactNode; skeleton: ReactNode }) {
  const location = useLocation();
  const { open, settled, failed } = useSectionsOpen(true);
  if (!settled) return <>{skeleton}</>;
  // H2 (audit 11-08): a failed read (after its retries) FAILS OPEN to the public page, never the login wall. The
  // server's anon reads still refuse anything while Declutter is not open to everyone.
  if (failed || open?.has("declutter")) return <><DeclutterGuestTopBar />{children}</>;
  return <Navigate to={`/login?redirect=${here(location)}`} replace />;
}

/**
 * AUD31-67 (Guests on Declutter): a guest who opened a shared Declutter link had no brand and no way to the rest of
 * Louisiana Helpr. The H mark, a link to the landing page, sits in each guest join panel (Browse and item).
 */
function GuestBrand() {
  // Q2784: inside the public frame (useGuestPublicFrame) the public header already carries the logo.
  const publicFrame = useGuestPublicFrame();
  if (publicFrame) return null;
  return (
    <span data-guest-brand="" className="inline-flex shrink-0">
      {/* The H alone, as everywhere else (owner 2026-11-03, Q2042 option 1). */}
      <HelprMark to="/" size="sm" emblemOnly />
    </span>
  );
}

/**
 * AUD31-67, the rest: at desktop width AppShell keeps the top bar's band (DESKTOP_BAR_H, src/lib/desktopBar.ts) on
 * every page, but that bar (DesktopTopNav) is drawn only for a member, so a guest saw an empty 70px band above
 * "Declutter" with no header. A guest gets a slim bar in that band instead: the H logo (home) at the left, Log in and
 * Sign up at the right, both coming back to this page. Same height as the member's bar (its top pad plus an h-14
 * row). Phone widths keep no band, so nothing is drawn there.
 * Guard: src/components/declutter/declutterGuestTopBar.test.tsx.
 */
function DeclutterGuestTopBar() {
  // Q2784: on the web a guest page wears the public header (useGuestPublicFrame), so this bar steps aside there.
  const publicFrame = useGuestPublicFrame();
  const isWebDesktop = useIsWebDesktop() && !publicFrame;
  const location = useLocation();
  const bannerOffset = useOfflineBannerOffset();
  // F047: AppShell keeps this bar's room while it is drawn, so the page's header sits below it, never under it.
  useMarkGuestTopBarOn(isWebDesktop);
  if (!isWebDesktop) return null;
  return (
    <header
      data-guest-top-bar=""
      className="fixed left-0 right-0 z-50 glass-nav"
      style={{ paddingTop: DESKTOP_BAR_PAD_TOP, top: bannerOffset || 0, backdropFilter: "blur(20px)", WebkitBackdropFilter: "blur(20px)" }}
    >
      <div className="w-full flex h-14 items-center justify-between gap-3 px-6">
        <HelprMark to="/" size="md" emblemOnly />
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="ghost" className="rounded-full px-3">
            <Link to={`/login?redirect=${here(location)}`}>{gw("g.logIn")}</Link>
          </Button>
          <Button asChild size="sm" className="rounded-full px-4">
            <Link to={`/signup?redirect=${here(location)}`}>{gw("g.signUp")}</Link>
          </Button>
        </div>
      </div>
    </header>
  );
}

/**
 * A guest's Buy now / Make an offer (or Ask for it). Owner pick 1 (11-08, design audit B §5.6): a visitor from a
 * Facebook link sees the REAL buttons in the same sticky bar as a member; a tap goes to sign up and comes back to this
 * item (?redirect). Before, a sign-up card stood where the Buy button should be. One quiet line under the price block
 * says joining is free, with a Log in link for members on another device.
 * AUD31-68: a listing that takes no offers (accepts_offers false, Buy now only) never mentions an offer.
 */
export function DeclutterGuestJoin({ free, offers = true, trades = false, footer = null, reserved = false }: { free: boolean; offers?: boolean; trades?: boolean; footer?: ReactNode; reserved?: boolean }) {
  const location = useLocation();
  // AUD31-67 follow-up (lead 10-31): at desktop width the guest top bar already carries the logo, so the brand shows
  // only on a phone.
  const barShown = useIsWebDesktop();
  // Q2784: the public header (useGuestPublicFrame) carries Log in at every width, so the item panel does not repeat it.
  const publicFrame = useGuestPublicFrame();
  const loginShown = barShown || publicFrame;
  const label = free ? gw("g.askItem") : offers ? gw("g.buyOrOffer") : gw("g.buyItem");
  const signup = `/signup?redirect=${here(location)}`;
  // DEC-109: Make offer comes back from sign-up with the offer box open (DeclutterItemView reads ?do=offer once).
  const signupOffer = `/signup?redirect=${encodeURIComponent(`${location.pathname}${location.search}${location.search ? "&" : "?"}do=offer`)}`;
  // DEC-054 (fix queue 1203, Q4-44): someone is checking out. A member reads "Someone is buying this item." (OfferPanel),
  // so a guest does too, with no Buy or Offer button that would send them through sign-up for an item they can't buy.
  // A free item the giver already picked someone for reads like the members' free.pickedSomeone words, not "buying".
  if (reserved) {
    return (
      <section data-guest-join="reserved" className="space-y-3">
        <Notice title={gw(free ? "g.reservedFreeTitle" : "g.reservedTitle")}>{gw(free ? "g.reservedFreeBody" : "g.reservedBody")}</Notice>
        <Button asChild variant="outline" size="wrap" className="rounded-full px-3">
          {/* FTUD-66: "Sign up free to save it" saves it: back to this item with ?save=1, and remembered here too. */}
          <Link to={guestSaveHref(`${location.pathname}?save=1`)} onClick={() => rememberPendingDeclutterSave(location.pathname.split("/").pop() ?? "")} data-guest-reserved-signup="">{gw("g.reservedSignUp")}</Link>
        </Button>
      </section>
    );
  }
  return (
    <section data-guest-join="" aria-label={label} className="space-y-3 lg:contents">
      <StickyActionBar label={label} spacer={false} data-guest-buttons="" pinWide>
        {!free && offers && (
          <Button asChild variant="outline" size="wrap" className="rounded-full px-3 font-semibold">
            <Link to={signupOffer} data-guest-offer="" onClick={() => track(AhaEvent.DeclutterGuestTap, { action: "offer" })}>{gw("g.makeOffer")}</Link>
          </Button>
        )}
        <Button asChild size="wrap" className="rounded-full px-3">
          {/* Flow audit 11-23 (A2): 179 of 189 item views in 14 days were guests; this counts how many tap toward sign-up. */}
          <Link to={signup} data-guest-buy="" onClick={() => track(AhaEvent.DeclutterGuestTap, { action: free ? "ask" : "buy" })}>{free ? gw("g.signUpAsk") : gw("g.buyNow")}</Link>
        </Button>
      </StickyActionBar>
      {/* Polish audit 11-27 #5: no 11px "Signing up is free…" line under the sticky sign-up button (one sign-up action). */}
      <div className="flex items-center justify-end gap-3">
        {/* The desktop guest bar already has Log in (AUD31-67 follow-up): only a phone gets it here. Audit 1110 F318: as
            an inline underlined word it measured 36x14px; it is a 44px (h-11) outline pill now, like the Browse card's. */}
        {!loginShown && (
          <div className="flex shrink-0 items-center gap-2" data-guest-login="">
            {/* FTU-0161 (audit 12-3): the guest already sees the item; Log in names what they came to do. */}
            <Button asChild size="sm" variant="outline" className="rounded-full">
              <Link to={`/login?redirect=${here(location)}&reason=${free ? "ask" : offers ? "buy" : "buy_only"}`}>{gw("g.logIn")}</Link>
            </Button>
            <GuestBrand />
          </div>
        )}
      </div>
      {/* Trades audit 11-08 #3: a trade is one of the member's own listings, so a guest needs both. */}
      {trades && <p data-guest-trades="" className="text-ds-11 text-muted-foreground">{gw("g.trades")}</p>}
      {/* V-213: a guest sees the delivery prices by size too (the members' line under the buy buttons). */}
      {footer}
    </section>
  );
}

/**
 * V-213: where a member has the ask box and Report, a guest gets the way to both (each needs an account). It sits
 * under the guest's read-only Questions list, so the "Questions" heading above covers the ask part; Report is its own
 * small line below, where a member's "Report this listing" sits. Both log in and come back here.
 */
export function DeclutterGuestAskReport() {
  const location = useLocation();
  // NEW-12 (audit 12-25): the log-in page says why, and the item opens its report sheet after.
  const search = new URLSearchParams(location.search);
  search.set(REPORT_BACK_PARAM, "1");
  const login = `/login?redirect=${here({ pathname: location.pathname, search: `?${search}` })}&reason=report`;
  // FTUD-160: a guest usually has no account, so "Log in to ask" was a dead end. Join free comes first and lands back
  // on the Questions list; that questions are public is said before they start. Log in stays as the second link.
  const back = encodeURIComponent(`${location.pathname}${location.search}#declutter-questions`);
  return (
    <div className="space-y-2">
      <section data-guest-ask-report="" aria-label={gw("g.askTitle")} className="space-y-1">
        <p className="text-ds-13 text-muted-foreground">{gw("g.askBody")}</p>
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" size="sm" className="rounded-full">
            <Link to={`/signup?redirect=${back}`} data-guest-ask-signup="">{gw("g.askSignUp")}</Link>
          </Button>
          <Link to={`/login?redirect=${back}`} data-guest-ask-login="" className="link-standard text-ds-13 font-medium">{gw("g.askLogin")}</Link>
        </div>
      </section>
      <div className="flex justify-center pt-2">
        <Button asChild variant="ghost" size="sm" className="border border-border font-medium tracking-normal text-muted-foreground [&_svg]:size-4">
          <Link to={login} data-guest-report-login="">
            <Flag className="h-4 w-4" aria-hidden />
            {gw("g.reportLogin")}
          </Link>
        </Button>
      </div>
    </div>
  );
}

/** DEC-012: what each old ?view= link is about, for a signed-out visitor. */
const OLD_VIEW_WANT: Record<OldDeclutterView, keyof typeof enGuest> = {
  // FTUD-237: the Buying tab is what they're buying, not one order.
  cart: "g.want.buying",
  bought: "g.want.buying",
  sales: "g.want.sales",
  mine: "g.want.sales",
  offers: "g.want.offer",
};

/**
 * Audit 11-10 F402: what a signed-out order, offer or order-talk link (from an email or text) is asking for, in words;
 * null for a plain Browse visit. The link already comes back here after log in; the card just has to say so.
 */
function guestWants(search: string): string | null {
  const q = new URLSearchParams(search);
  // DEC-012 (fix queue 1203, Q4-44): the old ?view= links notices and emails still carry, and ?tab=deliver, also say
  // what the log-in is for. Read from OLD_DECLUTTER_VIEWS, so a view added there cannot be missed here.
  const view = q.get("view");
  const viewWant = view && (OLD_DECLUTTER_VIEWS as readonly string[]).includes(view) ? OLD_VIEW_WANT[view as OldDeclutterView] : null;
  if (viewWant) return gw(viewWant);
  if (view === "buying") return gw("g.want.buying");
  if (view === "selling") return gw("g.want.sales");
  if (view === "deliver" || q.get("tab") === "deliver") return gw("g.want.deliver");
  if (q.has("offer")) return gw("g.want.offer");
  if (q.has("order") || q.has("order_talk") || q.has("talk")) return gw("g.want.order");
  if (q.get("tab") === "buying") return gw("g.want.buying");
  if (q.get("tab") === "selling") return gw("g.want.sales");
  // F359k: the "post what you want" link (?tab=wanted&post=1) and the Wanted tab itself.
  if (q.has("post")) return gw("g.want.post");
  if (q.get("tab") === "wanted") return gw("g.want.wanted");
  return null;
}

/** Above a guest's Browse (BUY-16): one line and the two ways in, coming back to Browse after. */
export function DeclutterGuestBrowseJoin() {
  const location = useLocation();
  const want = guestWants(location.search);
  // AUD31-67 follow-up (lead 10-31): the desktop guest top bar has the logo; the H stays on the phone only.
  const barShown = useIsWebDesktop();
  // Owner 11-10: at desktop width the guest top bar already carries Log in / Sign up, so this card is not repeated there.
  // Deep audit 1122 #3: except for a link to something of theirs (an order, offer or chat from an email): at 1440 that
  // was plain Browse with no word about the order, so the "Log in to see your order" card shows at every width.
  // Owner 2026-11-27 (signed-out Declutter at 390: "there is a repetitive sign up"): a plain visit gets NO card at any
  // width. The bar above already has "Join / Log in" (the web's public header, Navbar, and the app's guest top bar,
  // AppTopBar/GuestAuthActions), so 11-25's slim "Join to buy or sell. It's free. [Sign up]" line said it twice. A link
  // to something of theirs (F402, below) keeps the full card: there Log in is the main way in.
  // Guard: src/test/phoneCompactBrowse1125.test.tsx.
  // Polish audit 11-27 #5: the signed-out Wanted tab drew a boxed "Log in to see your Wanted posts. New here? [Log in]
  // [Sign up]". It is one 15px link now, the g.want.wantedPost link, "Join free" (FTU-1337); the header's Join / Log in covers sign-up.
  if (new URLSearchParams(location.search).get("tab") === "wanted" && !new URLSearchParams(location.search).has("post")) {
    // V-204 (fix queue 1203, Q4-62): someone who followed a Wanted link saw only the for-sale grid with no word why.
    // Wanted posts are members-only (declutter_wanted_browse), so the guest is told that, then the grid gets its name.
    return (
      <section data-guest-wanted="" className="flex flex-col gap-1">
        <h2 className="text-base font-semibold">{gw("g.q462.wantedHead")}</h2>
        <p className="text-ds-15 text-muted-foreground">{gw("g.q462.wantedMembers")}</p>
        <p data-guest-join="wanted" className="text-ds-15">
          {/* FTU-0731: a newcomer has no account to log in with; sign-up links to Log in. */}
          <Link to={`/signup?redirect=${encodeURIComponent("/declutter?tab=wanted&post=1")}`} data-guest-wanted-signup="" className="link-standard font-semibold" style={{ color: "hsl(var(--bark))" }}>
            {gw("g.want.wantedPost")}
          </Link>
        </p>
        <h2 data-guest-for-sale="" className="text-base font-semibold mt-3">{gw("g.q462.forSaleHead")}</h2>
      </section>
    );
  }
  if (!want) return null;
  return (
    <section data-guest-join="browse" aria-label={gw("g.joinAria")} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-border bg-card p-3">
      {!barShown && <GuestBrand />}
      <p className="min-w-0 flex-1 basis-48 text-ds-13">
        {/* F402: the link is to something of theirs; Log in is the main button, Sign up the aside. */}
        <span className="font-semibold">{want}</span>{" "}
        <span className="text-muted-foreground">{gw("g.newHere")}</span>
      </p>
      {/* The primary on the right of the pair (buttonPairsPrimaryRight): Sign up the aside, then Log in. */}
      <div className="flex shrink-0 gap-2" data-guest-join-buttons="">
        <Button asChild size="sm" variant="outline" className="rounded-full">
          <Link to={`/signup?redirect=${here(location)}`}>{gw("g.signUp")}</Link>
        </Button>
        <Button asChild size="sm" variant="default" className="rounded-full">
          <Link to={`/login?redirect=${here(location)}`}>{gw("g.logIn")}</Link>
        </Button>
      </div>
    </section>
  );
}

/**
 * A guest's seller card (BUY-16; F227/F319, owner 11-11: "first name + last initial, rating (no photo)"). From
 * declutter_guest_seller_card: "Ann S.", stars only when the seller has reviews, and (F359d) "12 handovers" (DEC-058) when they
 * have any. A monogram, never the photo. No ID badge: Declutter has no ID check (owner 11-20; polish audit 11-27 #128).
 * Owner 11-20 (item page polish #6, reverses 11-11's "no profile page"): when the seller has a public profile page the
 * whole card opens it (/u/<handle>, open to anyone, signed out too) and says "Member since Mar 2025"; both come from
 * the same read (20261120185250), only for a seller with a public page. Without one, the card is not a link.
 * Nothing while it loads, on a failed read, or with no row: the listing reads the same without it.
 */
export function DeclutterGuestSeller({ itemId, free = false }: { itemId: string; free?: boolean }) {
  const card = useQuery({ queryKey: ["declutter", "guest-seller-card", itemId], queryFn: () => fetchGuestSellerCard(itemId) });
  const c = card.data;
  if (!c) return null;
  const since = c.handle ? memberSinceLabel(c.memberSince) : null;
  const body = (
    <>
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted font-semibold">
        {/* V-214: the same initials as the member card ("Courtney B." -> "CB"). */}
        {avatarInitials(c.name)}
      </span>
      <span className="min-w-0 flex-1">
        {/* F049 (UI audit 11-09): a giveaway is given, not sold. */}
        <span className="block text-ds-11 text-muted-foreground">{free ? wordInLang("ip.givenBy", "Given by") : gw("g.sellerLabel")}</span>
        <span className="block truncate font-semibold">{c.name}</span>
        {c.avg !== null && c.count > 0 && (
          <span data-guest-seller-rating="" className="flex items-center gap-1 text-ds-11 text-foreground">
            <Star className="h-3.5 w-3.5 fill-primary text-primary" aria-hidden />
            <span className="font-semibold">{c.avg.toFixed(1)}</span>
            <span className="text-muted-foreground">
              <span className="sr-only"> {wordInLang("ip.starsFrom", "stars from")} </span>
              <span aria-hidden>·</span> {c.count === 1 ? wordInLang("ip.reviewOne", "1 review") : wordInLang("ip.reviewMany", `${c.count} reviews`, { n: c.count })}
            </span>
          </span>
        )}
        {/* F359d (owner 11-11): the completed pickup count, nothing else about them; none at 0. */}
        {c.pickups > 0 && <span data-guest-seller-pickups="" className="block text-ds-11 text-foreground">{pickupsLabel(c.pickups)}</span>}
        {/* V-214: no reviews and no pickups yet reads "New seller", never an empty card. */}
        {!free && c.count === 0 && c.pickups === 0 && <span data-guest-seller-new="" className="block text-ds-11 text-foreground">{wordInLang("ip.newSeller", "New seller")}</span>}
        {since && <span data-guest-seller-since="" className="block text-ds-11 text-muted-foreground">{since}</span>}
      </span>
    </>
  );
  const box = "flex items-center gap-3 rounded-2xl border border-border bg-card p-3";
  if (!c.handle) return <div data-guest-seller="" className={box}>{body}</div>;
  return (
    <Link
      to={`/u/${encodeURIComponent(c.handle)}`}
      data-guest-seller=""
      data-guest-seller-link=""
      className={`${box} min-h-[72px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
    >
      {body}
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}
