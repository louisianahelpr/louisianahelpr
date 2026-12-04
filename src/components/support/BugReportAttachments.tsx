import { useMemo } from "react";
// Audit 11-30 High #1: the fold's words in Spanish too (enFrontDoor.ts / esFrontDoor.ts).
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { getLang, useLanguage } from "@/lib/i18n/language";
import { ChevronDown } from "lucide-react";
import { bugReportContext, bugReportItems, type BugReportContext } from "@/lib/bugReportContext";

/**
 * What a "Something's not working" report attaches, shown BEFORE it is sent
 * (owner, 2026-10-07, Q1028: "showing the list of what gets attached before
 * sending"). Both support forms render it under the message field when that
 * topic is chosen, and send exactly the context it shows.
 */
export function useBugReportContext(active: boolean): BugReportContext | null {
  // Read once when the topic is chosen: the list the person reads is the list that is sent.
  return useMemo(() => (active ? bugReportContext() : null), [active]);
}

/**
 * F043 (owner UI audit 11-09): the member read technical field names ("Route", "App build", "Recent errors 1 (last 10
 * kept)"). The list folds behind "What we'll send with your report" (still one tap away, still exactly what is sent,
 * Q1028) and reads in plain words. The report the team gets keeps its own labels (bugReportBlock).
 */
const PLAIN_KEY: Readonly<Record<string, string>> = {
  Screen: "fd.bug.screen",
  Route: "fd.bug.route",
  "Screen size": "fd.bug.size",
  Device: "fd.bug.device",
  "App build": "fd.bug.build",
  "Recent errors": "fd.bug.errors",
};
const PLAIN_LABEL: Readonly<Record<string, string>> = {
  Screen: "Page you were on",
  Route: "Web address",
  "Screen size": "Screen size",
  Device: "Device",
  "App build": "App version",
  "Recent errors": "Problems the app noticed",
};

/**
 * FTU-1562: the member saw "App version: 997a484df9", a git hash that reads as gibberish. They see where it runs and
 * the day it was built ("Website, Dec 2"); the hash stays in the team's copy (bugReportBlock sends context.build).
 */
export function plainAppVersion(platform: string, builtAt: string): string {
  const where = platform.startsWith("web") ? wl("fd.bug.website", "Website") : wl("fd.bug.phoneApp", "Phone app");
  const at = builtAt ? new Date(builtAt) : null;
  if (!at || Number.isNaN(at.getTime())) return where;
  const day = at.toLocaleDateString(getLang() === "es" ? "es-US" : "en-US", { timeZone: "America/Chicago", month: "short", day: "numeric" });
  return `${where}, ${day}`;
}

const BUILT_AT = typeof __APP_BUILT_AT__ === "string" ? __APP_BUILT_AT__ : "";

export function BugReportAttachments({ context }: { context: BugReportContext }) {
  const items = bugReportItems(context);
  useLanguage();
  return (
    // Design audit area 09 M6: a text link with a chevron, not a grey pill that read as a disabled control.
    <details data-bug-report-attachments="" className="group">
      <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-ds-13 font-semibold [&::-webkit-details-marker]:hidden" style={{ color: "hsl(var(--bark))" }}>
        {wl("fd.bug.what", "What we'll send with your report")}
        <ChevronDown aria-hidden className="h-4 w-4 transition-transform group-open:rotate-180" />
      </summary>
      <p className="mt-1 text-ds-11 text-muted-foreground">{wl("fd.bug.why", "So we can see what went wrong. No photos, passwords or card details.")}</p>
      <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-ds-11">
        {items.map((i) => (
          <div key={i.label} className="contents">
            <dt className="text-muted-foreground">{PLAIN_LABEL[i.label] ? wl(PLAIN_KEY[i.label], PLAIN_LABEL[i.label]) : i.label}</dt>
            <dd className="min-w-0 break-words text-foreground">{i.label === "Recent errors" ? (context.errors.length ? String(context.errors.length) : wl("fd.bug.none", "None")) : i.label === "App build" ? plainAppVersion(context.platform, BUILT_AT) : i.value}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
