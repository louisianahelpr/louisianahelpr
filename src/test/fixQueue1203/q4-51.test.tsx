/**
 * Fix queue 1203, Q4-51 (everything else: the app bundle, shop routes, names, the update screen, Home with Jobs hidden,
 * header sign-in, the offline banner, poster quick replies, the 911 line). The dock (FTU-0169) is q4-51-dock.test.tsx
 * and the web header (FTU-0146) also has q4-51-navbar.test.tsx.
 *
 * @mutate vite.config.ts |         for (const dir of APP_DROPPED_GUIDE_DIRS) rmSync | //
 * @mutate scripts/lib/appGuidePhotos.mjs | "gift-guides/og-wide", "gift-guides/deals"] | "gift-guides/og-wide"]
 * @mutate src/App.tsx | <ProtectedRoute><ShopEditPage /></ProtectedRoute> | <ProtectedRoute fullProfile><ShopEditPage /></ProtectedRoute>
 * @mutate src/pages/shops/ShopDashboardPage.tsx |       <FullProfileGate>\n | \n
 * @mutate src/components/FullProfileGate.tsx |     !isProfileComplete(profile, user) && |     false &&
 * @mutate src/components/DesktopTopNav.tsx | {wordInLang("nav.you", "You")}\n | {wordInLang("acct.profile", "Profile")}\n
 * @mutate src/components/ForceUpdateScreen.tsx |   const supportUrl = `https://www.louisianahelpr.com/support?topic=other&subject=${supportSubject}`; |   const supportUrl = `mailto:admin@louisianahelpr.com?subject=${supportSubject}`;
 * @mutate src/pages/home/homeDashboard/GetStartedGuide.tsx |     .filter((p) => jobsOpen \|\| (p !== "earn" && p !== "hire")) |     .filter(() => true)
 * @mutate src/pages/home/homeDashboard/ComingUpCta.tsx |       {jobs && ( |       {(
 * @mutate src/pages/home/HomeDashboard.tsx | <NearYouBlock userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen} | <NearYouBlock userId={user?.id} sell={sellOpen}
 * @mutate src/components/OfflineBanner.tsx | bg-[hsl(var(--burnt-sienna))] | bg-[hsl(var(--burnt-sienna)/0.80)]
 * @mutate src/components/QuickReplies.tsx | ? otherIsHired && (jobStatus === "accepted" \|\| jobStatus === "in_progress") ? posterReplies : posterRepliesPreHire | ? posterReplies
 * @mutate src/components/ReportDialog.tsx |             {DANGER_REASONS.includes(reason) && <DangerCallLine />} | {null}
 * @mutate src/components/support/SupportForm.tsx | draft.topic === "report_someone" && <DangerCallLine />} | null}
 * @mutate src/lib/jobIntent.ts |     /^\/declutter\/item\/[^/]+/.test(pathname) \|\| | false \|\|
 * @mutate src/components/sections/AppTopBar.tsx | <GuestAuthActions to={signupUrlFor(routeAt.pathname + routeAt.search)} /> | <GuestAuthActions to="/signup" />
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { readdirSync } from "../helpers/trackedFiles";
import { join, relative, resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (p: string) => blankComments(readFileSync(join(ROOT, p), "utf8"));

const versionCheck = vi.hoisted(() => ({
  value: { status: "blocked", reason: "build", installedBuild: 5906, requiredBuild: 6000 } as Record<string, unknown>,
}));
vi.mock("@/hooks/useVersionCheck", () => ({ useVersionCheck: () => versionCheck.value }));
const opened = vi.hoisted(() => ({ urls: [] as string[] }));
vi.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: async (url: string) => { opened.urls.push(url); } }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gate: (_k: string, f: () => void) => f, gatedProps: () => ({}) }) }));
vi.mock("@/integrations/supabase/client", () => {
  const chain = () => {
    const self: Record<string, unknown> = {};
    self.select = () => self;
    self.single = () => self;
    self.then = (res: (v: unknown) => void) => res({ data: { id: "0a1b2c3d-0000-0000-0000-000000000000" }, error: null });
    return self;
  };
  return { supabase: { auth: { getUser: async () => ({ data: { user: { id: "me" } } }) }, from: () => ({ insert: () => chain() }) } };
});
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/haptics", () => ({ hapticMedium: vi.fn(), hapticSuccess: vi.fn(), hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const gateAccount = vi.hoisted(() => ({ profile: {} as Record<string, unknown> }));
vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: { id: "u1", email_confirmed_at: "2026-01-01T00:00:00Z", app_metadata: { provider: "email" } }, profile: gateAccount.profile, isLoading: false }),
}));

import { MemoryRouter, Route, Routes, useSearchParams } from "react-router-dom";
import { FullProfileGate } from "@/components/FullProfileGate";
import { APP_DROPPED_GUIDE_DIRS, APP_GUIDE_PHOTO_MODULE_RE, absoluteGuidePhotos } from "../../../scripts/lib/appGuidePhotos.mjs";
import { ForceUpdateWatch } from "@/components/ForceUpdateScreen";
import { guideSteps } from "@/pages/home/homeDashboard/GetStartedGuide";
import { ComingUpCta } from "@/pages/home/homeDashboard/ComingUpCta";
import { QuickReplies } from "@/components/QuickReplies";
import ReportDialog from "@/components/ReportDialog";
import { guestReturnPath } from "@/lib/jobIntent";
import { enScreens } from "@/lib/i18n/enScreens";
import { es } from "@/lib/i18n/es";

afterEach(cleanup);

function NextParam() {
  const [params] = useSearchParams();
  return <p data-testid="next">{params.get("next")}</p>;
}

/** Every file under src that names a guide photo by a site-relative path in one of the folders the app leaves out. */
function relativePhotoModules(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    // Dirent types, not a stat per path: no check-then-read window (CodeQL js/file-system-race).
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = entry.name;
      const p = join(dir, name);
      if (entry.isDirectory()) walk(p);
      else if (/\.(json|ts|tsx|mjs)$/.test(name) && !/\.test\.tsx?$/.test(name) && !p.includes(`${join("src", "test")}`)) {
        if (/["'`]\/gift-guides\/(cutouts|og-wide|og|deals)\//.test(readFileSync(p, "utf8"))) out.push(p);
      }
    }
  };
  walk(join(ROOT, "src"));
  return out;
}

