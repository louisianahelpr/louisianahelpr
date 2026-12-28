import { useState } from "react";
import { Plus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { wordInLang } from "@/lib/i18n/inLang";
import { STREET_ADDRESS_RULE } from "@/lib/streetAddressRule";
import type { AddFormState, Platform } from "./types";
import { EMPTY_FORM, PLATFORM_HELP, PLATFORM_LABELS } from "./types";

// ---------------------------------------------------------------------------
// Cleaning-budget validation
//
// `cleaning_budget` is the FLAT dollar budget every imported cleaning job is
// pre-filled with (str-ical-sync imports each checkout; Post a Job fills the
// budget from it, Q768), so it is real money the host is committing to. The input advertises min/max, but
// it lives outside a <form> so browser constraint validation never fires —
// these bounds are the ones actually enforced, in the UI and again at save.
// ---------------------------------------------------------------------------

/** Lowest cleaning budget a host may set (matches the input's `min`). */
const CLEANING_BUDGET_MIN = 10;
/** Highest cleaning budget a host may set (matches the input's `max`). */
const CLEANING_BUDGET_MAX = 999;

export type CleaningBudgetCheck =
  | { value: number; error: null }
  | { value: null; error: string };

/**
 * Parse + bound-check the raw "Cleaning budget ($)" field. Returns the dollar
 * amount or a message to show the host. Uses `Number`, not `parseFloat`, so
 * "80abc" is rejected rather than quietly read as 80 — and never substitutes a
 * default the host didn't choose.
 */
export function validateCleaningBudget(raw: string): CleaningBudgetCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: wordInLang("jt.str.enterACleaningBudget", "Enter a cleaning budget.") };
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { value: null, error: wordInLang("jt.str.enterTheCleaningBudgetAs", "Enter the cleaning budget as a number, like 80.") };
  }
  if (parsed < CLEANING_BUDGET_MIN) {
    return { value: null, error: wordInLang("jt.str.cleaningBudgetMustBeAt", `Cleaning budget must be at least $${CLEANING_BUDGET_MIN}.`, { min: CLEANING_BUDGET_MIN }) };
  }
  if (parsed > CLEANING_BUDGET_MAX) {
    return { value: null, error: wordInLang("jt.str.cleaningBudgetCantBeMore", `Cleaning budget can't be more than $${CLEANING_BUDGET_MAX}.`, { max: CLEANING_BUDGET_MAX }) };
  }
  // Money — keep it to cents so the column (numeric(10,2)) stores what's shown.
  return { value: Math.round(parsed * 100) / 100, error: null };
}

/**
 * Shape-check the iCal feed URL before it's written to the DB — a pasted
 * listing URL (the common mistake) would otherwise sit silently broken until
 * the first sync fails. Accepts http(s) URLs pointing at an .ics feed and
 * the webcal:// scheme Apple Calendar hands out.
 */
function validateIcalUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null; // emptiness is handled by the disabled button
  if (/^webcal:\/\/.+/i.test(trimmed)) return null;
  if (!/^https?:\/\/.+/i.test(trimmed)) {
    return wordInLang("jt.str.thatDoesntLookLikeA", "That doesn't look like a calendar link — it should start with https:// or webcal://.");
  }
  if (!/\.ics(\?|#|$)/i.test(trimmed) && !/[?&]/.test(trimmed)) {
    return wordInLang("jt.str.thatLooksLikeARegular", "That looks like a regular page link, not a calendar feed — look for the .ics export link.");
  }
  return null;
}

