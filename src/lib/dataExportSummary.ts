/**
 * FTUD-365 (Declutter first-time-user audit 2026-12-11): "Download my data" handed over raw JSON with nothing a person
 * could read first. The file now opens with `read_me`: one plain sentence on what the file is, the day it was made,
 * and every section below it with how many records it holds ("3 records", "included", "none"), named by the same key
 * the section has in the file so it can be found. The sections themselves are export-my-data's payload, unchanged.
 * In the member's language (wordInLang; the words are in enScreens / es).
 */
import { wordInLang } from "@/lib/i18n/inLang";
import { getLang } from "@/lib/i18n/language";

/** Keys that describe the file, not a kind of record (export_my_data's first object). */
const ABOUT_KEYS = new Set(["exported_at", "user_id", "email"]);

export interface ExportReadMe {
  about: string;
  made_on: string;
  account_email: string | null;
  what_is_inside: Record<string, string>;
}

function count(value: unknown): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return wordInLang("dataExport.none", "none");
    return value.length === 1
      ? wordInLang("dataExport.oneRecord", "1 record")
      : wordInLang("dataExport.records", "{n} records", { n: value.length }).replace("{n}", String(value.length));
  }
  if (value === null || value === undefined) return wordInLang("dataExport.none", "none");
  return wordInLang("dataExport.included", "included");
}

export function exportReadMe(payload: Record<string, unknown>, now: Date = new Date()): ExportReadMe {
  const at = typeof payload.exported_at === "string" ? new Date(payload.exported_at) : now;
  const day = Number.isNaN(at.getTime()) ? now : at;
  const inside: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (ABOUT_KEYS.has(key)) continue;
    inside[key] = count(value);
  }
  return {
    about: wordInLang(
      "dataExport.about",
      "This file is a copy of what your Louisiana Helpr account holds. Each section below this summary is one kind of record, written out in full. Links to your photos and files are under storage_objects and stop working after a while.",
    ),
    made_on: day.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { year: "numeric", month: "long", day: "numeric" }),
    account_email: typeof payload.email === "string" ? payload.email : null,
    what_is_inside: inside,
  };
}
