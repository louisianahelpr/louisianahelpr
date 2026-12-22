/**
 * Audit 12-1 High #9 (gap-walk-4): /jobs/settings was entirely English in Español at every width (title, WHEN YOU
 * POST / WHEN YOU WORK, every row and its line). JobsSettings.tsx now reads every head, row title and row line from
 * enJobsSettings/esJobsSettings by row key. Mounts the real page in Spanish (instant book on, so every row draws) and
 * fails on any English row word; English must stay exactly what jobsSettingsGroups.tsx says.
 *
 * @mutate src/pages/jobs/JobsSettings.tsx | wrappedLabel : t(`jset.${i.key}.label` as MsgKey), | wrappedLabel : i.label,
 * @mutate src/pages/jobs/JobsSettings.tsx | title: t(GROUP_KEYS[gi]), | title: g.title,
 * @mutate src/pages/jobs/JobsSettings.tsx | <AppPage title={t("jobs.settings")} | <AppPage title="Jobs settings"
 * @mutate src/components/profile/profileLanding/jobsSettingsGroups.tsx | href: "/profile?tab=notifications&show=job-reminders" | href: "/profile?tab=schedule"
 *
 * Jobs polish #124 (12-02): "When you work" also links to Job reminders (Profile > Notifications), in both languages.
 * The row is named "Notifications", the title of the screen it opens (owner 10-08); its line names the job reminders.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { JOBS_SETTINGS_GROUPS } from "@/components/profile/profileLanding/jobsSettingsGroups";
import { wrappedSeasonLabel } from "@/lib/format";

vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true }));
vi.mock("@/integrations/supabase/client", async () => (await import("@/test/helpers/emptySupabaseClient")).emptySupabaseModule());

const { default: JobsSettings } = await import("@/pages/jobs/JobsSettings");
const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
const { enJobsSettings } = await import("@/lib/i18n/enJobsSettings");
const { esJobsSettings } = await import("@/lib/i18n/esJobsSettings");

afterEach(() => { cleanup(); __resetLangForTests(); });

const draw = () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><JobsSettings /></MemoryRouter></QueryClientProvider>);
  return document.body.textContent ?? "";
};
const ROWS = JOBS_SETTINGS_GROUPS.flatMap((g) => g.items);
/** A row's English title from the dictionary. Wrapped's names the year (FTU-0629): this season's line, year filled in. */
const enLabel = (key: string) => {
  const dict = enJobsSettings as Record<string, string>;
  if (key !== "wrapped") return dict[`jset.${key}.label`];
  const season = wrappedSeasonLabel();
  return dict[season.isYearEnd ? "jset.wrapped.label" : "jset.wrapped.labelSoFar"].replace("{year}", String(season.year));
};

describe("audit 12-1 #9: /jobs/settings reads Spanish in Spanish", () => {
  it("English: every head, row and line exactly as jobsSettingsGroups.tsx", () => {
    expect(ROWS.length).toBeGreaterThan(8);
    const text = draw();
    for (const g of JOBS_SETTINGS_GROUPS) expect(text).toContain(g.title);
    for (const r of ROWS) {
      expect(text).toContain(r.label);
      expect(text).toContain(r.desc);
      expect(enLabel(r.key), r.key).toBe(r.label);
      expect((enJobsSettings as Record<string, string>)[`jset.${r.key}.desc`], r.key).toBe(r.desc);
    }
    expect(text).toContain("Your job tools");
  });

  it("Spanish: no English head, row or line; the Spanish title", async () => {
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    const text = draw();
    const left = [...JOBS_SETTINGS_GROUPS.map((g) => g.title), ...ROWS.flatMap((r) => [r.label, r.desc])].filter((w) => text.includes(w));
    expect(left).toEqual([]);
    expect(text).toContain("Sus herramientas de trabajo");
    expect(text).toContain("Cuando contrata ayuda");
    expect(text).toContain("Helprs guardados");
    expect(document.title).toBe("Sus herramientas de trabajo — Helpr");
  });

  it("#124: When you work links to Job reminders (Profile > Notifications), in English and Spanish", async () => {
    const work = JOBS_SETTINGS_GROUPS.find((g) => g.title === "When you do jobs for others");
    const row = work?.items.find((i) => i.key === "job-reminders");
    // FTU-0487: it opens at the Job reminders group, not the top of the screen.
    expect(row?.href).toBe("/profile?tab=notifications&show=job-reminders");
    expect(row?.label).toBe("Notification settings"); // FTU-0604
    expect((esJobsSettings as Record<string, string>)["jset.job-reminders.label"]).toBe("Ajustes de notificaciones");
    expect(draw()).toContain("Choose which job reminders you get");
    cleanup();
    await act(async () => { setLang("es"); await ensureLangLoaded(); });
    expect(draw()).toContain("Elija qué recordatorios de trabajos recibe");
  });
});
