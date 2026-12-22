/**
 * Fix queue 12-03, packet Q3-08, review round: the Browse subtitle for a member new to Jobs or Declutter (FTU-0167
 * part 4) and the Help panel's failure toast in Spanish (FTU-0928).
 *
 * @mutate src/components/sections/SectionNewcomerLine.tsx |   if (!userId \|\| used !== false) return null; |   if (!userId) return null;
 * @mutate src/components/sections/sectionUsed.ts |           supabase.from("declutter_orders").select("id", head).eq("buyer_id", userId), |           supabase.from("declutter_items").select("id", head).eq("seller_id", userId),
 * @mutate src/components/sections/AppTopBar.tsx | />\n    {subtitle} | />
 * @mutate src/pages/jobs/JobsSection.tsx |  mine={mine} subtitle={newcomer} /> |  mine={mine} />
 * @mutate src/components/declutter/DeclutterBrowseView.tsx |  subtitle={newcomer} globalSearch | globalSearch
 * @mutate src/components/help/HelpEntry.tsx | toast.error(wordInLang("acct.help.openFailed", "Help didn’t open. Tap Help to try again.")) | toast.error("Help didn’t open. Tap Help to try again.")
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";

const st = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  counts: {} as Record<string, number>,
  failTable: null as string | null,
  asked: [] as string[],
  toasts: [] as string[],
}));

vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: st.user, profile: null, isAdmin: false }) }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (m: string) => st.toasts.push(m), success: vi.fn(), info: vi.fn() }) }));
vi.mock("@/lib/loadModule", async (orig) => ({ ...(await orig<object>()), loadModule: () => Promise.resolve(null) }));
vi.mock("@/integrations/supabase/client", () => {
  const read = (table: string) => {
    st.asked.push(table);
    const failed = st.failTable === table;
    const result = { count: failed ? null : (st.counts[table] ?? 0), error: failed ? { message: "boom" } : null, status: failed ? 500 : 200, data: null };
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "or"]) q[m] = () => q;
    q.then = (ok: (v: typeof result) => unknown, bad?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, bad);
    return q;
  };
  return { supabase: { from: read } };
});

import SectionNewcomerLine from "@/components/sections/SectionNewcomerLine";
import { HelpEntry } from "@/components/help/HelpEntry";
import { enCreateSheets } from "@/lib/i18n/enCreateSheets";
import { esCreateSheets } from "@/lib/i18n/esCreateSheets";

const code = (p: string) => blankComments(readFileSync(resolve(process.cwd(), p), "utf8"));

function wrap(ui: ReactNode, path = "/jobs") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const line = (section: string) => document.querySelector(`[data-section-subtitle="${section}"]`);

beforeEach(() => {
  st.user = { id: "u1" };
  st.counts = {};
  st.failTable = null;
  st.asked = [];
  st.toasts = [];
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
});

describe("Q3-08 review", () => {
  it("FTU-0167: a member with no jobs or applications sees what Jobs is under the title, in text-ds-13 muted", async () => {
    wrap(<SectionNewcomerLine section="jobs" />);
    await waitFor(() => expect(line("jobs")).not.toBeNull());
    expect(line("jobs")!.textContent).toBe(enCreateSheets["cz.inv.jobs"]);
    expect(line("jobs")!.className).toBe("text-ds-13 text-muted-foreground");
    expect(st.asked.sort()).toEqual(["applications", "jobs"]);
  });

  it("FTU-0167: the line goes once the member has used the section (a job, an application, a listing or an order)", async () => {
    for (const [section, table] of [["jobs", "jobs"], ["jobs", "applications"], ["declutter", "declutter_items"], ["declutter", "declutter_orders"]] as const) {
      st.counts = { [table]: 1 };
      st.asked = [];
      wrap(<SectionNewcomerLine section={section} />);
      await waitFor(() => expect(st.asked).toContain(table));
      await new Promise((r) => setTimeout(r, 20));
      expect(line(section), `${section} with a row in ${table}`).toBeNull();
      cleanup();
    }
  });

  it("FTU-0167: hidden for a guest and on a failed read; Spanish reads the Create sheet's own Spanish", async () => {
    st.user = null;
    wrap(<SectionNewcomerLine section="declutter" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(line("declutter")).toBeNull();
    expect(st.asked).toEqual([]);
    cleanup();

    st.user = { id: "u1" };
    st.failTable = "declutter_orders";
    wrap(<SectionNewcomerLine section="declutter" />);
    await waitFor(() => expect(st.asked).toContain("declutter_orders"));
    await new Promise((r) => setTimeout(r, 20));
    expect(line("declutter")).toBeNull();
    cleanup();

    st.failTable = null;
    setLang("es");
    await ensureLangLoaded();
    wrap(<SectionNewcomerLine section="declutter" />);
    await waitFor(() => expect(line("declutter")?.textContent).toBe(esCreateSheets["cz.inv.declutter"]));
  });

  it("FTU-0167: the top bar draws the subtitle under its row, and only Jobs and Declutter Browse pass it", () => {
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).toMatch(/subtitle\?: ReactNode;/);
    expect(bar).toMatch(/\n {4}\/>\n {4}\{subtitle\}\n {4}<\/>/);
    const frame = code("src/components/sections/SectionScreen.tsx");
    expect(frame.match(/subtitle=\{subtitle\}/g)?.length).toBe(2);
    const jobs = code("src/pages/jobs/JobsSection.tsx");
    expect(jobs).toContain('const newcomer = tab === "browse" ? <SectionNewcomerSubtitle section="jobs" /> : undefined;');
    expect(jobs.match(/subtitle=\{newcomer\}/g)?.length).toBe(2);
    const decl = code("src/components/declutter/DeclutterBrowseView.tsx");
    // D-050: a member's first visit has DeclutterMemberIntro's one line, not a second one here. FTUD-158: a Spanish guest gets a plain line saying what Declutter is.
    expect(decl).toContain('const newcomer = !member && lang === "es" ? <p');
    expect(decl).toMatch(/<SectionScreen section="declutter" title="Declutter" subtitle=\{newcomer\} /);
    // Off first paint: the line, its reads and its words load in their own chunk.
    const lazyFile = code("src/components/sections/sectionNewcomerLazy.tsx");
    expect(lazyFile).toContain('lazy(() => import("./SectionNewcomerLine"))');
    for (const f of ["src/pages/jobs/JobsSection.tsx", "src/components/declutter/DeclutterBrowseView.tsx", "src/components/sections/AppTopBar.tsx", "src/components/sections/SectionScreen.tsx"]) {
      expect(code(f), f).not.toMatch(/from "[^"]*\/(SectionNewcomerLine|sectionUsed)"/);
    }
  });

  it("FTU-0928: when the Help panel cannot load, the toast is English for an English reader", async () => {
    wrap(<HelpEntry />, "/home");
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    await waitFor(() => expect(st.toasts).toEqual(["Help didn’t open. Tap Help to try again."]));
  });

  it("FTU-0928: and Spanish for a Spanish reader", async () => {
    setLang("es");
    await ensureLangLoaded();
    wrap(<HelpEntry />, "/home");
    fireEvent.click(screen.getByRole("button", { name: "Ayuda" }));
    await waitFor(() => expect(st.toasts).toEqual(["La ayuda no se abrió. Toque Ayuda para intentarlo otra vez."]));
  });
});
