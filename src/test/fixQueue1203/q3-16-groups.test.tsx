/**
 * Fix queue 1203, packet Q3-16, V-358 review (visual audit 12-3): the Notifications page ran about seven phone screens
 * of open switches. Each group (Messages, Jobs, Money, Account, News, Job reminders, Declutter, Shops) now has a header
 * button that says "All on" or "2 off" and folds the group's rows away. On a phone the groups start folded so a member
 * can jump to the part they care about; on a wide screen, or when a link opens the page at one spot (?show=), they
 * start open. The summary line waits for the member's settings.
 *
 * Red before: on caad1e67a1 every test here fails but the "summary waits" one (the screen already showed its
 * placeholder until the settings loaded; the `loaded &&` is belt and braces, see its comment).
 *
 * @mutate src/components/notificationPreferences/NotificationGroupSection.tsx |   const [open, setOpen] = useState(groupsStartOpen); |   const [open, setOpen] = useState(true);
 * @mutate src/components/notificationPreferences/NotificationGroupSection.tsx |       <div id={bodyId} hidden={!open}> |       <div id={bodyId}>
 * @mutate src/components/notificationPreferences/groupStatus.ts |   keys.filter((k) => defaultPrefs[k] === true && !shownOn(k)).length; |   0;
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";
import { declutterRows, defaultPrefs, rows, shopsRows } from "@/components/notificationPreferences/constants";
import { switchKeys, turnedOffCount } from "@/components/notificationPreferences/groupStatus";
import type { Prefs } from "@/components/notificationPreferences/types";

vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
let FEATURES: Record<string, boolean> = {};
vi.mock("@/hooks/useFeature", () => ({ useFeature: (key: string) => FEATURES[key] === true }));

let PREFS_ROW: Record<string, unknown> = {};
let releases: (() => void)[] = [];
const release = () => { for (const r of releases.splice(0)) r(); };
let HOLD = false;
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () =>
            HOLD
              ? new Promise((r) => { releases.push(() => r({ data: PREFS_ROW, error: null })); })
              : Promise.resolve({ data: PREFS_ROW, error: null }),
          then: (r: (v: unknown) => void) => r({ count: 0, data: null, error: null }),
        }),
        order: async () => ({ data: [], error: null }),
      }),
      upsert: async () => ({ error: null }),
    }),
    rpc: async () => ({ data: [], error: null }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));

import NotificationPreferences from "@/components/NotificationPreferences";

const ROOT = resolve(__dirname, "../../..");
const baseRow = { user_id: "u1", push_enabled: true, quiet_start: null, quiet_end: null };
const realMatchMedia = window.matchMedia;
/** A phone: `(max-width: 767px)` matches. */
function asPhone(phone: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: phone && query.includes("max-width: 767px"),
    media: query, onchange: null,
    addListener: () => {}, removeListener: () => {}, addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}
const header = (group: string) => {
  const btn = document.querySelector<HTMLButtonElement>(`[data-notification-group="${group}"]`);
  if (!btn) throw new Error(`no header for ${group}`);
  return btn;
};
const body = (group: string) => {
  const id = header(group).getAttribute("aria-controls");
  const el = id ? document.getElementById(id) : null;
  if (!el) throw new Error(`no body for ${group}`);
  return el;
};

afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  window.history.replaceState(null, "", "/");
  FEATURES = {};
  HOLD = false;
  releases = [];
  __resetLangForTests();
});

describe("Q3-16 V-358 review: the summary waits for the settings", () => {
  it("V-358: no summary while the settings are still loading; once in, it counts the one switch turned off", async () => {
    HOLD = true;
    PREFS_ROW = { ...baseRow, reviews: false };
    render(<NotificationPreferences />);
    await waitFor(() => expect(releases.length).toBeGreaterThan(0));
    expect(screen.queryByTestId("notif-summary")).toBeNull();
    release();
    const line = await screen.findByTestId("notif-summary");
    expect(line.textContent).toContain("You turned off 1 alert below.");
  });

  it("V-358: the summary line is drawn only once loaded (source)", () => {
    const code = blankComments(readFileSync(resolve(ROOT, "src/components/NotificationPreferences.tsx"), "utf8"));
    expect(code).toContain("{!loadFailed && loaded && <NotificationSummary");
  });
});

