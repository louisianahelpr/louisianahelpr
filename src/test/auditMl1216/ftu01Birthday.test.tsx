/**
 * FTU-0130 (audit 12-16 lane ftu-01): the birthday greeting shows on Home (not only the Jobs tab), and a member with
 * no saved name gets "Happy birthday", never the email's local part.
 *
 * @mutate src/components/BirthdayPopup.tsx | firstName ? wl("fd.bday.title" | true ? wl("fd.bday.title"
 */
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import BirthdayPopup from "@/components/BirthdayPopup";
import { isBirthdayToday } from "@/lib/birthdayToday";
import { blankComments } from "../helpers/blankNonCode";

const today = () => {
  const d = new Date();
  return `1990-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe("FTU-0130 birthday greeting", () => {
  it("no name: Happy birthday, with no email handle", async () => {
    render(<BirthdayPopup dateOfBirth={today()} firstName="" />);
    expect(await screen.findByText("Happy birthday")).toBeTruthy();
  });

  it("isBirthdayToday reads the saved date's month and day", () => {
    const now = new Date(2026, 11, 16);
    expect(isBirthdayToday("1990-12-16", now)).toBe(true);
    expect(isBirthdayToday("1990-12-17", now)).toBe(false);
    expect(isBirthdayToday(null, now)).toBe(false);
  });

  it("Home mounts it, by the profile's name; the Jobs tab no longer does", () => {
    const home = blankComments(readFileSync("src/pages/home/HomeDashboard.tsx", "utf8"));
    expect(home).toMatch(/<extras\.BirthdayGreeting dateOfBirth=\{profile\?\.date_of_birth\} fullName=\{profile\?\.full_name\}/);
    // The greeting and its lazy import ride in homeFirstExtras, off /home's critical path (Q178).
    const extras = blankComments(readFileSync("src/pages/home/homeDashboard/homeFirstExtras.tsx", "utf8"));
    expect(extras).toMatch(/if \(!isBirthdayToday\(dateOfBirth\)\) return null;[\s\S]{0,80}<BirthdayPopup dateOfBirth=\{dateOfBirth\} firstName=\{\(fullName \?\? ""\)/);
    expect(blankComments(readFileSync("src/pages/home/DashboardDialogs.tsx", "utf8"))).not.toMatch(/<BirthdayPopup/);
    expect(blankComments(readFileSync("src/pages/home/Dashboard.tsx", "utf8"))).not.toMatch(/emailLocal/);
  });
});
