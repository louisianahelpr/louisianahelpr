/**
 * Fix queue 1203, Q3-45 (You, profiles, settings: SettingsTab part 2, and the pages its findings name).
 *
 * @mutate src/components/profile/SettingsTab.tsx | aria-describedby="settings-sections-note" | data-sections-note=""
 * @mutate src/lib/format.ts | const noun = isYearEnd ? "year in review" : "so far"; | const noun = isYearEnd ? "Wrapped" : "so far";
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { blankComments } from "../helpers/blankNonCode";
import { enAccount } from "@/lib/i18n/enAccount";
import { esAccount } from "@/lib/i18n/esAccount";
import { enJobsSettings } from "@/lib/i18n/enJobsSettings";
import { esJobsSettings } from "@/lib/i18n/esJobsSettings";
import { enSettings } from "@/lib/i18n/enSettings";
import { es } from "@/lib/i18n/es";
import { wrappedSeasonLabel } from "@/lib/format";
import { TAB_TITLES } from "@/pages/profile/types";
import { JOBS_SETTINGS_GROUPS } from "@/components/profile/profileLanding/jobsSettingsGroups";
import { WorkRecordFooter } from "@/pages/profile/workRecord/WorkRecordFooter";
import { WrappedEmptyYear } from "@/pages/profile/WrappedEmptyYear";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";

const root = join(__dirname, "..", "..", "..");
const code = (p: string) => blankComments(readFileSync(join(root, p), "utf8"));
const esStr = es as Record<string, string>;

afterEach(cleanup);

describe("Q3-45", () => {
  it("V-396: the saved-searches explainer names the button, says what Declutter is, and says how you are told", () => {
    const en = enAccount["ss.emptyBody"];
    expect(en).toContain('"Save this search."');
    expect(en).toContain("Declutter (used items for sale near you)");
    expect(en).toContain("We'll send you a notification");
    expect(esAccount["ss.emptyBody"]).toContain('"Guardar esta búsqueda"');
    expect(enAccount["ss.introNone"]).toBe(en);
    expect(code("src/pages/profile/SavedSearchesTab.tsx")).toContain('body={t("ss.emptyBody")}');
  });

  it("V-403: two-step says it is a free phone app, the Turn on dialog says how long setup takes, and a gray Off pill shows while it is off", () => {
    // Review V-403: the card line stays short (measured 2 lines in the ~130px EN / ~100px ES column at 375).
    expect(enAccount["sec.2faOff"]).toBe("Safer log-in with a free phone app.");
    expect(esAccount["sec.2faOff"]).toBe("Más seguridad con app gratis.");
    for (const line of [enAccount["sec.2faOff"], esAccount["sec.2faOff"]]) {
      expect(line.length).toBeLessThanOrEqual(36);
      expect(line).not.toMatch(/minut/);
    }
    expect(enAccount["sec.2fa.setupTime"]).toBe("Setup takes about 2 minutes.");
    expect(esAccount["sec.2fa.setupTime"]).toBe("Se configura en unos 2 minutos.");
    expect(enAccount["sec.tfaNeedApp"]).toContain("Google Authenticator");
    expect(enAccount["sec.off"]).toBe("Off");
    expect(esAccount["sec.off"]).toBe("Apagada");
    const card = code("src/components/profile/TwoFactorCard.tsx");
    expect(card).toContain('Safer <span className="whitespace-nowrap">log-in</span> with a free phone app.');
    expect(card).not.toContain("Setup takes about 2 minutes.");
    expect(card).toMatch(/<DialogHero\s+title=\{t\("sec\.2fa\.onTitle"\)\}\s*\/>[^<]*<p data-tfa-setup-time=""[^>]*>\{t\("sec\.2fa\.setupTime"\)\}<\/p>/);
    expect(card).toMatch(/!isLoading && !isError && !verified && \(\s*<span data-two-factor-off=""[^>]*bg-muted text-muted-foreground[^>]*>\s*\{t\("sec\.off"\)\}/);
  });

  it("V-410: the page is called Airbnb & VRBO cleanings everywhere and says who it is for", () => {
    expect(TAB_TITLES.str_settings).toBe("Airbnb & VRBO cleanings");
    const row = JOBS_SETTINGS_GROUPS.flatMap((g) => g.items).find((i) => i.key === "str-settings");
    expect(row?.label).toBe("Airbnb & VRBO cleanings");
    expect(enJobsSettings["jset.str-settings.label"]).toBe("Airbnb & VRBO cleanings");
    expect(esJobsSettings["jset.str-settings.label"]).toBe("Limpiezas de Airbnb y VRBO");
    const str = code("src/pages/profile/StrSettings.tsx");
    expect(str).not.toContain('title="Host automation"');
    expect(str).toContain('wordInLang("acct.str.forWho", "For people who rent out a home on Airbnb or VRBO")');
    expect(enAccount["acct.str.forWho"]).toBe("For people who rent out a home on Airbnb or VRBO");
    expect(esAccount["acct.str.forWho"]).toBeTruthy();
  });

  it("V-422: the award ribbon is decoration with no filled box that looks like a button", () => {
    const src = code("src/pages/profile/WorkRecord.tsx");
    expect(src).not.toContain('style={{ background: "hsl(var(--bark) / 0.10)" }}');
    expect(src).toMatch(/<Award data-work-record-ornament="" aria-hidden /);
  });

  it("V-423: an empty record still shows the share button, turned off, with when it opens", () => {
    const src = code("src/pages/profile/WorkRecord.tsx");
    const at = src.indexOf('data-work-record-share-later=""');
    expect(at).toBeGreaterThan(0);
    const block = src.slice(src.lastIndexOf("data.completedJobs.length === 0 && (", at), at + 600);
    expect(block).toMatch(/<Button[^>]*\bdisabled\b[^>]*>.*\{wordInLang\("acct\.wr\.shareRecord", "Share record \(PDF\)"\)\}<\/Button>/);
    expect(block).toContain('wordInLang("acct.wr.shareLater"');
    expect(esAccount["acct.wr.shareLater"]).toBeTruthy();
    // Review V-423: both Share record buttons read the member's language.
    expect(src).not.toMatch(/"Share record \(PDF\)"\}/);
    expect(src.match(/wordInLang\("acct\.wr\.shareRecord", "Share record \(PDF\)"\)/g)?.length).toBe(2);
    expect(enAccount["acct.wr.shareRecord"]).toBe("Share record (PDF)");
    expect(esAccount["acct.wr.shareRecord"]).toBe("Compartir registro (PDF)");
  });

  it("V-425: the footer explains Stripe and Louisiana Helpr in plain words at 13px, on screen and in the PDF", () => {
    for (const verified of [true, false]) {
      const { container } = render(<WorkRecordFooter today="December 7, 2026" identityVerified={verified} />);
      const p = container.querySelector("[data-work-record-footer] p");
      const text = p?.textContent ?? "";
      expect(text).toContain("Made from this member's completed jobs on Louisiana Helpr on December 7, 2026.");
      expect(text).toContain("Stripe, our secure payment partner");
      expect(text).toContain("Louisiana Helpr is a Louisiana app where neighbors hire each other for everyday jobs.");
      expect(text).not.toMatch(/labor marketplace|Helpr is a Louisiana-based/);
      expect(p?.className).toMatch(/\btext-ds-13\b/);
      expect(p?.className).toMatch(/\btext-muted-foreground\b/);
      cleanup();
    }
    const pdf = code("src/lib/workRecordDocument.ts");
    expect(pdf).not.toContain("labor marketplace");
    expect(pdf).toContain("Stripe, our secure payment partner");
    for (const k of ["acct.wr.footMade", "acct.wr.footIdChecked", "acct.wr.footIdNot", "acct.wr.footAbout"] as const) {
      expect(esAccount[k], k).toBeTruthy();
    }
  });

  it("V-431: the year-end title says year in review, not Wrapped", () => {
    const dec = wrappedSeasonLabel(new Date(2026, 11, 7));
    expect(dec.title).toBe("2026 year in review");
    expect(wrappedSeasonLabel(new Date(2026, 5, 1)).title).toBe("2026 so far");
    expect(enJobsSettings["jset.wrapped.label"]).toBe("Your {year} year in review");
  });

  it("V-431: the December share button and share sheet title say year in review, not Wrapped", () => {
    const src = code("src/pages/profile/HelprWrapped.tsx");
    expect(src).not.toContain('"Share your Wrapped"');
    expect(src).not.toMatch(/["'`][^"'`\n]*Helpr Wrapped[^"'`\n]*["'`]/);
    expect(src).toContain('"Share your year in review"');
    expect(src).toContain('"Share your Helpr year in review"');
  });

  it("V-432 / V-433: an empty year says what will show and offers Post a job and Find jobs near you", () => {
    const src = code("src/pages/profile/HelprWrapped.tsx");
    expect(src).toContain('emptyYear ? wordInLang("acct.wrapped.emptyHead", "Your year in review will show up here") : "Here\'s how it added up."');
    expect(src).toContain("<WrappedEmptyYear year={YEAR} />");
    expect(src).not.toContain("start building your story");
    render(
      <MemoryRouter initialEntries={["/profile?tab=wrapped"]}>
        <Routes>
          <Route path="/profile" element={<WrappedEmptyYear year={2026} />} />
          <Route path="/post-job" element={<p>post page</p>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText(/we'll add up your jobs done/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Find jobs near you" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Post a job" }));
    expect(screen.getByText("post page")).toBeTruthy();
    for (const k of ["acct.wrapped.emptyHead", "acct.wrapped.emptyBody", "acct.wrapped.postJob", "acct.wrapped.findJobs"] as const) {
      expect(esAccount[k], k).toBeTruthy();
    }
  });

  it("V-433 review: an under-18 member sees Post a job greyed out, and a tap explains instead of opening the post page", () => {
    const tenYearsAgo = new Date();
    tenYearsAgo.setFullYear(tenYearsAgo.getFullYear() - 10);
    queryClient.setQueryData(queryKeys.currentUser.byId("member-q345"), { profile: { date_of_birth: tenYearsAgo.toISOString().slice(0, 10) }, isAdmin: false });
    try {
      render(
        <MemoryRouter initialEntries={["/profile?tab=wrapped"]}>
          <Routes>
            <Route path="/profile" element={<WrappedEmptyYear year={2026} />} />
            <Route path="/post-job" element={<p>post page</p>} />
          </Routes>
        </MemoryRouter>,
      );
      const post = screen.getByRole("button", { name: "Post a job" });
      expect(post.getAttribute("aria-disabled")).toBe("true");
      expect(post.getAttribute("data-age-gated")).toBe("post");
      fireEvent.click(post);
      expect(screen.queryByText("post page")).toBeNull();
      expect(screen.getByRole("button", { name: "Find jobs near you" }).getAttribute("aria-disabled")).toBeNull();
    } finally {
      queryClient.removeQueries({ queryKey: queryKeys.currentUser.byId("member-q345") });
    }
  });

  it("FTU-0605: Your sections says what Off does, and each switch points at that line", () => {
    const src = code("src/components/profile/SettingsTab.tsx");
    expect(src).toContain('const SECTIONS_NOTE = "Off hides a section from your tabs and Home. Nothing is deleted. Turn it back on here.";');
    expect(src).toContain('<Group title="Your sections" note={SECTIONS_NOTE} noteId="settings-sections-note">');
    expect(src).toContain('aria-describedby="settings-sections-note"');
    expect(enSettings["settings.sectionsNote"]).toBe("Off hides a section from your tabs and Home. Nothing is deleted. Turn it back on here.");
    expect(esStr["settings.sectionsNote"]).toBeTruthy();
  });

  it("FTU-1398: Settings has a Jobs settings row, between Your sections and Updates, that opens /jobs/settings", () => {
    const src = code("src/components/profile/SettingsTab.tsx");
    const sections = src.indexOf('<Group title="Your sections"');
    const jobs = src.indexOf('testId="jobs-settings"');
    const updates = src.indexOf('<Group title="Updates">');
    expect(sections).toBeGreaterThan(0);
    expect(jobs).toBeGreaterThan(sections);
    expect(updates).toBeGreaterThan(jobs);
    expect(src.slice(sections, jobs)).not.toContain("</Group>");
    expect(src.slice(jobs, updates)).toContain('label="Jobs settings" sub="Hours, licenses, saved Helprs, pets" onClick={() => navigate("/jobs/settings")}');
    expect(enSettings["settings.jobsSettings"]).toBe("Jobs settings");
    expect(esStr["settings.jobsSettings"]).toBeTruthy();
    expect(esStr["settings.jobsSettingsSub"]).toBeTruthy();
  });
});
