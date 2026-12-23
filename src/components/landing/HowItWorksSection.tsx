import { Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Camera, Coins, Handshake, MapPin, PackageCheck, PenLine, ShieldCheck, UserCheck, Wallet, type LucideIcon } from "lucide-react";
import { HIRE_STEPS } from "./hireSteps";
import { useLandingMode, type LandingMode } from "./landingMode";
import { useGuestSpanish } from "./useGuestSpanish";
import {
  SegmentedControl,
  type SegmentedOption,
} from "@/components/ui/SegmentedControl";
import { optionalLazy } from "@/lib/optionalLazy";

/** FTU-0034: the ID sentence of the work side's step 2, asked for only when that side is open. */
const HowWorkIdLine = optionalLazy(() => import("./HowWorkIdLine"), "HowWorkIdLine");
/** FTU-0034: the same for the hire side's step 2, the poster's own ID at the first offer. */
const HowHireIdLine = optionalLazy(() => import("./HowHireIdLine"), "HowHireIdLine");

/**
 * How a job works (owner-approved landing redesign, 2026-10-20): heading and
 * the "I need help | I want to work" toggle on one row, three white step cards
 * with a Bodoni ordinal. Steps are always visible; they slide up 16px (120ms
 * stagger) only when the section starts below the fold. Honors
 * prefers-reduced-motion.
 *
 * Two-sided: Helpr is a marketplace where the SAME account both posts
 * jobs and works them, so the steps switch between the poster journey
 * and the helpr journey via the segmented control above the cards.
 */
type Side = "hire" | "work" | "sell";

const SIDE_OPTIONS: SegmentedOption<Side>[] = [
  { value: "hire", label: "I need help" },
  { value: "work", label: "I want to work" },
  // Owner 11-09 (10:45 PM, #7): the landing talked about Jobs and barely about Declutter. The third side is Declutter's
  // own three steps, the same calm cards.
  { value: "sell", label: "Buy or sell" },
];

// Copy true TODAY (lead, LANDING-APPROVED.md, 2026-10-20). Poster side:
//   1. the poster names the price (BudgetSection), no "typical prices" claim;
//   2. the poster may message a pending applicant before hiring: the Message
//      button on every pending applicant's Hire row (ApplicantHireRow.tsx) and
//      the live send gate can_send_message_to_in_job (poster -> applicant),
//      read on prod 2026-10-20. No "every Helpr is ID-verified" claim:
//      accept_job_offer checks ID (helper_accept_block_reason), but the bodies
//      of accept_application, accept_group_application,
//      complete_direct_offer_accept, direct_accept_block_reason and
//      book_accepted_quote name no identity check (prod, 2026-10-20).
//      FTU-0034: HowHireIdLine adds the poster's own ID check at the first offer (owner 11-20), while it is on;
//   3. escrow is held until the poster approves; past the APPROVAL_WINDOW_HOURS
//      window Helpr support steps in (owner 2026-10-23), stated in the money band below.
// Helpr side is anchored to the real flow, not aspiration:
//   1. Browse is radius-filtered in miles (JobFilters.tsx `radiusOptions`)
//      and applying never triggers the ID gate (useApplyFlow.ts), with the
//      take-home breakdown shown in the apply dialog before you commit.
//   2. The poster picks; the Helpr accepts. FTU-0034: HowWorkIdLine adds the Helpr's own ID check, while it is on.
//   3. The poster funds escrow up front; release-payout transfers to the
//      helpr's Stripe Connect account once the job is completed and clear
//      of disputes. No fee % is claimed here; the payout day is the app's own rule (FTU-1758).
const STEPS: Record<Side, { title: string; desc: string }[]> = {
  hire: [...HIRE_STEPS], // shared with the /hire town pages (L014)
  work: [
    { title: "Find work nearby", desc: "Browse jobs near you, see your take-home, then apply." },
    { title: "Get picked", desc: "The person who posted the job picks you, and you accept." },
    // FTU-1758 (audit 12-16): when you're paid and the one-time payout setup were the two things asked about most.
    // The 3 days is STANDARD_PAYOUT_DAYS_AFTER_APPROVAL (escrowTiming.ts); the ID check is step 2's (HowWorkIdLine).
    { title: "Get paid when it’s done", desc: "The pay is held before you start. You’re paid 3 days after the work is approved. The first time you’re hired, you add your bank for payouts (a few minutes, once)." },
  ],
  // Declutter, true today (OWNER-DECISIONS.md "Posting" and "Declutter handover money", 10-30/11-01): a listing is photos,
  // title, description, price, category and condition; buyers tap Buy now or send an offer; the buyer's "I got it" alone
  // finishes the order and pays the seller.
  // FTU-0038: the three cards speak to the buyer too (find, pay or offer, the 24-hour window to report a problem);
  // the payout timing is sellerPayoutRule.ts (24 hours after "I got it").
  sell: [
    { title: "Find it or list it", desc: "Browse used things near you, or list yours with photos and a garage-sale price." },
    { title: "Buy now or make an offer", desc: "Buyers pay in the app or send an offer. Sellers choose." },
    { title: "Hand it over", desc: "Meet up, porch pickup or delivery. Buyers have 24 hours to report a problem. Sellers are paid about a day after the buyer taps “I got it”." },
  ],
};

