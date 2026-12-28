/**
 * Fix queue 12-03, packet Q3-08 (rentalsUi, printables, the location explainer, the Create sheet, the Help panel).
 * One test per finding, each named by its id.
 *
 * @mutate src/lib/i18n/enPermission.ts | While you're on your way to a job, the person who hired you sees where you are on a map until you arrive. The rest of the time, people only see a rough distance, never your exact location, unless you send it to them in a chat." | Other people only ever see a rough distance range, never your exact location."
 * @mutate src/components/create/CreateSheet.tsx | data-create-invite={s.key}>{t(`cz.inv.${s.key}` as MsgKey)}</p> | data-create-invite={s.key}></p>
 * @mutate src/components/help/HelpEntryPanel.tsx |             to="/help" |             to="/support"
 * @mutate src/components/help/HelpEntryPanel.tsx | {wordInLang("acct.help.contactSupport", "Contact support")} | Contact support
 * @mutate src/components/rentals/rentalsUi.tsx |             <Link to="/jobs">{t("homes.soon.browseJobs")}</Link> |             <Link to="/home">{t("homes.soon.browseJobs")}</Link>
 * @mutate src/components/rentals/rentalsUi.tsx |       title={t("soon.full")} |       title="Coming soon"
 * @mutate src/lib/i18n/enRentalsGate.ts | apartment to rent from its local owner | apartment to rent or buy from its local owner
 * @mutate src/components/shops/shopsUi.tsx |             <Link to="/jobs">{tr("shb.soon.browseJobs")}</Link> |             <Link to="/home">{tr("nav.goHome")}</Link>
 * @mutate src/components/shops/shopsUi.tsx |             <Link to="/declutter">{tr("shb.soon.browseDeclutter")}</Link> |             <Link to="/home">{tr("shb.soon.browseDeclutter")}</Link>
 * @mutate src/pages/info/giftGuides/printables/Printables.tsx | {busy === f.href ? W.downloading : <>{T(f.label)}{"\u00a0›"}</>} | {T(f.label)}{"\u00a0›"}
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { enPermission } from "@/lib/i18n/enPermission";
import { esPermission } from "@/lib/i18n/esPermission";
import { enCreateSheets } from "@/lib/i18n/enCreateSheets";
import { esCreateSheets } from "@/lib/i18n/esCreateSheets";

const st = vi.hoisted(() => ({ rentals: false }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => st.rentals, useFeatureStatus: () => ({ on: st.rentals, settled: true, lastAnswer: st.rentals, failed: false, tryAgain: () => undefined }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: null, isAdmin: false }) }));
vi.mock("@/pages/home/homeDashboard/homeMoney", () => ({ useHomeMoney: () => ({ coming: null, held: null }) }));
vi.mock("@/components/sections/SectionScreen", () => ({
  SectionScreen: ({ title, children }: { title: string; children: ReactNode }) => (
    <div data-section-screen={title}>
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => (
    <div data-app-page="">
      <h1>{title}</h1>
      {children}
    </div>
  ),
}));

import { RentalsGate } from "@/components/rentals/rentalsUi";
import { ShopsGate } from "@/components/shops/shopsUi";
import { HelpEntry } from "@/components/help/HelpEntry";
import Printables from "@/pages/info/giftGuides/printables/Printables";
import { PRINTABLES } from "@/content/printables";

const code = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname}</output>;
}

function wrap(ui: ReactNode, path = "/rentals") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        {ui}
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  st.rentals = false;
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
  vi.unstubAllGlobals();
});

describe("Q3-08", () => {
  it("FTU-1730: the signed-in location explainer says the hirer sees the Helpr on a map while en route (English, Spanish, and the hook's own copy)", () => {
    const en = enPermission["perm.location.body"];
    expect(en).toContain("While you're on your way to a job, the person who hired you sees where you are on a map until you arrive.");
    expect(en).not.toContain("Other people only ever see a rough distance range, never your exact location.");
    expect(esPermission["perm.location.body"]).toContain("Mientras va de camino a un trabajo, la persona que lo contrató ve dónde está en un mapa hasta que llegue.");
    // A guest never shares a live position, so the guest line keeps its promise.
    expect(enPermission["perm.location.guestBody"]).toContain("never your exact location");
    expect(code("src/hooks/permissionRationaleCopy.ts")).toContain(en);
  });

  it("FTU-0167: each Create sheet row carries its section's plain line, and Jobs and Declutter say what they are", () => {
    expect(code("src/components/create/CreateSheet.tsx")).toMatch(/<p className="[^"]*text-ds-13 text-muted-foreground"[^>]*data-create-invite=\{s\.key\}>\{t\(`cz\.inv\.\$\{s\.key\}` as MsgKey\)\}<\/p>/);
    expect(enCreateSheets["cz.inv.jobs"]).toBe("Hire local help, or get paid to help");
    expect(enCreateSheets["cz.inv.declutter"]).toBe("Buy and sell used stuff with neighbors");
    expect(esCreateSheets["cz.inv.jobs"]).toBe("Contrate ayuda local, o gane dinero ayudando");
    expect(esCreateSheets["cz.inv.declutter"]).toBe("Compre y venda cosas usadas con sus vecinos");
  });

  it("FTU-0177 / FTU-0928 / FTU-1541: Help's panel links the Help center's answers, and the link closes the panel", async () => {
    wrap(<HelpEntry />, "/home");
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    const answers = await screen.findByRole("link", { name: "Find a quick answer" });
    expect(answers.getAttribute("href")).toBe("/help");
    expect(screen.getByRole("button", { name: "Contact support" })).toBeTruthy();
    fireEvent.click(answers);
    expect(screen.getByTestId("where").textContent).toBe("/help");
    expect(screen.queryByText("Find a quick answer")).toBeNull();
  });

  it("FTU-1541 / FTU-0928: in Español the panel reads Contactar a soporte and Buscar una respuesta rápida", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<HelpEntry />, "/home");
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));
    expect(await screen.findByRole("button", { name: "Contactar a soporte" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Buscar una respuesta rápida" })).toBeTruthy();
    expect(screen.queryByText("Contact support")).toBeNull();
  });

  it("FTU-0897: Homes' Coming soon screen says what Homes is and offers Browse Jobs and Browse Declutter, never Go to Home", () => {
    wrap(<RentalsGate sectionRoot skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.getByText(/^Homes is where you'll find a house or apartment to rent from its local owner, or list your own\. It opens soon\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse Jobs" }).getAttribute("href")).toBe("/jobs");
    expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
    expect(screen.queryByRole("link", { name: "Go to Home" })).toBeNull();
    expect(code("src/components/rentals/rentalsUi.tsx")).not.toMatch(/Go to Dashboard/);
    // Homes is rentals (docs/specs/landlord-hub-prep.md row 1): nothing promises buying a home.
    expect(screen.queryByText(/rent or buy/)).toBeNull();
  });

  it("FTU-0897: Shops' Coming soon offers the same Browse Jobs and Browse Declutter as Homes, never Go to Home (both gates siblings)", () => {
    wrap(<ShopsGate title="Shops" skeleton={<p>loading</p>}><p>inside</p></ShopsGate>, "/shops");
    expect(screen.getByText("Coming soon")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse Jobs" }).getAttribute("href")).toBe("/jobs");
    expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
    expect(screen.queryByRole("link", { name: "Go to Home" })).toBeNull();
    cleanup();
    wrap(<RentalsGate sectionRoot skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Browse Jobs", "/jobs"], ["Browse Declutter", "/declutter"]]);
  });

  it("FTU-0897: in Español both gates say Ver Trabajos and Ver Declutter, and Homes only rents", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<ShopsGate title="Tiendas" skeleton={<p>loading</p>}><p>inside</p></ShopsGate>, "/shops");
    expect(screen.getByRole("link", { name: "Ver Trabajos" }).getAttribute("href")).toBe("/jobs");
    expect(screen.getByRole("link", { name: "Ver Declutter" }).getAttribute("href")).toBe("/declutter");
    cleanup();
    wrap(<RentalsGate sectionRoot skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.getByText(/^En Casas va a encontrar una casa o un apartamento para alquilar directamente a su dueño local, o publicar el suyo\./)).toBeTruthy();
    expect(screen.queryByText(/comprar directamente/)).toBeNull();
  });

  it("FTU-0900: in Español the Homes gate is Spanish: Casas, Muy pronto, its line and both buttons", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<RentalsGate sectionRoot skeleton={<p>loading</p>}><p>inside</p></RentalsGate>);
    expect(screen.getByRole("heading", { level: 1, name: "Casas" })).toBeTruthy();
    expect(screen.getByText("Muy pronto")).toBeTruthy();
    expect(screen.getByText(/^En Casas va a encontrar una casa o un apartamento/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver Trabajos" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver Declutter" })).toBeTruthy();
    expect(screen.queryByText("Coming soon")).toBeNull();
  });

  it("V-539 / FTU-1032: each banner card says the download is free and gives the steps; the file links say Download and the store link orders a print", () => {
    const banners = PRINTABLES.filter((p) => p.kind === "download" && p.section === "banners");
    expect(banners.length).toBeGreaterThan(2);
    wrap(<Printables />, "/gift-guides/printables/banners");
    const card = document.querySelector('[data-printable-card="merry-christmas-red-stripe"]')!;
    expect(card.textContent).toContain("Free download, no sign-up. For a 12x18 poster, download the 12x18 file, then upload it at Walgreens Photo (about $13, same-day pickup).");
    expect(card.textContent).not.toContain("from about $13");
    expect([...card.querySelectorAll("[data-printable-download]")].map((b) => b.textContent)).toEqual(["Download 12x18 (JPG) ›", "Download wide (JPG) ›"]);
    expect(card.querySelector("[data-printable-print-at]")?.textContent).toMatch(/^Order a print at Walgreens/);
  });

  it("FTU-1032: the banner link being downloaded says Downloading… while its file comes down", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => undefined)));
    wrap(<Printables />, "/gift-guides/printables/banners");
    const card = document.querySelector('[data-printable-card="merry-christmas-red-stripe"]')!;
    const [first, second] = [...card.querySelectorAll<HTMLButtonElement>("[data-printable-download]")];
    fireEvent.click(first);
    expect(first.textContent).toBe("Downloading…");
    expect(second.textContent).toBe("Download wide (JPG) ›");
  });
});
