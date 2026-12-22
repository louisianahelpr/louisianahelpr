/**
 * Fix queue 12-03, Q4-01 (front door, Jobs settings, You payout slot) and Q4-136 (App Store copy, iOS prompts).
 * One test per finding, each named with its id; the copy-only findings share one test that names all of them.
 *
 * @mutate src/components/profile/profileLanding/PayoutStatusRow.tsx |   if (setupPaused) return null; |   if (prompt.kind === "setup" && setupPaused) return null;
 * @mutate src/components/profile/profileLanding/PayoutSlot.tsx |   if (payoutPrompt.kind === "none" \|\| row === "hidden") return null; |   if (payoutPrompt.kind === "none") return null;
 * @mutate src/components/profile/profileLanding/PayoutSlot.tsx |   const prompt = row === "pending" ? RESERVE : payoutPrompt; |   const prompt = payoutPrompt;
 * @mutate src/hooks/useFirstPayoutFee.ts |   if (isReady && !user) return (platformCents ?? 0) / 100; |   if (isReady && !user) return 0;
 * @mutate src/components/landing/LiveJobsSection.tsx |           const net = computeNet(budget, 0, Number(j.urgent_fee ?? 0), helpers, fee, j).netEarnings; |           const net = computeNet(budget, 0, Number(j.urgent_fee ?? 0), helpers, 0, j).netEarnings;
 * @mutate src/components/landing/HeroSection.tsx |                   name={SEARCH_PARAM} |
 * @mutate src/components/landing/FreshDeclutterStrip.tsx |             loading={firstRow ? "eager" : "lazy"} |             loading="lazy"
 * @mutate src/components/profile/profileLanding/SettingsSection.tsx | text-ds-15 lg:text-ds-16 font-semibold | text-ds-15 font-semibold
 * @mutate src/components/landing/FreshDeclutterStrip.tsx | const FIRST_ROW = 2; | const FIRST_ROW = 6;
 * @mutate src/components/landing/LandingProof.tsx | export const PROOF_RECORDED_AT = "2026-10-23"; | export const PROOF_RECORDED_AT = "2026-08-01";
 * @mutate scripts/check-staleness.mjs |   if (days < LANDING_PROOF_MAX_DAYS - LANDING_PROOF_WARN_DAYS) return [];\n |
 * @mutate scripts/check-staleness.mjs |   stale.push(...checkLandingProof(readLandingProofDate(readFileSync(LANDING_PROOF_FILE, "utf8")), now));\n |
 * @mutate src/App.tsx | <Route path="/fees" | <Route path="/fees-moved"
 * @mutate ios/App/App/es.lproj/InfoPlist.strings | "NSCameraUsageDescription" = | "NSCameraUsage" =
 * @mutate ios/App/App.xcodeproj/project.pbxproj | fileRef = 0A1B2C3D4E5F600000000020 | fileRef = 0A1B2C3D4E5F600000000099
 * @mutate ios/App/App.xcodeproj/project.pbxproj | path = es.lproj/InfoPlist.strings; | path = es.lproj/Missing.strings;
 * @mutate src/components/landing/LiveJobsSection.tsx |         const { supabase } = await import("@/integrations/supabase/client"); |         const feeWaits = await feeCentsP; const { supabase } = await import("@/integrations/supabase/client");
 * @mutate src/pages/info/SupportAi.tsx | This might answer it, from our Help center | This might answer it, from our Help Center
 * @mutate src/lib/i18n/enFrontDoor.ts | This might answer it, from our Help center | This might answer it, from our Help Center
 * @mutate src/lib/i18n/enMoneyPages.ts | "We couldn't find that in our Help center." | "We couldn't find that in our Help Center."
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";

const state = vi.hoisted(() => ({
  paused: true,
  row: "hidden" as "hidden" | "pending" | "offered",
  prompt: { kind: "reserve" } as { kind: "none" | "reserve" | "setup" | "error" },
  auth: { user: null as null | { id: string }, isReady: true },
  profile: null as null | { onboarding_fee_paid: boolean | null },
  feeCents: 200 as number | null,
}));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupPaused: () => state.paused }));
vi.mock("@/hooks/usePayoutRowState", () => ({ usePayoutRowState: () => state.row }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({
  useStripeConnectStatus: () => ({ payoutPrompt: state.prompt, refetchStatus: () => {} }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => state.auth }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: state.profile }) }));
vi.mock("@/hooks/useOnboardingFee", () => ({
  useOnboardingFeeCents: () => state.feeCents,
  useOnboardingFeeQuery: () => ({ data: state.feeCents, isSuccess: state.feeCents != null }),
}));

const { PayoutStatusRow } = await import("@/components/profile/profileLanding/PayoutStatusRow");
const { PayoutSlot } = await import("@/components/profile/profileLanding/PayoutSlot");
const { useJobTakeHomeFeeDollars } = await import("@/hooks/useFirstPayoutFee");
const { JOBS_SETTINGS_GROUPS } = await import("@/components/profile/profileLanding/jobsSettingsGroups");
const { SettingsGroup } = await import("@/components/profile/profileLanding/SettingsSection");
const { TAB_TITLES } = await import("@/pages/profile/types");
const { wrappedSeasonLabel } = await import("@/lib/format");
const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");
const { enLanding } = await import("@/lib/i18n/enLanding");
const { esLanding } = await import("@/lib/i18n/esLanding");
const { JOBS_SHELL } = await import("@/components/landing/LandingBrowseShell");
const { default: HeroSection } = await import("@/components/landing/HeroSection");
const { default: FreshDeclutterStrip } = await import("@/components/landing/FreshDeclutterStrip");
const { FRESH_GRID } = await import("@/components/landing/FreshDeclutterSection");
const { PROOF_RECORDED_AT } = await import("@/components/landing/LandingProof");
// @ts-expect-error — plain .mjs module, no types
const { checkLandingProof, readLandingProofDate, LANDING_PROOF_FILE, LANDING_PROOF_MAX_DAYS, LANDING_PROOF_WARN_DAYS } = await import("../../../scripts/check-staleness.mjs");

const ROOT = process.cwd();
const raw = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const code = (rel: string) => blankComments(raw(rel));
const noop = () => {};

beforeEach(() => {
  state.paused = true;
  state.row = "hidden";
  state.prompt = { kind: "reserve" };
  state.auth = { user: null, isReady: true };
  state.profile = null;
  state.feeCents = 200;
});
afterEach(() => cleanup());

describe("Q4-01 You payout slot", () => {
  it("FTU-0600 / FTU-1412: setup not offered draws no reserve band, no error row and no setup row", () => {
    for (const kind of ["reserve", "error", "setup"] as const) {
      const { container, unmount } = render(<PayoutStatusRow prompt={{ kind }} onSetUp={noop} onRetry={noop} setupPaused />);
      expect(container.innerHTML, kind).toBe("");
      unmount();
    }
    // Offered (a hired member): the reserve and the error row still draw, so the guard is not vacuous.
    for (const kind of ["reserve", "error"] as const) {
      const { container, unmount } = render(<PayoutStatusRow prompt={{ kind }} onSetUp={noop} onRetry={noop} setupPaused={false} />);
      expect(container.querySelector("button"), kind).not.toBeNull();
      unmount();
    }
    // The slot itself draws nothing at all (not an empty wrapper that adds a column gap).
    state.prompt = { kind: "error" };
    const { container } = render(<PayoutSlot onSetUp={noop} />);
    expect(container.innerHTML).toBe("");
  });

  it("FTU-1412: while the hire answer loads, the slot holds its reserve and offers nothing", () => {
    state.row = "pending";
    for (const kind of ["setup", "error", "reserve"] as const) {
      state.prompt = { kind };
      const { container, unmount } = render(<PayoutSlot onSetUp={noop} />);
      const button = container.querySelector("button");
      expect(button, kind).not.toBeNull();
      expect(button?.disabled, `${kind}: the reserve is inert`).toBe(true);
      expect(container.querySelector("[data-payout-copy]"), kind).not.toBeNull();
      unmount();
    }
    // Already set up: nothing to hold.
    state.prompt = { kind: "none" };
    expect(render(<PayoutSlot onSetUp={noop} />).container.innerHTML).toBe("");
  });
});

describe("Q4-01 Jobs settings", () => {
  const rows = JOBS_SETTINGS_GROUPS.flatMap((g) => g.items);
  const row = (key: string) => rows.find((r) => r.key === key);

  it("FTU-0626 / FTU-1399 / V-146: Host automation and After a job say what they really do, in English and Spanish", () => {
    expect(row("str-settings")?.desc).toBe("Get a cleaning job ready to post after each Airbnb / VRBO checkout");
    expect(enJobsSettings["jset.str-settings.desc"]).toBe(row("str-settings")?.desc);
    expect(esJobsSettings["jset.str-settings.desc"]).toBe("Prepare una limpieza lista para publicar cuando salga el huésped de Airbnb / VRBO");
    const all = JSON.stringify([rows, enJobsSettings, esJobsSettings]);
    expect(all).not.toMatch(/Auto-post|Publique limpiezas solas|instant payment release|liberación inmediata/);
    expect(row("auto-tip")?.desc).toBe("Pick an automatic tip, and choose to approve jobs as soon as they’re marked done");
    expect(enJobsSettings["jset.auto-tip.desc"]).toBe(row("auto-tip")?.desc);
    const form = code("src/pages/profile/strSettings/AddCalendarForm.tsx");
    expect(form).toContain("Draft a cleaning job at each checkout");
    expect(form).not.toContain("Auto-create cleaning job");
    const str = code("src/pages/profile/StrSettings.tsx");
    expect(str).toContain("ready to post at the top of this page.");
    expect(str).not.toContain("(see Notifications)");
  });

  it("FTU-0629: Jobs settings has a way into Wrapped, named like the screen, in both languages", () => {
    const wrapped = row("wrapped");
    expect(wrapped?.href).toBe("/profile?tab=wrapped");
    expect(wrapped?.label).toBe(TAB_TITLES.wrapped);
    // The dictionary is plain words with {year} (designAuditR2); JobsSettings picks the season's line and fills the year.
    // Filled for this season it is the screen's title, and both seasons read as TAB_TITLES' formula says.
    const fillYear = (s: string, y: number) => s.replace("{year}", String(y));
    const season = wrappedSeasonLabel();
    expect(fillYear(enJobsSettings[season.isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar"], season.year)).toBe(TAB_TITLES.wrapped);
    for (const d of [new Date(2026, 11, 4), new Date(2026, 5, 1)]) {
      const s = wrappedSeasonLabel(d);
      expect(fillYear(enJobsSettings[s.isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar"], s.year)).toBe(`Your ${s.title}`);
    }
    expect(code("src/pages/jobs/JobsSettings.tsx")).toContain('t(season.isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar", { year: season.year })');
    expect(enJobsSettings["jset.wrapped.desc"]).toBe("Your year on Helpr: jobs, earnings and reviews");
    expect(esJobsSettings["jset.wrapped.desc"]).toBe("Su año en Helpr: trabajos, ganancias y reseñas");
    expect(esJobsSettings["jset.wrapped.label"]).toBe("Su resumen de {year}");
    expect(esJobsSettings["jset.wrapped.labelSoFar"]).toBe("Su {year} hasta ahora");
  });

  it("V-148: on desktop the row title is 16px, its line 14px and darker, the group label 12px", () => {
    render(<MemoryRouter><SettingsGroup group={JOBS_SETTINGS_GROUPS[0]} onSelect={noop} /></MemoryRouter>);
    const label = rows[0].label;
    const title = [...document.querySelectorAll("p")].find((p) => p.textContent?.startsWith(label));
    expect(title?.className).toMatch(/\blg:text-ds-16\b/);
    const line = [...document.querySelectorAll("p")].find((p) => p.textContent === rows[0].desc);
    expect(line?.className).toMatch(/\blg:text-ds-14\b/);
    expect(line?.className).toMatch(/\blg:text-foreground\/75\b/);
    const head = [...document.querySelectorAll("p")].find((p) => p.textContent === JOBS_SETTINGS_GROUPS[0].title);
    expect(head?.className).toMatch(/\blg:text-ds-12\b/);
  });
});

describe("Q4-01 landing", () => {
  it("FTU-0042: the HTML-drawn hero is not inert, and its search works before the app loads", () => {
    const html = raw("index.html");
    expect(html).toContain('<div id="lh-landing-shell" data-lh-shell="start">');
    expect(html).not.toMatch(/id="lh-landing-shell"[^>]*\b(inert|aria-hidden)\b/);
    const shell = html.slice(html.indexOf('id="lh-landing-shell"'), html.indexOf('data-lh-shell="end"'));
    expect(shell).toMatch(/<form action="\/search" method="get"/);
    expect(shell).toMatch(/<input[^>]*name="q"/);
    render(<MemoryRouter><HeroSection /></MemoryRouter>);
    const form = document.querySelector("form[role=search]");
    expect(form?.getAttribute("action")).toBe("/search");
    expect(form?.querySelector("input")?.getAttribute("name")).toBe("q");
  });

  it("FTU-1691: a signed-out visitor's take-home loses the setup fee, the same figure they see after joining", () => {
    expect(renderHook(() => useJobTakeHomeFeeDollars()).result.current).toBe(2);
    // A member who already paid it: none. A member who has not: the fee (unchanged).
    state.auth = { user: { id: "u" }, isReady: true };
    state.profile = { onboarding_fee_paid: true };
    expect(renderHook(() => useJobTakeHomeFeeDollars()).result.current).toBe(0);
    state.profile = { onboarding_fee_paid: false };
    expect(renderHook(() => useJobTakeHomeFeeDollars()).result.current).toBe(2);
    // Every Jobs surface a guest sees reads it, and the landing's live jobs pass the fee, not 0.
    for (const f of ["src/components/dashboard/JobPrice.tsx", "src/components/dashboard/CompactJobCard.tsx", "src/components/dashboard/GuestJobPreview.tsx", "src/components/dashboard/GuestJobPage.tsx", "src/pages/search/SearchPage.tsx"]) {
      expect(code(f), f).toContain("useJobTakeHomeFeeDollars()");
      expect(code(f), f).not.toContain("useFirstPayoutFeeDollars()");
    }
    const live = code("src/components/landing/LiveJobsSection.tsx");
    expect(live).toMatch(/computeNet\(budget, 0, Number\(j\.urgent_fee \?\? 0\), helpers, fee, j\)/);
    expect(live).toContain("fetchOnboardingFeeCents()");
  });

  it("FTU-1691 speed: the landing's fee read runs beside the jobs read, never after it", () => {
    const live = code("src/components/landing/LiveJobsSection.tsx");
    const jobsRead = live.indexOf("readJobsAheadOfDb(LIVE_JOBS_SELECT");
    expect(jobsRead).toBeGreaterThan(0);
    const before = live.slice(0, jobsRead);
    // The fee read starts before the jobs read is awaited...
    expect(before).toContain("fetchOnboardingFeeCents()");
    // ...and nothing waits on it until the jobs are back.
    expect(before).not.toMatch(/await\s+(feeCentsP|fetchOnboardingFeeCents)/);
    expect(live.slice(jobsRead)).toMatch(/await Promise\.all\(\[import\("@\/lib\/helprFlatFee"\), feeCentsP\]\)/);
    // A failed fee read still leaves the jobs on screen.
    expect(before).toMatch(/fetchOnboardingFeeCents\(\)\)\s*\.catch\(\(\) => null\)/);
  });

  it("FTU-0041: the dated proof card's label matches its date, and the nightly staleness watch flags it before 90 days", () => {
    expect(PROOF_RECORDED_AT).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const recorded = new Date(`${PROOF_RECORDED_AT}T12:00:00Z`);
    // The card's label names the same month and year as the record, in both languages.
    const month = recorded.toLocaleString("en-US", { month: "short", timeZone: "UTC" });
    const year = String(recorded.getUTCFullYear());
    expect(enLanding["landing.proof.doneOn"]).toBe(`Done on Helpr · ${month} ${year}`);
    expect(esLanding["landing.proof.doneOn"]).toContain(year);
    // The age check is NOT here (a date-based unit test would fail every unrelated PR on that day): the nightly
    // staleness watch (scripts/check-staleness.mjs, nightly-red issue) goes red 14 days before the 90-day mark.
    expect(readLandingProofDate(raw(LANDING_PROOF_FILE))).toBe(PROOF_RECORDED_AT);
    const day = (n: number) => new Date(recorded.getTime() + n * 86_400_000);
    expect(checkLandingProof(PROOF_RECORDED_AT, day(LANDING_PROOF_MAX_DAYS - LANDING_PROOF_WARN_DAYS - 1))).toEqual([]);
    const warn = checkLandingProof(PROOF_RECORDED_AT, day(LANDING_PROOF_MAX_DAYS - LANDING_PROOF_WARN_DAYS));
    expect(warn).toHaveLength(1);
    expect(warn[0]).toContain(`swap it by ${day(LANDING_PROOF_MAX_DAYS).toISOString().slice(0, 10)}`);
    expect(warn[0]).toContain("The owner picks the newest real reviewed job");
    expect(checkLandingProof(PROOF_RECORDED_AT, day(LANDING_PROOF_MAX_DAYS + 30))).toHaveLength(1);
    expect(checkLandingProof(null, day(0))).toHaveLength(1);
    expect(code("scripts/check-staleness.mjs")).toMatch(/stale\.push\(\.\.\.checkLandingProof\(readLandingProofDate\(readFileSync\(LANDING_PROOF_FILE, "utf8"\)\), now\)\)/);
  });

  it("FTU-0038 / FTU-0039 / FTU-0041 / V-054: Buy or sell speaks to buyers, payout timing is the real rule, the proof card is dated, no false 'near you'", () => {
    const how = code("src/components/landing/HowItWorksSection.tsx");
    for (const k of ["sell1Title", "sell1Desc", "sell2Title", "sell2Desc", "sell3Title", "sell3Desc"] as const) {
      const en = enLanding[`landing.how.${k}`];
      expect(how, k).toContain(en);
      expect(esLanding[`landing.how.${k}`], k).not.toBe(en);
    }
    expect(enLanding["landing.how.sell2Title"]).toBe("Buy now or make an offer");
    expect(enLanding["landing.how.sell3Desc"]).toContain("Buyers have 24 hours to report a problem.");
    expect(enLanding["landing.how.sell3Desc"]).toContain("about a day after the buyer taps “I got it”");
    expect(how).not.toContain("You’re paid once the buyer says they got it.");
    const step2 = enLanding["landing.step2Body"];
    expect(step2).toContain("two days after the handover if the buyer doesn’t answer");
    expect(code("src/components/landing/SectionsShowcase.tsx")).toContain(step2);
    expect(step2).not.toMatch(/Nobody is paid out until/);
    const proof = code("src/components/landing/LandingProof.tsx");
    expect(proof).toContain('w("landing.proof.doneOn", "Done on Helpr · Oct 2026")');
    expect(proof).not.toContain('"Just finished"');
    expect(proof).toContain("✓ ");
    expect(enLanding["landing.proof.doneOn"]).toBe("Done on Helpr · Oct 2026");
    expect(esLanding["landing.proof.doneOn"]).toBe("Hecho en Helpr · oct 2026");
    expect(JOBS_SHELL.title).toBe("Open jobs in Louisiana");
    expect(enLanding["landing.shell.jobsTitle"]).toBe("Open jobs in Louisiana");
    expect(esLanding["landing.shell.jobsTitle"]).toBe("Trabajos abiertos en Luisiana");
  });

  it("V-049: Popular on Declutter never shows a flat grey box: the couch placeholder sits under every photo, the phone's first row loads at once", () => {
    const item = (n: number, photo: string | null) => ({
      id: `i${n}`, title: `Item ${n}`, category: "furniture", condition_stars: 4, porch_ok: false,
      price_cents: 1000, current_price_cents: 1000, area_label: "Lafayette", photo, photoFull: photo,
    });
    const items = [item(1, null), ...Array.from({ length: 5 }, (_, i) => item(i + 2, `https://x.test/${i}.jpg`))];
    render(<MemoryRouter><FreshDeclutterStrip items={items} /></MemoryRouter>);
    // The phone grid is 2 across, so "the first row" is two cards.
    expect(FRESH_GRID).toMatch(/^grid grid-cols-2 /);
    const tiles = [...document.querySelectorAll("[data-item-card] > span:first-child")];
    expect(tiles.length).toBe(6);
    for (const t of tiles) expect(t.querySelector("[data-photo-placeholder]")).not.toBeNull();
    const imgs = [...document.querySelectorAll("[data-item-card] img")];
    expect(imgs.length).toBe(5);
    // Card 1 has no photo; card 2 is the rest of the phone's first row (2 across), so its photo is eager. Cards 3 to 6
    // are below the fold on a phone and stay lazy.
    expect(imgs.map((img) => img.getAttribute("loading"))).toEqual(["eager", "lazy", "lazy", "lazy", "lazy"]);
  });
});

describe("Q4-01 support naming", () => {
  it("FTU-0927: the AI answer boxes name the Help center the way its page title does, never 'Help Center'", async () => {
    const { enMoneyPages } = await import("@/lib/i18n/enMoneyPages");
    const { enFrontDoor } = await import("@/lib/i18n/enFrontDoor");
    const pageTitle = enFrontDoor["fd.help.title"];
    expect(pageTitle).toBe("Help center");
    const supportAi = code("src/pages/info/SupportAi.tsx");
    expect(supportAi).toContain(`This might answer it, from our ${pageTitle}`);
    expect(enFrontDoor["fd.sup.ai.heading"]).toBe(`This might answer it, from our ${pageTitle}`);
    expect(enMoneyPages["mny.h.byAi"]).toContain(`from our ${pageTitle}.`);
    expect(enMoneyPages["mny.h.notFound"]).toBe(`We couldn't find that in our ${pageTitle}.`);
    // Inventory: every user-facing English line on these two screens that names the help pages.
    const named = [supportAi, enMoneyPages["mny.h.byAi"], enMoneyPages["mny.h.notFound"]].join("\n");
    expect(named.match(/Help center/g)?.length ?? 0).toBeGreaterThan(2);
    expect(named).not.toContain("Help Center");
  });
});

describe("Q4-136 App Store and iOS", () => {
  it("FTU-0121: iOS permission prompts name listings and the profile, never verification documents", () => {
    const plist = raw("ios/App/App/Info.plist");
    expect(plist).not.toContain("verification documents");
    expect(plist).toContain("<string>Louisiana Helpr uses your camera to take photos for your listings, your profile and your jobs.</string>");
    expect(plist).toContain("<string>Louisiana Helpr uses your photos when you pick them for a listing, your profile, a job or a message.</string>");
    expect(plist).toContain("Louisiana Helpr uses your location to show jobs and items near you.");
    expect(plist).not.toContain("including when your screen is off — until you mark yourself arrived");
    // The app keeps UIBackgroundModes=location and never asks for Always, so this one prompt must say sharing goes on
    // with the screen off (Q3-49 FTU-1564: worded for the hired person who tapped I'm on my way).
    expect(plist.replace(/&apos;/g, "'")).toContain("it shares where you are with the person who hired you, even with your screen off, until you tap I've arrived.");
  });

  it("FTU-0121: a Spanish iPhone gets the three prompts in Spanish, and an English one keeps English", () => {
    const KEYS = ["NSCameraUsageDescription", "NSPhotoLibraryUsageDescription", "NSLocationWhenInUseUsageDescription"];
    const strings = (rel: string) => {
      const out = new Map<string, string>();
      for (const m of raw(rel).matchAll(/^"(\w+)"\s*=\s*"((?:[^"\\]|\\.)*)";\s*$/gm)) out.set(m[1], m[2]);
      return out;
    };
    const es = strings("ios/App/App/es.lproj/InfoPlist.strings");
    expect(es.get("NSCameraUsageDescription")).toBe("Louisiana Helpr usa su cámara para tomar fotos de sus artículos, su perfil y sus trabajos.");
    expect(es.get("NSPhotoLibraryUsageDescription")).toBe("Louisiana Helpr usa sus fotos cuando las elige para un artículo, su perfil, un trabajo o un mensaje.");
    expect(es.get("NSLocationWhenInUseUsageDescription")).toBe(
      "Louisiana Helpr usa su ubicación para mostrar trabajos y artículos cerca de usted. Si lo contratan para un trabajo y toca Voy en camino, comparte dónde está con la persona que lo contrató, aunque la pantalla esté apagada, hasta que toque Ya llegué.",
    );
    // en.lproj equals Info.plist word for word, so a phone set to English then Spanish never falls to the Spanish file.
    const plist = raw("ios/App/App/Info.plist");
    const en = strings("ios/App/App/en.lproj/InfoPlist.strings");
    for (const k of KEYS) {
      const m = plist.match(new RegExp(`<key>${k}</key>\\s*<string>([^<]*)</string>`));
      expect(m, k).not.toBeNull();
      expect(en.get(k), k).toBe(m![1].replace(/&apos;/g, "'"));
    }
    // Registered in the App target: es is a known region, and the variant group is copied as a bundle resource.
    const pbx = raw("ios/App/App.xcodeproj/project.pbxproj");
    expect(pbx.match(/knownRegions = \(([^)]*)\)/)?.[1]).toMatch(/\bes,/);
    const group = pbx.match(/(\w{24}) \/\* InfoPlist\.strings \*\/ = \{\s*isa = PBXVariantGroup;\s*children = \(([^)]*)\)/);
    expect(group).not.toBeNull();
    expect(group![2]).toMatch(/\/\* es \*\//);
    expect(group![2]).toMatch(/\/\* en \*\//);
    expect(pbx).toMatch(/path = es\.lproj\/InfoPlist\.strings;/);
    expect(pbx).toMatch(/path = en\.lproj\/InfoPlist\.strings;/);
    const buildFile = pbx.match(new RegExp(`(\\w{24}) /\\* InfoPlist\\.strings in Resources \\*/ = \\{isa = PBXBuildFile; fileRef = ${group![1]} `));
    expect(buildFile).not.toBeNull();
    const resources = pbx.match(/\/\* Resources \*\/ = \{\s*isa = PBXResourcesBuildPhase;[^}]*files = \(([^)]*)\)/);
    expect(resources?.[1]).toContain(`${buildFile![1]} /* InfoPlist.strings in Resources */`);
  });

  it("FTU-1569: the App Store copy says when the card is charged, who a Helpr is, who pays, and that joining is free", () => {
    const main = raw("fastlane/metadata/en-US/description.txt");
    const poster = raw("fastlane/custom_product_pages/poster/en-US/description.txt");
    const helper = raw("fastlane/custom_product_pages/helper/en-US/description.txt");
    const promos = ["helper", "poster"].map((p) => raw(`fastlane/custom_product_pages/${p}/en-US/promotional_text.txt`)).join("\n");
    for (const [name, txt] of [["main", main], ["poster", poster]] as const) {
      expect(txt, name).toContain("Pay when you hire. Your card is charged when you pick your Helpr");
      expect(txt, name).toContain("Helprs are local people who do the jobs.");
      expect(txt, name).toContain("Joining and posting are free.");
      expect(txt, name).not.toContain("Pay when it's done.");
    }
    for (const txt of [main, helper, promos]) expect(txt).not.toContain("Their payment is held");
    expect(helper).toContain("The person who hires you pays through the app.");
    expect(promos).not.toMatch(/pay when it's done/i);
    for (const p of ["helper", "poster"]) expect(raw(`fastlane/custom_product_pages/${p}/en-US/promotional_text.txt`).trim().length).toBeLessThanOrEqual(170);
    // Every louisianahelpr.com page the store copy names is a real route in the app, so nobody lands on a not-found page.
    const routes = new Set([...code("src/App.tsx").matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]));
    expect(routes.size, "no routes read from App.tsx: this guard has rotted").toBeGreaterThan(20);
    // Each word of the copy parsed as a URL; only a link whose host is exactly ours counts (no other host can pass).
    const linkPaths = (txt: string) => txt.split(/\s+/).flatMap((tok) => {
      const t = tok.replace(/^[^\w]+|[^\w/]+$/g, "");
      let u: URL;
      try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { return []; }
      return /^(?:www\.)?louisianahelpr\.com$/i.test(u.hostname) && u.pathname.length > 1 ? [u.pathname.replace(/[./]+$/, "")] : [];
    });
    const named = [main, poster, helper, promos].flatMap(linkPaths);
    expect(named, "FTU-1569: the copy names the fees page").toContain("/fees");
    for (const path of named) expect(routes.has(path), `${path} named in the App Store copy is not a route in src/App.tsx`).toBe(true);
  });
});