/**
 * Visible by default; the fade is only an enhancement (lead, 2026-10-19: a
 * full-page capture showed this section blank because the reveal never
 * fired). "shown" is what renders first, so no JS, no IntersectionObserver,
 * reduced motion, or a section already on screen all keep the steps visible.
 * Nothing is ever see-through: a section that starts BELOW the fold only sits
 * 16px low (set before first paint, in a layout effect) and slides up when any
 * part of it scrolls in, so print, crawlers and full-page captures read it too.
 */
type Reveal = "shown" | "waiting" | "revealed";


/** Owner's preview tweak 1 (11-10): in Declutter mode How it works opens on "Buy or sell"; in Jobs mode on "I need help". */
function sideForMode(mode: LandingMode): Side {
  return mode === "declutter" ? "sell" : "hire";
}


/** Owner 11-20 (site polish B3): a small accent icon on each step card, one per step of each side. */
// Icons the Declutter first screen does not draw, so / never fetches icons-guest-shared (critical-path budget, Q178).
const STEP_ICONS: Record<Side, LucideIcon[]> = {
  hire: [PenLine, UserCheck, ShieldCheck],
  work: [MapPin, Handshake, Wallet],
  sell: [Camera, Coins, PackageCheck],
};

const HowItWorksSection = () => {
  const sectionRef = useRef<HTMLDivElement>(null);
  const [reveal, setReveal] = useState<Reveal>("shown");
  const mode = useLandingMode();
  const [side, setSide] = useState<Side>(() => sideForMode(mode));
  // A /#declutter visit opens this section on "Buy or sell" (preview tweak 1; landingMode.ts).
  useEffect(() => setSide(sideForMode(mode)), [mode]);
  // F260q (owner 11-11): the Spanish words when the visitor's language is Spanish (enLanding.ts / esLanding.ts).
  const es = useGuestSpanish();
  const w = (key: string, english: string) => es?.[key] ?? english;

  useLayoutEffect(() => {
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const el = sectionRef.current;
    if (!el || el.getBoundingClientRect().top < window.innerHeight) return;
    setReveal("waiting");
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setReveal("revealed");
          io.disconnect();
        }
      },
      // Any pixel counts: a ratio threshold never fires on a section taller
      // than a few viewports (large text, a landscape phone).
      { threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const lowered = reveal === "waiting";

  return (
    <section
      id="how-it-works"
      ref={sectionRef}
      // L020 (landing audit 11-09): ~200px stood between "Four ways" and this heading at 1440 (~115 at 375); the top is
      // trimmed, the bottom (before the money band) kept.
      className="px-5 sm:px-8 lg:px-12 pt-12 sm:pt-16 lg:pt-20 pb-16 sm:pb-20 lg:pb-28 scroll-mt-24"
    >
      {/* ONE layout at every width: heading + toggle on one row (the toggle drops
          under the heading on a phone), three step cards below, three across
          from `sm`. Same measure as every other landing block. */}
      <div className="mx-auto w-full max-w-6xl flex flex-col gap-6 sm:gap-8 md:gap-10">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
          <h2
            className="font-display landing-serif text-balance landing-h2"
            style={{ color: "var(--lp-ink)" }}
          >
            {w("landing.how.title", "How it works")}
          </h2>
          {/* The app's shared control, `semantics="tab"`: it swaps the three step cards below. Owner 11-20 (site polish
              B1, replaces D008's quiet pill here): the selected side is filled solid olive with white words (the app's
              primary, tone "solid"), all three a bit bigger on a 48px row. B4: centred on a phone, its own row. */}
          <div data-how-switch="" className="flex w-full justify-center sm:w-auto">
            <SegmentedControl
              semantics="tab"
              labelSize="lg"
              tone="solid"
              ariaLabel={w("landing.how.sidesLabel", "Which side of Helpr are you on")}
              options={SIDE_OPTIONS.map((o) => ({ ...o, label: typeof o.label === "string" ? w(`landing.how.side.${o.value}`, o.label) : o.label }))}
              value={side}
              onChange={setSide}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 items-stretch gap-2.5 sm:gap-4 lg:gap-5">
          {/* Keyed by index, not title: switching sides swaps the copy in the
              SAME three nodes instead of remounting them, so the reveal is not
              re-armed on every toggle. */}
          {STEPS[side].map((step, i) => {
            const Icon = STEP_ICONS[side][i];
            return (
            <div
              key={i}
              data-how-step=""
              // B4 (owner 11-20): a tighter stack on a phone (20px padding, 10px between cards).
              className="landing-card h-full min-w-0 flex flex-col p-5 sm:p-6 lg:p-7"
              style={{
                // Never an opacity of 0 (Q2228): the steps are readable in every state.
                  opacity: 1,
                transform: lowered ? "translateY(16px)" : "translateY(0)",
                // Short and lightly staggered, so a fast scroll never lands on blank cards.
                transition: reveal === "revealed" ? `transform 600ms cubic-bezier(0.22, 1, 0.36, 1) ${i * 120}ms` : undefined,
              }}
            >
              {/* The ordinal in Bodoni, olive (rust is for money only), and (B3, owner 11-20) the step's small accent
                  icon at the card's right. Phone audit 11-25 #3 (owner 11-17: no icon-in-circle rows): the icon
                  stands alone, no tinted circle behind it. */}
              <div className="flex items-start justify-between gap-3">
                <span
                  aria-hidden
                  className="landing-serif-text block shrink-0 leading-none text-ds-40"
                  style={{ color: "var(--lp-action)" }}
                >
                  {i + 1}
                </span>
                <span
                  aria-hidden
                  data-how-step-icon=""
                  className="flex h-10 w-10 shrink-0 items-center justify-end"
                  style={{ color: "var(--lp-action)" }}
                >
                  <Icon key={side} className="h-5 w-5" />
                </span>
              </div>
              {/* `key={side}` remounts ONLY this text block when the toggle
                  flips, so the new copy fades in instead of snapping. */}
              <div
                key={side}
                className="min-w-0 mt-3 sm:mt-4 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-1 motion-safe:duration-300"
              >
                <h3 className="font-sans font-bold text-ds-17 lg:text-ds-20 tracking-tight leading-snug" style={{ color: "var(--lp-ink)" }}>
                  {w(`landing.how.${side}${i + 1}Title`, step.title)}
                </h3>
                <p className="mt-2 font-sans text-ds-15 leading-relaxed" style={{ color: "var(--lp-body)" }}>
                  {w(`landing.how.${side}${i + 1}Desc`, step.desc)}
                  {side === "work" && i === 1 ? <Suspense fallback={null}><HowWorkIdLine /></Suspense> : null}
                  {side === "hire" && i === 1 ? <Suspense fallback={null}><HowHireIdLine /></Suspense> : null}
                </p>
              </div>
            </div>
            );
          })}
        </div>

        {/* Polish audit 11-27 #16 (owner: remove the repeats): no "Post a job" / "Find work" / "Start selling" button under
            the steps; each is on the page already (the job list, the Declutter grid, the close's account button). */}

        {/* No Helpr Guarantee box here (owner, 2026-10-31: "it doesn't fit there"). The
            promise stays where it is offered: first post's Review and /book/<id>. */}
      </div>
    </section>
  );
};

export default HowItWorksSection;
