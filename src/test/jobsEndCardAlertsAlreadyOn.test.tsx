/**
 * Walk 12-1, jobs-helpr #12: the end of the Jobs list offered "Turn on alerts" to a member whose job alerts were
 * already on (the feed passed onAlerts with no condition), and under a search it still said "That's every open
 * job for now." The button now hides once the member's saved row says job alerts and push are on, and a narrowed
 * list takes the shared line. Never hidden on a guess: signed out, loading, a failed read and no row keep it.
 *
 * @mutate src/components/dashboard/JobsEndCard.tsx |   const alertsOn = o.signedIn && o.prefs?.job_matches === true && o.prefs?.push_enabled === true; |   const alertsOn = false;
 * @mutate src/components/dashboard/JobsEndCard.tsx |   const title = o.narrowed |   const title = false
 * @mutate src/components/dashboard/JobsEndCard.tsx |  void onAlerts().then(() => qc.invalidateQueries({ queryKey: alertsKey(userId) })); |  void onAlerts();
 * D-053 (owner 12-22): the member's list ends as quietly as the signed-out one.
 * @mutate src/components/dashboard/JobsEndCard.tsx | <GuestAlertsButton onNotify={alerts} /> | <><p>Check back soon.</p><GuestAlertsButton onNotify={alerts} /></>
 * @mutate src/components/dashboard/BrowseTasksFeed.tsx |               narrowed={filters.activeFilterCount - (nearby ? 1 : 0) > 0} |               narrowed={false}
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { MemoryRouter } from "react-router-dom";
import { resolve } from "node:path";

const read = vi.hoisted(() => ({ row: null as unknown, error: null as unknown, calls: 0 }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            read.calls += 1;
            return { data: read.row, error: read.error };
          },
        }),
      }),
    }),
  },
}));

import { JobsEndCard, jobsEndCardSays } from "@/components/dashboard/JobsEndCard";

afterEach(() => {
  cleanup();
  read.row = null;
  read.error = null;
  read.calls = 0;
});

const src = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const show = (props: Partial<Parameters<typeof JobsEndCard>[0]> = {}) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onAlerts = vi.fn(async () => {});
  render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <JobsEndCard userId="u1" nearby={false} narrowed={false} onAlerts={onAlerts} {...props} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return onAlerts;
};

describe("the Jobs end card when alerts are already on", () => {
  it("hides Turn on alerts once the saved row says job alerts and push are on", async () => {
    read.row = { job_matches: true, push_enabled: true };
    show();
    // The saved row was read AND the button went: never a pass on a card that has not asked yet.
    await waitFor(() => {
      expect(read.calls).toBe(1);
      expect(screen.queryByRole("button", { name: /Get job alerts/ })).toBeNull();
    });
    expect(screen.getByText("That's every open job for now.")).toBeTruthy();
  });

  // D-053 (owner 12-22): one button and nothing around it: no "Check back soon", no second Post a job (it is in the
  // foot row), no line above the button.
  it("ends on one Get job alerts button, like the signed-out list", async () => {
    read.row = { job_matches: false, push_enabled: true };
    show();
    await waitFor(() => expect(read.calls).toBe(1));
    expect(screen.getByTestId("browse-end-card").textContent).toBe("Get job alerts");
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.queryAllByRole("link")).toHaveLength(0);
  });

  it("keeps the way to widen above the button while a distance narrows the list", () => {
    const onWiden = vi.fn();
    show({ userId: undefined, nearby: true, onWiden, widenLabel: "Widen to 25 mi" });
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Widen to 25 mi", "Get job alerts"]);
    fireEvent.click(screen.getByRole("button", { name: "Widen to 25 mi" }));
    expect(onWiden).toHaveBeenCalledTimes(1);
  });

  it("keeps it while job alerts are off, push is off, or there is no saved row", async () => {
    for (const row of [{ job_matches: false, push_enabled: true }, { job_matches: true, push_enabled: false }, null]) {
      read.row = row;
      read.calls = 0;
      show();
      await waitFor(() => expect(read.calls).toBe(1));
      await Promise.resolve();
      expect(screen.getByRole("button", { name: /Get job alerts/ })).toBeTruthy();
      cleanup();
    }
  });

  it("keeps it when the read fails, and signed out asks nothing", async () => {
    read.error = { message: "boom" };
    show();
    await waitFor(() => expect(read.calls).toBe(1));
    expect(screen.getByRole("button", { name: /Get job alerts/ })).toBeTruthy();
    cleanup();
    read.calls = 0;
    show({ userId: undefined });
    expect(screen.getByRole("button", { name: /Get job alerts/ })).toBeTruthy();
    expect(read.calls).toBe(0);
  });

  it("the tap runs the alerts handler, then asks again so the button goes", async () => {
    read.row = { job_matches: false, push_enabled: true };
    const onAlerts = show();
    await waitFor(() => expect(read.calls).toBe(1));
    read.row = { job_matches: true, push_enabled: true };
    fireEvent.click(screen.getByRole("button", { name: /Get job alerts/ }));
    expect(onAlerts).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(read.calls).toBe(2);
      expect(screen.queryByRole("button", { name: /Get job alerts/ })).toBeNull();
    });
  });
});

describe("the Jobs end line under a search or filter", () => {
  it("a narrowed list never says 'every open job'", () => {
    expect(jobsEndCardSays({ nearby: false, narrowed: true, signedIn: true, prefs: null }).title).toMatch(/^That's everything (for now|nearby)\.$/);
    expect(jobsEndCardSays({ nearby: true, narrowed: true, signedIn: true, prefs: null }).title).toMatch(/^That's everything (for now|nearby)\.$/);
    expect(jobsEndCardSays({ nearby: false, narrowed: false, signedIn: true, prefs: null }).title).toBe("That's every open job for now.");
    expect(jobsEndCardSays({ nearby: true, narrowed: false, signedIn: true, prefs: null }).title).toBe("That's every open job near you.");
  });

  it("renders the shared line when narrowed", async () => {
    read.row = { job_matches: true, push_enabled: true };
    show({ narrowed: true });
    await waitFor(() => expect(screen.getByText("That's everything for now.")).toBeTruthy());
    expect(screen.queryByText("That's every open job for now.")).toBeNull();
  });

  it("the feed hands over its real filter count (a distance alone is not narrowed) and no bare end card", () => {
    const feed = src("src/components/dashboard/BrowseTasksFeed.tsx");
    expect(feed).toContain("              narrowed={filters.activeFilterCount - (nearby ? 1 : 0) > 0}");
    expect(feed).not.toContain("<BrowseEndCard");
    expect(feed).not.toContain("onAlerts={() => void notifyWhenWorkLands()}");
  });
});
