// @mutate src/components/support/BugReportAttachments.tsx | {PLAIN_LABEL[i.label] ? wl(PLAIN_KEY[i.label], PLAIN_LABEL[i.label]) : i.label}</dt> | {i.label}</dt>
// @mutate src/components/support/SupportForm.tsx | findSupportTopic(searchParams.get("topic"))?.key ?? (inTab ? "message" : ""); | (inTab ? "message" : "");
// @mutate src/components/support/SupportForm.tsx | {bugContext && <BugReportAttachments context={bugContext} />} | {null}
// @mutate src/components/support/SupportForm.tsx | bugContext ? withBugReport(text, bugContext, room) : text.slice(0, room) | text.slice(0, room)
// @mutate src/components/support/SupportForm.tsx | {canAttach && <SupportScreenshotField shot={shot} />} | {null}
// @mutate src/components/profile/profileLanding/useProfileLandingDerived.tsx | href: "/profile?tab=support&topic=report" }, | href: "/profile?tab=support" },
/*
 * Q1028 (owner, 2026-10-07): "Report a bug" on the Profile menu opens the
 * in-app support form on "Something's not working", shows what gets attached
 * BEFORE sending, and sends exactly that with the report.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { cleanup, render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const sent = vi.hoisted(() => ({ bodies: [] as Record<string, unknown>[], uploads: [] as string[] }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u-1" }, isReady: true }) }));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => ({ data: { full_name: "Lucy Malveaux", email: "lucy@bayoumail.net" }, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/components/help/HelpEntry", () => ({ HelpEntry: () => null })); // Its top bar's Help needs the app's providers.
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (name: string, opts: { body: Record<string, unknown> }) => {
        if (name === "contact-support") sent.bodies.push(opts.body);
        return { data: { success: true }, error: null };
      },
    },
    storage: {
      from: () => ({
        upload: async (path: string) => {
          sent.uploads.push(path);
          return { data: { path }, error: null };
        },
      }),
    },
  },
}));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn(), hapticSuccess: vi.fn(), hapticMedium: vi.fn() }));

import { SupportInline } from "@/components/profile/SupportInline";
import { _resetBugReportContext, noteRecentError, noteScreen } from "@/lib/bugReportContext";

beforeEach(() => {
  sent.bodies = [];
  sent.uploads = [];
  _resetBugReportContext();
});

function renderAt(url: string) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[url]}>
        <SupportInline onBack={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Report a bug: the in-app support form (Q1028)", () => {
  it("?topic=report opens on \"Something's not working\" and lists what gets attached", () => {
    noteScreen("/jobs/abc", "", "Fence repair · Helpr");
    renderAt("/profile?tab=support&topic=report");
    expect(screen.getAllByText("Something's not working").length).toBeGreaterThan(0);
    // F043 (owner UI audit 11-09): folded behind a plain summary, with plain labels; still exactly what is sent.
    expect(screen.getByText("What we'll send with your report")).toBeTruthy();
    expect(screen.getByText("Page you were on")).toBeTruthy();
    expect(screen.getByText("App version")).toBeTruthy();
    expect(screen.queryByText("App build")).toBeNull();
    expect(screen.queryByText("Route")).toBeNull();
    expect(screen.getByText("Fence repair · Helpr")).toBeTruthy();
    expect(screen.getByText("/jobs/abc")).toBeTruthy();
  });

  it("another topic attaches nothing", () => {
    renderAt("/profile?tab=support");
    expect(screen.queryByText("What we'll send with your report")).toBeNull();
  });

  it("sends the shown context with the report", async () => {
    noteScreen("/home", "", "Home · Helpr");
    noteRecentError("TypeError: cannot read job", new Date("2026-10-07T05:10:00Z"));
    renderAt("/profile?tab=support&topic=report");
    fireEvent.change(screen.getByLabelText(/What went wrong\?/), { target: { value: "Save did nothing on the job card." } });
    fireEvent.submit(screen.getByLabelText(/What went wrong\?/).closest("form")!);
    await waitFor(() => expect(sent.bodies).toHaveLength(1));
    expect(sent.bodies[0].topic).toBe("report");
    const description = String(sent.bodies[0].message);
    expect(description.startsWith("Save did nothing on the job card.\n\n--- Attached automatically ---")).toBe(true);
    expect(description).toContain("Screen: Home · Helpr");
    expect(description).toContain("Route: /home");
    expect(description).toContain("2026-10-07T05:10:00.000Z TypeError: cannot read job");
  });

  it("FTU-1539: a bug report takes a screenshot and names it in the message; no other topic asks for one", async () => {
    renderAt("/profile?tab=support");
    expect(document.querySelector("[data-support-screenshot]")).toBeNull();
    cleanup();
    renderAt("/profile?tab=support&topic=report");
    const input = document.querySelector<HTMLInputElement>('[data-support-screenshot] input[type="file"]')!;
    fireEvent.change(input, { target: { files: [new File(["x"], "broken.png", { type: "image/png" })] } });
    fireEvent.change(screen.getByLabelText(/What went wrong\?/), { target: { value: "Save did nothing on the job card." } });
    fireEvent.submit(screen.getByLabelText(/What went wrong\?/).closest("form")!);
    await waitFor(() => expect(sent.bodies).toHaveLength(1));
    expect(sent.uploads).toHaveLength(1);
    expect(sent.uploads[0]).toMatch(/^u-1\//);
    expect(String(sent.bodies[0].message)).toContain(sent.uploads[0]);
  });

  it("the Profile menu's \"Report a bug\" row opens exactly that form", () => {
    const src = readFileSync(join(__dirname, "profileLanding", "useProfileLandingDerived.tsx"), "utf8");
    expect(src).toMatch(/label: REPORT_BUG_TITLE[^\n]*href: "\/profile\?tab=support&topic=report" \}/);
    const help = readFileSync(join(__dirname, "..", "..", "pages", "info", "HelpCenter.tsx"), "utf8");
    // F232 (audit 11-10): a full-width outline Button wrapping the link, not a small text link.
    expect(help).toMatch(/<Button asChild variant="outline" size="md" className="w-full">\s*<Link to="\/support\?topic=report" data-help-report-bug="">(?:Report a bug|\{wl\("fd\.help\.reportBug", "Report a bug"\)\})<\/Link>/);
  });
});
