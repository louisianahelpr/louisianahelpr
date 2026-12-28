/**
 * Fix queue 12-03, packet Q5-156 (Admin: AdminRoute, ban review, ban evasion, marketing, stage previews, dashboard,
 * admin sign-out, guest support reply). One test per finding, each named with its id.
 *
 * @mutate src/components/AdminRoute.tsx | w("adm.gate.loadFail", "We couldn’t open this page.") | w("adm.gate.loadFail", "We couldn’t check your admin role.")
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join } from "node:path";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { DashboardStats } from "@/components/admin/dashboard/types";

const ROOT = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(ROOT, p), "utf8");

// ── shared mocks ───────────────────────────────────────────────────────────
const hookState: { adminStatus: "admin" | "not_admin" | "unknown" } = { adminStatus: "unknown" };
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({
    user: { id: "u1" },
    profile: null,
    isAdmin: hookState.adminStatus === "admin",
    adminStatus: hookState.adminStatus,
    isLoading: false,
    isError: false,
    refresh: vi.fn().mockResolvedValue(undefined),
  }),
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/pages/info/NotFound", () => ({ default: () => <h1 data-testid="not-found-stub">Page not found</h1> }));

const MATCH_USER = "bbbbbbbb-1111-4000-8000-0000000000bb";
const REVIEW_USER = "aaaaaaaa-0000-4000-8000-0000000000aa";
vi.mock("@/components/admin/seedRows", async (orig) => ({
  ...(await orig<typeof import("@/components/admin/seedRows")>()),
  withoutTestPeople: async <T,>(rows: T[]) => rows,
  fetchSeedUserIds: async () => new Set<string>(),
}));
vi.mock("@/integrations/supabase/client", () => {
  const chainFor = (table: string) => {
    const result =
      table === "ban_evasion_matches"
        ? { data: [{ id: "n1", user_id: MATCH_USER, matched_on: "phone_near", original_ban_status: "banned", original_reason: "Harassment", original_recorded_at: null, created_at: "2026-10-05T20:00:00Z" }], error: null }
        : table === "profiles"
          ? { data: [{ user_id: MATCH_USER, full_name: "Casey Match", email: "casey@example.test" }], error: null }
          : { data: [], error: null };
    const chain: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order"]) chain[k] = () => chain;
    chain.in = () => (table === "profiles" ? Promise.resolve(result) : chain);
    chain.limit = async () => result;
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => chainFor(table),
      rpc: async (fn: string) =>
        fn === "admin_stalled_job_queue"
          ? {
              data: [
                {
                  job_id: "6f1c3d12-0a4c-4f2f-9f2d-5c1f0b8a7e21", title: "Haul off storm debris", customer_id: null, helper_id: null,
                  budget: 240, date_needed: "2024-11-20", start_time: "09:00:00", estimated_hours: 3,
                  status: "in_progress", payment_status: "escrow",
                  first_sent_at: "2026-11-21T14:00:00Z", second_sent_at: null, escalated_at: null, resolved_at: null,
                },
              ],
              error: null,
            }
          : fn === "admin_ban_settlement_reviews"
          ? {
              data: [
                {
                  review_id: "r1",
                  user_id: REVIEW_USER,
                  email: "pat@example.test",
                  full_name: "Pat Evader",
                  ban_status: "permanently_banned",
                  matched_on: "card",
                  created_at: "2026-10-05T20:00:00Z",
                  matches: [],
                  jobs: [{ id: "j1", title: "Moving help", status: "in_progress", payment_status: "escrow", role: "helpr" }],
                },
              ],
              error: null,
            }
          : { data: null, error: null },
      functions: { invoke: vi.fn() },
    },
  };
});

import AdminRoute from "@/components/AdminRoute";
import AdminStalledJobs from "@/components/admin/AdminStalledJobs";
import { AdminBanEvasionReview } from "@/components/admin/AdminBanEvasionReview";
import AdminMarketing from "@/components/admin/AdminMarketing";
import { DashboardHome } from "@/components/admin/dashboard/DashboardHome";

beforeEach(() => {
  hookState.adminStatus = "unknown";
});

describe("Q5-156", () => {
  it("FTU-1140: a role lookup that fails says the page could not open, never 'your admin role', and offers Home", () => {
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminRoute><div>ADMIN CONSOLE</div></AdminRoute>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("We couldn’t open this page.")).toBeInTheDocument();
    expect(screen.getByText("Check your connection and try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Go to Home" })).toBeInTheDocument();
    expect(screen.queryByText(/admin role/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Go to dashboard/)).not.toBeInTheDocument();
    expect(screen.queryByText("ADMIN CONSOLE")).not.toBeInTheDocument();
  });

  it("FTU-1140: a confirmed non-admin gets the 404 page in place, never a silent bounce to /home", async () => {
    hookState.adminStatus = "not_admin";
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <Routes>
          <Route path="/admin" element={<AdminRoute><div>ADMIN CONSOLE</div></AdminRoute>} />
          <Route path="/home" element={<div>HOME SCREEN</div>} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByTestId("not-found-stub")).toBeInTheDocument();
    expect(screen.queryByText("HOME SCREEN")).not.toBeInTheDocument();
    expect(screen.queryByText("ADMIN CONSOLE")).not.toBeInTheDocument();
  });

  it("FTU-1140: the failed-lookup card a member can see has Spanish for its title, body and Home button", () => {
    const en = read("src/lib/i18n/enPublic.ts");
    const es = read("src/lib/i18n/esPublic.ts");
    for (const key of ["adm.gate.loadFail", "adm.gate.body", "adm.gate.retry", "adm.gate.retrying", "adm.gate.home"]) {
      expect(en, key).toContain(`"${key}":`);
      expect(es, key).toContain(`"${key}":`);
    }
    const route = read("src/components/AdminRoute.tsx");
    expect(route).toContain('w("adm.gate.loadFail", "We couldn’t open this page.")');
    expect(route).toContain('w("adm.gate.body", "Check your connection and try again.")');
    expect(route).toContain('w("adm.gate.home", "Go to Home")');
    expect(route).not.toMatch(/<Navigate to="\/home"/);
  });

  it("FTU-1671: Stuck jobs rows say Money held and In progress, never the raw slugs", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AdminStalledJobs />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const line = await screen.findByText(/\$240 held/);
    expect(line.textContent).toContain("Money held");
    expect(line.textContent).toContain("In progress");
    expect(line.textContent).not.toMatch(/escrow|in_progress/);
  });

  it("FTU-1671: ban evasion rows name and link the account and use plain words, not raw slugs", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <AdminBanEvasionReview />
      </QueryClientProvider>,
    );
    const review = await screen.findByTestId("ban-settlement-review");
    expect(within(review).getByText("Same card")).toBeInTheDocument();
    expect(within(review).queryByText(/Matched on card/)).not.toBeInTheDocument();
    expect(review.textContent).toMatch(/they are the Helpr, in progress, money held/);
    expect(review.textContent).not.toMatch(/in_progress|escrow/);
    expect(within(review).getByRole("link", { name: "Pat Evader" }).getAttribute("href")).toBe(`/admin?view=people&user=${REVIEW_USER}`);

    const match = await screen.findByTestId("ban-evasion-name-match");
    const link = await within(match).findByRole("link", { name: "Casey Match" });
    expect(link.getAttribute("href")).toBe(`/admin?view=people&user=${MATCH_USER}`);
    expect(within(match).getByText("casey@example.test")).toBeInTheDocument();
    expect(match.textContent).not.toContain(MATCH_USER);
  });

  it("FTU-1670 FTU-1675: admin card titles are sentence case, and the ban review subtitle names no-shows in plain words", () => {
    const titles: Array<[string, string, string]> = [
      ["src/components/admin/AdminBanReview.tsx", 'title="Pending ban reviews"', "Pending Ban Reviews"],
      ["src/components/admin/AdminIDVReview.tsx", 'title="Pending identity reviews"', "Pending Identity Reviews"],
      ["src/components/admin/AdminCredentialQueue.tsx", 'title="Pending credentials"', "Pending Credentials"],
      ["src/components/admin/AdminExceptionQueue.tsx", 'title="Open exceptions"', "Open Exceptions"],
      ["src/components/admin/AdminPayoutBatches.tsx", 'title="Payout queue"', "Payout Queue"],
      ["src/components/admin/AdminStalledJobs.tsx", 'title="Jobs awaiting a decision"', "Jobs Awaiting a Decision"],
      ["src/components/admin/adminNavGroups.tsx", 'label: "Stuck jobs"', "Stuck Jobs"],
      ["src/pages/admin/Admin.tsx", 'stalled: "Stuck jobs"', '"Stuck Jobs"'],
    ];
    for (const [file, now, old] of titles) {
      const src = read(file);
      expect(src, file).toContain(now);
      expect(src, file).not.toContain(old === '"Stuck Jobs"' ? old : `"${old}"`);
    }
    const ban = read("src/components/admin/AdminBanReview.tsx");
    expect(ban).toContain(
      'subtitle="Accounts our automatic rules paused: flagged messages, late cancellations, dropped jobs or no-show reports. Each is restricted for 7 days; nothing is permanent until you decide."',
    );
    expect(ban).not.toMatch(/subtitle="[^"]*consequence ladder/);
  });

  it("FTU-1670: no AdminCard title in src/components/admin has a second word in capitals (names and acronyms allowed)", () => {
    // Names and acronyms that stay capitalized mid-title.
    const NAMES = new Set(["Helpr", "Helprs", "Declutter", "Shops", "Stripe", "Sentry", "Homes", "Android", "Louisiana"]);
    const isAcronym = (w: string) => /^[A-Z][A-Z0-9]+s?$/.test(w);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const f of readdirSync(join(ROOT, dir))) {
        const rel = `${dir}/${f}`;
        if (statSync(join(ROOT, rel)).isDirectory()) walk(rel);
        else if (rel.endsWith(".tsx") && !/\.test\.tsx$/.test(rel)) files.push(rel);
      }
    };
    walk("src/components/admin");

    // The opening <AdminCard ...> tag, braces balanced so `>` inside a JSX title doesn't end it early.
    const openingTags = (src: string): string[] => {
      const tags: string[] = [];
      const re = /<AdminCard\b/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) {
        let depth = 0;
        let end = m.index;
        for (; end < src.length; end++) {
          const c = src[end];
          if (c === "{") depth++;
          else if (c === "}") depth--;
          else if (c === ">" && depth === 0) break;
        }
        tags.push(src.slice(m.index, end));
      }
      return tags;
    };
    // Every piece of literal text a title can show: a plain string, string literals in a ternary, JSX text.
    const titleTexts = (tag: string): string[] => {
      const at = tag.search(/\btitle=/);
      if (at < 0) return [];
      const rest = tag.slice(at + "title=".length);
      if (rest.startsWith('"')) return [rest.slice(1, rest.indexOf('"', 1))];
      let depth = 0;
      let end = 0;
      for (; end < rest.length; end++) {
        if (rest[end] === "{") depth++;
        else if (rest[end] === "}" && --depth === 0) break;
      }
      const expr = rest.slice(1, end).replace(/\$\{[^}]*\}/g, "x");
      const texts: string[] = [];
      for (const s of expr.matchAll(/"([^"]*)"|`([^`]*)`/g)) texts.push(s[1] ?? s[2]);
      for (const s of expr.matchAll(/>([^<>{}]+)</g)) texts.push(s[1]);
      return texts.filter((t) => !/^(flex|w-|h-|text-)/.test(t.trim()) && !/className/.test(t));
    };

    const offenders: string[] = [];
    let seen = 0;
    for (const file of files) {
      for (const tag of openingTags(read(file))) {
        for (const text of titleTexts(tag)) {
          seen++;
          const words = text.replace(/&amp;/g, "and").trim().split(/[\s:,]+/).filter(Boolean);
          words.slice(1).forEach((w) => {
            const word = w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, "");
            if (/^[A-Z]/.test(word) && !NAMES.has(word) && !isAcronym(word)) offenders.push(`${file}: "${text.trim()}"`);
          });
        }
      }
    }
    expect(seen).toBeGreaterThan(60);
    expect([...new Set(offenders)]).toEqual([]);
  });

  it("FTU-1672: the audience line names the real filter, and the composer writes plain text with a live preview", () => {
    render(<QueryClientProvider client={new QueryClient()}><AdminMarketing /></QueryClientProvider>);
    expect(screen.getByText("Goes to members who confirmed their email, said yes to promotional email and haven't turned it off.")).toBeInTheDocument();
    expect(screen.queryByText(/approved users/)).not.toBeInTheDocument();
    expect(screen.queryByText("HTML body")).not.toBeInTheDocument();

    const box = screen.getByLabelText("Message") as HTMLTextAreaElement;
    expect(box.id).toBe("plain");
    fireEvent.change(box, { target: { value: "Hi {{name}},\n\nNew jobs <today>." } });
    const preview = screen.getByTestId("marketing-preview") as HTMLIFrameElement;
    expect(preview.getAttribute("sandbox")).toBe("");
    expect(preview.getAttribute("srcdoc")).toBe("<p>Hi Sam,</p>\n<p>New jobs &lt;today&gt;.</p>");

    fireEvent.click(screen.getByRole("button", { name: "HTML" }));
    expect((screen.getByLabelText("Message") as HTMLTextAreaElement).id).toBe("html");
  });

  it("FTU-1666: the onboarding preview entry says it starts after sign-up", () => {
    const src = read("src/components/admin/AdminStagePreviews.tsx");
    expect(src).toContain('title: "After sign-up: Terms and profile"');
    expect(src).not.toContain('title: "Sign-up", body: "Each sign-up step a new member walks through."');
  });

  it("FTU-1677: Priority Alerts show Stuck jobs and Ban reviews, and disputes are 'Open disputes' in both places", () => {
    const stats: DashboardStats = {
      totalUsers: 0, activeJobs: 0, completedJobs: 0, totalRevenue: 0, totalFees: 0, lateCancellationRevenue: 0,
      newUsersInRange: 0, newUsersPrev: 0, revenueInRange: 0, revenuePrev: 0, completedJobsInRange: 0, completedJobsPrev: 0,
      feesThisQuarter: 0, newUsersSeries: [], revenueSeries: [], completedJobsSeries: [], activeJobsSeries: [],
      openReports: 0, supportTickets: 0, disputedJobs: 2,
    };
    const onNavigate = vi.fn();
    render(
      <MemoryRouter>
        <DashboardHome
          stats={stats}
          statsLoading={false}
          onNavigate={onNavigate}
          dateRange="7d"
          setDateRange={() => {}}
          customDays={7}
          setCustomDays={() => {}}
          rangeLabel="last 7d"
          prevLabel="prior 7d"
          standing="attention"
          seriousAlerts={0}
          stuckJobs={3}
          banReviews={1}
          payoutsOnHold={2}
          idReviews={4}
        />
      </MemoryRouter>,
    );
    expect(screen.getAllByText(/Open disputes/).length).toBe(2);
    expect(screen.queryByText(/Active disputes|Pending Disputes/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Stuck jobs, money held"));
    expect(onNavigate).toHaveBeenLastCalledWith("stalled");
    fireEvent.click(screen.getByText("Ban reviews"));
    expect(onNavigate).toHaveBeenLastCalledWith("banreview");
    fireEvent.click(screen.getByText("Payouts on hold"));
    expect(onNavigate).toHaveBeenLastCalledWith("payouts");
    fireEvent.click(screen.getByText("ID reviews waiting"));
    expect(onNavigate).toHaveBeenLastCalledWith("idvreview");
    const admin = read("src/pages/admin/Admin.tsx");
    expect(admin).toContain("stuckJobs={openQueues.stalled ?? 0}");
    expect(admin).toContain("banReviews={openQueues.banreview ?? 0}");
  });

  it("FTU-1667: the admin Log out confirm is the member app's own dialog", () => {
    const src = read("src/pages/admin/AdminFrame.tsx");
    expect(src).toMatch(/<LogOutConfirmDialog\s/);
    expect(src).not.toContain("Your posts and messages stay safe.");
    expect(src).not.toMatch(/<SignOutConfirmDialog\s/);
  });

  it("FTU-0968 FTU-1556: the guest reply's 'Write back to us' opens the form with the topic already picked", () => {
    const src = read("supabase/functions/admin-support-reply/index.ts");
    expect(src).toContain("`${appUrl}/support?topic=message&subject=${encodeURIComponent(`Follow-up on ticket ${supportTicketRef(reportId)}`)}`");
    const topics = read("src/lib/supportTopics.ts");
    expect(topics).toContain('key: "message"');
  });
});
