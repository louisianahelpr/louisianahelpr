/**
 * press-every-control 52734602164 (2026-12-30, #2353). The sweep's REAL main() is driven here (pressFakeBrowser.ts) over
 * the app's own components, one fixture per red class:
 *
 *  1. /jobs/:id (Helpr x3, customer x2) "no observable change (focus moved, nothing else)": the photo buttons in "Photo
 *     proof" (PhotoProofDialog) and "Job done" (JobDoneSummary). They open the full-screen photo viewer, which the
 *     sweep could not see (it is on <body>, with no data-state). A photo button that opens nothing still fails.
 *  2. /home (both roles), Recent messages rows: the console line about the "mark read" the harness itself aborted.
 *  3. /home (Helpr), "NOT CLICKABLE": the hidden-profile notice's link moved to Home's other place on a reload.
 *  4. /signup "Create account": "Have a referral code?" had changed the card's words in place.
 *  5. The whole run's busiest minute, 407 of 400: a press that loads the screen twice was paced once.
 *
 * @mutate scripts/audit/press-every-control.mjs | export const OPEN_OVERLAY =\n  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="dialog"][aria-modal="true"]:not([data-state]), | export const OPEN_OVERLAY =\n  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"],
 * @mutate scripts/audit/press-every-control.mjs |             if (twin && twin.path !== item.step.path) { |             if (false) {
 * @mutate scripts/audit/press-every-control.mjs |   if (same.length !== 1) return null; | 
 * @mutate scripts/audit/press-every-control.mjs |   return meta.rowText && twin.rowText === meta.rowText ? twin : null; |   return twin;
 * @mutate scripts/audit/press-every-control.mjs |             const recordChanged = entry.mutating && |             const recordChanged = false &&
 * @mutate scripts/audit/press-every-control.mjs |         await paceToCeiling(page);\n        rec.paceMs | \n        rec.paceMs
 * @mutate scripts/audit/pressProdSafety.mjs | (aborted ?? []).includes(e.request) && | 
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { clock, installLayoutShims, makeFakeBrowser, type Fixture } from "./helpers/pressFakeBrowser";
import { PhotoProofDialog } from "@/components/PhotoProofDialog";
import { ReferralCodeField } from "@/pages/auth/signup/ReferralCodeField";
// @ts-expect-error - plain .mjs tool script, no types
import { isAbortedSideEffectEcho } from "../../scripts/audit/pressProdSafety.mjs";
import { Notice } from "@/components/ui/Notice";
import { PACE_HEADROOM } from "../../scripts/audit/pressFailureClass.mjs";

const BASE = "http://127.0.0.1:4173";
const OWNER = "Fixture Owner";
const SCRIPT = resolve(__dirname, "../../scripts/audit/press-every-control.mjs");
/** What one load of a screen asks the backend for: /home's measured 254 a minute was two and a bit of these. */
const PER_LOAD = 90;
const CEILING = 400;
const WIDTH = 2;

const fake = vi.hoisted(() => ({ browser: null as unknown, minutes: {} as Record<string, number>, total: 0, loads: {} as Record<string, number>, created: 0 }));

vi.mock("@playwright/test", () => ({ chromium: { launch: async () => fake.browser } }));
vi.mock("../../e2e/requestMeter.mjs", () => ({
  RequestMeter: class { tests = 0; attachBrowser() {} flush() {} get minutes() { return fake.minutes; } get total() { return fake.total; } },
}));
vi.mock("@/hooks/useProofPhotoUrls", () => ({ useProofPhotoUrls: (v: string[]) => v.map((x) => (x ? `https://photos.test/${x}` : null)) }));
vi.mock("../../scripts/audit/pressRouteProbe.mjs", () => ({ routeProbePasses: () => [], recordRouteProbePasses: async () => ({ ok: true, recorded: 0 }) }));
vi.mock("../../scripts/audit/pressProdSafety.mjs", async (orig) => {
  const session = { account: "fixture-poster", key: "sb-fixture-auth-token", value: "{}", userId: "fixture-user", accessToken: "x", at: Date.now() };
  return {
    ...(await orig<Record<string, unknown>>()),
    mintAccounts: async () => ({ sessions: { customer: session }, unavailable: {} }),
    remintSession: async () => ({ ...session }),
    sessionStillAlive: async () => true,
    loadTestOwners: async () => ({ ids: ["fixture-user"], names: [OWNER] }),
    urlOwnership: async () => ({ owned: false, why: "fixture route" }),
    makeStripeProbe: () => async () => ({ mode: "live", detail: "fixture" }),
    snapshotAccounts: async () => ({ profiles: {}, weeklyAvailability: {} }),
    createPressJob: async () => ({ id: "00000000-0000-4000-8000-000000000001" }),
    prodSelect: async () => [],
    cleanup: async () => ({ log: [], residue: [] }),
  };
});

