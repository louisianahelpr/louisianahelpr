/**
 * A3-104 (audit 11-01): each Job reminders switch sat at the far right, under the EMAIL column of the App | Email
 * table, so it read as "email only", though one switch turns the reminder off on every channel. The switch (and
 * "Always on") sits in a cell as wide as both columns (CategoryRow's two 51 px slots plus its gap), and the group's
 * line says each switch covers app, email and text. V-359 (visual audit 12-03): centred, it floated between App and
 * Email; it now lines up on the right edge like every other row, under the group's own "App + email + text" head.
 *
 * @mutate src/components/notificationPreferences/JobRemindersGroup.tsx | flex justify-end w-[114px] min-[360px]:w-[126px] | flex justify-end
 * @mutate src/lib/i18n/enNotifPrefs.ts |  Each switch covers push, email and text. |
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/integrations/supabase/client", () => {
  const rows = [
    { kind: "starting_soon", label: "Starting soon", description: "An hour before a job starts.", always_on: false, pref_column: "remind_starting_soon", sort_order: 1 },
    { kind: "approve", label: "Approve the work", description: "When a job needs your OK.", always_on: true, pref_column: null, sort_order: 2 },
  ];
  const q: Record<string, unknown> = {};
  q.select = () => q;
  q.order = () => Promise.resolve({ data: rows, error: null });
  return { supabase: { from: () => q } };
});

import { JobRemindersGroup } from "./JobRemindersGroup";
import { defaultPrefs } from "./constants";

describe("Job reminders: one switch for every channel, in a cell as wide as App and Email", () => {
  it("each reminder's switch or Always on sits in a cell as wide as both columns, on its right edge (V-359)", async () => {
    render(<JobRemindersGroup prefs={defaultPrefs} pushReaches emailMasterEnabled loaded savingKey={null} locked={false} columnsReady={() => true} onToggle={() => {}} />);
    await screen.findByText("Starting soon");
    const cells = [...document.querySelectorAll<HTMLElement>("[data-reminder-switch-cell]")];
    expect(cells.length).toBeGreaterThan(1);
    for (const c of cells) {
      expect(c.className).toContain("justify-end");
      // 51 + 12 + 51 below 360 px, 51 + 24 + 51 from 360 px: CategoryRow's App and Email slots with their gap.
      expect(c.className).toMatch(/(^| )w-\[114px\]( |$)/);
      expect(c.className).toMatch(/min-\[360px\]:w-\[126px\]/);
    }
    expect(screen.getByText(/Each switch covers push, email and text\./)).toBeInTheDocument();
  });
});

// JOB-552 (audit 1216): with push off, the always-on reminders don't push (fan_out_push_on_notification stops at the
// master switch first); the pill says "On, by email" (SET-07) instead of "Always on". JOB-553: the column is "Push", not "App".
describe("Job reminders with push turned off (JOB-552, JOB-553)", () => {
  it("the always-on pill says it comes by email; with push on it stays Always on", async () => {
    const { unmount } = render(<JobRemindersGroup prefs={{ ...defaultPrefs, push_enabled: false }} pushReaches={false} emailMasterEnabled loaded savingKey={null} locked={false} columnsReady={() => true} onToggle={() => {}} />);
    await screen.findByText("Starting soon");
    expect(document.querySelector("[data-always-on-pill]")?.textContent).toBe("On, by email");
    unmount();
    render(<JobRemindersGroup prefs={{ ...defaultPrefs, push_enabled: true }} pushReaches emailMasterEnabled loaded savingKey={null} locked={false} columnsReady={() => true} onToggle={() => {}} />);
    await screen.findByText("Starting soon");
    expect(document.querySelector("[data-always-on-pill]")?.textContent).toBe("Always on");
  });

  it("the column head and the group line say push, in both languages", async () => {
    const { enNotifPrefs } = await import("@/lib/i18n/enNotifPrefs");
    const { esNotifPrefs } = await import("@/lib/i18n/esNotifPrefs");
    expect(enNotifPrefs["np.h.app"]).toBe("Push");
    expect(esNotifPrefs["np.h.app"]).toBe("Push");
    expect(enNotifPrefs["np.jr.desc"]).toMatch(/If your emails are off, we still email those when push can't reach you/);
    expect(esNotifPrefs["np.jr.alwaysOnNoPush"]).toBe("Activo, por correo");
  });
});
