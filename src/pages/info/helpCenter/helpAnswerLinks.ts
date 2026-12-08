import { wordInLang as wl } from "@/lib/i18n/inLang";

/** One text link drawn under a Help answer. */
export interface HelpAnswerLink {
  label: string;
  to: string;
}

/**
 * FTU-1548: an answer that names a screen ("Go to You › Settings › Account and security", "contact support below")
 * gets a link to that screen under it, so the reader does not have to back out and hunt for it. Read off the answer's
 * own words (English or Spanish), so the content files keep their sentences and every answer that names one is covered.
 */
const SCREENS: ReadonlyArray<{ re: RegExp; key: string; english: string; to: string }> = [
  { re: /Account and security|Cuenta y seguridad/, key: "fd.help.linkSecurity", english: "Account and security", to: "/profile?tab=security" },
  { re: /Money › Receipts|Dinero › Recibos/, key: "fd.help.linkReceipts", english: "Receipts", to: "/profile?tab=receipts" },
  { re: /contact support|comuníquese con soporte/i, key: "fd.help.linkSupport", english: "Contact support", to: "/support" },
];

export function helpAnswerLinks(answer: string): HelpAnswerLink[] {
  return SCREENS.filter((s) => s.re.test(answer)).map((s) => ({ label: wl(s.key, s.english), to: s.to }));
}
