/**
 * /sponsor: the 25 Days of Louisiana Giveaways sponsor page (owner spec
 * 2026-11-09). Public: a brand opens it from a pitch email, often with
 * ?ref=<their code>, signed out.
 * /25days (owner 2026-11-19): the page for PEOPLE ENTERING, mostly from
 * Facebook on a phone: the entry button, how winning works, the undated
 * sponsor list and one line linking businesses to /sponsor. No brand pitch,
 * no sign-up form, no sign-up deadline.
 *
 * Hidden behind the `sponsor_25days` switch: sponsor_public_state() answers
 * on=false (and every sponsor RPC and the sign-up function refuse) unless an
 * admin has set the switch to Everyone, or to Testers and the viewer is one.
 * While it is off the route renders the app's ordinary Not found page.
 *
 * Its own lazy chunk with its own stylesheet (sponsor.css, scoped under
 * .lh25) and font: nothing here is in the main bundle or the app's theme.
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ReportErrorScreen } from "@/components/ui/ReportErrorScreen";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { sponsorPage as C } from "@/content/sponsorPage";
import { usePageMeta } from "@/hooks/usePageMeta";
import { NOINDEX_PAGE_META, PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";
import { seasonPageMetaFor } from "@/lib/seasonPageMeta.mjs";
import { coarseDevice, coarseReferrer, sponsorBackend, type SponsorBackend } from "@/lib/sponsor/api";
import { normalizeRef } from "../../../supabase/functions/_shared/sponsorSignup";
import { ClaimSection } from "@/components/sponsor/ClaimSection";
import { PlaidTrim } from "@/components/sponsor/Decor";
import { EntrantAbout, EntrantThanks } from "@/components/sponsor/EntrantAbout";
import { countdown } from "@/lib/sponsor/dates";
import {
  About, BrandGets, BusinessAsk, EntrantHero, Faq, FinalCta, Footer, Founder, Hero, HowItWorks, Lineup,
  PlaceholderPreview, PreviewCard, Reach, SponsorWall, Testimonials, TrustStrip, WhatWeAsk,
} from "@/components/sponsor/Sections";
import "./sponsor.css";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";


function useBackend(): SponsorBackend | null {
  const [b, setB] = useState<SponsorBackend | null>(null);
  useEffect(() => {
    let live = true;
    void sponsorBackend().then((x) => { if (live) setB(x); });
    return () => { live = false; };
  }, []);
  return b;
}

/** One visit row per page view; a reload in the same tab within 30 minutes is not a new visit. */
function shouldLogVisit(ref: string | null): boolean {
  const key = `lh25-visit:${ref ?? "direct"}`;
  try {
    const last = Number(window.sessionStorage.getItem(key) ?? 0);
    if (Date.now() - last < 30 * 60_000) return false;
    window.sessionStorage.setItem(key, String(Date.now()));
  } catch {
    // Storage blocked (private mode): log the visit; the server's rate limit still applies.
  }
  return true;
}

/** PUB-15: the giveaway pages are written in English only; a Spanish reader is told so, in Spanish, at the top. */
const IN_ENGLISH_NOTE = "Esta página está en inglés. ¿Tiene una pregunta? Escríbanos en español.";

/** The page's own top: the dev-only sample-data ribbon, the thin plaid trim and, in Spanish, the note above. */
export function SponsorChrome() {
  const { lang } = useLanguage();
  const demo = import.meta.env.DEV && typeof window !== "undefined" && new URLSearchParams(window.location.search).has("demo");
  return (
    <>
      {demo ? <div className="lh25-demo-ribbon">LOCAL PREVIEW · SAMPLE DATA · NOT LIVE</div> : null}
      <PlaidTrim />
      {lang === "es" ? <p lang="es" className="px-4 py-3 text-center text-ds-15" data-sponsor-in-english=""><Link to="/support" className="underline">{IN_ENGLISH_NOTE}</Link></p> : null}
    </>
  );
}

