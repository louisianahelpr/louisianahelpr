import {
  Star,
  TrendingUp,
  ShieldCheck,
  Award,
  Users,
  Crown,
  BadgeCheck,
  Gem,
  Clock,
} from "lucide-react";
import type { ReactNode } from "react";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enYourPage";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  getEarnedMilestones,
  type CareerMilestone,
  type MilestoneStats,
} from "@/lib/careerLadder";
import {
  computeHelperTier,
  describeTierProgress,
  isTopHelpr,
  type HelperTier,
  type HelperTierProfile,
  type HelperTierStats,
} from "@/lib/helperTier";
import { TIER_META } from "@/components/profile/HelperTierBadge";
import { ProfileBadge, PROFILE_BADGE_PILL } from "./ProfileBadge";
import { TOP_HELPR_DESCRIPTION, TOP_HELPR_LABEL } from "@/components/profile/TopHelprChip";
import {
  ID_VERIFIED_DESCRIPTION,
  ID_VERIFIED_LABEL,
  IdVerifiedShield,
  PAYOUTS_SET_UP_DESCRIPTION,
  PAYOUTS_SET_UP_LABEL,
  PayoutsSetUpIcon,
} from "@/components/profile/IdVerifiedPill";

/**
 * THE BADGE ROW — the earned badges on the public profile, capped.
 *
 * Owner, 2026-09-11: the subscription tier is the ONLY badge that stays in
 * the header beside the name; every other badge lives here, in one row under
 * the identity and above the record.
 *
 * TWO further owner rulings shape this file, both from 2026-09-11:
 *
 * 1. **The performance-badge group is GONE** — Highly Rated, Trusted, On
 *    Fire, Fast Responder, Community Fav and Reliable are not rendered on
 *    this page at all. The word "Trusted" existed three times on one profile
 *    at three different thresholds (ladder rung, "Trusted Helpr" milestone,
 *    performance badge), and the collision is resolved by deletion: CAREER
 *    MILESTONES (`careerLadder.ts`) is the earned system that survives.
 *    "Reliable" was additionally dead — its `cancellations` input was never
 *    passed by any caller, so it had never fired for anyone; the cancellation
 *    rate is already a stat tile in `AtAGlanceCard`.
 *
 * 2. **Hard cap of four visible badges.** The highest verification-ladder
 *    rung plus at most three more; the remainder goes behind a "+N more"
 *    affordance built on the SHARED `Popover`, never a hand-rolled one. A
 *    strong profile wore ~15 chips in one wrapped row at 375 before this.
 *
 * 3. **Every badge says which capacity it was earned in** (owner,
 *    2026-09-11: "can we make it a clear distinction how some are from the
 *    poster side and some are from the helpr side"). The row is captioned
 *    "As a Helpr" (the ladder rung and its milestones) and "Verified"
 *    (identity and credentials, which are true of the person in either
 *    capacity). An account both posts and does jobs, so unlabelled chips let
 *    "Elite Helpr" read as a claim about someone's POSTING. There is no
 *    "As a poster" badge today and none is invented here: the poster record
 *    is real — poster-only rating and jobs-posted, both split server-side by
 *    `get_public_profile_stats` — but it renders as numbers in
 *    `AtAGlanceCard`, which is where a record with no threshold belongs.
 *
 * Presence ("active 10 min ago") is NOT here any more either — it is live
 * state, not an achievement, and now renders as a status dot on the identity
 * line in `ProfileHeaderCard` beside "Baton Rouge · Since Sep 2026".
 *
 * Every chip is a `<ProfileBadge>`: one size, one 44px tap target, one
 * hover-or-tap popover saying what it means and how it was earned. Their
 * shared treatments are untouched: the ladder rung reads `TIER_META` from
 * HelperTierBadge and the credential seal keeps the `tier-gold-elite` class
 * CredentialBadge wears everywhere.
 *
 * Self-hides entirely when there is nothing to show, so a brand-new member
 * looks like a profile without decorations rather than a broken section.
 */

