/**
 * SET-02 / SET-03 (settings audit 12-27).
 * SET-02: one switch wrote the whole row as the page first read it, putting back a choice made on another
 * device or from an email's unsubscribe link. Now a save names only what was pressed, and the page reads again when it
 * comes back into view.
 * SET-03: on a computer, typing 11 in From saved 13:00 after the first digit and locked the box; an emptied box sent "".
 *
 * Red before (origin/main 06372e872f), measured by running this file there: every test here failed.
 *
 * @mutate src/components/NotificationPreferences.tsx | .upsert({ user_id: userId, ...payload }, | .upsert({ user_id: userId, ...prefs, ...payload },
 * @mutate src/components/NotificationPreferences.tsx |   useRereadOnReturn(() => { if (userId && !loadFailed) setLoadAttempt((n) => n + 1); }, saving); | \n
 * @mutate src/components/NotificationPreferences.tsx |       setPrefs((cur) => ({ ...cur, ...before })); |       setPrefs(defaultPrefs);
 * @mutate src/components/notificationPreferences/QuietTimeInput.tsx | window.setTimeout(flush, QUIET_TIME_SAVE_AFTER_MS) | window.setTimeout(flush, 0)
 * @mutate src/components/notificationPreferences/QuietTimeInput.tsx |     if (next) save.current(next); |     if (next !== null) save.current(next);
 * @mutate src/components/declutter/BunchChoices.tsx |     if (!userId \|\| saved.isError) return; |     if (!userId) return;
 * @mutate src/components/declutter/useSellerDefaultsPrefill.ts |     if (!userId \|\| form.free \|\| saved.isError) return; |     if (!userId \|\| form.free) return;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { blankComments } from "@/test/helpers/blankNonCode";
import { defaultPrefs } from "@/components/notificationPreferences/constants";
import { QUIET_TIME_SAVE_AFTER_MS } from "@/components/notificationPreferences/QuietTimeInput";

let stored: Record<string, unknown> = {};
let writes: Record<string, unknown>[] = [];
let failWrite = false;
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ isAdmin: false }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        order: async () => ({ data: [], error: null }),
        eq: () => ({
          maybeSingle: async () => ({ data: { ...stored }, error: null }),
          then: (r: (v: unknown) => void) => r({ count: 0, data: null, error: null }),
        }),
      }),
      upsert: async (payload: Record<string, unknown>) => {
        writes.push(payload);
        if (failWrite) return { error: { message: "no" } };
        stored = { ...stored, ...payload };
        return { error: null };
      },
    }),
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));

const { default: NotificationPreferences } = await import("@/components/NotificationPreferences");

const mount = async () => {
  render(<MemoryRouter><NotificationPreferences /></MemoryRouter>);
  await waitFor(() => expect(screen.getByLabelText("Helpr's progress push")).toBeTruthy());
};
const isOn = (label: string) => screen.getByLabelText(label).getAttribute("aria-checked") === "true";
const comeBack = () => act(async () => { document.dispatchEvent(new Event("visibilitychange")); });

beforeEach(() => {
  stored = { ...defaultPrefs, user_id: "u1", quiet_start: "22:00:00", quiet_end: "07:00:00" };
  writes = [];
  failWrite = false;
});
afterEach(() => { vi.useRealTimers(); cleanup(); });

describe("SET-02: a switch saves only itself", () => {
  it("one press sends one column, so a choice made elsewhere meanwhile stands", async () => {
    await mount();
    stored.email_job_matches = false; // the unsubscribe link in an email
    fireEvent.click(screen.getByLabelText("Helpr's progress push"));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ user_id: "u1", work_status: false });
    expect(stored.email_job_matches).toBe(false);
  });

  it("quiet hours off sends its two ends and nothing else", async () => {
    await mount();
    fireEvent.click(screen.getByLabelText("Quiet hours"));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ user_id: "u1", quiet_start: null, quiet_end: null });
  });

  it("coming back to the page shows what another device chose", async () => {
    await mount();
    expect(isOn("New job alerts email")).toBe(true);
    stored.email_job_matches = false;
    await comeBack();
    await waitFor(() => expect(isOn("New job alerts email")).toBe(false));
  });

  it("a refused save puts back only the switch that was pressed", async () => {
    stored.email_reviews = false;
    await mount();
    failWrite = true;
    fireEvent.click(screen.getByLabelText("Helpr's progress push"));
    await waitFor(() => expect(writes).toHaveLength(1));
    await waitFor(() => expect(isOn("Helpr's progress push")).toBe(true));
    expect(isOn("Reviews email")).toBe(false);
  });

  it("the sell forms never save app defaults over settings they could not read", () => {
    for (const f of ["src/components/declutter/BunchChoices.tsx", "src/components/declutter/useSellerDefaultsPrefill.ts"]) {
      const src = blankComments(readFileSync(f, "utf8"));
      const guard = src.search(/if \(!userId[^)]*\|\| saved\.isError\) return;/);
      expect(guard, f).toBeGreaterThan(-1);
      expect(guard, f).toBeLessThan(src.indexOf("await saveSellerDefaults("));
    }
  });
});

describe("SET-03: a quiet hour is saved once it is typed, not after the first digit", () => {
  const from = () => screen.getByLabelText("From: Quiet hours start time") as HTMLInputElement;
  const type = (value: string) => fireEvent.change(from(), { target: { value } });

  it("11 PM typed digit by digit saves 23:00 once, and the box is never locked", async () => {
    await mount();
    vi.useFakeTimers();
    type("13:00");
    act(() => { vi.advanceTimersByTime(400); });
    expect(writes).toHaveLength(0);
    expect(from().disabled).toBe(false);
    type("23:00");
    act(() => { vi.advanceTimersByTime(QUIET_TIME_SAVE_AFTER_MS + 10); });
    expect(writes).toEqual([{ user_id: "u1", quiet_start: "23:00" }]);
    expect(from().disabled).toBe(false);
  });

  it("leaving the box saves at once", async () => {
    await mount();
    type("21:30");
    fireEvent.blur(from());
    await waitFor(() => expect(writes).toEqual([{ user_id: "u1", quiet_start: "21:30" }]));
  });

  it("an emptied box saves nothing and the saved time comes back", async () => {
    await mount();
    type("");
    fireEvent.blur(from());
    expect(writes).toHaveLength(0);
    expect(from().value).toBe("22:00");
  });

  it("switching quiet hours off drops a time still being typed", async () => {
    await mount();
    type("21:30");
    fireEvent.click(screen.getByLabelText("Quiet hours"));
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(writes[0]).toEqual({ user_id: "u1", quiet_start: null, quiet_end: null });
  });
});
