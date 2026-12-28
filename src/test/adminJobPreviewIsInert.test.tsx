/**
 * THE ADMIN JOB-PAGE PREVIEW NEVER TOUCHES A REAL JOB (owner 2026-11-01: "is there a way I can just test clicking each
 * section of the steps to see each stage of this").
 *
 * /admin/preview/job draws the real member job page (jobPage/JobPage.tsx) on made-up data. Its promise: no read of a
 * real job, no write, no RPC, no edge function, no navigation away. This renders the preview for EVERY stage and both
 * sides on the real stack (no mock of supabase-js or of the job page's hooks), presses every button the page draws,
 * and reads what reached the network (the window fetch underneath the preview): nothing but sign-in traffic may have.
 * It also pins the route behind the same admin gate as /admin, in its own lazy chunk.
 *
 * @mutate src/pages/admin/preview/previewBackend.ts |         o.onAction?.(name); |         void 0;
 * @mutate src/pages/admin/preview/previewBackend.ts |     if (fn === "create-payment" && bodyJson(init).action === "cancel_quote") { |     if (false) {
 * @mutate src/pages/admin/preview/JobPreviewPage.tsx |   const [open, setOpen] = useState(() => typeof window === "undefined" \|\| window.innerWidth >= DESKTOP_MIN_WIDTH); |   const [open, setOpen] = useState(true);
 * @mutate src/pages/admin/preview/jobPreviewSamples.ts |     draws: stage === "cancel_sheet" && viewer === "helpr" ? "helpr_working_card" : hire?.draws ?? "job_page", |     draws: "job_page",
 * @mutate src/pages/admin/preview/previewParts.tsx |       else sayWouldHave(`open ${toText(to)}`); |       else outer.navigator[how](to, state);
 * @mutate src/pages/admin/preview/JobPreviewPage.tsx |   if (sheetOpen) return null; |   if (sheetOpen) void 0;
 * @mutate src/pages/admin/preview/JobPreviewPage.tsx |   if (!open) { |   if (open === null) {
 * @mutate src/pages/admin/preview/jobPreviewSamples.ts |     opens: stage === "cancel_sheet" ? "Cancel job" : null, |     opens: null,
 * @mutate src/pages/admin/preview/jobPreviewSamples.ts |           tips: [{ |           tips_off: [{
 * @mutate src/pages/admin/preview/jobPreviewSamples.ts |         { status: "pending", closed_reason: null, helper_id: PREVIEW_HELPR_ID }, |         { status: "pending", closed_reason: null, helper_id: "00000000-0000-4000-a000-000000000005" },
 * @mutate src/pages/admin/preview/jobPreviewSamples.ts |       job_guarantee_claims: [],\n |
 * @mutate src/pages/admin/preview/JobPreviewPage.tsx |     const undoRealtime = installInertRealtime(); |     const undoRealtime = () => undefined;
 * @mutate src/App.tsx | <ProtectedRoute><AdminRoute><AdminJobPreview /></AdminRoute></ProtectedRoute> | <ProtectedRoute><AdminJobPreview /></ProtectedRoute>
 * @mutate src/pages/admin/preview/previewBackend.ts |         const lay = (row: unknown) => (row && typeof row === "object" ? { ...row, ...over } : row); |         const lay = (row: unknown) => row;
 * @mutate src/pages/admin/preview/JobPreviewPage.tsx |     return () => setIdentityCheckOn(was); |     return;
 * @mutate src/pages/admin/preview/jobPreviewHireStages.ts |         tables: { job_accept_pending: [{ job_id: c.jobId }] }, |         tables: {},
 */
import { afterAll, describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import path from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const toasts = vi.hoisted(() => [] as string[]);
const me = vi.hoisted(() => ({ profile: null as Record<string, unknown> | null }));
vi.mock("sonner", async (orig) => {
  const real = await orig<typeof import("sonner")>();
  const t = Object.assign((msg: string) => { toasts.push(String(msg)); return msg; }, real.toast, {
    error: (msg: string) => { toasts.push(`error:${String(msg)}`); return msg; },
    success: (msg: string) => { toasts.push(`success:${String(msg)}`); return msg; },
    warning: (msg: string) => { toasts.push(`warning:${String(msg)}`); return msg; },
  });
  return { ...real, toast: t };
});
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "11111111-1111-4111-8111-111111111111" }, isLoading: false, isAdmin: true, adminStatus: "admin", profile: me.profile, profileQuery: { status: "success", fetchStatus: "idle" }, refresh: async () => undefined }),
}));