/* The same head values api/share.ts serves before JavaScript runs, one per path: /sponsor not indexed (NOINDEX_PAGE_META),
   /25days public and indexed (PUBLIC_PAGE_META; owner decision 11-19, the Dec 1–25 dates only). Once the giveaway is
   over both take their ended words (seasonPageMeta.mjs, SEO-03). */
function HeadSponsor() {
  usePageMeta({ ...NOINDEX_PAGE_META["/sponsor"], ...seasonPageMetaFor("/sponsor") });
  return null;
}
function Head25days() {
  usePageMeta({ ...PUBLIC_PAGE_META["/25days"], ...seasonPageMetaFor("/25days") });
  return null;
}

/** The entrant page (/25days). `wall` is absent while the on/off read is still out (FTU-1479). */
function EntrantPage({ enterUrl, wall = null }: { enterUrl: string; wall?: ReactNode }) {
  return (
    <>
      <Head25days />
      <div lang="en" className="lh25 min-h-screen bg-premium-page pb-safe-nav">
        <SponsorChrome />
        {/* FTU-1092: after the last day closes, a thank-you instead of the entry button. */}
        {countdown(Date.now()).phase === "over" ? <EntrantThanks /> : <EntrantHero enterUrl={enterUrl} />}
        <div className="lh25-main">
          <Lineup shopLink />
          {wall}
          <EntrantAbout />
          <BusinessAsk />
        </div>
        <Footer />
        <PlaidTrim />
      </div>
    </>
  );
}

