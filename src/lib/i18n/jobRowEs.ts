/**
 * The Jobs list row's phrases in Spanish (JobQuietRow, 12-22): open spots, crew size, the urgent bonus, the countdown,
 * the spoken distance, "Any day", "Weekly" and "Flexible". Whole phrases, read back from the English the row builds,
 * because they come from shared helpers (jobDayLabel, seriesSummary, listingChip) that other English screens print.
 * It rides the Spanish chunk (es.ts), so the Jobs page's first load carries none of it.
 * A phrase it does not know returns null and the caller keeps the English. Guard: src/test/jobRowSpanish1222.test.tsx.
 */
const MONTHS: Record<string, string> = {
  Jan: "ene", Feb: "feb", Mar: "mar", Apr: "abr", May: "may", Jun: "jun",
  Jul: "jul", Aug: "ago", Sep: "sep", Oct: "oct", Nov: "nov", Dec: "dic",
};
const DAYS: Record<string, string> = { Sun: "dom", Mon: "lun", Tue: "mar", Wed: "mié", Thu: "jue", Fri: "vie", Sat: "sáb" };
const REPEATS: Record<string, string> = {
  Daily: "Cada día", Weekly: "Cada semana", "Every 2 weeks": "Cada 2 semanas", Monthly: "Cada mes", Recurring: "Se repite",
};
const WHOLE: Record<string, string> = {
  ...REPEATS,
  Flexible: "Horario flexible",
  Expired: "Vencido",
  "Under a minute left": "Queda menos de un minuto",
  "Repeats: ": "Se repite: ",
  " needed": " necesarios",
};
const UNITS: Record<string, [string, string]> = { day: ["día", "días"], hour: ["hora", "horas"], minute: ["minuto", "minutos"] };

const month = (en: string) => MONTHS[en] ?? en;
const miles = (en: string) => (en === "<1 mi" ? "menos de 1 milla" : en.replace(/ mi$/, " millas"));

/** "Mon, Wed · 12 visits until Jan 3, 2027". Anything that is not weekdays or a repeat word is left alone. */
function series(m: RegExpExecArray): string {
  const names = m[1].split(", ");
  const label = REPEATS[m[1]] ?? (names.every((d) => DAYS[d]) ? names.map((d) => DAYS[d]).join(", ") : null);
  if (label == null) return m[0];
  const visits = m[2] ? ` · ${m[2]} visita${m[2] === "1" ? "" : "s"}` : "";
  const until = m[3] ? ` hasta el ${m[4]} ${month(m[3])}${m[5] ? ` ${m[5]}` : ""}` : "";
  return `${label}${visits}${until}`;
}

const SHAPES: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^(\d+) spots? open$/, (m) => (m[1] === "1" ? "Queda 1 lugar" : `Quedan ${m[1]} lugares`)],
  [/^ on a crew of (\d+)$/, (m) => ` en un equipo de ${m[1]}`],
  [/^Urgent, \$(\S+) bonus$/, (m) => `Urgente, bono de $${m[1]}`],
  [/^(\d+) (day|hour|minute)s? left$/, (m) => (m[1] === "1" ? `Queda 1 ${UNITS[m[2]][0]}` : `Quedan ${m[1]} ${UNITS[m[2]][1]}`)],
  [/^Starts · (.+)$/, (m) => `Empieza · ${jobRowPhraseEs(m[1]) ?? m[1]}`],
  [/^(\d{1,2}:\d{2} [AP]M) · Flexible$/, (m) => `${m[1]} · ${WHOLE.Flexible}`],
  [/^Under (\d+) mi$/, (m) => `A menos de ${m[1]} millas`],
  [/^(\d+)-(\d+) mi$/, (m) => `A ${m[1]}-${m[2]} millas`],
  [/^(\d+)\+ mi$/, (m) => `A más de ${m[1]} millas`],
  [/^Approximately (.+) drive, (.+) away$/, (m) => `Aproximadamente ${m[1]} en auto, a ${miles(m[2])}`],
  [/^Approximately (.+) away$/, (m) => `Aproximadamente a ${miles(m[1])}`],
  [/^Any day ([A-Z][a-z]{2}) (\d+)-(\d+)$/, (m) => `Cualquier día del ${m[2]} al ${m[3]} ${month(m[1])}`],
  [/^Any day ([A-Z][a-z]{2}) (\d+)-([A-Z][a-z]{2}) (\d+)$/, (m) => `Cualquier día del ${m[2]} ${month(m[1])} al ${m[4]} ${month(m[3])}`],
  [/^([A-Z][A-Za-z0-9, ]+?)(?: · (\d+) visits?)?(?: until ([A-Z][a-z]{2}) (\d+)(?:, (\d{4}))?)?$/, series],
];

export function jobRowPhraseEs(text: string): string | null {
  if (WHOLE[text]) return WHOLE[text];
  for (const [shape, say] of SHAPES) {
    const m = shape.exec(text);
    if (!m) continue;
    const es = say(m);
    return es === text ? null : es;
  }
  return null;
}