const ICON_MAP: Record<
  string,
  React.ComponentType<{ className?: string; style?: React.CSSProperties }>
> = { Star, TrendingUp, ShieldCheck, Award, Users, Crown, BadgeCheck, Gem };

// `className` MUST reach the <svg>: ProfileBadge sizes every mark by cloning
// the icon element with a width/height class. This wrapper used to swallow it,
// so milestone chips ("AS A HELPR") drew lucide's 24px default and stood
// taller than the VERIFIED chips (VN-17, 2026-09-14).
function MilestoneIcon({ name, color, className }: { name: string; color: string; className?: string }) {
  const Icon = ICON_MAP[name] ?? Star;
  return <Icon className={className} style={{ color }} />;
}

/**
 * ONE badge as DATA rather than as a node, so the same chip can be rendered
 * either as a pill in the row or as a labelled row inside the "+N more"
 * popover without two copies of its copy existing.
 */
type BadgeSpec = {
  key: string;
  /**
   * WHICH CAPACITY THIS WAS EARNED IN. Owner, 2026-09-11: "can we make it a
   * clear distinction how some are from the poster side and some are from the
   * helpr side". Every account both posts jobs and does jobs, so an unlabelled
   * row let "Elite Helpr" stand as a claim about someone's posting.
   *
   * - `helpr`   — the career ladder and its milestones: earned doing jobs.
   * - `account` — identity and credentials: true of the person in EITHER
   *   capacity (Stripe ID, background check, licence/insurance).
   * - `poster`  — earned posting jobs. NO badge is in this group today and
   *   none is invented here: the poster record is real but lives as numbers
   *   in `AtAGlanceCard` (poster rating, jobs posted), not as an earnable
   *   badge. The group exists so the split is stated by the same code that
   *   would render one.
   */
  group: BadgeGroup;
  label: string;
  title?: string;
  icon: ReactNode;
  description: string;
  /** Extra popover body (the ladder's "to reach …" list). */
  extra?: ReactNode;
};

type BadgeGroup = "helpr" | "account" | "poster";

/**
 * ONE chip for every badge on the row (spec v2 rebuild, audit 2026-10-21):
 * white, the --line-strong border, ink label, olive icon. The per-badge
 * peach/gold/purple/blue tints were a rainbow on the one screen that most
 * needs to read as calm and trustworthy; badges are told apart by icon and
 * name, like the four sections.
 */
const ONE_BADGE_CHIP = "border text-foreground [&_svg]:!text-primary";

/** The caption printed above each group. This is the whole distinction. */
const GROUP_LABEL: Record<BadgeGroup, string> = {
  helpr: "Doing jobs",
  poster: "Posting jobs",
  account: "Verified",
};

/**
 * Display order of the groups, independent of the priority order the cap uses.
 *
 * VERIFICATION FIRST (owner, 2026-09-11: "verified should go before the other
 * badges such as as a helpr or poster"). Account-level trust qualifies
 * everything below it — "Rising Star" from someone whose identity was never
 * checked means something different from the same badge on a verified account,
 * and a reader deciding whether to hand this person a key or a payment wants
 * that answer before the achievements, not after them.
 *
 * It is also the group that does NOT depend on which side of the marketplace
 * the person is on, so it reads as a property of the account rather than of a
 * role — which is the distinction these captions exist to draw.
 */
const GROUP_ORDER: BadgeGroup[] = ["account", "helpr", "poster"];

