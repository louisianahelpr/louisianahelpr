/**
 * The 25 Days sponsor page's sections A-K and M-O (owner spec 2026-11-09).
 * Section L, Claim Your Day, is ClaimSection.tsx. Every word comes from
 * src/content/sponsorPage.ts; anything still holding a [placeholder] is
 * hidden (src/lib/sponsor/placeholders.ts), except in the local dev preview
 * with ?demo=1&placeholders=1, which shows it highlighted for the owner.
 */
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { sponsorPage as C } from "@/content/sponsorPage";
import { countdown } from "@/lib/sponsor/dates";
import { giveawaysOver } from "../../../supabase/functions/_shared/sponsorSignup";
import { filledUrl, hasPlaceholder, placeholderRuns, statNumber } from "@/lib/sponsor/placeholders";
import { GENERIC_PRIZE, prizeForEntrant, prizeWithoutBrand, withAlcoholNote, withoutShorterCopies } from "@/lib/sponsor/prizeText";
import type { SponsorPublicState, SponsorStatKey } from "@/lib/sponsor/types";
import { prefersReducedMotion } from "./confetti";
import { FleurDeLis, Icon, Sparkle, StarRule } from "./Decor";
import { Button } from "@/components/ui/button";
import { safeDocumentUrl } from "@/lib/storagePath";

/** Dev preview only: show [placeholders] highlighted instead of hiding them. */
export const PlaceholderPreview = createContext(false);

/** Renders text, or (preview only) text with its [placeholders] highlighted; null when hidden. */
function useShow(text: string | null | undefined): boolean {
  const preview = useContext(PlaceholderPreview);
  return preview || !hasPlaceholder(text);
}

function Txt({ text }: { text: string }) {
  const preview = useContext(PlaceholderPreview);
  if (!preview || !hasPlaceholder(text)) return <>{text}</>;
  return (
    <>
      {placeholderRuns(text).map((r, i) => (r.placeholder ? <mark key={i} className="lh25-ph">{r.text}</mark> : <span key={i}>{r.text}</span>))}
    </>
  );
}

function scrollToId(id: string) {
  const el = document.getElementById(id);
  if (!el) return;
  el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
}

function SectionTitle({ children, kicker }: { children: ReactNode; kicker?: ReactNode }) {
  return (
    <div className="lh25-section-title">
      {kicker ? <div className="lh25-kicker">{kicker}</div> : null}
      <h2>{children}</h2>
      <StarRule className="lh25-title-rule" />
    </div>
  );
}

function ExternalButton({ href, icon, children, variant = "outline" }: { href: string; icon: string; children: ReactNode; variant?: "outline" | "solid" }) {
  return (
    <a className={`lh25-btn lh25-btn-${variant}`} href={href} target="_blank" rel="noopener noreferrer">
      <Icon name={icon} size={18} /> <span>{children}</span>
    </a>
  );
}

/* ── A) HERO ─────────────────────────────────────────────────────────── */

function Countdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const c = countdown(now);
  if (c.phase === "over") return null;
  if (c.phase === "live") {
    return <p className="lh25-countdown-live">{C.hero.countdownLive.replace("{day}", String(c.liveDay))}</p>;
  }
  const u = C.hero.countdownUnits;
  const cells: Array<[number, string]> = [[c.days, u.days], [c.hours, u.hours], [c.minutes, u.minutes], [c.seconds, u.seconds]];
  return (
    <div className="lh25-countdown" role="timer" aria-label={`${C.hero.countdownLabel} ${c.days} ${u.days}`}>
      <div className="lh25-countdown-label">{C.hero.countdownLabel}</div>
      <div className="lh25-countdown-cells" aria-hidden="true">
        {cells.map(([n, label]) => (
          <div className="lh25-countdown-cell" key={label}>
            <span className="lh25-countdown-num">{String(n).padStart(2, "0")}</span>
            <span className="lh25-countdown-unit">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** "25 Days of Louisiana Giveaways" with everything after "of" in italic, as in the sponsor email; the words are unchanged. */
function HeadlineMain({ text }: { text: string }) {
  const m = /^(.*?\bof)\s+(.+)$/.exec(text);
  if (!m) return <span className="lh25-h1-main">{text}</span>;
  return (
    <span className="lh25-h1-main">
      <span>{m[1]}</span> <em>{m[2]}</em>
    </span>
  );
}

/** The brand-facing hero (/sponsor). /25days has its own, EntrantHero. */
export function Hero({ greetingBrand }: { greetingBrand: string | null }) {
  return (
    <header className="lh25-hero">
      <div className="lh25-hero-inner">
        <img className="lh25-logo" src="/helpr-logo-transparent-192.png" width={84} height={84} alt="Louisiana Helpr" />
        {greetingBrand ? (
          <p className="lh25-greeting" data-testid="sponsor-greeting">{C.hero.greeting.replace("{brand}", greetingBrand)}</p>
        ) : null}
        <h1 className="lh25-h1">
          <span className="lh25-h1-lead">{C.hero.headlineLead}</span>
          <StarRule className="lh25-h1-rule" />
          <HeadlineMain text={C.hero.headline} />
        </h1>
        <p className="lh25-eyebrow">{C.hero.eyebrow}</p>
        <p className="lh25-subhead">{C.hero.subhead}</p>
        {/* FTU-1099 (audit 12-3): a real number from the lineup, not a claim with nothing behind it. */}
        <p className="lh25-partner-count" data-testid="sponsor-partner-count">{C.hero.partnerCount.replace("{n}", String(publicPartners().length))}</p>
        <div className="lh25-hero-ctas">
          <Button type="button" variant="ghost" className="lh25-btn lh25-btn-primary" onClick={() => scrollToId("claim")}>{C.hero.primaryCta}</Button>
          <Button type="button" variant="ghost" className="lh25-btn lh25-btn-outline" onClick={() => scrollToId("how")}>{C.hero.secondaryCta}</Button>
        </div>
        {/* V-583 (audit 12-3): the cost, right under the buttons. */}
        <p className="lh25-free" data-testid="sponsor-free">{C.hero.free}</p>
        <Countdown />
        {/* FTU-1093 (audit 12-3): no "late sponsors welcome" once every December day is done. */}
        {giveawaysOver(Date.now()) ? null : <p className="lh25-deadline">{C.hero.deadline}</p>}
      </div>
    </header>
  );
}

/* ── A2) /25days: THE PAGE FOR PEOPLE ENTERING ─────────────────────────── */

/**
 * Owner 2026-11-19: /25days is for people entering (most arrive from Facebook, on a phone). Its button opens the entry
 * post (enterUrl: sponsor_settings.entry_url, else the Facebook Page) and never says HOW to enter. Owner 2026-11-21:
 * "All the rules will be on Facebook not our website." One plain line says so, right above that button.
 */
export function EntrantHero({ enterUrl }: { enterUrl: string }) {
  const E = C.entrant;
  // FTU-1485 (audit 12-3): once December 25 is over, no "Free to enter!" and no entry button; a thank-you and the winners.
  if (countdown(Date.now()).phase === "over") {
    return (
      <header className="lh25-hero">
        <div className="lh25-hero-inner">
          <img className="lh25-logo" src="/helpr-logo-transparent-192.png" width={84} height={84} alt="Louisiana Helpr" />
          <h1 className="lh25-h1">
            <span className="lh25-h1-lead">{E.over.headlineLead}</span>
            <StarRule className="lh25-h1-rule" />
            <HeadlineMain text={C.hero.headline} />
          </h1>
          <p className="lh25-subhead" data-testid="giveaway-over">{E.over.subhead}</p>
          <div className="lh25-hero-ctas">
            <a className="lh25-btn lh25-btn-primary" href={C.links.facebookPage} target="_blank" rel="noopener noreferrer" data-testid="giveaway-winners">{E.over.winnersCta}</a>
            <Button type="button" variant="ghost" className="lh25-btn lh25-btn-outline" onClick={() => scrollToId("lineup")}>{E.sponsorsCta}</Button>
          </div>
          <p className="lh25-fb-note" data-testid="not-facebook">{C.entrant.notFacebook}</p>
        </div>
      </header>
    );
  }
  return (
    <header className="lh25-hero">
      <div className="lh25-hero-inner">
        <img className="lh25-logo" src="/helpr-logo-transparent-192.png" width={84} height={84} alt="Louisiana Helpr" />
        <h1 className="lh25-h1">
          <span className="lh25-h1-lead">{E.headlineLead}</span>
          <StarRule className="lh25-h1-rule" />
          <HeadlineMain text={C.hero.headline} />
        </h1>
        <p className="lh25-eyebrow">{E.eyebrow}</p>
        <p className="lh25-subhead">{E.subhead}</p>
        <p className="lh25-rules-note" data-testid="enter-on-facebook">{E.enterOnFacebook}</p>
        <div className="lh25-hero-ctas">
          <a className="lh25-btn lh25-btn-primary" href={enterUrl} target="_blank" rel="noopener noreferrer" data-testid="giveaway-enter">{E.enterCta}</a>
          <Button type="button" variant="ghost" className="lh25-btn lh25-btn-outline" onClick={() => scrollToId("lineup")}>{E.sponsorsCta}</Button>
        </div>
        <Countdown />
        <p className="lh25-fb-note" data-testid="not-facebook">{E.notFacebook}</p>
      </div>
    </header>
  );
}

/** The one line for businesses on /25days: the pitch and sign-up form are on /sponsor. */
export function BusinessAsk() {
  return (
    <p className="lh25-business-ask lh25-center" data-testid="business-ask">
      {C.entrant.businessAsk} <Link to="/sponsor">{C.entrant.businessLink}</Link>
    </p>
  );
}

/* ── B) TRUST STRIP ──────────────────────────────────────────────────── */

export function TrustStrip() {
  return (
    <ul className="lh25-trust" aria-label="About us">
      {C.trustStrip.map((t) => (
        <li key={t}><Sparkle size={11} /> {t}</li>
      ))}
    </ul>
  );
}

/* ── C) WHAT IS LOUISIANA HELPR ──────────────────────────────────────── */

export function About() {
  const preview = useContext(PlaceholderPreview);
  const group = filledUrl(C.links.facebookGroup);
  return (
    <section className="lh25-section" aria-labelledby="lh25-about">
      <SectionTitle><span id="lh25-about">{C.about.title}</span></SectionTitle>
      {/* FTU-1478 (audit 12-3): the group is named only once its link is real. */}
      <p className="lh25-lede">{group ? C.about.bodyWithGroup : C.about.body}</p>
      <div className="lh25-grid3">
        {C.about.features.map((f) => {
          const inner = (
            <>
              <span className="lh25-icon-badge"><Icon name={f.icon} /></span>
              <h3>{f.title}</h3>
              <p>{f.body}</p>
              {f.href ? <span className="lh25-card-link">Take a look →</span> : <span className="lh25-soon">{f.soonLabel}</span>}
            </>
          );
          return f.href ? (
            <Link key={f.title} to={f.href} className="lh25-card lh25-card-link-wrap">{inner}</Link>
          ) : (
            <div key={f.title} className="lh25-card">{inner}</div>
          );
        })}
      </div>
      <div className="lh25-btn-row">
        {group ? <ExternalButton href={group} icon="facebook" variant="solid">{C.about.groupButton}</ExternalButton> : null}
        {!group && preview ? <span className="lh25-btn lh25-btn-outline"><mark className="lh25-ph">{C.about.groupButton} {C.links.facebookGroup}</mark></span> : null}
        <ExternalButton href={C.links.facebookPage} icon="facebook">{C.about.pageButton}</ExternalButton>
        {/* FTU-0064 / FTU-1112 / FTU-1486 (audit 12-3): our own site opens in the same tab (and stays in the app). */}
        <Link className="lh25-btn lh25-btn-outline" to="/" data-testid="about-explore">
          <Icon name="globe" size={18} /> <span>{C.about.websiteButton}</span>
        </Link>
      </div>
    </section>
  );
}

/* ── D) FOUNDER ──────────────────────────────────────────────────────── */

export function Founder({ photoUrl }: { photoUrl: string | null }) {
  const preview = useContext(PlaceholderPreview);
  // Owner 11-10: no founder section on the page.
  if (!C.founder.show) return null;
  const paragraphs = C.founder.paragraphs.filter((p) => preview || !hasPlaceholder(p));
  return (
    <section className="lh25-section lh25-founder" aria-labelledby="lh25-founder">
      <div className="lh25-founder-card">
        {photoUrl ? (
          <img className="lh25-founder-photo" loading="lazy" decoding="async" src={photoUrl} alt={C.founder.photoAlt} width={150} height={150} />
        ) : preview ? (
          <div className="lh25-founder-photo lh25-founder-photo-empty"><mark className="lh25-ph">[PHOTO OF LEXI]</mark></div>
        ) : null}
        <div>
          <h2 id="lh25-founder" className="lh25-founder-title">{C.founder.title}</h2>
          {paragraphs.map((p) => <p key={p}><Txt text={p} /></p>)}
          <p className="lh25-signature">
            {C.founder.signature} · <a href={`mailto:${C.links.email}`}>{C.links.email}</a>
          </p>
        </div>
      </div>
    </section>
  );
}

/* ── E) HOW IT WORKS ─────────────────────────────────────────────────── */

export function HowItWorks() {
  return (
    <section className="lh25-section" id="how" aria-labelledby="lh25-how">
      <SectionTitle><span id="lh25-how">{C.howItWorks.title}</span></SectionTitle>
      <ol className="lh25-steps">
        {C.howItWorks.steps.map((s, i) => (
          <li key={s.title} className="lh25-card lh25-step">
            {/* Design audit r2 #24: the numeral is the step's mark; the icon circle beside it was a third. */}
            <span className="lh25-step-num" aria-hidden="true">{i + 1}</span>
            <h3>{s.title}</h3>
            <p>{s.body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

/* ── F) WHAT YOUR BRAND GETS ─────────────────────────────────────────── */

export function BrandGets() {
  const preview = useContext(PlaceholderPreview);
  // FTU-1478 (audit 12-3): "our group" is promised only once the group's link is real.
  const group = filledUrl(C.links.facebookGroup);
  const items = C.brandGets.items
    .map((i) => ({ ...i, body: group && "bodyWithGroup" in i ? i.bodyWithGroup : i.body }))
    .filter((i) => preview || (!hasPlaceholder(i.title) && !hasPlaceholder(i.body)));
  return (
    <section className="lh25-section lh25-gingham-bg" aria-labelledby="lh25-gets">
      <SectionTitle><span id="lh25-gets">{C.brandGets.title}</span></SectionTitle>
      <div className="lh25-grid-gets">
        {items.map((i) => (
          <div key={i.title} className="lh25-card">
            <span className="lh25-icon-badge lh25-icon-badge-gold"><Icon name={i.icon} /></span>
            <h3>{i.title}</h3>
            <p><Txt text={i.body} /></p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── G) WHAT WE ASK ──────────────────────────────────────────────────── */

export function WhatWeAsk() {
  return (
    <section className="lh25-section" aria-labelledby="lh25-ask">
      <div className="lh25-ask">
        <FleurDeLis size={44} color="#c9a96e" />
        <div>
          <h2 id="lh25-ask">{C.whatWeAsk.title}</h2>
          <p>{C.whatWeAsk.body}</p>
        </div>
      </div>
    </section>
  );
}

/* ── H) OUR REACH ────────────────────────────────────────────────────── */

function CountUp({ to }: { to: number }) {
  const [n, setN] = useState(() => (prefersReducedMotion() ? to : 0));
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      setN(to);
      return;
    }
    const el = ref.current;
    if (!el) return;
    let raf = 0;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      const start = performance.now();
      const step = (t: number) => {
        const k = Math.min(1, (t - start) / 1200);
        setN(Math.round(to * (1 - Math.pow(1 - k, 3))));
        if (k < 1) raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    });
    io.observe(el);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to]);
  return <span ref={ref}>{n.toLocaleString("en-US")}</span>;
}

/** The stats that are filled in (admin value wins over the content file). Exported for its test. */
export function filledStats(stats: SponsorPublicState["stats"]): Array<{ key: SponsorStatKey; value: number; label: string }> {
  const out: Array<{ key: SponsorStatKey; value: number; label: string }> = [];
  for (const s of C.reach.stats) {
    const v = statNumber(stats[s.key as SponsorStatKey], s.value);
    if (v !== null) out.push({ key: s.key as SponsorStatKey, value: v, label: s.label });
  }
  return out;
}

export function Reach({ stats }: { stats: SponsorPublicState["stats"] }) {
  const shown = filledStats(stats);
  if (shown.length === 0) return null;
  return (
    <section className="lh25-section" aria-labelledby="lh25-reach">
      <SectionTitle><span id="lh25-reach">{C.reach.title}</span></SectionTitle>
      <div className="lh25-stats">
        {shown.map((s) => (
          <div key={s.key} className="lh25-stat">
            <span className="lh25-stat-num"><CountUp to={s.value} /></span>
            <span className="lh25-stat-label">{s.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

/* ── I) PREVIEW ──────────────────────────────────────────────────────── */

export function PreviewCard() {
  const dayLine = C.preview.cardDayLine.replace("{day}", C.preview.sampleDay);
  return (
    <section className="lh25-section" aria-labelledby="lh25-preview">
      <SectionTitle><span id="lh25-preview">{C.preview.title}</span></SectionTitle>
      <p className="lh25-lede lh25-center">{C.preview.note}</p>
      <figure className="lh25-preview">
        <div className="lh25-preview-art">
          <StarRule className="lh25-pa-rule" />
          <p className="lh25-preview-day">{dayLine}</p>
          <div className="lh25-preview-logo">{C.preview.logoPlaceholder}</div>
          <p className="lh25-preview-sponsor">{C.preview.cardSponsorLine}</p>
          <FleurDeLis className="lh25-pa-fdl" size={26} color="#c9a96e" />
        </div>
        <figcaption className="lh25-preview-caption">{C.preview.caption}</figcaption>
      </figure>
    </section>
  );
}

/* ── I2) THE LINEUP ──────────────────────────────────────────────────── */

/**
 * How many brands the published lineup lists for December `day` (0 when none). Exported for ClaimSection.
 * A brand giving more than one prize that day counts once (#81: Dec 22 lists Ripley's Crawfish three times).
 */
export function lineupCount(day: number): number {
  const partners = C.lineup.days.find((d) => d.day === day)?.partners ?? [];
  return new Set(partners.map((p) => p.brand)).size;
}

// prizeWithoutBrand and withAlcoholNote live in src/lib/sponsor/prizeText.ts (pure text, moved out of this god
// component 12-03); re-exported here for the lineup's existing readers.
export { prizeWithoutBrand, withAlcoholNote };

export type PublicPartner = { brand: string; prizes: string[]; page: string | null };

/**
 * The public lineup: every brand ONCE, A to Z, with its distinct prizes and its Facebook Page link (owner
 * 2026-11-19). Owner rule 2026-11-17 ("don't tell sponsors their day until it's final"): nothing here says which
 * day a brand is on, or how many days it has; lineup.days stays internal data.
 */
export function publicPartners(days: typeof C.lineup.days = C.lineup.days): PublicPartner[] {
  const seen = new Map<string, Set<string>>();
  for (const d of days) {
    for (const p of d.partners) {
      const prizes = seen.get(p.brand) ?? new Set<string>();
      // FTU-1101 (audit 12-3): no tracker notes, and a generic "Gift set" keeps its brand ("Mary Kay gift set").
      const clean = prizeForEntrant(p.prize);
      const short = prizeWithoutBrand(p.brand, clean);
      const prize = withAlcoholNote(GENERIC_PRIZE.test(short) ? clean : short);
      if (prize) prizes.add(prize);
      seen.set(p.brand, prizes);
    }
  }
  const links: Record<string, string> = C.lineup.links;
  return [...seen]
    .map(([brand, prizes]) => ({ brand, prizes: withoutShorterCopies([...prizes]), page: safeDocumentUrl(links[brand]) }))
    .sort((a, b) => a.brand.localeCompare(b.brand, "en", { sensitivity: "base" }));
}

/** This many partners show before the "Show all" button (V-572, V-582: on every screen, not just a phone). */
const PHONE_FIRST = 12;

/**
 * The lineup (owner 2026-11-19): an undated A-Z grid of the partners and their prizes, each name linking to the
 * business's Facebook Page when we know it. Only the first 12 show until "Show all" is tapped, at every width
 * (V-572, V-582, audit 12-3: desktop was a 6,000px wall; sponsor.css .lh25-lineup-later). A linked name carries a
 * small ↗ (V-571, V-585) drawn by CSS, so every card has the same name style and spacing.
 */
export function Lineup({ shopLink = false }: { shopLink?: boolean } = {}) {
  const partners = publicPartners();
  const [all, setAll] = useState(false);
  return (
    <section className="lh25-section" id="lineup" aria-labelledby="lh25-lineup">
      <SectionTitle><span id="lh25-lineup">{C.lineup.title.replace("{n}", String(partners.length))}</span></SectionTitle>
      <p className="lh25-lede lh25-center">{C.lineup.intro}</p>
      {/* FTU-1091 (audit 12-3): /25days links the sponsors' gift guide. */}
      {shopLink ? (
        <p className="lh25-center lh25-shop-guide">
          <Link className="lh25-btn lh25-btn-outline" to={C.links.sponsorsGuide} data-testid="lineup-shop-guide">{C.lineup.shopGuide}</Link>
        </p>
      ) : null}
      <ul className="lh25-lineup">
        {partners.map((p, i) => (
          <li key={p.brand} className={`lh25-lineup-day${all || i < PHONE_FIRST ? "" : " lh25-lineup-later"}`} data-testid="lineup-partner">
            {p.page ? (
              <a className="lh25-lineup-brand" href={p.page} target="_blank" rel="noopener noreferrer">{p.brand}</a>
            ) : (
              <span className="lh25-lineup-brand">{p.brand}</span>
            )}
            {p.prizes.map((prize) => <span key={prize} className="lh25-lineup-prize">{prize}</span>)}
          </li>
        ))}
        {!all && partners.length > PHONE_FIRST ? (
          <li className="lh25-lineup-more-row">
            <Button type="button" variant="ghost" className="lh25-btn lh25-btn-outline lh25-lineup-more" onClick={() => setAll(true)}>
              {C.lineup.showAll.replace("{n}", String(partners.length))}
            </Button>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

/* ── J) SPONSOR WALL ─────────────────────────────────────────────────── */

export function SponsorWall({ wall, logoUrl }: { wall: SponsorPublicState["wall"]; logoUrl: (id: string) => string }) {
  if (wall.length === 0) return null;
  return (
    <section className="lh25-section" aria-labelledby="lh25-wall">
      <SectionTitle><span id="lh25-wall">{C.sponsorWall.title}</span></SectionTitle>
      <ul className="lh25-wall">
        {wall.map((s) => {
          const body = s.hasLogo ? (
            <img loading="lazy" decoding="async" src={logoUrl(s.id)} alt={s.brand} width={96} height={96} />
          ) : (
            <span className="lh25-wall-name">{s.brand}</span>
          );
          const site = filledUrl(s.website);
          return (
            <li key={s.id} className="lh25-wall-tile">
              {site ? <a href={site} target="_blank" rel="noopener noreferrer nofollow" title={s.brand}>{body}</a> : body}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ── K) TESTIMONIALS ─────────────────────────────────────────────────── */

export function Testimonials({ items }: { items: SponsorPublicState["testimonials"] }) {
  if (items.length === 0) return null;
  return (
    <section className="lh25-section" aria-labelledby="lh25-testimonials">
      <SectionTitle><span id="lh25-testimonials">{C.testimonials.title}</span></SectionTitle>
      <div className="lh25-grid3">
        {items.map((t) => (
          <figure key={t.id} className="lh25-card lh25-quote">
            <blockquote>“{t.quote}”</blockquote>
            <figcaption>— {t.name}{t.brand ? `, ${t.brand}` : ""}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

/* ── M) FAQ ──────────────────────────────────────────────────────────── */

/**
 * FTU-1108 / FTU-1496 (audit 12-3): an answer that sends the brand somewhere links it. "our Facebook post" opens the
 * Facebook Page and the email address is a mailto: link; the words stay exactly the same
 * (src/test/twentyFiveDaysRulesOnFacebook.test.tsx reads them).
 */
function FaqAnswer({ text }: { text: string }) {
  const parts = text.split(/(our Facebook post|admin@louisianahelpr\.com)/);
  if (parts.length === 1) return <Txt text={text} />;
  return (
    <>
      {parts.map((part, n) => part === "our Facebook post" ? (
        <a key={n} href={C.links.facebookPage} target="_blank" rel="noopener noreferrer" data-testid="faq-facebook-link">{part}</a>
      ) : part === C.links.email ? (
        <a key={n} href={`mailto:${C.links.email}`} data-testid="faq-email-link">{part}</a>
      ) : <span key={n}>{part}</span>)}
    </>
  );
}

export function Faq() {
  const preview = useContext(PlaceholderPreview);
  const items = C.faq.items.filter((i) => preview || (!hasPlaceholder(i.q) && !hasPlaceholder(i.a)));
  return (
    <section className="lh25-section" aria-labelledby="lh25-faq">
      <SectionTitle><span id="lh25-faq">{C.faq.title}</span></SectionTitle>
      <div className="lh25-faq">
        {items.map((i) => (
          <details key={i.q} className="lh25-faq-item">
            <summary>
              <span>{i.q}</span>
              <Icon name="chevron" size={18} />
            </summary>
            <p>
              <FaqAnswer text={i.a} />
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}

/* ── N) FINAL CTA ────────────────────────────────────────────────────── */

export function FinalCta({ done = false }: { done?: boolean } = {}) {
  // FTU-1484 (audit 12-3): a brand that just signed up is not asked to join again.
  if (done) return null;
  return (
    <section className="lh25-final" aria-labelledby="lh25-final">
      <StarRule className="lh25-final-rule" />
      <h2 id="lh25-final">{C.finalCta.title}</h2>
      <Button type="button" variant="ghost" className="lh25-btn lh25-btn-gold" onClick={() => scrollToId("claim")}>{C.finalCta.button}</Button>
    </section>
  );
}

/* ── O) FOOTER ───────────────────────────────────────────────────────── */

export function Footer() {
  const group = filledUrl(C.links.facebookGroup);
  const show = useShow(C.links.facebookGroup);
  return (
    <footer className="lh25-footer">
      <p className="lh25-footer-brand">
        {/* V-580 (audit 12-3): on a phone the name, website and email stack on three lines with no pipes (sponsor.css).
            FTU-1486: our own site is an in-app link. */}
        <strong>{C.footer.brand}</strong><span className="lh25-footer-sep" aria-hidden="true"> | </span><Link to="/" data-testid="footer-website">{C.links.websiteLabel}</Link><span className="lh25-footer-sep" aria-hidden="true"> | </span><a href={`mailto:${C.links.email}`}>{C.links.email}</a>
      </p>
      <p>{C.footer.based}</p>
      <p className="lh25-footer-links">
        <a href={C.links.facebookPage} target="_blank" rel="noopener noreferrer">{C.footer.pageLink}</a>
        {group ? <a href={group} target="_blank" rel="noopener noreferrer">{C.footer.groupLink}</a> : show ? <mark className="lh25-ph">{C.footer.groupLink} {C.links.facebookGroup}</mark> : null}
        <Link to={C.links.privacy}>{C.footer.privacyLink}</Link>
        {/* FTU-1091 (audit 12-3): the guides are public again, so the footer links them. */}
        <Link to={C.links.giftGuides}>{C.footer.giftGuidesLink}</Link>
      </p>
    </footer>
  );
}

