/**
 * The Jobs list row reads in Spanish (owner's train follow-up, 12-22). JobQuietRow built its open spots, crew size, urgent
 * bonus, countdown, spoken distance, "Any day", "Weekly" and "Flexible" from English helpers and printed them as they came.
 *
 * @mutate src/components/dashboard/JobQuietRow.tsx | {rowPhrase(expiry.text)}</span> | {expiry.text}</span>
 * @mutate src/components/dashboard/JobQuietRow.tsx | aria-label={rowPhrase(distance.spoken)} | aria-label={distance.spoken}
 * @mutate src/lib/i18n/language.ts |         esRow = m.jobRowPhraseEs;\n |
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/i18n/saveLanguage", () => ({ saveLanguage: vi.fn(async () => {}) }));

import { JobQuietRow } from "@/components/dashboard/JobQuietRow";
import { __resetLangForTests, ensureLangLoaded, rowPhrase, setLang } from "@/lib/i18n/language";
import { jobRowPhraseEs } from "@/lib/i18n/jobRowEs";

type Props = Parameters<typeof JobQuietRow>[0];
const row = (job: Record<string, unknown>, o: Partial<Props> = {}) =>
  render(<JobQuietRow job={{ id: "a", title: "Sofa", ...job } as unknown as Props["job"]} recommended={false} town="Gonzales"
    distance={null} timeLabel="Flexible" expiry={null} price={<span>$70</span>} {...o} />);

beforeEach(async () => { __resetLangForTests(); setLang("es"); await ensureLangLoaded(); });
afterEach(() => { cleanup(); __resetLangForTests(); });

describe("the job row in Spanish", () => {
  it("says each phrase the row builds", () => {
    const pairs: [string, string][] = [
      ["1 spot open", "Queda 1 lugar"], ["3 spots open", "Quedan 3 lugares"], [" on a crew of 4", " en un equipo de 4"],
      [" needed", " necesarios"], ["Urgent, $25 bonus", "Urgente, bono de $25"],
      ["1 day left", "Queda 1 día"], ["5 hours left", "Quedan 5 horas"], ["Under a minute left", "Queda menos de un minuto"],
      ["Any day Nov 4-10", "Cualquier día del 4 al 10 nov"], ["Any day Oct 30-Nov 5", "Cualquier día del 30 oct al 5 nov"],
      ["Weekly", "Cada semana"], ["Flexible", "Horario flexible"], ["7:30 AM · Flexible", "7:30 AM · Horario flexible"],
      ["Approximately 12 min drive, 4.5 mi away", "Aproximadamente 12 min en auto, a 4.5 millas"],
      ["Approximately <1 mi away", "Aproximadamente a menos de 1 milla"],
      ["Mon, Wed · 12 visits until Jan 3, 2027", "lun, mié · 12 visitas hasta el 3 ene 2027"],
    ];
    for (const [en, es] of pairs) expect(jobRowPhraseEs(en), en).toBe(es);
  });

  it("leaves a phrase it does not know alone", () => {
    expect(jobRowPhraseEs("Baton Rouge")).toBeNull();
    expect(rowPhrase("Baton Rouge")).toBe("Baton Rouge");
  });

  it("prints them on the row, the spoken distance and the countdown included", () => {
    row({ is_urgent: true, urgent_bonus: 25 }, {
      distance: { short: "4.5 mi", spoken: "Approximately 4.5 mi away" } as unknown as Props["distance"],
      expiry: { text: "5 hours left", urgent: true } as unknown as Props["expiry"],
    });
    expect(screen.getByLabelText("Aproximadamente a 4.5 millas")).toBeTruthy();
    expect(screen.getByText("Quedan 5 horas")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Flexible$|left|away|Urgent,/);
  });

  it("stays English for an English reader", () => {
    setLang("en");
    expect(rowPhrase("3 spots open")).toBe("3 spots open");
  });
});
