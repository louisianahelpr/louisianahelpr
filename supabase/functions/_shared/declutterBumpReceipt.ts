/**
 * VD-10 (owner 2026-12-11): the seller's Bump receipt email, in their language (profiles.language, DEC-468). Pure, so
 * src/test/declutterBump.test.ts reads both languages. The amounts are the paid row's own (declutter_bump_paid), never
 * recomputed here.
 */
export type BumpReceiptWords = {
  subject: string;
  body: string;
  receipt: { lines: Array<[string, string]>; total: [string, string] };
  actionLabel: string;
};

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The day a bump ends, in Louisiana time, in the member's language. */
export function bumpUntilLabel(untilIso: string, lang: "en" | "es"): string {
  const at = new Date(untilIso);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleString(lang === "es" ? "es-US" : "en-US", {
    timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export function bumpReceiptWords(days: 1 | 7, cents: number, untilIso: string, title: string, lang: "en" | "es"): BumpReceiptWords {
  const until = bumpUntilLabel(untilIso, lang);
  if (lang === "es") {
    return {
      subject: "Tu artículo está destacado",
      body: `"${title}" aparece primero en Declutter hasta el ${until}.`,
      receipt: { lines: [[days === 1 ? "Destacar, 1 día" : "Destacar, 7 días", usd(cents)]], total: ["Total pagado", usd(cents)] },
      actionLabel: "Abrir Vendiendo",
    };
  }
  return {
    subject: "Your listing is bumped",
    body: `"${title}" shows first on Declutter until ${until}.`,
    receipt: { lines: [[days === 1 ? "Bump, 1 day" : "Bump, 7 days", usd(cents)]], total: ["Total paid", usd(cents)] },
    actionLabel: "Open Selling",
  };
}