import JobPreviewPage from "@/pages/admin/preview/JobPreviewPage";
import { PREVIEW_STAGES, previewSample } from "@/pages/admin/preview/jobPreviewSamples";
import { jobPreviewChecks } from "@/pages/admin/preview/previewBackend";
import { identityCheckOn } from "@/lib/identityCheckSwitch";
import { supabase } from "@/integrations/supabase/client";

const SUPABASE = String(import.meta.env.VITE_SUPABASE_URL);
let sent: Array<{ url: string; method: string }> = [];
const realFetch = globalThis.fetch;

beforeEach(() => {
  // jsdom has no element scrolling; a time-picker wheel a pressed button opens scrolls itself.
  Element.prototype.scrollTo = function scrollTo() {};
  sent = [];
  toasts.length = 0;
  me.profile = null;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    sent.push({ url, method: (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase() });
    return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
});
afterEach(() => {
  cleanup();
  // A read the page had already begun can still ask for its answer after it is gone (a slow machine): it gets an empty one
  // here. Nothing it asks is part of the next test, so it is not recorded.
  globalThis.fetch = (async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
  jobPreviewChecks.onUnlisted = undefined;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

let where = "";
function Where() {
  where = useLocation().pathname + useLocation().search;
  return null;
}

function renderPreview(stage: string, viewer: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/admin/preview/job?stage=${stage}&viewer=${viewer}`]}>
        <Where />
        <Routes><Route path="/admin/preview/job" element={<JobPreviewPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const ADMIN_ID = "11111111-1111-4111-8111-111111111111";
/**
 * What reached Supabase: must stay empty, except sign-in traffic and a READ of the admin's own profile or role row
 * and the read of which feature switches are on (previewBackend.ts: the app chrome and the admin gate keep their real
 * answer). Never a write, any other RPC, or a job.
 */
function leaked() {
  return sent.filter((r) => {
    if (!r.url.startsWith(SUPABASE)) return false;
    const u = new URL(r.url);
    if (u.pathname.startsWith("/auth/v1/")) return false;
    if (u.pathname === "/rest/v1/rpc/feature_switches_for_me") return false;
    const ownRead = r.method === "GET" && /^\/rest\/v1\/(profiles|user_roles)$/.test(u.pathname) && [...u.searchParams.values()].includes(`eq.${ADMIN_ID}`);
    return !ownRead;
  });
}

function pressEveryButton() {
  const controls = document.querySelector("[data-preview-controls]");
  for (let pass = 0; pass < 2; pass++) {
    for (const b of Array.from(document.querySelectorAll<HTMLElement>("button, a[href]"))) {
      if (controls?.contains(b) || (b as HTMLButtonElement).disabled) continue;
      fireEvent.pointerDown(b);
      fireEvent.click(b);
    }
  }
}

describe("admin job-page preview", () => {
  for (const { key } of PREVIEW_STAGES) {
    for (const viewer of ["poster", "helpr"] as const) {
      it(`${key} as ${viewer}: draws the job page from its sample alone and sends nothing to Supabase, even with every button pressed`, async () => {
        // Audit 1102b / 1102c P1: a read the sample does not answer draws a made-up state. Every read the page makes
        // as it draws must be in the sample.
        const unlisted: string[] = [];
        jobPreviewChecks.onUnlisted = (what) => unlisted.push(what);
        renderPreview(key, viewer);
        const title = previewSample(key, viewer).job.title;
        await screen.findAllByText(title, undefined, { timeout: 10000 });
        await new Promise((r) => setTimeout(r, 50));
        expect(document.querySelector("[data-preview-crashed]"), `${key}:${viewer} crashed`).toBeNull();
        expect([...new Set(unlisted)].sort(), `${key}:${viewer} reads its sample does not answer`).toEqual([]);
        jobPreviewChecks.onUnlisted = undefined;
        const start = where;
        pressEveryButton();
        await new Promise((r) => setTimeout(r, 50));
        expect(leaked()).toEqual([]);
        expect(where).toBe(start);
      }, 30000);
    }
  }

  // Q2684 (audit 1102e row 11): the Tip stage offers the poster's Tip; Tip sent (a paid tips row) takes it away.
  it("Tip offers the poster's Tip; Tip sent has none, and Review is what is left", async () => {
    const tipButtons = () => screen.queryAllByRole("button").filter((b) => /^(Tip|Send a tip|Tip Eli|Add a tip)\b/i.test((b.textContent ?? "").trim()));
    renderPreview("tip", "poster");
    await screen.findAllByText(previewSample("tip", "poster").job.title, undefined, { timeout: 10000 });
    // V-139 (Q4-49): alone in the bar it reads "Add a tip for Eli (optional)".
    // Owner pick 11-08 (JP2): Tip is one of the bar's actions: its secondary, or in its "..." menu (open it to look).
    await waitFor(() => {
      if (tipButtons().length === 0) {
        const more = document.querySelector<HTMLElement>("[data-row-more]");
        if (more && !screen.queryByRole("dialog", { name: "More options" })) fireEvent.click(more);
      }
      expect(tipButtons().length).toBeGreaterThan(0);
    }, { timeout: 10000 });
    cleanup();
    renderPreview("tip_sent", "poster");
    await screen.findAllByText(previewSample("tip_sent", "poster").job.title, undefined, { timeout: 10000 });
    await waitFor(() => expect(screen.queryAllByRole("button").some((b) => /Review/.test(b.textContent ?? ""))).toBe(true), { timeout: 10000 });
    // Not in the "..." menu either.
    const more = document.querySelector<HTMLElement>("[data-row-more]");
    if (more) { fireEvent.click(more); await screen.findByRole("dialog", { name: "More options" }); }
    expect(tipButtons().map((b) => b.textContent)).toEqual([]);
    expect(leaked()).toEqual([]);
  }, 30000);

  // Q2616 (audit 1102b row 30): an Applied stage. The Helpr who applied sees View application, not Apply.
  it("Applied: the Helpr's one button is View application; on Posted it is Apply", async () => {
    const named = (re: RegExp) => screen.queryAllByRole("button").filter((b) => re.test((b.textContent ?? "").trim()));
    renderPreview("posted", "helpr");
    await screen.findAllByText(previewSample("posted", "helpr").job.title, undefined, { timeout: 10000 });
    await waitFor(() => expect(named(/^Apply\b/).length).toBeGreaterThan(0), { timeout: 10000 });
    cleanup();
    renderPreview("applied", "helpr");
    await screen.findAllByText(previewSample("applied", "helpr").job.title, undefined, { timeout: 10000 });
    await waitFor(() => expect(named(/^View application\b/).length).toBeGreaterThan(0), { timeout: 10000 });
    expect(named(/^Apply\b/).map((b) => b.textContent)).toEqual([]);
    expect(leaked()).toEqual([]);
  }, 30000);

  it("a pressed action or link says what it would have done, and never navigates", async () => {
    renderPreview("working", "helpr");
    await screen.findAllByText(previewSample("working", "helpr").job.title, undefined, { timeout: 10000 });
    const start = where;
    // The sample's people are named on the page (get_safe_profiles and get_public_profile_stats answered from the sample).
    expect((await screen.findAllByRole("link", { name: /^See who posted this job,\s*Lexi L\.\s*4\.8\s*stars from\s*9 reviews/ })).length).toBeGreaterThan(0);
    // The hired Helpr's live step ("Mark it done") opens the Working card: a navigation, so it stays here and says where
    // it would have gone. (FTU-1737, fix queue Q3-33: no separate "Open in Jobs" beside a live tracker step.)
    const open = (await screen.findAllByRole("button", { name: "Mark it done" }))[0];
    fireEvent.pointerDown(open);
    fireEvent.click(open);
    // Area 11b L3: the note names the place (its working list), never the raw address.
    expect(toasts).toContain("Preview: this would open this job in your working list.");
    pressEveryButton();
    await waitFor(() => expect(toasts.filter((t) => t.startsWith("Preview: this would ")).length).toBeGreaterThan(1));
    expect(where).toBe(start);
    expect(leaked()).toEqual([]);
  }, 30000);

  it("a write the page makes (the poster's Confirm they've arrived) is answered here, never sent", async () => {
    renderPreview("arrived", "poster");
    const confirm = await screen.findByRole("button", { name: "Confirm they've arrived" }, { timeout: 10000 });
    fireEvent.pointerDown(confirm);
    fireEvent.click(confirm);
    // JOB-270: the page asks "Did they arrive?" first, as the Posted card does; the write is its "Yes, they're here".
    fireEvent.click(await screen.findByRole("button", { name: "Yes, they're here" }));
    await waitFor(() => expect(toasts.some((t) => t.startsWith("Preview: this would ") && !t.startsWith("Preview: this would open"))).toBe(true));
    expect(leaked()).toEqual([]);
    expect(sent.filter((r) => r.method !== "GET")).toEqual([]);
  }, 30000);

  it("Q2617: Hide collapses the dock to one small button, and it comes back on a tap", async () => {
    renderPreview("hired", "poster");
    await screen.findAllByText(previewSample("hired", "poster").job.title, undefined, { timeout: 10000 });
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    const dock = screen.getByRole("region", { name: "Job page preview controls" });
    expect(dock.hasAttribute("data-preview-collapsed")).toBe(true);
    expect(dock.querySelectorAll("button")).toHaveLength(1);
    expect(screen.queryByRole("radiogroup", { name: "Stage" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(screen.getByRole("radiogroup", { name: "Stage" })).toBeInTheDocument();
  }, 30000);

  it("Q2617 + audit 1102b: the Cancel sheet stage opens the poster's cancel sheet, and the dock steps aside while it is open", async () => {
    const unlisted: string[] = [];
    jobPreviewChecks.onUnlisted = (what) => unlisted.push(what);
    renderPreview("cancel_sheet", "poster");
    // The cancel sheet itself (CancellationDialog, with its quote), not the More options list it is reached through.
    const sheet = await waitFor(() => {
      const d = screen.getAllByRole("dialog").find((x) => !/^More options/.test(x.textContent ?? ""));
      expect(d).toBeTruthy();
      return d as HTMLElement;
    }, { timeout: 10000 });
    expect(sheet.textContent ?? "").toMatch(/cancel/i);
    // Its quote is the late one (the start is about 3 hours away), drawn from the sample alone.
    expect(sheet.textContent ?? "").not.toMatch(/more than 24 hours away/);
    expect([...new Set(unlisted)]).toEqual([]);
    // Nothing of the preview sits over the sheet's buttons (at 375 the dock covered each sheet's second button).
    expect(document.querySelector("[data-preview-controls]")).toBeNull(); // the sheet above was awaited: the dock had to step aside for it
    expect(leaked()).toEqual([]);
  }, 30000);

  it("b177 open item: the Cancel sheet stage seen by the Helpr opens the Helpr's OWN cancel sheet, on their Working card", async () => {
    const unlisted: string[] = [];
    jobPreviewChecks.onUnlisted = (what) => unlisted.push(what);
    renderPreview("cancel_sheet", "helpr");
    // ConfirmedSection's BrandConfirmDialog: "Cancel this job?", the strike sentence (the start is about 3 hours away).
    const sheet = await waitFor(() => {
      const d = screen.queryAllByRole("alertdialog").concat(screen.queryAllByRole("dialog")).find((x) => /Cancel this job\?/.test(x.textContent ?? ""));
      expect(d).toBeTruthy();
      return d as HTMLElement;
    }, { timeout: 10000 });
    expect(sheet.textContent ?? "").toMatch(/reopens for other Helprs right away/);
    expect(sheet.textContent ?? "").toMatch(/counts as a reliability strike/);
    expect(document.querySelector("[data-preview-working-card]")).not.toBeNull();
    expect([...new Set(unlisted)]).toEqual([]);
    expect(document.querySelector("[data-preview-controls]")).toBeNull(); // the sheet above was awaited: the dock had to step aside for it
    expect(leaked()).toEqual([]);
  }, 30000);

  // Audit 1102e (Auditor 5): the final buttons never finished ("Cancelling…"), so the owner never saw the after-state;
  // and just opening the cancel sheet said "Preview: this would create payment." (its quote is a read).
  it("the poster's Cancel · pay $30 finishes and the page moves to Late cancel by poster; the quote is silent and says $90 back", async () => {
    renderPreview("cancel_sheet", "poster");
    const btn = await screen.findByRole("button", { name: /Cancel job · \$30 kept for / }, { timeout: 10000 }); // JOB-432 (Q4-60)
    const sheet = btn.closest('[role="dialog"], [role="alertdialog"]') as HTMLElement;
    await waitFor(() => expect(sheet.textContent ?? "").toMatch(/\$90/));
    expect(toasts.filter((t) => /create payment/.test(t))).toEqual([]);
    fireEvent.pointerDown(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(toasts.some((t) => /^success:Job cancelled/.test(t))).toBe(true));
    await waitFor(() => expect(screen.getByRole("region", { name: "Job page preview controls" }).textContent ?? "").toMatch(/Preview: Late cancel by poster ·/), { timeout: 10000 });
    expect(leaked()).toEqual([]);
  }, 30000);

  it("the Helpr's own Cancel job finishes and the page moves to Late cancel by Helpr", async () => {
    renderPreview("cancel_sheet", "helpr");
    const sheet = await waitFor(() => {
      const d = screen.queryAllByRole("alertdialog").concat(screen.queryAllByRole("dialog")).find((x) => /Cancel this job\?/.test(x.textContent ?? ""));
      expect(d).toBeTruthy();
      return d as HTMLElement;
    }, { timeout: 10000 });
    const confirm = Array.from(sheet.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Cancel job") as HTMLButtonElement;
    fireEvent.pointerDown(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(screen.getByRole("region", { name: "Job page preview controls" }).textContent ?? "").toMatch(/Preview: Late cancel by Helpr ·/), { timeout: 10000 });
    expect(toasts.some((t) => /Job cancelled/.test(t)), JSON.stringify(toasts)).toBe(true);
    expect(leaked()).toEqual([]);
  }, 30000);

  // Audit 1102e: on a phone the open dock covered the first screen's bottom controls, and the collapsed pill sat over
  // the page title at the top.
  it("on a phone the dock starts as the small Preview button, in the bottom corner", async () => {
    const wide = window.innerWidth;
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 375 });
    try {
      renderPreview("hired", "poster");
      await screen.findAllByText(previewSample("hired", "poster").job.title, undefined, { timeout: 10000 });
      const dock = screen.getByRole("region", { name: "Job page preview controls" });
      expect(dock.hasAttribute("data-preview-collapsed")).toBe(true);
      expect(dock.className).toMatch(/\bbottom-/);
      expect(dock.className).not.toMatch(/\btop-/);
      fireEvent.click(screen.getByRole("button", { name: "Preview" }));
      expect(screen.getByRole("radiogroup", { name: "Stage" })).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "innerWidth", { configurable: true, value: wide });
    }
  }, 30000);

  it("no realtime channel subscribes while the preview is open (every stage the page opens one on), and the client gets its own back after", async () => {
    const client = supabase as unknown as { channel: (...a: unknown[]) => unknown };
    const realChannel = client.channel;
    const subscribed: string[] = [];
    // Underneath the preview: any channel the real client would make, and whether it subscribes.
    client.channel = (name: unknown) => {
      const ch = { on: () => ch, subscribe: () => { subscribed.push(String(name)); return ch; }, unsubscribe: async () => "ok", send: async () => "ok", track: async () => "ok", untrack: async () => "ok", presenceState: () => ({}), teardown: () => undefined, topic: String(name) };
      return ch;
    };
    try {
      for (const [stage, viewer] of [["working", "poster"], ["working", "helpr"], ["posted", "poster"], ["crew", "helpr"]] as const) {
        const r = renderPreview(stage, viewer);
        await screen.findAllByText(previewSample(stage, viewer).job.title, undefined, { timeout: 10000 });
        // A probe the page could make: answered by the inert channel, never the client's own.
        (supabase.channel(`probe-${stage}`) as unknown as { subscribe: () => unknown }).subscribe();
        await new Promise((res) => setTimeout(res, 50));
        r.unmount();
      }
      expect(subscribed).toEqual([]);
      expect(client.channel).not.toBe(realChannel);
    } finally {
      client.channel = realChannel;
    }
  }, 60000);

  // JOB-578 (audit 12-21): the hire and pay stages. Each draws the one thing it is named for.
  it("Finish accepting: the Helpr's kept offer asks them to finish", async () => {
    const own = previewSample("helpr_finish_accepting", "helpr").ownProfile;
    expect(own).toMatchObject({ idv_status: null, stripe_payouts_enabled: false });
    me.profile = { user_id: "11111111-1111-4111-8111-111111111111", ...own };
    renderPreview("helpr_finish_accepting", "helpr");
    expect((await screen.findAllByText(/finish accepting/i, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
  }, 30000);

  it("New date asked: the other side can accept it, on the poster's booked card and the Helpr's Working card", async () => {
    for (const viewer of ["poster", "helpr"] as const) {
      const r = renderPreview("reschedule_asked", viewer);
      expect(await screen.findByText(/asked to move this/i, undefined, { timeout: 10000 })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /^accept/i })).toBeInTheDocument();
      r.unmount();
    }
  }, 40000);

  it("Paid, money on its way: the Helpr's job says how much left for their bank", async () => {
    renderPreview("paid_payout_on_way", "helpr");
    expect((await screen.findAllByText(/\$107\.30/, undefined, { timeout: 10000 })).length).toBeGreaterThan(0);
  }, 30000);

  it("the viewer's own profile reads as the stage says, over the real row, and as it is on every other stage", async () => {
    const mine = "11111111-1111-4111-8111-111111111111";
    const row = { user_id: mine, idv_status: "verified", full_name: "Admin" };
    const under = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      await under(input, init);
      const url = input instanceof Request ? input.url : String(input);
      return new Response(JSON.stringify(url.includes("/profiles") ? [row] : []), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const read = async () => (await (await globalThis.fetch(`${SUPABASE}/rest/v1/profiles?select=*&user_id=eq.${mine}`)).json()) as Array<Record<string, unknown>>;
    const r = renderPreview("poster_id_before_offer", "poster");
    await screen.findAllByText(previewSample("poster_id_before_offer", "poster").job.title, undefined, { timeout: 10000 });
    expect((await read())[0]).toMatchObject({ full_name: "Admin", idv_status: null, is_seed: false });
    expect(identityCheckOn()).toBe(true);
    r.unmount();
    expect(identityCheckOn()).toBe(false);
    renderPreview("posted", "poster");
    await screen.findAllByText(previewSample("posted", "poster").job.title, undefined, { timeout: 10000 });
    expect((await read())[0]).toEqual(row);
    expect(identityCheckOn()).toBe(false);
  }, 40000);

  it("is behind the same admin gate as /admin, in its own lazy chunk", () => {
    const app = blankComments(readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8"));
    const routes = app.split("\n").filter((l) => l.includes('path="/admin'));
    expect(routes.length).toBeGreaterThan(1);
    const preview = routes.find((l) => l.includes('path="/admin/preview/job"'));
    expect(preview).toContain("<ProtectedRoute><AdminRoute><AdminJobPreview /></AdminRoute></ProtectedRoute>");
    expect(app).toMatch(/const AdminJobPreview = lazy\(\(\) => import\("\.\/pages\/admin\/preview\/JobPreviewPage"\)\)/);
  });
});
