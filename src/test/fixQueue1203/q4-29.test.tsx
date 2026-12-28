/**
 * Fix queue 12-03, packets Q4-29 + Q4-112 (rentalsUi, AppTopBar, ShortTour; Declutter order card). One test per
 * finding, each named by its id. Web push sheet (FTU-1575): q4-29-webpush.test.ts.
 *
 * @mutate src/components/rentals/rentalsUi.tsx |     <SectionScreen section="homes" title={t("nav.homes")} globalSearch={false} search={null} showAdd={false}> |     <SectionScreen section="homes" title={t("nav.homes")} globalSearch={false} search={null}>
 * @mutate src/components/sections/SectionGateFrame.tsx | globalSearch={false} showAdd={false} | globalSearch={false}
 * @mutate src/components/sections/SectionGateFrame.tsx | const tabsBone = desktop \|\| section === "homes" \|\| section === "shops"; | const tabsBone = desktop \|\| section === "shops";
 * @mutate src/components/rentals/rentalsUi.tsx |     <AppPage title={invite ? t("homes.gate.inviteTitle") : title} backTo={backTo}> |     <AppPage title={title} backTo={backTo}>
 * @mutate src/components/rentals/RentalsHomeView.tsx |   const tabs = <SectionTabs label={t("nav.homes")} tabs={homesTabs()} value={tab} onChange={setTab} />; |   const tabs = desktop ? <SectionTabs label={t("nav.homes")} tabs={homesTabs()} value={tab} onChange={setTab} /> : undefined;
 * @mutate src/components/sections/MySectionSheet.tsx |               <span className="block text-ds-16 font-semibold text-foreground">{tr("nav.you")}</span> |               <span className="block text-ds-16 font-semibold text-foreground">Your profile</span>
 * @mutate src/components/ui/pairLabel.ts |   [/^Mark done and release$/, "Release"], |
 * @mutate src/components/ui/pairLabel.ts |   [/^Marcar como hecho y pagar$/, "Liberar"], |
 * @mutate src/hooks/useAppShellViewport.ts |   const path = pathname.toLowerCase(); |   const path = pathname;
 * @mutate src/components/declutter/DeclutterMeetup.tsx | <section className="space-y-2 border-t border-border pt-3" data-meetup-panel="" | <section className="space-y-2 rounded-xl border border-border p-3" data-meetup-panel=""
 * @mutate src/lib/i18n/enPushAsk.ts | applies to your job or messages you. We'll also send a few reminders about local giveaways. Turn any of it off in Settings." | applies to your job or messages you. Change it any time in Settings."
 * @mutate supabase/migrations/20261203231300_giveaway_reminder_title_todays_giveaway.sql |    SET title = 'Today''s giveaway', |    SET title = 'Louisiana Helpr',
 * FTU-1574's data change in real Postgres: src/test/pglite/giveawayReminders.pglite.mjs (ALL PASS applied 3x;
 * TITLE_MIGRATION=skip FAILs "every reminder's title is \"Today's giveaway\"").
 * @mutate src/components/declutter/BuyerCheckWindow.tsx | <div ref={box} className="space-y-2 border-t border-border pt-3" data-check-window=""> | <div ref={box} className="space-y-2 rounded-xl border border-border p-3" data-check-window="">
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const st = vi.hoisted(() => ({ rentals: false, desktop: true }));

vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => st.rentals,
  useFeatureStatus: () => ({ on: st.rentals, settled: true, failed: false, lastAnswer: null, tryAgain: () => {} }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => st.desktop }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u-1" }, profile: { avatar_url: null, full_name: "Dana Broussard" }, isLoading: false, isAdmin: false }),
}));
vi.mock("@/components/UserAvatar", () => ({ UserAvatar: () => <span data-avatar="" /> }));
// The section frame: records whether it would draw the bar's "+ Add" button (AppTopBar draws SectionAddButton from it).
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ title, showAdd = true, tabs, children }: { title: string; showAdd?: boolean; tabs?: ReactNode; children: ReactNode }) => (
    <div data-section-screen={title} data-show-add={String(showAdd)}>
      <h1>{title}</h1>
      {tabs && <div data-tabs-row="">{tabs}</div>}
      {children}
    </div>
  ),
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, backTo, children }: { title: string; backTo?: string; children: ReactNode }) => (
    <div data-app-page="" data-back={backTo}>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));
vi.mock("@/pages/info/NotFound", () => ({ default: () => <p>Page not found</p> }));

import { RentalsGate, HOMES_OPENS_SOON_BODY } from "@/components/rentals/rentalsUi";
import { SectionGateFrame } from "@/components/sections/SectionGateFrame";
import MySectionSheet from "@/components/sections/MySectionSheet";
import { tourSteps } from "@/components/tour/ShortTour";
import { pairLabel, PAIR_LABEL_MAX } from "@/components/ui/pairLabel";
import { isDocumentScrollRoute } from "@/hooks/useAppShellViewport";

const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  st.rentals = false;
  st.desktop = true;
});

describe("Q4-29: Homes while it is closed to the member", () => {
  it("FTU-0898: the Homes 'Coming soon' screen never offers '+ Add a property' (it only reloaded the same screen)", () => {
    wrap(<RentalsGate sectionRoot skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(document.querySelector('[data-section-screen="Homes"]')?.getAttribute("data-show-add")).toBe("false");
  });

  it("FTU-0898: the loading frame (switch not answered yet) never offers '+ Add a property' or '+ Open a shop' either", () => {
    for (const [section, title] of [["homes", "Homes"], ["shops", "Shops"]] as const) {
      const { unmount } = wrap(<SectionGateFrame section={section} label={`Loading ${title}`} />);
      expect(document.querySelector(`[data-section-screen="${title}"]`)?.getAttribute("data-show-add"), section).toBe("false");
      unmount();
      // The frame of a section already known open is drawn by a second branch, so it needs its own look.
      const qc = new QueryClient();
      qc.setQueryData(["features-open-to-everyone"], ["rentals", "shops"]);
      const open = render(<QueryClientProvider client={qc}><MemoryRouter><SectionGateFrame section={section} label={`Loading ${title}`} /></MemoryRouter></QueryClientProvider>);
      expect(document.querySelector(`[data-section-screen="${title}"]`)?.getAttribute("data-show-add"), `${section}, known open`).toBe("false");
      open.unmount();
    }
  });

  // V-438 (packet Q1-19): Shops' settled phone draws its tabs row too now, so its phone frame holds the place as well
  // (that case: src/test/fixQueue1203/q1-19-shops.test.tsx).
  // FTU-0901: the tabs bone is for a Homes already known open (here: open to everyone); a closed one draws Coming soon's header.
  it("V-482 follow-up: Homes' phone loading frame holds the tabs row's place (the settled phone draws the tabs now)", () => {
    st.desktop = false;
    const qc = new QueryClient();
    qc.setQueryData(["features-open-to-everyone"], ["rentals"]);
    render(<QueryClientProvider client={qc}><MemoryRouter><SectionGateFrame section="homes" label="Loading Homes" /></MemoryRouter></QueryClientProvider>);
    expect(document.querySelector("[data-tabs-row]")).not.toBeNull();
  });

  it("FTU-0901: Homes' loading frame while its switch is unknown has no tabs row (Coming soon's header)", () => {
    st.desktop = false;
    wrap(<SectionGateFrame section="homes" label="Loading Homes" />);
    expect(document.querySelector("[data-tabs-row]")).toBeNull();
  });

  it("FTU-0899: a repair or listing link keeps its own title and back link over 'Coming soon', never the 404", () => {
    wrap(<RentalsGate title="Repair request" skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.queryByText("Page not found")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Repair request" })).toBeTruthy();
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.getByText(HOMES_OPENS_SOON_BODY)).toBeTruthy();
    expect(document.querySelector("[data-app-page]")?.getAttribute("data-back")).toBe("/rentals");
    // FTU-0897 (fix queue Q3-08): the gate's buttons go to the two places its line names.
    expect(screen.getByRole("link", { name: "Browse Jobs" }).getAttribute("href")).toBe("/jobs");
  });

  it("FTU-0899: a tenant invite link says who sent it and what to do, in words for the tenant", () => {
    wrap(<RentalsGate invite skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.queryByText("Page not found")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Join your rental" })).toBeTruthy();
    expect(screen.getByText(/Your landlord invited you to Homes, which isn't open on your account yet\. When it opens, ask your landlord for a new link\./)).toBeTruthy();
    // Every page that can reach the gate off the section root passes its own title or the invite words.
    for (const [file, prop] of [
      ["src/pages/rentals/RentalsInvitePage.tsx", "<RentalsGate invite "],
      ["src/pages/rentals/ListingPage.tsx", '<RentalsGate title={t("hm.lv.home")} '],
      ["src/pages/rentals/MaintenanceRequestPage.tsx", '<RentalsGate title={t("hm.req.formLabel")} '],
      ["src/pages/rentals/ListingEditPage.tsx", '<RentalsGate title={t(id ? "hm.unit.editListing" : "hm.le.titleRent")} '],
    ] as const) expect(blankComments(read(file)), file).toContain(prop);
    // HOM-33: those titles live in the Homes dictionary now (a listing can be for sale, so its own says "Home").
    const words = read("src/lib/i18n/enHomes.ts");
    for (const w of ['"hm.lv.home": "Home"', '"hm.req.formLabel": "Repair request"', '"hm.unit.editListing": "Edit listing"', '"hm.le.titleRent": "List a home for rent"']) expect(words).toContain(w);
    // Both languages carry the invite words (the English moved to enRentalsGate.ts for Home's first screen, the
    // Spanish with it to es.ts).
    expect(read("src/lib/i18n/enRentalsGate.ts")).toContain('"homes.gate.inviteTitle": "Join your rental"');
    expect(read("src/lib/i18n/es.ts")).toContain('"homes.gate.inviteTitle": "Únase a su alquiler"');
  });

  it("V-482: the phone Homes page draws the same Browse | Renting | Owning tabs row as desktop (rendered in rentalsScreens.test.tsx 'phone: opens on Browse with the same ... tabs row')", () => {
    const src = blankComments(read("src/components/rentals/RentalsHomeView.tsx"));
    const m = /const tabs = ([^;]+);/.exec(src);
    expect(m?.[1]).toBe('<SectionTabs label={t("nav.homes")} tabs={homesTabs()} value={tab} onChange={setTab} />');
    expect(blankComments(read("src/components/rentals/rentalsScreens.test.tsx"))).toContain('it("phone: opens on Browse with the same Browse | Renting | Owning tabs row as desktop (V-482)');
  });
});

describe("Q4-29: the photo and the tour", () => {
  it("FTU-0170: the My section sheet opens with the member's own You row (photo and name) first, so one tap still reaches You", () => {
    wrap(
      <MySectionSheet open onOpenChange={() => {}} menu={{ title: "My Jobs", items: [{ key: "posted", label: "Posted", to: "/jobs?tab=posted" }], settings: { label: "Jobs settings", to: "/jobs/settings" } }} />,
    );
    const sheet = screen.getByTestId("my-section-sheet");
    const links = within(sheet).getAllByRole("link");
    expect(links[0].getAttribute("href")).toBe("/profile");
    expect(links[0].textContent).toContain("You");
    expect(links[0].textContent).toContain("Dana Broussard");
    expect(links[0].querySelector("[data-avatar]")).not.toBeNull();
    expect(links.filter((a) => a.getAttribute("href") === "/profile")).toHaveLength(1);
    expect(within(sheet).queryByText("Your profile")).toBeNull();
  });

  it("FTU-0170: the phone tour says money and settings are under You, not just 'under your photo'", () => {
    const phone = tourSteps([], true, false).find((s) => s.target === "messages")!.text;
    expect(phone).toBe("Messages and updates land up here. Money and settings are under You (tap your photo)");
  });
});

describe("Q4-29: small fixes", () => {
  it("FTU-0393: 'Mark done and release' wears 'Release' in a side-by-side pair (fits 12 characters, never 'Pay')", () => {
    expect(pairLabel("Mark done and release")).toBe("Release");
    expect(pairLabel("Mark done and release").length).toBeLessThanOrEqual(PAIR_LABEL_MAX);
    // Reviewer 12-03: Spanish members get the Spanish label in the pair; its short form fits too and never says "pagar".
    for (const es of ["Marcar como hecho y pagar", "Aprobar y pagar"]) {
      expect(pairLabel(es).length, es).toBeLessThanOrEqual(PAIR_LABEL_MAX);
      expect(pairLabel(es), es).not.toMatch(/pag/i);
    }
    expect(pairLabel("Marcar como hecho y pagar")).toBe("Liberar");
  });

  it("FTU-1098: /25Days and /Sponsor scroll like their lower-case pages, and the edge redirects the capitals", () => {
    expect(isDocumentScrollRoute("/25days")).toBe(true);
    expect(isDocumentScrollRoute("/25Days")).toBe(true);
    expect(isDocumentScrollRoute("/25DAYS")).toBe(true);
    expect(isDocumentScrollRoute("/Sponsor")).toBe(true);
    const redirects = (JSON.parse(read("vercel.json")) as { redirects: Array<{ source: string; destination: string; permanent?: boolean }> }).redirects;
    for (const [source, destination] of [["/25Days", "/25days"], ["/25DAYS", "/25days"], ["/Sponsor", "/sponsor"], ["/SPONSOR", "/sponsor"]]) {
      expect(redirects.find((r) => r.source === source), source).toMatchObject({ destination, permanent: true });
    }
    expect(blankComments(read("src/components/ScrollToTop.tsx"))).toContain('const p = pathname.toLowerCase();\n  return p === "/25days" || p === "/sponsor";');
  });
});

describe("Q4-112: giveaway reminder consent", () => {
  it("FTU-1574: every notifications ask names the giveaway reminders and the opt-out, in English and Spanish", async () => {
    const { enPushAsk } = await import("@/lib/i18n/enPushAsk");
    const { esPushAsk } = await import("@/lib/i18n/esPushAsk");
    const enBodies = Object.entries(enPushAsk).filter(([k]) => k.endsWith(".body"));
    const esBodies = Object.entries(esPushAsk as Record<string, string>).filter(([k]) => k.endsWith(".body"));
    expect(enBodies.length).toBeGreaterThan(3);
    expect(esBodies.length).toBe(enBodies.length);
    for (const [k, v] of enBodies) expect(v, k).toContain("We'll also send a few reminders about local giveaways. Turn any of it off in Settings.");
    for (const [k, v] of esBodies) expect(v, k).toContain("También le enviaremos algunos recordatorios de sorteos locales.");
    // The general sheet (no context, and the iOS app's sheet before its OS prompt).
    expect(blankComments(read("src/hooks/permissionRationaleCopy.ts"))).toMatch(/notifications: \{[^}]*body: "[^"]*We'll also send a few reminders about local giveaways\. Turn any of it off in Settings\."/);
  });

  it("FTU-1574: a new migration (the seeded one is never edited) retitles the seeded reminders \"Today's giveaway\", guarded on the seeded title", () => {
    const sql = read("supabase/migrations/20261203231300_giveaway_reminder_title_todays_giveaway.sql");
    const body = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    expect(body).toMatch(/UPDATE public\.giveaway_reminders\s+SET title = 'Today''s giveaway',[\s\S]*WHERE title = 'Louisiana Helpr';/);
  });
});

describe("Q4-112: Declutter order card", () => {
  it("DEC-186: the meetup panel, the no-show lines and the buyer's check window are flat hairline sections, never boxes in the order card", () => {
    const BOX = /\brounded-(?:ds-lg|ds-md|2xl|xl|\[20px\])\b[^"`]*\bborder\b(?!-t\b)|\bbg-card\b/;
    const marks: Array<[string, string]> = [
      ["src/components/declutter/DeclutterMeetup.tsx", "data-meetup-panel"],
      ["src/components/declutter/DeclutterNoShowAnswer.tsx", "data-no-show-told"],
      ["src/components/declutter/DeclutterNoShowAnswer.tsx", "data-no-show-answer"],
      ["src/components/declutter/BuyerCheckWindow.tsx", "data-check-window"],
    ];
    let seen = 0;
    for (const [file, mark] of marks) {
      const src = blankComments(read(file));
      const tag = new RegExp(`<(?:section|div|p)\\b[^>]*className="([^"]*)"[^>]*\\b${mark}=""`).exec(src);
      expect(tag, `${file} ${mark}`).not.toBeNull();
      expect(tag![1], `${file} ${mark}`).not.toMatch(BOX);
      expect(tag![1], `${file} ${mark}`).toContain("border-t border-border pt-3");
      seen++;
    }
    expect(seen).toBeGreaterThan(3);
  });
});
