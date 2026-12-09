/**
 * Fix queue 1203, Q4-51 FTU-0146: the web header's Log in and Join come back to the job or item the guest was reading
 * (a returning member who logged in from the header landed on /home and lost it). Other pages keep the plain links.
 *
 * @mutate src/components/Navbar.tsx |                 to={guestBack ? loginUrlFor(guestBack) : "/login"} |                 to="/login"
 * @mutate src/components/Navbar.tsx |                 to={guestBack ? signupUrlFor(guestBack) : "/signup"} |                 to="/signup"
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: false, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null }) }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ isReady: true }) }));
vi.mock("@/components/landing/useSectionsOpen", () => ({ useSectionsOpen: () => ({ open: new Set(["declutter"]), settled: true }) }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({ select: () => ({ then: (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r) }) }),
    rpc: async () => ({ data: [], error: null }),
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }), getSession: async () => ({ data: { session: null }, error: null }) },
  },
}));

import Navbar from "@/components/Navbar";

const JOB = "/jobs/3f0c9a4e-0000-4000-8000-000000000000";
const mount = (at: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[at]}><Navbar /></MemoryRouter></QueryClientProvider>);
};
const hrefOf = (re: RegExp) => [...document.querySelectorAll("a")].find((a) => re.test(a.textContent ?? ""))?.getAttribute("href");

afterEach(cleanup);

describe("FTU-0146: the header's Log in and Join keep the page", () => {
  it("FTU-0146: on a shared job, Log in comes back to it (as an apply) and Join carries it", () => {
    mount(JOB);
    expect(hrefOf(/^Log in$/)).toBe(`/login?redirect=${encodeURIComponent(JOB)}&reason=apply`);
    expect(hrefOf(/Join free/)).toBe(`/signup?redirect=${encodeURIComponent(JOB)}`);
  });
  it("FTU-0146: on a Declutter item both carry the item", () => {
    mount("/declutter/item/abc123");
    expect(hrefOf(/^Log in$/)).toBe(`/login?redirect=${encodeURIComponent("/declutter/item/abc123")}`);
    expect(hrefOf(/Join free/)).toBe(`/signup?redirect=${encodeURIComponent("/declutter/item/abc123")}`);
  });
  it("FTU-0146: on a page that is not content (the landing) they stay plain", () => {
    mount("/");
    expect(hrefOf(/^Log in$/)).toBe("/login");
    expect(hrefOf(/Join free/)).toBe("/signup");
  });
});
