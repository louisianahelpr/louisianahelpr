/**
 * GRO-14 (audit 12-27): 92 of the 121 members who applied for work were not on Find a Helpr, because they never picked a
 * skill. After applying they are asked, and only their own tap lists them. The page counts the rest without naming them,
 * and leaves out members with no name on file.
 *
 * @mutate src/components/dashboard/ShowMeForThis.tsx | const [ask] = useState(() => !!profile && !(profile.skills ?? "").trim()); | const [ask] = useState(() => !!profile);
 * @mutate src/components/dashboard/ShowMeForThis.tsx | .or("skills.is.null,skills.eq.") |
 * @mutate src/components/dashboard/ApplicationSentDialog.tsx |       {sent && <ShowMeForThis key={sent.jobId} category={sent.job?.category} />}\n |
 * @mutate src/pages/helprs/findHelprsModel.ts |   return list.filter((h) => !!h.full_name?.trim()); |   return list;
 * @mutate src/pages/helprs/FindHelprs.tsx | full: (res.data ?? []).length >= HELPRS_MAX | full: helprs.length >= HELPRS_MAX
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankComments } from "./helpers/blankNonCode";

const h = vi.hoisted(() => ({
  skills: null as string | null, name: "Ann Lee", wrote: [] as unknown[], only: [] as string[], rows: [{ user_id: "u1" }] as unknown[],
  helprs: [] as unknown[], applied: 0 as number | null, asked: [] as unknown[],
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { user_id: "u1", skills: h.skills, full_name: h.name }, isLoading: false }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => {} }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ update: (v: unknown) => { h.wrote.push(v); return { eq: () => ({ or: (o: string) => { h.only.push(o); return { select: async () => ({ data: h.rows, error: null }) }; } }) }; } }),
    rpc: async (name: string, args: unknown) => {
      if (name === "helprs_applied_count") h.asked.push(args);
      return { data: name === "find_helprs" ? h.helprs : name === "helprs_applied_count" ? h.applied : [], error: null };
    },
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
  },
}));

import { ShowMeForThis } from "@/components/dashboard/ShowMeForThis";
import FindHelprs from "@/pages/helprs/FindHelprs";

const wrap = (ui: React.ReactNode, at = "/") =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>);

beforeEach(() => { h.skills = null; h.name = "Ann Lee"; h.wrote.length = 0; h.only.length = 0; h.rows = [{ user_id: "u1" }]; h.helprs = []; h.applied = 0; h.asked.length = 0; });
afterEach(cleanup);

describe("GRO-14: listed only by their own tap", () => {
  it("asks a member with no skill, says who would see what, and saves that job's kind of work", async () => {
    wrap(<ShowMeForThis category="yard_work" />);
    expect(screen.getByText(/^Show you on Find a Helpr under yard work\?/i).textContent).toMatch(/first name and last initial, photo, town and reviews/);
    expect(h.wrote).toEqual([]); // nothing until the tap
    fireEvent.click(screen.getByRole("button", { name: "Yes, show me" }));
    expect(await screen.findByText(/^You’re on Find a Helpr under yard work\./i)).toBeTruthy();
    expect(h.wrote).toEqual([{ skills: "Yard work" }]);
    expect(h.only).toEqual(["skills.is.null,skills.eq."]);
  });

  it("someone with no name on file is not told they are listed: they are asked for the name", async () => {
    h.name = "";
    wrap(<ShowMeForThis category="yard_work" />);
    fireEvent.click(screen.getByRole("button", { name: "Yes, show me" }));
    expect((await screen.findByRole("link", { name: "Add your name" })).getAttribute("href")).toBe("/profile?tab=profile");
    expect(document.body.textContent).not.toMatch(/You’re on Find a Helpr/);
  });

  it("never asks someone who picked skills, and a write that changed nothing is not called done", async () => {
    h.skills = "Cleaning";
    const { container } = wrap(<ShowMeForThis category="yard_work" />);
    expect(container).toBeEmptyDOMElement();
    cleanup();
    h.skills = "";
    h.rows = [];
    wrap(<ShowMeForThis category="yard_work" />);
    fireEvent.click(screen.getByRole("button", { name: "Yes, show me" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.queryByText(/You’re on Find a Helpr/)).toBeNull();
  });

  it("a job of kind Other names no skill, so it leads to the picker; no kind, nothing", () => {
    wrap(<ShowMeForThis category="other" />);
    expect(screen.getByRole("link", { name: "Pick what you can do" }).getAttribute("href")).toBe("/profile?tab=profile&focus=skills");
    cleanup();
    expect(wrap(<ShowMeForThis category={null} />).container).toBeEmptyDOMElement();
    expect(blankComments(readFileSync("src/components/dashboard/ApplicationSentDialog.tsx", "utf8"))).toContain("<ShowMeForThis key={sent.jobId} category={sent.job?.category} />");
  });
});

describe("GRO-14: Find a Helpr counts the rest without naming them", () => {
  const helpr = (n: number, name: string | null) => ({ user_id: `11111111-2222-4333-8444-5555666677${String(n).padStart(2, "0")}`, full_name: name, avatar_url: null, skills: "Yard work", town: "Lafayette", parish: "Lafayette", is_id_verified: false });

  it("says how many more applied for this kind of work here, by category value and town", async () => {
    h.applied = 8;
    // Nobody listed: 8 neighbors, not "8 more".
    wrap(<FindHelprs />, "/helprs?skill=Yard%20work&town=Lafayette");
    await waitFor(() => expect(document.querySelector("[data-helprs-applied]")?.textContent).toBe("8 neighbors in Lafayette have applied for this kind of work. Post the job and they can apply."));
    cleanup();
    h.asked.length = 0;
    h.helprs = [helpr(1, "Rita T.")];
    wrap(<FindHelprs />, "/helprs?skill=Yard%20work&town=Lafayette");
    await waitFor(() => expect(document.querySelector("[data-helprs-applied]")?.textContent).toBe("8 more neighbors in Lafayette have applied for this kind of work. Post the job and they can apply."));
    expect(h.asked).toEqual([{ p_category: "yard_work", p_town: "Lafayette" }]);
  });

  it("says nothing at 0, leaves out a member with no name, and a full list still reads 30+", async () => {
    h.helprs = [helpr(1, "Rita T."), helpr(2, null), helpr(3, "  ")];
    wrap(<FindHelprs />, "/helprs");
    expect(await screen.findAllByTestId("find-helprs-card")).toHaveLength(1);
    expect(screen.queryByText("A neighbor")).toBeNull();
    expect(document.querySelector("[data-helprs-applied]")).toBeNull();
    cleanup();
    h.helprs = Array.from({ length: 30 }, (_, i) => helpr(i, i === 0 ? null : `Ann ${i}`));
    wrap(<FindHelprs />, "/helprs");
    await waitFor(() => expect(document.querySelector("[data-helprs-count]")?.textContent).toBe("30+ Helprs"));
  });
});