export default function SponsorPage() {
  const [params] = useSearchParams();
  const { pathname } = useLocation();
  const refCode = normalizeRef(params.get("ref"));
  const preview = import.meta.env.DEV && params.has("demo") && params.has("placeholders");
  const backend = useBackend();
  // FTU-1484: once the brand has signed up, the closing "join" banner gives way (the thank-you card has the next step).
  const [signedUp, setSignedUp] = useState(false);


  const stateQ = useQuery({
    queryKey: ["sponsor-25days", "public", refCode, !!backend],
    enabled: !!backend,
    queryFn: () => (backend as SponsorBackend).publicState(refCode),
    staleTime: 60_000,
    meta: { persist: false },
  });

  const on = stateQ.data?.on === true;
  // The "How to enter" link (owner 11-19): from the database so it changes with no app build; until it is set, or if
  // it cannot be read, the Facebook Page.
  const entryQ = useQuery({
    queryKey: ["sponsor-25days", "entry-url", !!backend],
    enabled: !!backend && on,
    queryFn: () => (backend as SponsorBackend).entryUrl(),
    staleTime: 60_000,
    meta: { persist: false },
  });
  const enterUrl = entryQ.data ?? C.links.facebookPage;
  useEffect(() => {
    if (!backend || !on || !shouldLogVisit(refCode)) return;
    backend.logVisit(refCode, coarseReferrer(document.referrer), coarseDevice(navigator.userAgent)).catch((e: unknown) => {
      // A lost visit row must never break the page; it is reported for the ops log.
      console.warn("[sponsor] visit not logged", e);
    });
  }, [backend, on, refCode]);

  const photoUrl = useMemo(() => (stateQ.data?.hasFounderPhoto && backend ? backend.founderPhotoUrl() : null), [stateQ.data, backend]);

  const is25days = pathname.toLowerCase().replace(/\/+$/, "") === "/25days";
  // FTU-1479 (audit 12-3): /25days draws its hero and lineup (bundled content) at once, reading a pending switch as
  // on; the wall waits for the read, and only an answer of off swaps the page for the ended state below.
  if (is25days && (!backend || stateQ.isPending)) {
    return <EntrantPage enterUrl={enterUrl} />;
  }
  if (!backend || stateQ.isPending) {
    return (
      <div lang="en" className="lh25 min-h-screen bg-premium-page pb-safe-nav">
        <SponsorChrome />
        {/* FTU-1116 (audit 12-3): the hero is static, so a slow phone sees the green band, the logo and the title at
            once (no buttons until the state is in), not a lone spinner. */}
        <header className="lh25-hero" data-sponsor-skeleton="">
          <div className="lh25-hero-inner">
            <img className="lh25-logo" src="/helpr-logo-transparent-192.png" width={84} height={84} alt="" />
            <h1 className="lh25-h1"><span className="lh25-h1-main">{C.hero.headline}</span></h1>
          </div>
        </header>
        <div className="lh25-loading" role="status" aria-live="polite"><span className="lh25-spinner" aria-hidden="true" /> {wordInLang("acct.sponsorLoading", "Loading…")}</div>
      </div>
    );
  }
  if (stateQ.isError) {
    return (
      <div lang="en" className="lh25 min-h-screen bg-premium-page pb-safe-nav">
        <SponsorChrome />
        <div className="lh25-loading" role="alert">
          <ReportErrorScreen source="SponsorPage" title="We couldn't load this page" />
          <h1 className="text-ds-24">We couldn't load this page</h1>
          <p>Check your connection and try again.</p>
          <Button type="button" variant="ghost" className="lh25-btn lh25-btn-primary" onClick={() => void stateQ.refetch()}>Try again</Button>
          {/* Flow audit 1123 C8: the full-page error had no way out but an email; it links home like the 404 page. */}
          <p><Link to="/" data-sponsor-error-home="">Go home</Link></p>
          <p>Or email <a href={`mailto:${C.links.email}`}>{C.links.email}</a>.</p>
        </div>
      </div>
    );
  }
  if (!on) {
    // FTU-1143 (audit 12-3): an ended state, not "Page not found", for every old link to /25days or /sponsor (noindex).
    return (
      <>
        <HeadSponsor />
        <div lang="en" className="lh25 min-h-screen bg-premium-page pb-safe-nav" data-testid="sponsor-ended">
          <SponsorChrome />
          <div className="lh25-loading">
            <h1 className="text-ds-24">{C.ended.title}</h1>
            <p>{C.ended.body}</p>
            <a className="lh25-btn lh25-btn-primary" href={C.links.facebookPage} target="_blank" rel="noopener noreferrer">{C.ended.facebook}</a>
            <p><Link to="/">{C.ended.home}</Link></p>
          </div>
          <PlaidTrim />
        </div>
      </>
    );
  }
  const state = stateQ.data;
  // Audit 12-1 #77: React Router matches /25Days and /25days/ too (case-insensitive, a trailing slash allowed); each must
  // draw the entrant page, not the brand one.
  if (is25days) {
    return <EntrantPage enterUrl={enterUrl} wall={<SponsorWall wall={state.wall} title={C.sponsorWall.entrantTitle} logoUrl={(id) => backend.logoUrl(id)} />} />;
  }
  return (
    <PlaceholderPreview.Provider value={preview}>
      <HeadSponsor />
      <div lang="en" className="lh25 min-h-screen bg-premium-page pb-safe-nav">
        <SponsorChrome />
        <Hero greetingBrand={state.greetingBrand} />
        <TrustStrip />
        <div className="lh25-main">
          <About />
          <Founder photoUrl={photoUrl} />
          <HowItWorks />
          <Lineup />
          <BrandGets />
          <WhatWeAsk />
          <Reach stats={state.stats} />
          <PreviewCard />
          <SponsorWall wall={state.wall} title={countdown(Date.now()).phase === "over" ? C.sponsorWall.entrantTitle : undefined} logoUrl={(id) => backend.logoUrl(id)} />
          <Testimonials items={state.testimonials} />
          <ClaimSection state={state} greetingBrand={state.greetingBrand} refCode={refCode} onSubmit={(p, logo) => backend.submit(p, logo)} onDone={() => setSignedUp(true)} />
          <Faq />
        </div>
        {signedUp ? null : <FinalCta />}
        <Footer />
        <PlaidTrim />
      </div>
    </PlaceholderPreview.Provider>
  );
}