const mount = (route: string, node: (load: number) => JSX.Element): Fixture => (body) => {
  const load = (fake.loads[route] = (fake.loads[route] ?? 0) + 1);
  const minute = String(Math.floor(clock.now / 60_000));
  fake.minutes[minute] = (fake.minutes[minute] ?? 0) + PER_LOAD;
  fake.total += PER_LOAD;
  const host = document.createElement("div");
  host.id = "root";
  body.appendChild(host);
  const root = createRoot(host);
  flushSync(() => root.render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>{node(load)}</QueryClientProvider></MemoryRouter>));
  return () => root.unmount();
};

function ProofPage() {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <p>A finished job with its before and after photos.</p>
      <button type="button" aria-label="Photos" onClick={() => setOpen(true)}>Photos</button>
      <PhotoProofDialog open={open} onOpenChange={setOpen} beforeUrls={["before"]} afterUrls={["after"]} />
      <button type="button" aria-label="Dead photo" onClick={() => {}}>Dead photo</button>
    </main>
  );
}

/** Home's hidden-profile notice: in the side card on the first load, up top (and the side copy hidden) on later ones. */
function TwoPlaces({ load }: { load: number }) {
  const [asked, setAsked] = useState(false);
  const [menu, setMenu] = useState(false);
  // The app's own notice: its box is the record both copies share.
  const link = <Notice title="Your public profile is hidden right now" action={<button type="button" aria-label="Ask us why" onClick={() => setAsked(true)}>Ask us why</button>} />;
  return (
    <main>
      <p>Home, with a notice that can be drawn in two places.</p>
      <section>{load > 1 && <div data-place="top">{link}</div>}</section>
      <button type="button" aria-label="Menu" onClick={() => setMenu(true)}>Menu</button>
      {menu && <div role="dialog" data-state="open"><p>A menu that is left open, so the next press reloads the screen.</p></div>}
      <section><div data-place="side" data-unseen={load > 1 ? "" : undefined}>{link}</div></section>
      {asked && <input aria-label="Tell us" />}
    </main>
  );
}

/** Every row has the same button; from the second load on, one row's is there but not drawn. */
function Rows({ load }: { load: number }) {
  const [opened, setOpened] = useState("");
  const [menu, setMenu] = useState(false);
  return (
    <main>
      <button type="button" aria-label="Menu" onClick={() => setMenu(true)}>Menu</button>
      {menu && <div role="dialog" data-state="open"><p>A menu that is left open, so the next press reloads the screen.</p></div>}
      <ul>
        {["Mow the lawn", "Paint the fence"].map((x, i) => (
          <li key={x}>{x} <span data-unseen={i === 0 && load > 1 ? "" : undefined}><button type="button" aria-label="Details" onClick={() => setOpened(x)}>Details</button></span></li>
        ))}
      </ul>
      {opened && <p>{`Opened: ${opened}`}</p>}
    </main>
  );
}

function SignupCard() {
  const [code, setCode] = useState("");
  return (
    <div className="auth-card">
      <h1>{`Create your account with ${OWNER}`}</h1>
      <ReferralCodeField referralCode={code} setReferralCode={setCode} inputCls="" labelCls="" />
      <button type="submit" onClick={() => { fake.created++; document.querySelector("h1")!.textContent = "Add your name"; }}>Create account</button>
    </div>
  );
}

/** Each opener finds nothing to open on a replay, so every press inside costs more than one load. */
function CostlyPage({ load }: { load: number }) {
  const [open, setOpen] = useState(false);
  return (
    <main>
      <p>A screen whose menu does not open again.</p>
      <button type="button" aria-label="Menu" onClick={() => { if (load < 3) setOpen(true); }}>Menu</button>
      {open && <div role="dialog" data-state="open">{["One", "Two", "Three", "Four"].map((x) => <button key={x} type="button" aria-label={x}>{x}</button>)}</div>}
    </main>
  );
}