function milestoneSpec(milestone: CareerMilestone): BadgeSpec {
  // ONE colour was doing three jobs: the 12% fill, the 28% border, and the
  // LABEL. The milestone palette is tuned as accents — "First Job" is
  // hsl(40 60% 55%), a light gold, and as 12px/600 text on its own 12% tint
  // it measured 2.12:1. So the label takes --foreground and the identity
  // stays in the fill, the border and the icon.
  return {
    key: `milestone_${milestone.id}`,
    group: "helpr",
    label: milestone.label,
    icon: <MilestoneIcon name={milestone.icon} color={milestone.color} />,
    // Polish 12-02 #198: no "Career milestone —" jargon prefix; the popover is the plain sentence.
    description: `${milestone.description}.`,
  };
}

/** The verification ladder rung (#112), drawn at this page's badge size. */
function ladderSpec(
  profile: HelperTierProfile | null,
  stats: HelperTierStats | null,
): BadgeSpec | null {
  const tier: HelperTier = computeHelperTier(profile, stats);
  // Tier 0 hides the badge entirely — never a "Not verified" chip.
  //
  // TIER 1 IS HIDDEN TOO. Its label is literally "Verified" (TIER_META[1]),
  // which is the same claim as the gold "ID verified" pill sitting inches
  // above it in the Verified group — two chips, two colours, one fact, and
  // the ladder one captioned "As a Helpr" as though ID verification were
  // something you earn doing jobs. Owner, 2026-09-11: "not needed it clerly
  // mentions this above". Tiers 2 ("Trusted") and 3 ("Top Rated") are real
  // track-record rungs and are untouched.
  if (tier === 0 || tier === 1) return null;
  const meta = TIER_META[tier];
  const Icon = meta.icon;
  const progress = describeTierProgress(tier, profile, stats);
  const next =
    progress.nextTier !== null && progress.nextTier !== 0 && progress.missing.length > 0
      ? TIER_META[progress.nextTier as Exclude<HelperTier, 0>]
      : null;
  return {
    key: "ladder",
    group: "helpr",
    label: meta.label,
    title: `${meta.label} Helpr`,
    icon: <Icon style={{ color: `hsl(var(${meta.colorVar}))` }} />,
    // Polish 12-02 #198: no "Verification ladder —" jargon prefix; the popover is the plain sentence.
    description: meta.description,
    extra: (
      <>
        {next && (
          <div
            className="rounded-ds-sm px-2.5 py-2 mt-2"
            style={{
              background: "hsl(var(--olivewood) / 0.06)",
              border: "0.5px solid hsl(var(--olivewood) / 0.18)",
            }}
          >
            <p
              className="font-sans uppercase tracking-wider mb-1 text-ds-10"
              style={{ color: "hsl(var(--olivewood) / 0.8)", letterSpacing: "0.14em" }}
            >
              To reach {next.label}
            </p>
            <ul className="space-y-0.5">
              {progress.missing.map((line) => (
                <li key={line} className="text-ds-11 leading-snug" style={{ color: "hsl(var(--ink-deep) / 0.85)" }}>
                  · {line}
                </li>
              ))}
            </ul>
          </div>
        )}
        {progress.nextTier === null && (
          <p className="text-ds-11 mt-1.5" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
            Top of the ladder.
          </p>
        )}
      </>
    ),
  };
}

/**
 * Licensed / insured credentials — the same four states CredentialBadge
 * draws app-wide, at this page's size. `business_name` is deliberately NOT
 * appended: the masthead prints the trading name under the person's name.
 */
type CredentialFields = {
  is_licensed?: boolean | null;
  is_insured?: boolean | null;
  license_status?: string | null;
  insurance_status?: string | null;
};

const expiredCredentialSpec = (license: boolean, insurance: boolean): BadgeSpec => ({
  key: "credential",
  group: "account",
  label: license && insurance ? wordInLang("yp.badge.bothExpired", "License and insurance expired") : license ? wordInLang("yp.badge.licenseExpired", "License expired") : wordInLang("yp.badge.insuranceExpired", "Insurance expired"),
  icon: <Clock />,
  description: wordInLang("yp.badge.expiredWhat", "We checked it, and its date has passed since. Ask them for the new one before you hire."),
});