describe("FTU-1577: the app bundle leaves out the guide photo folders and reads them from the site", () => {
  it("FTU-1577: the iOS build removes cutouts, og, og-wide and deals from dist", () => {
    expect([...APP_DROPPED_GUIDE_DIRS].sort()).toEqual(["gift-guides/cutouts", "gift-guides/deals", "gift-guides/og", "gift-guides/og-wide"]);
    const vite = code("vite.config.ts");
    const plugin = vite.slice(vite.indexOf('name: "ios-drop-ota-release"'));
    expect(plugin.indexOf("for (const dir of APP_DROPPED_GUIDE_DIRS) rmSync")).toBeGreaterThan(-1);
    expect(vite).toMatch(/isCapacitorBuild && \{\s*name: "ios-guide-photos-from-site"/);
  });

  it("FTU-1577: every bundled module naming one of those photos is rewritten to the live site", () => {
    const files = relativePhotoModules();
    expect(files.length).toBeGreaterThan(2); // giftGuideDeals.json/.mjs, giftGuideStorePhotos.ts, the search index (12-09)
    for (const f of files) {
      expect(APP_GUIDE_PHOTO_MODULE_RE.test(f), relative(ROOT, f)).toBe(true);
      const out = absoluteGuidePhotos(readFileSync(f, "utf8"));
      expect(/["'`]\/gift-guides\/(cutouts|og-wide|og|deals)\//.test(out), relative(ROOT, f)).toBe(false);
    }
    expect(absoluteGuidePhotos('{"image":"/gift-guides/cutouts/a.webp"}')).toBe('{"image":"https://www.louisianahelpr.com/gift-guides/cutouts/a.webp"}');
    expect(absoluteGuidePhotos('"/gift-guides/bluey.json"')).toBe('"/gift-guides/bluey.json"');
  });
});

describe("FTU-0886: a closed Shops shows Coming soon before any profile form", () => {
  it("FTU-0886: /shops/mine and /shops/dashboard ask the full profile only inside ShopsGate", () => {
    const app = code("src/App.tsx");
    expect(app).toContain('<Route path="/shops/mine" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><ShopEditPage /></ProtectedRoute>)}');
    expect(app).toContain('<Route path="/shops/dashboard" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><ShopDashboardPage /></ProtectedRoute>)}');
    for (const f of ["src/pages/shops/ShopEditPage.tsx", "src/pages/shops/ShopDashboardPage.tsx"]) {
      const page = code(f);
      const gate = page.indexOf("<ShopsGate");
      const full = page.indexOf("<FullProfileGate>");
      expect(gate, f).toBeGreaterThan(-1);
      expect(full, f).toBeGreaterThan(gate);
      expect(full, f).toBeLessThan(page.indexOf("</ShopsGate>"));
    }
  });

  it("FTU-0886: past ShopsGate, a member with no name still goes to the profile form, carrying the page", () => {
    gateAccount.profile = { full_name: "", is_legacy_user: false };
    render(<MemoryRouter initialEntries={["/shops/mine"]}><Routes>
      <Route path="/shops/mine" element={<FullProfileGate><p>shop form</p></FullProfileGate>} />
      <Route path="/complete-profile" element={<NextParam />} />
    </Routes></MemoryRouter>);
    expect(screen.queryByText("shop form")).toBeNull();
    expect(screen.getByTestId("next").textContent).toBe("/shops/mine");
  });
});

describe("FTU-0171: /profile has one name, You", () => {
  it("FTU-0171: the desktop avatar menu and both avatar buttons say You", () => {
    const top = code("src/components/DesktopTopNav.tsx");
    expect(top).not.toMatch(/"acct\.profile"|"nav\.profile"/);
    expect(top.match(/wordInLang\("nav\.you", "You"\)/g)?.length).toBe(2);
    const bar = code("src/components/sections/AppTopBar.tsx");
    expect(bar).not.toContain('tr("nav.profile")');
    expect(bar).toContain('tr("nav.you")');
  });
});

describe("FTU-1624 FTU-1138: the forced-update screen's way to a person works in the app", () => {
  it("FTU-1624 FTU-1138: a full-size Contact support button opens the support form; no mailto; the build line says it is for support", async () => {
    opened.urls = [];
    const onBlocked = vi.fn();
    render(<ForceUpdateWatch onBlocked={onBlocked} />);
    expect(onBlocked).toHaveBeenLastCalledWith(true); // ForceUpdateGate unmounts the app on this
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
    const button = screen.getByRole("button", { name: "Contact support" });
    expect(button.className.split(/\s+/)).toEqual(expect.arrayContaining(["h-11", "w-full"]));
    fireEvent.click(button);
    await waitFor(() => expect(opened.urls.length).toBe(1));
    expect(opened.urls[0].startsWith("https://www.louisianahelpr.com/support?topic=other&subject=")).toBe(true);
    expect(decodeURIComponent(opened.urls[0])).toContain("build 5906, needs 6000");
    expect(screen.getByText(/^For support: /)).toBeTruthy();
    expect(screen.getByText("admin@louisianahelpr.com").tagName).toBe("SPAN");
    expect(screen.getByRole("heading").textContent).toBe("Update Louisiana Helpr to continue");
  });
});

describe("FTU-0104: a hidden Jobs leaves Home", () => {
  it("FTU-0104: Get started has no apply, post or alerts steps when Jobs is hidden", () => {
    expect(guideSteps([], true, true, false, { jobsOpen: false })).toEqual(["list", "photo"]);
    expect(guideSteps(["earn", "hire", "sell"], true, true, false, { jobsOpen: false })).toEqual(["list", "photo"]);
    expect(guideSteps([], false, true, false, { jobsOpen: false })).toEqual(["photo"]);
    // Jobs shown: unchanged.
    expect(guideSteps([], true, true)).toEqual(["apply", "skills", "list", "post", "photo", "alerts"]);
  });

  it("FTU-0104: Coming up offers no Post a job or Find work when Jobs is hidden", () => {
    const { unmount } = render(<MemoryRouter><ComingUpCta sell jobs={false} /></MemoryRouter>);
    expect(document.querySelector("[data-coming-up-post]")).toBeNull();
    expect(document.querySelector("[data-coming-up-find]")).toBeNull();
    expect(document.querySelector("[data-coming-up-sell]")).not.toBeNull();
    unmount();
    render(<MemoryRouter><ComingUpCta /></MemoryRouter>);
    expect(document.querySelector("[data-coming-up-post]")).not.toBeNull();
  });

  it("FTU-0104: Home reads a hidden Jobs and passes it to every job block", () => {
    const home = code("src/pages/home/HomeDashboard.tsx");
    expect(home).toContain('jobsOpen = visible.some((v) => v.key === "jobs");');
    for (const use of ["jobsOpen={jobsOpen} hasPhoto=", "<NewMemberHome userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen}", "<extras.ComingUpCta sell={sellOpen} jobs={jobsOpen} />", "<NearYouBlock userId={user?.id} sell={sellOpen} jobsOpen={jobsOpen}", "{jobsOpen && firstJob?.isNew"]) {
      expect(home, use).toContain(use);
    }
    const blocks = code("src/pages/home/homeDashboard/NewMemberHome.tsx");
    expect(blocks.match(/useJobsNearYou\(jobsOpen\)/g)?.length).toBe(2);
    expect(blocks.match(/\{jobsOpen && <JobsNearYouList/g)?.length).toBe(2);
  });
});

describe("FTU-1129 FTU-0181: the offline banner is readable and says sends fail", () => {
  it("FTU-1129 FTU-0181: solid sienna, 13px medium text, and the new words in English and Spanish", () => {
    const banner = code("src/components/OfflineBanner.tsx");
    expect(banner).toContain("bg-[hsl(var(--burnt-sienna))]");
    expect(banner).not.toContain("burnt-sienna)/0.8");
    expect(banner).toContain('"text-ds-13 font-medium py-2');
    expect(banner).not.toContain("text-ds-11 font-normal");
    expect(banner).toContain('wordInLang("offline.banner",');
    expect(enScreens["offline.banner"]).toBe("You’re offline. Anything you send or post won’t go through until you reconnect.");
    expect(es["offline.banner"]).toBe("Sin conexión. Lo que envíe o publique no se mandará hasta que se reconecte.");
  });
});

describe("FTU-0463: the poster's door and address replies are for the hired Helpr only", () => {
  const labels = () => screen.getAllByRole("button").map((b) => b.textContent?.trim());
  it("FTU-0463: an applicant's thread has no Door's unlocked or Address details", () => {
    render(<QuickReplies onSelect={() => {}} audience="poster" jobStatus="open" otherIsHired={false} />);
    expect(labels()).not.toContain("Door's unlocked");
    expect(labels()).not.toContain("Address details");
    expect(labels()).toEqual(expect.arrayContaining(["When can you start?", "Quick question", "Sounds good"]));
  });
  it("FTU-0463: hired but the job is done or cancelled, still none; hired and booked, both show", () => {
    const { unmount } = render(<QuickReplies onSelect={() => {}} audience="poster" jobStatus="completed" otherIsHired />);
    expect(labels()).not.toContain("Door's unlocked");
    unmount();
    render(<QuickReplies onSelect={() => {}} audience="poster" jobStatus="accepted" otherIsHired />);
    expect(labels()).toEqual(expect.arrayContaining(["Door's unlocked", "Address details"]));
  });
  it("FTU-0463: the chat passes who is hired from the conversation", () => {
    expect(code("src/components/messages/chatView/ChatComposer.tsx")).toContain("otherIsHired={!!activeConvo.otherIsHiredHelper}");
    const load = code("src/pages/messages/messagesData/loadConversations.ts");
    expect(load).toContain("otherIsHiredHelper: v.otherUserId !== null && jobMap.get(v.jobId)?.helper_id === v.otherUserId");
    expect(load).toContain("otherIsHiredHelper: !counterpartyDeleted");
  });
});

describe("FTU-0930: a report about feeling unsafe says to call 911, and the receipt's follow-up works in the app", () => {
  it("FTU-0930: a threat reason shows the 911 line; a non-threat reason does not", () => {
    render(<MemoryRouter><ReportDialog open onClose={() => {}} reportedType="user" reportedId="u1" /></MemoryRouter>);
    expect(document.querySelector("[data-danger-911]")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Spam or scam/ }));
    expect(document.querySelector("[data-danger-911]")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /Unsafe or threatening behavior/ }));
    const line = document.querySelector("[data-danger-911]");
    expect(line?.textContent).toBe("In danger right now? Call 911 first.");
    expect(line?.querySelector("a")?.getAttribute("href")).toBe("tel:911");
  });

  it("FTU-0930: the receipt links to the support form for this case, never a mailto", async () => {
    render(<MemoryRouter><ReportDialog open onClose={() => {}} reportedType="user" reportedId="u1" /></MemoryRouter>);
    fireEvent.click(screen.getAllByRole("radio")[0]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Kept messaging me after I said no." } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    const more = await screen.findByRole("link", { name: "Add more to this report" });
    expect(more.getAttribute("href")).toBe("/support?topic=report_someone&subject=Case%20HLP-0A1B2C3D");
    expect(document.querySelector('a[href^="mailto:"]')).toBeNull();
  });

  it("FTU-0930: Help's Report someone topic shows the 911 line", () => {
    expect(code("src/components/support/SupportForm.tsx")).toContain('draft.topic === "report_someone" && <DangerCallLine />}');
    expect(es["safety.call911First"]).toBe("Llame al 911 primero.");
  });
});

describe("FTU-0146: the header's Log in and Join come back to the page", () => {
  it("FTU-0146: guestReturnPath names the content pages and nothing else", () => {
    const id = "3f0c9a4e-0000-4000-8000-000000000000";
    expect(guestReturnPath(`/jobs/${id}`, "")).toBe(`/jobs/${id}`);
    expect(guestReturnPath("/declutter/item/abc", "?from=fb")).toBe("/declutter/item/abc?from=fb");
    expect(guestReturnPath("/browse", "?job=1")).toBe("/browse?job=1");
    expect(guestReturnPath("/helprs", "")).toBe("/helprs");
    expect(guestReturnPath("/browse", "")).toBeNull();
    expect(guestReturnPath("/", "")).toBeNull();
    expect(guestReturnPath("/login", "")).toBeNull();
  });
  it("FTU-0146: the app bar's Join carries the page, and the dead onLogIn props are gone", () => {
    expect(code("src/components/sections/AppTopBar.tsx")).toContain("<GuestAuthActions to={signupUrlFor(routeAt.pathname + routeAt.search)} />");
    for (const f of ["src/components/dashboard/GuestJobPage.tsx", "src/components/dashboard/GuestJobPreview.tsx", "src/pages/jobs/JobDetail.tsx", "src/pages/home/DashboardGuest.tsx"]) {
      expect(code(f), f).not.toContain("onLogIn");
    }
  });
});