const FIXTURES: Record<string, Fixture> = {
  "/fixture/proof": mount("proof", () => <ProofPage />),
  "/fixture/two-places": mount("two", (load) => <TwoPlaces load={load} />),
  "/fixture/rows": mount("rows", (load) => <Rows load={load} />),
  "/fixture/signup": mount("signup", () => <SignupCard />),
  "/fixture/costly": mount("costly", (load) => <CostlyPage load={load} />),
};

type Entry = { label: string; chain: string[]; result: string; why: string; outcome?: string; relocated?: boolean };
type Row = { route: string; status: string; notes: string[]; controls: Entry[]; reloadReasons: Record<string, number> };
type Listed = { sig: string; rowText: string; recordKey: string; path: string };
let visibleTwin: (now: Listed[], meta: Omit<Listed, "path">) => Listed | null;
let rows: Row[] = [];
const logs: string[] = [];

beforeAll(async () => {
  const out = mkdtempSync(join(tmpdir(), "press-52734602164-"));
  Object.assign(process.env, {
    BASE, OUT: out, PERSONAS: "customer", ROUTES: Object.keys(FIXTURES).join(","), SETTLE_MS: "0", PRESS_TIMEOUT: "200",
    OVERLAY_FILL_MS: "1000", MAX_DEPTH: "3", SAMPLE: "0", SELF_HEAL_MS: "100", LH_BROWSER_LOCK: "0",
    REQUEST_BUDGET_DIR: join(out, "budget"), RUN_ID: "fixture", PRESS_WAVE_WIDTH: String(WIDTH),
  });
  for (const k of ["SHARD", "SNAPSHOT_IN", "SNAPSHOT_OUT", "CLEANUP_SINCE", "PRESS_QUEUE_DIR", "TIME_BUDGET_MIN"]) delete process.env[k];
  fake.browser = makeFakeBrowser({ base: BASE, fixtures: FIXTURES });
  const restoreShims = installLayoutShims();
  const box = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    const r = box.call(this);
    return this.closest("[data-unseen]") ? ({ ...r, width: 0, height: 0 } as DOMRect) : r;
  };
  clock.now = Math.ceil(Date.now() / 60_000) * 60_000;
  const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => (clock.now += 1));
  const done = new Promise<void>((settle) => {
    vi.spyOn(process, "exit").mockImplementation(((code?: number) => { logs.push(`exit ${code}`); settle(); }) as never);
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => { const l = a.join(" "); logs.push(l); if (l.startsWith("\nfound=")) setTimeout(settle, 0); });
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => { logs.push("ERR " + a.map(String).join(" ")); });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  const argv1 = process.argv[1];
  process.argv[1] = SCRIPT;
  try {
    ({ visibleTwin } = await import(/* @vite-ignore */ SCRIPT));
    await done;
  } finally {
    process.argv[1] = argv1;
    nowSpy.mockRestore();
    Element.prototype.getBoundingClientRect = box;
    restoreShims();
    vi.restoreAllMocks();
  }
  rows = JSON.parse(readFileSync(join(out, "results.json"), "utf8")).results;
}, 120_000);

afterAll(() => { document.body.innerHTML = ""; });

const row = (route: string) => {
  const r = rows.find((x) => x.route === route);
  expect(r, `no row for ${route}; ${logs.slice(-8).join(" | ")}`).toBeTruthy();
  expect(r!.notes.filter((n) => n.startsWith("HARNESS ERROR"))).toEqual([]);
  return r!;
};
const line = (e: Entry | undefined) => (e ? `${e.result} ${e.outcome ?? ""} ${e.why}`.trim() : "not found");