function credentialSpec(credentials: CredentialFields): BadgeSpec | null {
  const licenseVerified = !!credentials.is_licensed && credentials.license_status === "verified";
  const insuranceVerified = !!credentials.is_insured && credentials.insurance_status === "verified";
  const licensePending = !!credentials.is_licensed && credentials.license_status === "pending";
  const insurancePending = !!credentials.is_insured && credentials.insurance_status === "pending";
  // PRO-10 (audit 12-27): a checked document that ran out is said, never drawn as a badge (get_safe_profiles 'expired').
  const licenseExpired = !!credentials.is_licensed && credentials.license_status === "expired";
  const insuranceExpired = !!credentials.is_insured && credentials.insurance_status === "expired";

  if (licenseVerified && insuranceVerified) {
    return {
      key: "credential",
      group: "account",
      label: wordInLang("yp.badge.bothVerified", "Licensed & Insured"),
      icon: <ShieldCheck className="verified-gold" />,
      description:
        "Both a trade licence and a certificate of insurance are on file and have been checked by Helpr.",
    };
  }
  if (licenseVerified || insuranceVerified) {
    const which = licenseVerified ? wordInLang("yp.badge.licensed", "Licensed") : wordInLang("yp.badge.insured", "Insured");
    const pendingOther = licenseVerified ? insurancePending : licensePending;
    return {
      key: "credential",
      group: "account",
      label: which,
      icon: <BadgeCheck />,
      description:
        (licenseVerified
          ? "A trade licence is on file and has been checked by Helpr."
          : "A certificate of insurance is on file and has been checked by Helpr.") +
        (pendingOther ? ` ${licenseVerified ? "Insurance" : "Licence"} is still under review.` : "") +
        (licenseVerified && insuranceExpired ? ` ${wordInLang("yp.badge.insuranceExpired", "Insurance expired")}.` : insuranceVerified && licenseExpired ? ` ${wordInLang("yp.badge.licenseExpired", "License expired")}.` : ""),
    };
  }
  if ((licenseExpired && !licensePending) || (insuranceExpired && !insurancePending)) return expiredCredentialSpec(licenseExpired, insuranceExpired);
  if (licensePending || insurancePending) {
    const label =
      licensePending && insurancePending
        ? wordInLang("yp.badge.bothPending", "Verification pending")
        : licensePending
          ? wordInLang("yp.badge.licensePending", "License pending")
          : wordInLang("yp.badge.insurancePending", "Insurance pending");
    return {
      key: "credential",
      group: "account",
      label,
      icon: <Clock />,
      description:
        "A credential has been submitted and is waiting for Helpr to review it. Nothing is verified yet.",
    };
  }
  return null;
}

/**
 * "+N more" — the overflow affordance. The SHARED `Popover` (portalled to
 * `document.body`, because the masthead is a frosted `.liquid-glass` surface
 * that would otherwise become the containing block), wearing the SHARED
 * `PROFILE_BADGE_PILL` box so the overflow control is the same size and the
 * same 44px tap target as the badges it hides. Hidden badges are listed as
 * labelled rows rather than as nested pills — a popover inside a popover is
 * a trap on touch, and the row form can give each one its full sentence.
 */
