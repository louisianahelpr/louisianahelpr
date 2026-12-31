/**
 * FTU-0630: availability, saved Helprs, the calendar, credentials, the streak, rental calendars, pets, home history,
 * the work record and the year in review stayed in English after a member chose Español.
 *
 * @mutate src/lib/homeHistoryDocument.ts | toLocaleDateString(locale, { | toLocaleDateString("en-US", {
 * @mutate src/components/profile/savedHelpersTab/types.ts | wordInLang(`jt.saved.sort.${sort}`, | String(
 */
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join, resolve } from "node:path";
import { act, render, screen } from "@testing-library/react";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WorkRecordReserve } from "@/components/profile/WorkRecordReserve";
import { kindNoun } from "@/components/profile/credentialsTab/credentialKinds";
import { savedSortWord } from "@/components/profile/savedHelpersTab/types";
import { formatRecordDate } from "@/lib/homeHistoryDocument";
import { enJobsTools } from "@/lib/i18n/enJobsTools";
import { esJobsTools } from "@/lib/i18n/esJobsTools";
import { setLang, ensureLangLoaded, __resetLangForTests } from "@/lib/i18n/language";
import { formatMonthYear, formatWorkDayMonthYear } from "@/lib/workRecordDocument";
import { speciesWord } from "@/pages/profile/petProfiles/petProfilesHelpers";
import { formatSyncTime } from "@/pages/profile/strSettings/strSettingsHelpers";

const SRC = resolve(__dirname, "..");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.tsx?$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });

describe("FTU-0630: the job tools speak Spanish", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: new Date("2026-12-21T18:00:00Z"), toFake: ["Date"] });
    setLang("es");
    await ensureLangLoaded();
  });
  afterEach(() => {
    __resetLangForTests();
    vi.useRealTimers();
  });

  it("has a Spanish line for every key the screens ask for", () => {
    const asked = new Set<string>();
    for (const dir of ["components/profile", "pages/profile"]) {
      for (const file of walk(join(SRC, dir))) {
        for (const [, key] of readFileSync(file, "utf8").matchAll(/wordInLang\(\s*"(jt\.[^"]+)"/g)) asked.add(key);
      }
    }
    expect(asked.size).toBeGreaterThan(250);
    expect([...asked].filter((key) => !(key in esJobsTools))).toEqual([]);
    expect(Object.keys(esJobsTools).sort()).toEqual(Object.keys(enJobsTools).sort());
  });

  it("writes no long dash in the new Spanish", () => {
    expect(Object.entries(esJobsTools).filter(([, words]) => words.includes("—"))).toEqual([]);
  });

  it("names a saved order, a document and a species in Spanish", () => {
    expect(savedSortWord("recent")).toBe("Actividad reciente");
    expect(kindNoun("license")).toBe("licencia");
    expect(speciesWord("dog")).toBe("Perro");
    expect(speciesWord("dragon")).toBeUndefined();
  });

  it("draws the work record's waiting sheet in Spanish", () => {
    setIdentityCheckOn(true); // the ID row is drawn only while the ID check is on, as on the sheet (FTU-1400)
    render(<WorkRecordReserve />);
    expect(screen.getByText("Historial de trabajo y ganancias")).toBeInTheDocument();
    expect(screen.getByText("Aún sin revisar")).toBeInTheDocument();
    expect(screen.queryByText("Jobs completed")).toBeNull();
    act(() => setIdentityCheckOn(false));
  });

  it("writes dates in Spanish on the screen and leaves the exported record in English", () => {
    expect(formatRecordDate("2026-03-14T18:00:00Z", "es-US")).toMatch(/mar/);
    expect(formatRecordDate("2026-01-14T18:00:00Z", "es-US")).toMatch(/ene/);
    expect(formatRecordDate("2026-01-14T18:00:00Z")).toBe("Jan 14, 2026");
    expect(formatMonthYear("2026-01-14T18:00:00Z", "es-US")).toMatch(/enero/);
    expect(formatWorkDayMonthYear("2026-01-14", "es-US")).toMatch(/enero/);
    expect(formatWorkDayMonthYear("2026-01-14")).toBe("January 2026");
    expect(formatSyncTime("2026-01-14T18:00:00Z")).toMatch(/ene/);
  });
});