describe("Q3-16 V-358 review: each group folds and says how many are off", () => {
  it("V-358: turnedOffCount counts a group's switches that start on and are off now", () => {
    const jobs = rows.filter((r) => r.group === "Jobs");
    expect(jobs.length).toBeGreaterThan(4);
    expect(turnedOffCount(switchKeys(jobs), (k) => defaultPrefs[k] === true)).toBe(0);
    const off: Prefs = { ...defaultPrefs, job_matches: false, email_job_matches: false, email_quote_reminders: false };
    expect(turnedOffCount(switchKeys(jobs), (k) => off[k] === true)).toBe(2);
    expect(turnedOffCount(switchKeys(jobs, ["email_quote_reminders"]), (k) => off[k] === true)).toBe(3);
    // Helpr on the way by email starts off for everyone, so it is never counted.
    const transit: Prefs = { ...defaultPrefs, email_transit_updates: false };
    expect(turnedOffCount(switchKeys(jobs), (k) => transit[k] === true)).toBe(0);
  });

  it("V-358: on a phone every group starts folded, its header says All on or 2 off, and a tap opens it", async () => {
    asPhone(true);
    FEATURES = { declutter: true, shops: true };
    PREFS_ROW = {
      ...baseRow, job_matches: false, email_job_matches: false,
      ...Object.fromEntries([...declutterRows, ...shopsRows].flatMap((r) => [[r.key, true], [r.emailKey, true]])),
    };
    render(<NotificationPreferences />);
    await waitFor(() => expect(header("Jobs")).toBeTruthy());
    for (const g of ["Messages", "Jobs", "Money", "Account", "News"]) {
      expect(header(g).getAttribute("aria-expanded"), g).toBe("false");
      expect(body(g).hidden, g).toBe(true);
    }
    expect(header("Jobs").textContent).toContain("2 off");
    expect(header("Money").textContent).toContain("All on");
    // The rows are folded away, not removed: nothing a member set is lost.
    expect(screen.getByLabelText("New job alerts push").getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("switch", { name: "New job alerts push" })).toBeNull();
    fireEvent.click(header("Jobs"));
    expect(header("Jobs").getAttribute("aria-expanded")).toBe("true");
    expect(within(body("Jobs")).getByRole("switch", { name: "New job alerts push" })).toBeTruthy();
    // The other groups stay folded.
    expect(header("Money").getAttribute("aria-expanded")).toBe("false");
    // Declutter and Shops fold too.
    await waitFor(() => expect(header("declutter").getAttribute("aria-expanded")).toBe("false"));
    expect(header("shops").getAttribute("aria-expanded")).toBe("false");
    expect(header("declutter").textContent).toContain("All on");
  });

  it("V-358: on a wide screen every group starts open", async () => {
    asPhone(false);
    PREFS_ROW = { ...baseRow };
    render(<NotificationPreferences />);
    await waitFor(() => expect(header("Jobs")).toBeTruthy());
    for (const g of ["Messages", "Jobs", "Money", "Account", "News"]) {
      expect(header(g).getAttribute("aria-expanded"), g).toBe("true");
      expect(body(g).hidden, g).toBe(false);
    }
    expect(within(body("Jobs")).getByRole("switch", { name: "New job alerts push" })).toBeTruthy();
  });

  it("V-358: a link that opens the page at one spot (?show=) opens the groups on a phone", async () => {
    asPhone(true);
    window.history.replaceState(null, "", "/profile?tab=notifications&show=job-alerts");
    PREFS_ROW = { ...baseRow };
    render(<NotificationPreferences />);
    await waitFor(() => expect(header("Jobs")).toBeTruthy());
    expect(header("Jobs").getAttribute("aria-expanded")).toBe("true");
  });

  it("V-358: the header words are in English and Spanish, with no AI tells", async () => {
    const keys = ["np.grp.allOn", "np.grp.oneOff", "np.grp.off"] as const;
    for (const k of keys) {
      expect(enNotifPrefs[k], k).toBeTruthy();
      expect((esNotifPrefs as Record<string, string>)[k], k).toBeTruthy();
      expect(enNotifPrefs[k]).not.toMatch(/—|!/);
    }
    expect(enNotifPrefs["np.grp.off"]).toContain("{n}");
    expect((esNotifPrefs as Record<string, string>)["np.grp.off"]).toContain("{n}");
    asPhone(true);
    PREFS_ROW = { ...baseRow, reviews: false };
    setLang("es");
    await ensureLangLoaded();
    render(<NotificationPreferences />);
    await waitFor(() => expect(header("Account")).toBeTruthy());
    expect(header("Account").textContent).toContain("1 apagada");
    expect(header("Money").textContent).toContain("Todas encendidas");
  });
});
