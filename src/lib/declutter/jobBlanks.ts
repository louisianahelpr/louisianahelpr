/**
 * FTUD-153 / FTUD-99 (Declutter first-time-user audit 12-11): the pre-filled jobs (Sell it for me, Moving day) are
 * written in the poster's language, and each "Label: [placeholder]" line of the description is a blank answered in its
 * own field on Post a Job. The description is what is posted, so the lines must be found again whichever language
 * wrote them (a member can switch language after the job was pre-filled). Pure words, no imports: Post a Job and the
 * Declutter screens both read it.
 */
export type JobLang = "en" | "es";

export interface JobBlank {
  key: string;
  label: string;
  placeholder: string;
  choices?: readonly string[];
  /** The same blank in Spanish (label, placeholder and, for a chip row, the choices in the same order). */
  es: { label: string; placeholder: string; choices?: readonly string[] };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The blank's line in either language: group 1 is the label as written, group 2 the answer. */
function blankLine(b: JobBlank): RegExp {
  return new RegExp(`^(${escape(b.label)}|${escape(b.es.label)}):[ \\t]*(.*)$`, "m");
}

/** The blank's words in one language. */
export function blankIn(b: JobBlank, lang: JobLang): { label: string; placeholder: string; choices?: readonly string[] } {
  return lang === "es" ? b.es : { label: b.label, placeholder: b.placeholder, choices: b.choices };
}

/** The "Label: [placeholder]" line in one language. */
export function blankTemplateLine(b: JobBlank, lang: JobLang): string {
  const w = blankIn(b, lang);
  return `${w.label}: ${w.placeholder}`;
}

/** The answer on the blank's line ("" while it is still a [placeholder] in either language); null when the line is gone. */
export function jobBlankValue(description: string, b: JobBlank): string | null {
  const m = blankLine(b).exec(description);
  if (!m) return null;
  const v = m[2].trim();
  return v === b.placeholder || v === b.es.placeholder ? "" : v;
}

/** The language the blank's line was written in (its label), or null when the line is gone. */
export function jobBlankLang(description: string, b: JobBlank): JobLang | null {
  const m = blankLine(b).exec(description);
  if (!m) return null;
  return m[1] === b.label ? "en" : "es";
}

/** The description with the blank's line answered, keeping the line's own language; an empty answer puts its [placeholder] back. */
export function fillJobBlank(description: string, b: JobBlank, value: string): string {
  const v = value.replace(/[\r\n]+/g, " ").trim();
  return description.replace(blankLine(b), (_all, label: string) => {
    const placeholder = label === b.label ? b.placeholder : b.es.placeholder;
    return `${label}: ${v || placeholder}`;
  });
}
