/**
 * SET-05, SET-06, SET-07, SET-10, SET-16, SET-17, SET-18 (settings audit 12-27): the Notification settings page says what
 * is really on.
 *
 * Red before (origin/main 06372e872f): "All on" over switches that were off, "On, no push" on reminders nobody would
 * get, a Promotions push switch that did nothing, the finished giveaway's row, and "this phone" on a computer.
 *
 * @mutate src/components/notificationPreferences/groupStatus.ts |   if (pushOff && emailOff) return t("np.grp.bothOff"); | \n
 * @mutate src/components/notificationPreferences/groupStatus.ts |   return keys.every(shownOn) ? t("np.grp.allOn") : t("np.grp.usual"); |   return t("np.grp.allOn");
 * @mutate src/components/notificationPreferences/groupStatus.ts |     if (!r.noPushSwitch) keys.push(r.key); |     keys.push(r.key);
 * @mutate src/components/NotificationPreferences.tsx | pushReaches={prefs.push_enabled && pushTokenCount !== 0} | pushReaches={true}
 * @mutate src/components/notificationPreferences/constants.tsx | export const GIVEAWAY_REMINDERS_SHOWN: boolean = false; | export const GIVEAWAY_REMINDERS_SHOWN: boolean = true;
 * @mutate src/components/notificationPreferences/constants.tsx | group: "News", noPushSwitch: true }, | group: "News" },
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx | \|\| validPhone === textsGoTo} | }
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx |                   {codeBox}\n                  {noText} |                   {codeBox}
 * @mutate src/components/notificationPreferences/SmsAlertsCard.tsx |       setChanging(false);\n      // One call | \n      // One call
 * @mutate src/components/profile/TextAlertsNumberNote.tsx | \|\| typed === data.phone_e164) return null; | ) return null;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { defaultPrefs } from "@/components/notificationPreferences/constants";
import { enNotifPrefs } from "@/lib/i18n/enNotifPrefs";
import { esNotifPrefs } from "@/lib/i18n/esNotifPrefs";

let stored: Record<string, unknown> = {};
let devices = 0;
let consent: Record<string, unknown> = {};
const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
  if (name === "set_sms_consent") consent = { ...consent, pending_phone: "+12255550199", pending_since: new Date().toISOString(), asked: args?.p_phone };
  return { data: consent, error: null };
});
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false, useFeatureStatus: () => ({ on: true, settled: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ isAdmin: false }) }));
vi.mock("@/lib/haptics", () => ({ hapticError: vi.fn(), hapticLight: vi.fn() }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
const REMINDERS = [
  { kind: "confirm_be_there", label: "Confirm you'll be there", description: "x", always_on: true, pref_column: null, sort_order: 1 },
  { kind: "starting_soon", label: "Starting soon", description: "About 30 minutes before a job starts.", always_on: false, pref_column: "remind_starting_soon", sort_order: 2 },
];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (n: string, a?: Record<string, unknown>) => rpc(n, a),
    from: (table: string) => ({
      select: () => ({
        order: async () => ({ data: REMINDERS, error: null }),
        eq: () => ({
          maybeSingle: async () => ({ data: { ...stored }, error: null }),
          then: (r: (v: unknown) => void) => r({ count: table === "push_tokens" ? devices : 0, data: null, error: null }),
        }),
      }),
      upsert: async () => ({ error: null }),
    }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  },
}));

const { default: NotificationPreferences } = await import("@/components/NotificationPreferences");
const { default: SmsAlertsCard } = await import("@/components/notificationPreferences/SmsAlertsCard");
const { TextAlertsNumberNote } = await import("@/components/profile/TextAlertsNumberNote");

const wrap = (ui: React.ReactNode) => render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider></MemoryRouter>);
async function page(prefs: Record<string, unknown> = {}, phones = 1) {
  stored = { ...defaultPrefs, user_id: "u1", ...prefs };
  devices = phones;
  wrap(<NotificationPreferences />);
  await screen.findByTestId("job-reminder-confirm_be_there");
}
const head = (group: string) => document.querySelector(`[data-notification-group="${group}"] [data-group-status]`)?.textContent;
const summary = () => screen.getByTestId("notif-summary").textContent;
const GROUPS = ["Messages", "Jobs", "Money", "Account", "News", "job-reminders"];

beforeEach(() => { rpc.mockClear(); consent = {}; window.history.replaceState(null, "", "/profile?tab=notifications"); });
afterEach(cleanup);

describe("SET-10: a header never says All on over a switch that is off", () => {
  it("fresh settings: Jobs and News say Usual settings, because some of theirs start off", async () => {
    await page();
    expect(GROUPS.map(head)).toEqual(["All on", "Usual settings", "All on", "All on", "Usual settings", "All on"]);
    expect(summary()).toBe("You're all set. Nothing below needs changing.");
  });
  it("both main switches off: every header and the summary say so", async () => {
    await page({ push_enabled: false, email_enabled: false });
    expect(GROUPS.map(head)).toEqual(["Push and email off", "Push and email off", "Push and email off", "Push and email off", "Email off", "Push and email off"]);
    expect(summary()).toContain("Push and email are off for everything below.");
  });
  it("one main switch off, and one alert turned off", async () => {
    await page({ push_enabled: false, email_reviews: false });
    expect(head("Account")).toBe("Push off");
    expect(summary()).toBe("Push is off for everything below. You turned off 1 alert below.");
  });
  it("a turned-off alert is counted, the message-text switch too", async () => {
    await page({ reviews: false, message_preview: false });
    expect(head("Account")).toBe("1 off");
    expect(head("Messages")).toBe("1 off");
    expect(summary()).toBe("You turned off 2 alerts below.");
  });
});

describe("SET-07: the always-on reminders say how they reach you", () => {
  const pill = () => within(screen.getByTestId("job-reminder-confirm_be_there")).getByText(/^(Always on|On, )/).textContent;
  it.each([
    ["push reaches them", {}, 1, "Always on"],
    ["push is off", { push_enabled: false }, 1, "On, by email"],
    ["push is on with no phone or browser", {}, 0, "On, by email"],
  ])("%s", async (_what, prefs, phones, words) => {
    await page(prefs as Record<string, unknown>, phones as number);
    expect(pill()).toBe(words);
  });
});

describe("SET-16, SET-17, SET-18", () => {
  it("Promotions has a dash for push and keeps its email switch; the giveaway row is out of sight", async () => {
    await page();
    const row = document.querySelector('[data-notif-row="promotions"]') as HTMLElement;
    expect(row.querySelector("[data-no-push]")).toBeTruthy();
    expect(within(row).getAllByRole("switch")).toHaveLength(1);
    expect(document.querySelector('[data-notif-row="giveaway_reminders"]')).toBeNull();
  });
  it("someone who had turned giveaway reminders off is not told a switch below is off", async () => {
    await page({ giveaway_reminders: false });
    expect(summary()).toBe("You're all set. Nothing below needs changing.");
  });
  it("the test card names no phone", () => {
    expect(enNotifPrefs["np.test.none"]).not.toMatch(/phone/);
    expect((esNotifPrefs as Record<string, string>)["np.test.none"]).not.toMatch(/teléfono/);
  });
});

describe("SET-05, SET-06: the text number can be moved, and the card says which switches stop a text", () => {
  const on = { phone_e164: "+12255550123", sms_opt_in: true };
  it("Change number asks for the new one and its consent, and never stops the texts", async () => {
    consent = { ...on };
    wrap(<SmsAlertsCard />);
    await screen.findByText(/Texts follow the Push switch/);
    fireEvent.click(screen.getByRole("button", { name: "Change number" }));
    const box = screen.getByLabelText("New mobile number") as HTMLInputElement;
    const send = screen.getByRole("button", { name: "Text me a code" }) as HTMLButtonElement;
    expect(box.value).toBe("");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.change(box, { target: { value: "225 555 0123" } });
    expect(send.disabled).toBe(true); // the number they already have
    fireEvent.change(box, { target: { value: "225 555 0199" } });
    fireEvent.click(send);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_sms_consent", { p_opt_in: true, p_phone: "225 555 0199" }));
    await screen.findByText(/Until then, texts keep going to your old number/);
    expect(screen.getByLabelText("Code from the text")).toBeTruthy();
    expect(rpc.mock.calls.some(([n, a]) => n === "set_sms_consent" && a?.p_opt_in === false)).toBe(false);
  });
  it("while the new number waits: change it again or turn texts off, and a line about a number that is already used", async () => {
    consent = { ...on, pending_phone: "+12255550199", pending_since: new Date().toISOString() };
    wrap(<SmsAlertsCard />);
    await screen.findByLabelText("Code from the text");
    // Always shown, so it never tells anyone that a number is on another account.
    expect(document.querySelector("[data-sms-no-text]")?.textContent).toMatch(/one account only.*use a different number/);
    expect(screen.queryByRole("button", { name: /cancel/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Turn off text alerts" }));
    expect(screen.getByText("Stop text alerts?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep them" }));
    fireEvent.click(screen.getByRole("button", { name: "Change number" }));
    fireEvent.change(screen.getByLabelText("New mobile number"), { target: { value: "225 555 0177" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Text me a code" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_sms_consent", { p_opt_in: true, p_phone: "225 555 0177" }));
    await screen.findByLabelText("Code from the text");
    expect(rpc.mock.calls.some(([n, a]) => n === "set_sms_consent" && a?.p_opt_in === false)).toBe(false);
  });
  it("Edit profile's link opens the card at the new number", async () => {
    window.history.replaceState(null, "", "/profile?tab=notifications&text_number=change");
    consent = { ...on };
    wrap(<SmsAlertsCard />);
    expect(((await screen.findByLabelText("New mobile number")) as HTMLInputElement).value).toBe("");
  });
  it("Edit profile says where texts still go, only while the numbers differ", async () => {
    consent = { ...on };
    const { rerender } = wrap(<TextAlertsNumberNote phone="(225) 555-0199" />);
    expect((await screen.findByRole("status")).textContent).toContain("Your text alerts still go to (225) 555-0123.");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/profile?tab=notifications&text_number=change");
    rerender(<MemoryRouter><QueryClientProvider client={new QueryClient()}><TextAlertsNumberNote phone="2255550123" /></QueryClientProvider></MemoryRouter>);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(screen.queryByRole("status")).toBeNull();
  });
});
