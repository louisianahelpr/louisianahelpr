import { Award, BadgeCheck, Users2 } from "lucide-react";
import { JOB_CATEGORIES } from "@/lib/jobCategories";

// The category picker's options. Canonical order + labels come from
// `src/lib/jobCategories.ts` (most-requested first, "Other" last) so the
// posting grid, the browse filter and the map popup can't drift apart.
export const categories = JOB_CATEGORIES.map(({ value, label }) => ({ value, label }));

// 32, down from 100. A job card gives the title ONE line (line-clamp-1) in a
// ~254px column at the tightest breakpoint — the two-up grid — sharing that row
// with the price chip. Measured against the card's own italic display face:
// 40 still clipped real titles at 35-37 chars, and 32 is where they stop
// clipping ("Board windows ahead of the storm" is exactly 32 and fits).
//
// Enforced at the INPUT, where the poster sees a live n/32 counter and can
// choose their own wording, rather than silently cutting their words later on
// the board. line-clamp-1 stays only as a safety net for rows posted before
// this cap existed.
//
// If this proves too tight in practice, the lever is card LAYOUT, not the cap:
// the title currently yields ~90px of its row to the price chip, so moving the
// price into the meta line below would buy back roughly a third more room.
export const TITLE_MAX = 32;
export const DESCRIPTION_MAX = 1000;

// Categories where credential-tier requirements make sense (trade work).
// All others default to tier 0 (open) with the selector hidden.
//
// The test is not "could this job be done badly" — it is "does Louisiana
// license this work, and is this where unlicensed operators actually turn up".
// Four categories fail that test in a way that matters here:
//
//  - `storm_prep` (added 2026-09-06) is the one this list could least afford to
//    omit on a Louisiana marketplace. Tarping, board-up, roof and structural
//    repair after a hurricane sit squarely inside the state contractor
//    licensing regime, and a generator hookup is electrical work. It is also
//    the single best-documented magnet for unlicensed out-of-state operators in
//    the state — the storm-chaser pattern every post-hurricane advisory warns
//    about. A poster boarding up before landfall could not ask for a licensed,
//    insured pro; every other trade category could.
//  - `yard_work` (added 2026-09-06) carries tree removal, which Louisiana
//    licenses separately (LDAF arborist / utility arborist) and which is the
//    most dangerous thing anyone posts here — a felled limb damages a roof or a
//    neighbour, and an uninsured operator leaves the poster holding it.
//
// Deliberately NOT included: cleaning, errands, delivery, pet_care and events
// have no trade licence to require, so a "Licensed pros only" gate there would
// filter on a credential that does not exist and simply empty the applicant
// pool. `other` is a judgement call left open — it is the escape hatch that
// electrical, plumbing, HVAC and roofing land in when the poster doesn't pick
// Handyman, but it is equally where "help me carry boxes" lands, and offering a
// licensing gate on a job we know nothing about invites a mis-set filter. Flag
// for the owner rather than decided here.
//
// The trades (T2, owner 2026-10-14: "anyone can apply by default; the poster
// may choose Licensed pros only") join where Louisiana licenses or certifies
// the work (plumbing R.S. 37:1367, refrigerant 40 CFR 82.161, contractor board R.S. 37:2150.1): electrical, plumbing, HVAC and
// roofing, the four building trades the contractor board licenses by project
// value (carpentry, flooring, concrete and masonry, fencing), and appliance
// repair (refrigerant work needs an EPA certificate). Welding, auto and small
// engine repair and pressure washing have no Louisiana trade license, so a
// "Licensed" gate there would filter on nothing and empty the pool.
//
// `moving` is NOT in the set (audit 11-01 JA-42: a Moving job was asked "Open / Licensed / Licensed + Insured"):
// carrying boxes and furniture is not a licensed trade a member can show, so the choice only adds a question.
// `assembly` is NOT in the set either (FTU-0310): putting a wardrobe together has no Louisiana licence, same reason.
export const CREDENTIAL_TIER_CATEGORIES = new Set([
  "handyman",
  "painting",
  "storm_prep",
  "yard_work",
  "electrical",
  "plumbing",
  "hvac",
  "roofing",
  "carpentry",
  "flooring",
  "concrete_masonry",
  "fencing",
  "appliance_repair",
]);

// No licensing notice on Post a job (owner, 2026-10-21: every license/permit warning that pointed at
// the "Licensed" option is removed, moving permit and arborist included). The "Licensed" tier stays.

// The tier options rendered in the "Who can apply?" segmented control.
// No "ID-Verified" tier: every helper accepted for a job is already
// ID-verified, so it would never actually narrow the applicant pool.
// The only meaningful gates for trade work are licensing and insurance.
export const CREDENTIAL_TIERS = [
  { value: 0, label: "Open", sub: "Anyone can apply", Icon: Users2 },
  { value: 2, label: "Licensed", sub: "Licensed pros only", Icon: Award },
  { value: 3, label: "Licensed + Insured", sub: "Licensed & insured", Icon: BadgeCheck },
] as const;

// Category-specific title placeholders — once the poster picks a
// category the example title matches what they're actually posting,
// which both speeds entry and models a good, specific title.
// At most TITLE_PLACEHOLDER_MAX characters (lead, 2026-10-25): the field cut
// "e.g. Deep clean a 2-bedroom apartme…" at 390 and 1180, and several examples
// were longer than a title may be (TITLE_MAX). Measured to fit the field at
// 320 and up; guard postJobFitsItsColumn.test.ts.
export const TITLE_PLACEHOLDER_MAX = 28;
export const titlePlaceholders: Record<string, string> = {
  cleaning: "e.g. Deep clean 2 bedrooms",
  yard_work: "e.g. Mow my yard", // audit 11-10 W2 F279a: the longer example was cut under Bigger text
  moving: "e.g. Move a couch upstairs",
  errands: "e.g. Pick up my groceries",
  handyman: "e.g. Mount a TV on the wall",
  painting: "e.g. Paint a 12×12 bedroom",
  delivery: "e.g. Deliver a dresser",
  pet_care: "e.g. Walk my dog this week",
  assembly: "e.g. Assemble a wardrobe",
  storm_prep: "e.g. Board up my windows",
  events: "e.g. Set up a backyard party",
  electrical: "e.g. Replace two outlets",
  plumbing: "e.g. Fix a leaky faucet",
  hvac: "e.g. AC not cooling upstairs",
  roofing: "e.g. Replace a few shingles",
  welding: "e.g. Weld a trailer hitch",
  carpentry: "e.g. Build closet shelves",
  auto_repair: "e.g. Fix my mower engine",
  appliance_repair: "e.g. Dryer won't heat",
  flooring: "e.g. Tile a small bathroom",
  concrete_masonry: "e.g. Pour a concrete pad",
  fencing: "e.g. Repair a wood fence",
  pressure_washing: "e.g. Power wash a patio",
  declutter_help: "e.g. List my items for sale",
  other: "e.g. Help with a quick job",
};

// `descriptionHints` was removed 2026-08-10. It rendered a fixed
// per-category sentence directly above DescriptionField's adaptive
// "Tip:" line, so an empty description showed two serif-italic hints at
// once saying much the same thing. The adaptive one names what is
// actually still missing and self-dismisses, so it won.
