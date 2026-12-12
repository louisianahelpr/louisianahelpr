/**
 * FTUD-159 (Declutter first-time-user audit 12-11, owner call noted): the AI listing writer always wrote English, so a
 * Spanish seller got an English title and description to check. The app now sends its language (`lang: "es"`), and
 * a Spanish seller's draft is written in Spanish. Only the words a person reads change: every schema value
 * (category keys, size, stars, no_item) stays exactly as the schema says. Dependency-free so vitest imports it.
 * Guard: src/test/ftud1211/m9-ai-language.test.ts.
 */
export const SPANISH_DRAFT_RULE = `The seller reads Spanish. Write the title, description, details and photo_tip in plain, simple Spanish (use usted, never tú). Keep the category, size, condition stars, no_item and every other field exactly as the schema says; only the words a person reads are in Spanish.`;

/** The language rule to add to a seller's listing draft prompt: Spanish for lang "es", nothing otherwise. */
export function draftLanguageRule(lang: unknown): string {
  return lang === "es" ? `\n${SPANISH_DRAFT_RULE}` : "";
}