function MoreBadges({ hidden }: { hidden: BadgeSpec[] }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`See all ${hidden.length} more badges`}
          className={`${PROFILE_BADGE_PILL} border`}
          style={{
            background: "hsl(var(--olivewood) / 0.08)",
            color: "hsl(var(--olivewood))",
            borderColor: "hsl(var(--olivewood) / 0.24)",
          }}
        >
          +{hidden.length} more
        </button>
      </PopoverTrigger>
      <PopoverContent
        // role="dialog" with no name announces as bare "dialog" — and this one
        // is the overflow list behind "+N more", so the announcement is the
        // only thing telling a screen-reader user what they just opened.
        aria-label="All badges"
        align="start"
        sideOffset={6}
        className="w-72 rounded-2xl shadow-lg max-h-[60vh] overflow-y-auto"
        style={{
          background: "hsl(var(--parchment))",
          color: "hsl(var(--bark))",
          border: "0.5px solid hsl(var(--bark) / 0.28)",
        }}
      >
        {/* Grouped here too, by the same captions as the row — the split is
            the point, so it cannot hold on the visible four and then dissolve
            behind "+N more". */}
        {GROUP_ORDER.filter((g) => hidden.some((s) => s.group === g)).map((g) => (
        <div key={g} className="mb-2 last:mb-0">
        <p
          className="font-sans uppercase tracking-wider mb-2 text-ds-10"
          style={{ color: "hsl(var(--olivewood) / 0.8)", letterSpacing: "0.14em" }}
        >
          {GROUP_LABEL[g]}
        </p>
        <ul className="space-y-2.5">
          {hidden.filter((spec) => spec.group === g).map((spec) => (
            <li key={spec.key}>
              <div className="flex items-center gap-2">
                <span className="shrink-0 inline-flex items-center [&>svg]:w-3.5 [&>svg]:h-3.5">
                  {spec.icon}
                </span>
                <p
                  className="font-sans font-semibold text-ds-13"
                  style={{ color: "hsl(var(--ink-deep))" }}
                >
                  {spec.title ?? spec.label}
                </p>
              </div>
              <p className="text-ds-11 leading-snug mt-0.5" style={{ color: "hsl(var(--bark))" }}>
                {spec.description}
              </p>
            </li>
          ))}
        </ul>
        </div>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Owner ruling: the ladder rung plus at most three more badges on screen. */
const VISIBLE_BADGE_CAP = 4;

type Props = {
  milestoneStats: MilestoneStats;
  idVerified: boolean;
  /** Stripe Connect payout setup done (get_safe_profiles.is_payout_ready). */
  payoutsSetUp?: boolean;
  ladderProfile: HelperTierProfile | null;
  ladderStats: HelperTierStats | null;
  credentials: CredentialFields;
  backgroundChecked: boolean;
};

export const RecognitionRow = ({
  milestoneStats,
  idVerified,
  payoutsSetUp = false,
  ladderProfile,
  ladderStats,
  credentials,
  backgroundChecked,
}: Props) => {
  // ORDER IS THE CAP'S ONLY POLICY. The ladder rung is first because the
  // owner named it as always-visible; then the hardest-won trust signals; then
  // career milestones NEWEST-FIRST (`getEarnedMilestones` returns them
  // ascending, so "Master Helpr" is last in that array and must be first
  // here — showing "First Job" and hiding "Master Helpr" would be exactly
  // backwards).
  const specs: BadgeSpec[] = [];

  const ladder = ladderSpec(ladderProfile, ladderStats);
  if (ladder) specs.push(ladder);

  // Owner 2026-10-27: the performance badge posters look for, earned as a Helpr.
  if (isTopHelpr(ladderStats)) {
    specs.push({
      key: "top_helpr",
      group: "helpr",
      label: TOP_HELPR_LABEL,
      icon: <Award />,
      description: TOP_HELPR_DESCRIPTION,
    });
  }

  const credential = credentialSpec(credentials);
  if (credential) specs.push(credential);

  if (backgroundChecked) {
    specs.push({
      key: "background_check",
      group: "account",
      label: "Background-Checked",
      icon: <ShieldCheck />,
      description:
        // Fix queue 1203 FTU-0764: no "ordering from Profile" (that purchase is switched off, BGC_PURCHASE_ENABLED).
        "A paid background screening was completed and cleared.",
    });
  }

  if (idVerified) {
    specs.push({
      key: "stripe_verified",
      group: "account",
      // THE canonical treatment, imported rather than restated — see
      // `IdVerifiedPill.tsx` for the three other forms this replaced.
      label: wordInLang("yp.badge.id", ID_VERIFIED_LABEL),
      icon: <IdVerifiedShield />,
      description: wordInLang("yp.badge.idWhat", ID_VERIFIED_DESCRIPTION),
    });
  }

  if (payoutsSetUp) {
    specs.push({
      key: "payouts_set_up",
      group: "account",
      label: PAYOUTS_SET_UP_LABEL,
      icon: <PayoutsSetUpIcon />,
      // One chip look for every badge here (spec v2, rebuild 2026-10-21): no per-badge style.
      description: PAYOUTS_SET_UP_DESCRIPTION,
    });
  }

  // AUD31-51: the job-count rungs are one ladder, so only the highest earned one shows; "First job" beside
  // "Neighborhood pro" read like a newcomer. The lower rungs stay one tap away, behind "+N more". A milestone that is
  // not a job-count rung (Licensed pro, from a credential) shows as before.
  const earned = [...getEarnedMilestones(milestoneStats)].reverse();
  const topRung = earned.find((m) => !m.requirement.credentialTier);
  const lowerRungs: BadgeSpec[] = [];
  for (const milestone of earned) {
    if (!milestone.requirement.credentialTier && milestone !== topRung) lowerRungs.push(milestoneSpec(milestone));
    else specs.push(milestoneSpec(milestone));
  }

  // No "Verification in progress" chip (owner, 2026-09-14, VN-13): a public
  // profile shows only what has cleared, never what is pending review.

  if (specs.length === 0) return null;

  // A single leftover does NOT go behind "+1 more": the affordance would
  // occupy the same slot as the badge it hides while telling the reader less.
  const overflows = specs.length > VISIBLE_BADGE_CAP + 1;
  const visible = overflows ? specs.slice(0, VISIBLE_BADGE_CAP) : specs;
  const hidden = [...(overflows ? specs.slice(VISIBLE_BADGE_CAP) : []), ...lowerRungs];

  // THE CAP IS APPLIED IN PRIORITY ORDER, THE ROW IS DRAWN IN GROUP ORDER.
  // Those are two different orders on purpose. Sorting the specs into groups
  // BEFORE slicing would let three career milestones push "ID verified"
  // behind "+N more" on a strong helper's profile — the grouping is a caption
  // change, and it must not silently re-rank which four badges survive.
  const groups = GROUP_ORDER
    .map((group) => ({ group, specs: visible.filter((s) => s.group === group) }))
    .filter((g) => g.specs.length > 0);
  // One group and nothing hidden: the caption is saying "these are the only
  // badges, and they are all the same kind", which the reader can already see.
  // Captions earn their line when there is a distinction to draw.
  const showCaptions = groups.length > 1 || hidden.length > 0;

  return (
    <div className="flex flex-col gap-2">
      {groups.map(({ group, specs: groupSpecs }, i) => (
        <div key={group}>
          {showCaptions && (
            <p
              className="font-sans uppercase tracking-wider text-ds-10 mb-1"
              style={{ color: "hsl(var(--olivewood) / 0.75)", letterSpacing: "0.14em" }}
            >
              {GROUP_LABEL[group]}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-1.5">
            {groupSpecs.map((spec) => (
              <ProfileBadge
                key={spec.key}
                label={spec.label}
                title={spec.title}
                icon={spec.icon}
                description={spec.description}
                className={ONE_BADGE_CHIP}
                // Inline, not bg-card: the T2 card rule (index.css) clears a
                // .bg-card border to transparent, so the chip lost its edge.
                style={{ borderColor: "hsl(var(--border))", background: "hsl(var(--card))" }}
              >
                {spec.extra}
              </ProfileBadge>
            ))}
            {/* The overflow control rides the LAST group so it reads as
                "…and more badges", not as a member of one capacity. */}
            {i === groups.length - 1 && hidden.length > 0 && <MoreBadges hidden={hidden} />}
          </div>
        </div>
      ))}
    </div>
  );
};
