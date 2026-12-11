import { stripSystemGlyphs } from "./jobStatusAnnouncement";
import { getLang, t as tStatic } from "@/lib/i18n/language";
import "@/lib/i18n/enMessages";

/** The fixed sentences the job-status trigger stores in English, shown in the app language. Anything else stays as written. */
const STORED_KEYS: Readonly<Record<string, "msg.sys.hired" | "msg.sys.awarded" | "msg.sys.started" | "msg.sys.completed" | "msg.sys.cancelled" | "msg.sys.dispute" | "msg.sys.noLonger">> = {
  Hired: "msg.sys.hired",
  "Job awarded": "msg.sys.awarded",
  "Work started": "msg.sys.started",
  "Job completed": "msg.sys.completed",
  "Job cancelled": "msg.sys.cancelled",
  "Dispute opened": "msg.sys.dispute",
  "No longer open": "msg.sys.noLonger",
};

export function storedLabelInLang(label: string): string {
  if (getLang() !== "es") return label;
  const key = STORED_KEYS[label];
  if (key) return tStatic(key);
  const titled = label.match(/^Work started: "(.*)"$/);
  return titled ? tStatic("msg.sys.startedTitle", { title: titled[1] }) : label;
}

/** A stored `is_system` body (glyph and all) as plain words in the app language, for the Messages list preview. */
export function storedSystemPreview(content: string | null | undefined): string {
  return storedLabelInLang(stripSystemGlyphs(content));
}
