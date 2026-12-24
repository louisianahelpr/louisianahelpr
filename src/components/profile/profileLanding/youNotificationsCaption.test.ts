/**
 * Audit 2026-10-29 A3-L4: the You row's Notifications caption ("What we tell you, and how") was cut at 375, where the
 * label keeps its full width (Q2306), so it became "Alerts and email". FTU-0604 (audit ml-1216): the row is "Notification
 * settings" now (it shared its name with the bell), the name says what it opens, and no caption sits beside it, so
 * nothing is cut and the screen is not described a third way.
 *
 * @mutate src/components/profile/profileLanding/YouMenu.tsx | { key: "notifications", label: "Notification settings" } | { key: "notifications", label: "Notifications" }
 */
import { describe, it, expect } from "vitest";
import { YOU_ROWS, YOU_STATIC_CAPTIONS, youStaticCaptions } from "./YouMenu";
import { TAB_TITLES } from "@/pages/profile/types";

describe("the You Notification settings row (A3-L4, FTU-0604)", () => {
  it("is named for the settings screen, with no caption to cut", () => {
    expect(YOU_ROWS.find((r) => r.key === "notifications")?.label).toBe(TAB_TITLES.notifications);
    expect(TAB_TITLES.notifications).toBe("Notification settings");
    expect(YOU_STATIC_CAPTIONS.notifications).toBeUndefined();
    expect(youStaticCaptions().notifications).toBeUndefined();
  });
});
