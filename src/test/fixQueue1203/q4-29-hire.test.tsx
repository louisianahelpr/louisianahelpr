/**
 * Fix queue 12-03, packet Q4-29, FTU-0201 (the rest of the packet: q4-29.test.tsx, q4-29-offline.test.tsx, q4-29-webpush.test.ts).
 *
 * FTU-0201: a guest's "Hire me" on /u/<handle> put a sign-up form in front of the offer form, while Find a Helpr's
 * "Offer a job" lets a guest start the post (owner 11-20) and sign up at its last step. Now a guest's tap asks
 * rpc_hire_target_by_handle (guests allowed since 20261209122721) and opens /post-job?offerTo=<id> like a member's.
 * While the server still answers not_signed_in (before that migration is live) the guest signs up first, as before.
 * Behaviour (real Postgres): src/test/pglite/hireTargetGuests.pglite.mjs (GREEN; NEW_MIGRATION=skip is RED).
 *
 * @mutate src/pages/u/PublicProfilePage.tsx | <Button type="button" size="phoneSm" className="btn-grad-primary w-full rounded-full max-lg:order-1 max-lg:w-auto max-lg:flex-1" disabled={busy} onClick={() => void hire()}> | <Button type="button" size="phoneSm" className="btn-grad-primary w-full rounded-full max-lg:order-1 max-lg:w-auto max-lg:flex-1" disabled={busy} onClick={() => navigate(hireGuestHref(handle))}>
 * @mutate src/pages/u/PublicProfilePage.tsx |     else if (!signedIn && r.signIn) navigate(hireGuestHref(handle)); |     else if (false) navigate(hireGuestHref(handle));
 * @mutate supabase/migrations/20261209122721_hire_target_by_handle_guests.sql | GRANT EXECUTE ON FUNCTION public.rpc_hire_target_by_handle(text) TO anon, authenticated, service_role; | GRANT EXECUTE ON FUNCTION public.rpc_hire_target_by_handle(text) TO authenticated, service_role;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { blankSqlComments } from "../helpers/blankNonCode";

const rpc = vi.fn();
const toastError = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/components/AppPage", () => ({ default: ({ children }: { children: ReactNode }) => <main>{children}</main> }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, ready: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ profile: null }) }));
vi.mock("@/lib/nativeShare", () => ({ shareNative: vi.fn(async () => "shared") }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));

const { default: PublicProfilePage } = await import("@/pages/u/PublicProfilePage");

const HELPR = "3f2a1b0c-1111-4222-8333-444455556666";
const PAGE = {
  handle: "eli-b", name: "Eli B.", photo_url: null, member_since: "2025-03-01T12:00:00Z",
  stats: { review_count: 2, avg_rating: 4.5 }, listings: [], jobs: [],
  helpr: { jobs_done: 2, categories: ["moving"], reviews: [] }, wanted: [],
};

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

const show = (path: string) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/u/:handle" element={<><PublicProfilePage /><Where /></>} />
          <Route path="/post-job" element={<Where />} />
          <Route path="/signup" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const answer = (hire: { data?: unknown; error?: unknown }) =>
  rpc.mockImplementation(async (name: string) =>
    name === "public_profile_by_handle" ? { data: PAGE, error: null } : { data: hire.data ?? null, error: hire.error ?? null });

beforeEach(() => {
  rpc.mockReset();
  toastError.mockReset();
});

describe("FTU-0201: a guest's Hire me starts the offer like Find a Helpr's Offer a job", () => {
  it("FTU-0201 a guest's tap opens Post a job with the offer to that Helpr set, no sign-up screen first", async () => {
    answer({ data: HELPR });
    show("/u/eli-b");
    fireEvent.click(await screen.findByRole("button", { name: "Hire me" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/post-job?offerTo=${HELPR}`));
    expect(rpc).toHaveBeenCalledWith("rpc_hire_target_by_handle", { p_handle: "eli-b" });
  });

  it("FTU-0201 while the server still refuses a guest (not_signed_in), the guest signs up first and comes back", async () => {
    answer({ error: { message: "not_signed_in", code: "42501" } });
    show("/u/eli-b");
    fireEvent.click(await screen.findByRole("button", { name: "Hire me" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toBe(`/signup?redirect=${encodeURIComponent("/u/eli-b?hire=1")}`));
    expect(toastError).not.toHaveBeenCalled();
  });

  it("FTU-0201 the newest rpc_hire_target_by_handle lets a guest call it and no longer refuses one", () => {
    const dir = resolve(import.meta.dirname, "../../../supabase/migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    const defining = files.filter((f) =>
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.rpc_hire_target_by_handle\s*\(/i.test(blankSqlComments(readFileSync(resolve(dir, f), "utf8"))),
    );
    expect(defining.length).toBeGreaterThan(1);
    const newest = blankSqlComments(readFileSync(resolve(dir, defining[defining.length - 1]), "utf8"));
    expect(newest).not.toMatch(/'not_signed_in'/);
    expect(newest).toMatch(/GRANT EXECUTE ON FUNCTION public\.rpc_hire_target_by_handle\(text\) TO [^;]*\banon\b/);
    expect(newest).not.toMatch(/REVOKE[^;]*rpc_hire_target_by_handle[^;]*FROM[^;]*\banon\b/);
    // Every signed-in refusal stays.
    for (const code of ["account_restricted", "hire_unavailable", "hire_self"]) expect(newest).toContain(`'${code}'`);
  });
});