describe("press-every-control run 52734602164's reds", () => {
  it("walked every fixture, with real controls on each", () => {
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.map((r) => r.route).sort()).toEqual(Object.keys(FIXTURES).sort());
    for (const r of rows) expect(r.controls.length, r.route).toBeGreaterThan(1);
  });

  it("1. a proof photo that opens the full-screen viewer is an outcome, and the viewer's own buttons are pressed", () => {
    const r = row("/fixture/proof");
    for (const label of ["Open before photo 1", "Open after photo 1"]) {
      expect(line(r.controls.find((c) => c.label === label)), label).toBe("PASS opened an overlay");
    }
    const inViewer = r.controls.filter((c) => c.chain.length === 3).map((c) => c.label);
    expect(inViewer).toContain("View all photos");
    expect(r.controls.filter((c) => c.chain.length === 3 && c.result === "FAIL").map((c) => `${c.label}: ${c.why}`)).toEqual([]);
  });

  it("1. a button that opens nothing still fails", () => {
    expect(line(row("/fixture/proof").controls.find((c) => c.label === "Dead photo"))).toMatch(/^FAIL .*no observable change/);
  });

  it("2. only the line about the write this press had aborted is the harness's own", () => {
    const text = "[Messages] mark-as-read failed: {message: TypeError: Failed to fetch (x.supabase.co), details: TypeError";
    const aborted = ["PATCH /rest/v1/messages", "PATCH /rest/v1/notifications"];
    expect(isAbortedSideEffectEcho({ text, aborted })).toBe(true);
    expect(isAbortedSideEffectEcho({ text, aborted: [] })).toBe(false);
    expect(isAbortedSideEffectEcho({ text, aborted: ["PATCH /rest/v1/notifications"] })).toBe(false);
    expect(isAbortedSideEffectEcho({ text: "[Messages] mark-as-read failed: {code: 42501, message: permission denied}", aborted })).toBe(false);
    expect(isAbortedSideEffectEcho({ text: "uncaught: TypeError: Failed to fetch", aborted })).toBe(false);
    // The words are the app's own.
    expect(readFileSync("src/pages/messages/useMessagesData.ts", "utf8")).toContain('console.error("[Messages] mark-as-read failed:", markError)');
  });

  it("3. a control drawn in its other place after a reload is pressed where it can be seen", () => {
    const ask = row("/fixture/two-places").controls.find((c) => c.label === "Ask us why");
    expect(line(ask)).toMatch(/^PASS /);
    expect(ask!.relocated).toBe(true);
  });

  it("3. a button hidden on one row fails there, and is never passed on another row's", () => {
    const [hidden, shown] = row("/fixture/rows").controls.filter((c) => c.label === "Details");
    expect(line(hidden)).toMatch(/^FAIL .*NOT CLICKABLE/);
    expect(hidden.relocated).not.toBe(true);
    expect(line(shown)).toMatch(/^PASS /);
  });

  it("3. only one visible control with the same words, in the same record, is the same control", () => {
    const meta = { sig: "button||Details", rowText: "Job 12 Details", recordKey: "" };
    const at = (path: string, over = {}) => ({ ...meta, path, ...over });
    expect(visibleTwin([at("a")], meta)?.path).toBe("a");
    expect(visibleTwin([at("a"), at("b")], meta), "two of them").toBeNull();
    expect(visibleTwin([at("a", { rowText: "Job 13 Details" })], meta), "another row").toBeNull();
    expect(visibleTwin([at("a", { rowText: "" })], { ...meta, rowText: "" }), "no record to compare").toBeNull();
    expect(visibleTwin([at("a", { recordKey: "2" })], { ...meta, recordKey: "1" }), "another key").toBeNull();
    expect(visibleTwin([at("a", { recordKey: "1", rowText: "moved on" })], { ...meta, recordKey: "1" })?.path).toBe("a");
    expect(visibleTwin([], meta)).toBeNull();
  });

  it("4. Create account is pressed on the card its gate read, after a fresh load", () => {
    const r = row("/fixture/signup");
    expect(line(r.controls.find((c) => c.label === "Have a referral code?"))).toMatch(/^PASS /);
    expect(line(r.controls.find((c) => c.label === "Create account"))).toMatch(/^PASS /);
    expect(fake.created).toBe(1);
    expect(r.reloadReasons.record).toBe(1);
  });

  it("5. no minute goes over this shard's share, however many loads one press takes", () => {
    expect(fake.loads.costly).toBeGreaterThan(5);
    expect(Math.max(...Object.values(fake.minutes))).toBeLessThanOrEqual((CEILING * PACE_HEADROOM) / WIDTH);
    // The limit itself is not touched.
    const budgets = JSON.parse(readFileSync("e2e/request-budgets.json", "utf8")).budgets;
    expect(budgets["press-every-control"]?.ceilingPerMinute ?? budgets["*"].ceilingPerMinute).toBe(CEILING);
  });
});