// ---------------------------------------------------------------------------
// Add Calendar form
// ---------------------------------------------------------------------------
export function AddCalendarForm({
  onAdd,
  loading,
  initial,
  focusUrl = false,
}: {
  onAdd: (form: AddFormState) => void;
  loading: boolean;
  /** FTU-0635: editing a connected calendar opens this form filled with its values and saves them in place. */
  initial?: AddFormState;
  /** FTU-0635: "Fix link" on a failed sync opens Edit with the link field ready to type in. */
  focusUrl?: boolean;
}) {
  const [form, setForm] = useState<AddFormState>(initial ?? EMPTY_FORM);
  const editing = !!initial;

  const set = <K extends keyof AddFormState>(k: K, v: AddFormState[K]) =>
    setForm((prev) => ({ ...prev, [k]: v }));

  const helpUrl = PLATFORM_HELP[form.platform];

  // Only gates the save when auto-create is ON — with the toggle off the field
  // is hidden and no cleaning job is ever posted from this feed.
  const budgetError = form.auto_create_cleaning
    ? validateCleaningBudget(form.cleaning_budget).error
    : null;
  const icalUrlError = validateIcalUrl(form.ical_url);

  return (
    <div className="space-y-4">
      {/* Platform selector */}
      <div>
        <Label className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wordInLang("jt.str.platform", "Platform")}
        </Label>
        <div className="flex flex-wrap gap-2 mt-1.5">
          {(Object.keys(PLATFORM_LABELS) as Platform[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => set("platform", p)}
              // The SELECTED chip wears the shared gloss, like every other
              // selected control in the app. It was a flat inline
              // `background: hsl(var(--bark))` — measured `background-image:
              // none` — sitting next to primary buttons that all carry the
              // gradient. Applied as a plain conditional class, NOT as a
              // Tailwind `data-[…]:btn-grad-primary` variant: variants only
              // compose over utilities Tailwind generates, and
              // `.btn-grad-primary` is hand-written in index.css, so the
              // variant form emits no CSS at all and fails silently.
              // The unselected branch keeps its inline tint (there is no
              // gradient to preserve there); the selected branch must not set
              // `background`, because the shorthand would reset the very
              // `background-image` the class provides.
              className={cn(
                "rounded-ds-md px-3 py-1 font-sans font-semibold transition-all text-ds-12",
                form.platform === p && "btn-grad-primary",
              )}
              style={{
                ...(form.platform === p ? {} : { background: "hsl(var(--bark) / 0.08)" }),
                color: form.platform === p ? "hsl(var(--parchment))" : "hsl(var(--bark))",
                border: "0.5px solid hsl(var(--bark) / 0.3)",
              }}
            >
              {p === "other" ? wordInLang("jt.str.platformOther", PLATFORM_LABELS.other) : PLATFORM_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      {/* PRO-12: Booking.com names every entry the same, so closed dates cannot be told from stays. */}
      {form.platform === "booking_com" && (
        <p className="font-sans text-ds-12 leading-snug text-foreground" data-booking-note="">
          {wordInLang("jt.str.bookingNote", "Booking.com doesn't say which dates are guests and which ones you closed yourself, so a cleaning shows for both. Skip the ones you don't need.")}
        </p>
      )}

      {/* iCal URL */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <Label htmlFor="ical-url" className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("jt.str.calendarUrlIcalIcs", "Calendar URL (iCal / .ics)")}
          </Label>
          {helpUrl && (
            <a
              href={helpUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-ds-12" style={{ color: "hsl(var(--burnt-sienna))" }}
            >
              {wordInLang("jt.str.howToFindThis", "How to find this →")}
            </a>
          )}
        </div>
        <Input
          id="ical-url"
          type="url"
          value={form.ical_url}
          autoFocus={focusUrl}
          // FTU-0638: an example of what a calendar link looks like.
          placeholder="https://www.airbnb.com/calendar/ical/….ics"
          onChange={(e) => set("ical_url", e.target.value)}
          className="rounded-ds-md"
          aria-invalid={!!icalUrlError}
          aria-describedby={icalUrlError ? "ical-url-error" : undefined}
        />
        {icalUrlError && (
          <p id="ical-url-error" className="mt-1 text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
            {icalUrlError}
          </p>
        )}
      </div>

      {/* Property name; the address gets its own full-width row below (FTU-0637). */}
      <div>
        <div>
          <Label htmlFor="str-property-name" className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("jt.str.propertyName", "Property name")}
          </Label>
          <Input
            id="str-property-name"
            placeholder={wordInLang("jt.str.eGLakehouse", "e.g. Lakehouse")}
            value={form.property_name}
            onChange={(e) => set("property_name", e.target.value)}
            className="rounded-ds-md mt-1"
          />
        </div>
      </div>
      {/* FTU-0637: this becomes the drafted job's location, so it asks for the street address, full width (the
          half-width box cut its hint at 375), with Post a job's own rule about who sees it. */}
      <div>
        <Label htmlFor="str-property-address" className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wordInLang("str.addr.label", "Property street address")}
        </Label>
        <Input
          id="str-property-address"
          placeholder={wordInLang("str.addr.placeholder", "123 Main St, Lafayette")}
          value={form.property_address}
          onChange={(e) => set("property_address", e.target.value)}
          className="rounded-ds-md mt-1"
          aria-describedby="str-property-address-help"
        />
        <p id="str-property-address-help" className="text-ds-12 text-muted-foreground mt-1" data-str-address-help="">
          {wordInLang("str.addr.help", `Helprs see only the town. ${STREET_ADDRESS_RULE}`)}
        </p>
      </div>

      {/* Auto-create toggle + budget */}
      <div
        className="rounded-ds-md p-3 space-y-3"
        style={{
          background: "hsl(var(--burnt-sienna) / 0.06)",
          border: "0.5px solid hsl(var(--burnt-sienna) / 0.2)",
        }}
      >
        <div className="flex items-center justify-between">
          <div>
            {/* Named the same way the budget Input below it is: a real
                <Label htmlFor>. Radix's Switch is a <button role="switch">
                with no content, so without this it announces as an unnamed
                switch. */}
            <Label
              htmlFor="str-auto-create-cleaning"
              id="str-auto-create-cleaning-label"
              className="font-medium text-ds-14 mb-0 cursor-pointer"
              style={{ color: "hsl(var(--ink-deep))" }}
            >
              {wordInLang("jt.str.draftACleaningJobAt", "Draft a cleaning job at each checkout")}
            </Label>
            <p className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wordInLang("jt.str.getACleaningJobReady", "Get a cleaning job ready to post after each checkout")}
            </p>
          </div>
          <Switch
            id="str-auto-create-cleaning"
            aria-labelledby="str-auto-create-cleaning-label"
            checked={form.auto_create_cleaning}
            onCheckedChange={(v) => set("auto_create_cleaning", v)}
          />
        </div>
        {form.auto_create_cleaning && (
          <div>
            <Label htmlFor="str-cleaning-budget" className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wordInLang("jt.str.cleaningBudget", "Cleaning budget ($)")}
            </Label>
            <Input
              id="str-cleaning-budget"
              type="number"
              min={CLEANING_BUDGET_MIN}
              max={CLEANING_BUDGET_MAX}
              value={form.cleaning_budget}
              onChange={(e) => set("cleaning_budget", e.target.value)}
              className="rounded-ds-md mt-1"
              aria-invalid={!!budgetError}
              aria-describedby={budgetError ? "str-cleaning-budget-error" : undefined}
            />
            {budgetError && (
              <p
                id="str-cleaning-budget-error"
                role="alert"
                className="mt-1 text-ds-12"
                style={{ color: "hsl(var(--burnt-sienna))" }}
              >
                {budgetError}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Notes */}
      <div>
        <Label htmlFor="str-cleaning-notes" className="text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {wordInLang("jt.str.cleaningNotesOptional", "Cleaning notes (optional)")}
        </Label>
        <Input
          id="str-cleaning-notes"
          value={form.cleaning_notes}
          onChange={(e) => set("cleaning_notes", e.target.value)}
          placeholder={wordInLang("str.notes.placeholder", "e.g. 2 beds, 1 bath. Strip beds, restock coffee.")}
          aria-describedby="str-cleaning-notes-help"
          className="rounded-ds-md mt-1"
        />
        {/* Fix queue 1203 FTU-0625: these notes go in the public job description (turnoverPrefill), so a host never
            types a door or lockbox code here; the private Access & parking notes are where codes go. */}
        <p id="str-cleaning-notes-help" className="mt-1 text-ds-12 text-muted-foreground" data-str-notes-public="">
          {wordInLang("str.notes.public", "Goes in your public job description. Put door, lockbox or Wi-Fi codes in “Access & parking notes” when you post. Only the Helpr you book sees those.")}
        </p>
      </div>

      <Button
        onClick={() => onAdd(form)}
        disabled={loading || !form.ical_url.trim() || !!icalUrlError || !!budgetError}
        className="w-full"
      >
        {/* The `style={{ background: "hsl(var(--bark))" }}` that used to sit
            here was silent gloss-killer #2 from CLAUDE.md, verbatim: an inline
            `background` SHORTHAND resets `background-image`, so the default
            Button variant's `btn-grad-primary` gradient was overwritten by a
            flat bark fill. The class was still on the element, so the class
            list read correct — only the computed `background-image` showed it.
            This is the page's one primary CTA; it now inherits the same gloss
            every other primary control in the app wears. */}
        {loading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : editing ? null : <Plus className="w-4 h-4 mr-2" />}
        {editing
          ? loading ? wordInLang("str.edit.saving", "Saving…") : wordInLang("str.edit.save", "Save changes")
          : loading ? wordInLang("jt.str.connecting", "Connecting…") : wordInLang("jt.str.connectCalendar", "Connect calendar")}
      </Button>
    </div>
  );
}
