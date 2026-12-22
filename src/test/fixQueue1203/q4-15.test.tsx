/**
 * Fix queue 12-03, Q4-15 (Declutter: Go online, the sell form's settings rows, the photo tool's flag, Help, the
 * profile's save heart). One test per finding id.
 *
 * @mutate src/components/declutter/GoOnlineCard.tsx |       if (on) offerPushAfterAction("online"); |       void on;
 * @mutate src/lib/pushAskWords.ts | "listed", "message", "online", | "listed", "message",
 * @mutate src/components/declutter/SellAiDraft.tsx | {t("aid.notAllowed")}</a> | </a>
 * @mutate src/components/declutter/SellingSettingsRows.tsx | {t(draft ? "lp.sr.draft" : starting ? "lp.sr.starting" : "lp.sr.from")} | {t("lp.sr.from")}
 * @mutate src/components/declutter/SellingSettingsRows.tsx |       {hidePickup ? ( |       {false ? (
 * @mutate src/components/declutter/SellOneScreen.tsx | hidePickup={!!(first.needs?.pickup \|\| first.needs?.times)} | hidePickup={false}
 * @mutate src/components/SaveHelperButton.tsx |         <Heart className={`w-4 h-4 text-muted-foreground${variant === "full" ? " mr-1.5" : ""}`} aria-hidden /> |         <Loader2 className="w-4 h-4 animate-spin" />
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import type { ReactNode } from "react";

const state = { status: null as null | { online_until: string | null; radius_miles: number }, calls: [] as unknown[][] };

vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: undefined }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      select: () => ({
        eq: () => ({
          // favorite_helpers: the saved-status read never answers (V-186's stuck state).
          eq: () => ({ maybeSingle: () => new Promise(() => {}) }),
          maybeSingle: async () => ({ data: table === "favorite_helpers" ? null : state.status, error: null }),
        }),
      }),
    }),
    rpc: async (name: string, args: unknown) => { state.calls.push([name, args]); return { data: null, error: null }; },
  },
}));

import { blankComments } from "@/test/helpers/blankNonCode";
import { GoOnlineCard } from "@/components/declutter/GoOnlineCard";
import { JOB_ACTION_EVENT } from "@/hooks/useNotificationPermissionPrompt";
import { pushAskWords } from "@/lib/pushAskWords";
import { esPushAsk } from "@/lib/i18n/esPushAsk";
import { SellAiDraftPanel } from "@/components/declutter/SellAiDraft";
import { enAiDraft } from "@/lib/i18n/enAiDraft";
import { esAiDraft } from "@/lib/i18n/esAiDraft";
import { enListingParts } from "@/lib/i18n/enListingParts";
import { esListingParts } from "@/lib/i18n/esListingParts";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { DECLUTTER_NOT_ALLOWED, NOT_ALLOWED_HELP_PATH } from "@/lib/declutter/notAllowed";
import { SellingSettingsRows, dropsValue } from "@/components/declutter/SellingSettingsRows";
import SaveHelperButton from "@/components/SaveHelperButton";
import type { AiDraft } from "@/lib/declutter/api";

function show(el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{el}</MemoryRouter></QueryClientProvider>);
}
const code = (f: string) => blankComments(readFileSync(f, "utf8"));

beforeEach(() => { state.status = null; state.calls = []; sessionStorage.clear(); });
afterEach(() => cleanup());

describe("FTU-0989 FTU-1270: going online asks for notifications", () => {
  it("FTU-0989 FTU-1270: turning the switch on offers the notifications ask with its own 'online' words", async () => {
    const asks: unknown[] = [];
    const listen = (e: Event) => asks.push((e as CustomEvent).detail?.context);
    window.addEventListener(JOB_ACTION_EVENT, listen);
    try {
      show(<GoOnlineCard userId="u1" where={{ lat: 30.45, lng: -91.15 }} />);
      const sw = await screen.findByRole("switch", { name: "Online for deliveries" });
      await waitFor(() => expect(sw).not.toBeDisabled());
      fireEvent.click(sw);
      await waitFor(() => expect(asks).toEqual(["online"]));
    } finally {
      window.removeEventListener(JOB_ACTION_EVENT, listen);
    }
    expect(pushAskWords("online")).toEqual({
      title: "Want a ping when a delivery near you is posted?",
      body: "We'll let you know the moment one comes in while you're online. We'll also send a few reminders about local giveaways. Turn any of it off in Settings.",
    });
    expect(esPushAsk["pushAsk.online.title"]).toMatch(/^¿Quiere un aviso/);
  });

  it("FTU-0989: turning it off asks nothing, and online says the alert comes as a notification", async () => {
    state.status = { online_until: new Date(Date.now() + 2 * 3600_000).toISOString(), radius_miles: 10 };
    const asks: unknown[] = [];
    const listen = (e: Event) => asks.push((e as CustomEvent).detail?.context);
    window.addEventListener(JOB_ACTION_EVENT, listen);
    try {
      show(<GoOnlineCard userId="u1" where={null} />);
      expect(await screen.findByText(/New deliveries within 10 mi are sent to you as a notification\./)).toBeTruthy();
      fireEvent.click(screen.getByRole("switch", { name: "Online for deliveries" }));
      await waitFor(() => expect(state.calls.length).toBeGreaterThan(0));
      await new Promise((r) => setTimeout(r, 20));
      expect(asks).toEqual([]);
    } finally {
      window.removeEventListener(JOB_ACTION_EVENT, listen);
    }
  });
});

const flaggedDraft: AiDraft = { title: "Oak dresser", description: "Six drawers.", category: "furniture", deliverySize: "large", conditionStars: 4, flagged: true, priceDollars: 40, priceReason: null };

describe("FTU-0862 FTU-1230: what can't be sold, and what a flag really does", () => {
  it("FTU-0862: the flag note links to the not-allowed list in Help, opened beside the form", () => {
    render(<SellAiDraftPanel state={{ status: "done", draft: flaggedDraft }} onRun={() => {}} oneScreen />);
    const link = screen.getByRole("link", { name: "What you can't sell" });
    expect(link.getAttribute("href")).toBe(NOT_ALLOWED_HELP_PATH);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(NOT_ALLOWED_HELP_PATH).toBe("/help#faq-declutter");
    expect(code("src/components/declutter/DeclutterBunchCard.tsx")).toMatch(/\{t\("lp\.bc\.flagged"\)\}<\/span>\{" "\}\s*<a href=\{NOT_ALLOWED_HELP_PATH\}[^>]*>\{t\("lp\.bc\.notAllowed"\)\}<\/a>/);
    expect(esAiDraft["aid.notAllowed"]).toBe("Lo que no puede vender");
    expect(esListingParts["lp.bc.notAllowed"]).toBe("Lo que no puede vender");
  });

  it("FTU-0862: Help's Declutter answers say what can't be sold, the same list as the Terms row", () => {
    const decl = FAQ_SECTIONS.find((s) => s.topic === "Declutter")!;
    const item = decl.items.find((i) => i.q === "What can't I sell?");
    expect(item?.a.startsWith(DECLUTTER_NOT_ALLOWED)).toBe(true);
    const es = FAQ_SECTIONS_ES.find((s) => s.topic === "Declutter")!;
    expect(es.items.some((i) => i.q === "¿Qué no puedo vender?")).toBe(true);
    // One list: the Terms row says these exact words, so Help can't drift from it.
    const terms = readFileSync("src/pages/info/legal/TermsSection.tsx", "utf8").replace(/’/g, "'");
    expect(terms).toContain(`<p>${DECLUTTER_NOT_ALLOWED} The app checks listings`);
    expect(DECLUTTER_NOT_ALLOWED.split(";").length).toBeGreaterThan(10);
  });

  it("FTU-1230: the flag says the listing goes up now and comes down only if the check flags it", () => {
    const words = "This might not be allowed. You can still post it, and it goes up now. If our check agrees, it's hidden until someone from Louisiana Helpr looks. Nothing is deleted.";
    expect(enAiDraft["aid.flagged"]).toBe(words);
    expect(enListingParts["lp.bc.flagged"].startsWith(words)).toBe(true);
    for (const w of [enAiDraft["aid.flagged"], enListingParts["lp.bc.flagged"], esAiDraft["aid.flagged"], esListingParts["lp.bc.flagged"]]) {
      expect(w).not.toMatch(/before it goes up|antes de que se publique/);
    }
  });
});

const rows = (props: Partial<Parameters<typeof SellingSettingsRows>[0]>) => show(
  <ul><SellingSettingsRows pickup={["Porch · Every day 5:00 PM–8:00 PM"]} drops="Lowers 5% each evening until it sells, never below $6" makeFree="Off" {...props} /></ul>,
);

describe("FTU-1229 FTU-1778: the sell form's settings rows for a first listing", () => {
  it("FTU-1778: with nothing saved the head says starting choices and the drops are spelled out", () => {
    // FTU-0847: $20 or more keeps the percent words (under $20 they are in dollars, q3-31.test.tsx).
    const form = { free: false, price: "24", floor: "6", drops: true, dropPct: 5 };
    expect(dropsValue(form)).toMatch(/^Lowers 5% each evening until it sells, never below \$6/);
    const starting = dropsValue(form, true)!;
    expect(starting).toMatch(/^Your price drops 5% each evening it doesn't sell, never below \$6/);
    rows({ starting: true, drops: starting });
    expect(screen.getByText("Starting choices (change any time)")).toBeTruthy();
    expect(screen.queryByText("From your settings")).toBeNull();
    expect(esListingParts["lp.sr.starting"]).toBeTruthy();
    expect(esListingParts["lp.sr.dropsStart"]).toContain("{pct}");
  });

  it("FTU-1778: a seller with saved settings still sees From your settings", () => {
    rows({});
    expect(screen.getByText("From your settings")).toBeTruthy();
    expect(screen.queryByText("Starting choices (change any time)")).toBeNull();
  });

  it("FTU-1778: Sell one passes starting from the first-sale read, with the drops switch inline", () => {
    const src = code("src/components/declutter/SellOneScreen.tsx");
    expect(src).toContain("const starting = !draftId && !!first.needs?.defaults;");
    expect(src).toMatch(/dropsControl=\{\(starting \|\| draftId\) && !form\.free \? \(\s*<Switch [^>]*checked=\{form\.drops\}/);
  });

  it("FTU-1229: while the first sale's Pickup box shows the times, the Pickup row is left out; Change comes back", () => {
    rows({ hidePickup: true, changeTo: "/declutter/settings?from=sell" });
    expect(document.querySelector('[data-settings-row="pickup"]')).toBeNull();
    expect(screen.queryByText(/Porch · Every day/)).toBeNull();
    expect(screen.getByRole("link", { name: "Change your selling settings" }).getAttribute("href")).toBe("/declutter/settings?from=sell");
    cleanup();
    rows({ hidePickup: true, problem: <p>Choose a way</p> });
    expect(screen.getByText("Choose a way").closest('[data-sell-row="settings"]')).toBeTruthy();
    cleanup();
    rows({});
    expect(document.querySelector('[data-settings-row="pickup"]')).toBeTruthy();
    const sell = code("src/components/declutter/SellOneScreen.tsx");
    // DEC-312 (fix queue 1203 Q4-33): either part missing is enough, since the Pickup box then shows that part.
    expect(sell).toContain("hidePickup={!!(first.needs?.pickup || first.needs?.times)}");
    expect(sell).toContain('changeTo="/declutter/settings?from=sell"');
    const page = code("src/pages/declutter/DeclutterSettingsPage.tsx");
    expect(page).toContain('const backTo = params.get("from") !== "sell" ? "/declutter?tab=selling"');
    expect(page).toContain("backTo={backTo}");
  });
});

describe("V-186: the profile's save heart while it loads", () => {
  it("V-186: a heart, disabled, not a spinner, while the saved status is still loading", () => {
    const { container } = render(<MemoryRouter><SaveHelperButton helperId="h1" customerId="c1" /></MemoryRouter>);
    const btn = screen.getByRole("button", { name: "Save Helpr" });
    expect(btn).toBeDisabled();
    expect(container.querySelector(".animate-spin")).toBeNull();
    expect(btn.querySelector("svg")).toBeTruthy();
  });
});
