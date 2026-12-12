/**
 * POST-H15 (posting audit 10-30 #15): the "Have a Helpr list it for me" job's three blanks were [placeholders] inside
 * one long description box, hard to fill in on a phone. Each is its own field here, over the description: a short
 * box for how many, chips for the size (the pickups question went with POST-H3, owner 10-31). Each answer is written into its own line of the description
 * (fillSellForMeBlank), so the description stays the one thing that is posted, and Continue still refuses a blank
 * left as its [placeholder] (detailsBlocker). Shown only while the description still has its blank lines.
 */
import { ChoiceChip } from "@/components/ui/ChoiceChip";
import { Input } from "@/components/ui/input";
import { FieldError } from "@/components/ui/FieldError";
import { Button } from "@/components/ui/button";
import { SELL_FOR_ME_BLANKS, fillSellForMeBlank, sellForMeBlankValue, sellForMeItemCount, sellForMePriceRange } from "@/lib/declutter/sellForMe";
import { blankIn, fillJobBlank, jobBlankLang, jobBlankValue } from "@/lib/declutter/jobBlanks";
import { MOVING_DAY_BLANKS } from "@/lib/declutter/movingDayJob";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enSellForm";

// FTU-1233 (fix queue 12-03, Q4-56): what the member reads comes from the dictionary. The answers written into the
// description are the choices in the description's own language (FTUD-153: a Spanish poster's job is written in Spanish).
const BLANK_LABEL = { count: "sf.bl.countLabel", size: "sf.bl.sizeLabel" } as const;
const SIZE_CHOICE = ["sf.bl.small", "sf.bl.furniture", "sf.bl.mix"] as const;

export function SellForMeBlanks({ description, setDescription, refused = false }: {
  description: string;
  setDescription: (v: string) => void;
  /** Continue was pressed with a blank left (POST-H15): each unanswered one says so in red, by the field itself. */
  refused?: boolean;
}) {
  useLanguage();
  const values = SELL_FOR_ME_BLANKS.map((b) => sellForMeBlankValue(description, b));
  if (values.some((v) => v === null)) return null;
  return (
    <div className="space-y-4 rounded-[20px] border border-border bg-card p-card" data-sell-for-me-blanks="">
      {SELL_FOR_ME_BLANKS.map((b, i) => {
        const value = values[i] ?? "";
        const id = `sell-for-me-${b.key}`;
        const missing = refused && value === "" ? <FieldError id={`${id}-missing`}>{t("sf.bl.missing")}</FieldError> : null;
        if (!("choices" in b)) {
          return (
            <div key={b.key} className="space-y-1.5" data-blank={b.key}>
              {/* Screen check b18 10-31 (375): the form's own Input, so this box matches Job title's below it; asked as a
                  question like the two chip rows. */}
              <label htmlFor={id} className="block text-ds-15 font-semibold">{t(BLANK_LABEL[b.key])}</label>
              <Input id={id} inputMode="numeric" maxLength={40} placeholder={t("sf.bl.howMany")} value={value}
                aria-invalid={missing ? true : undefined} aria-describedby={missing ? `${id}-missing` : undefined}
                onChange={(e) => setDescription(fillSellForMeBlank(description, b, e.target.value))} />
              {missing}
            </div>
          );
        }
        return (
          <fieldset key={b.key} className="space-y-1.5" data-blank={b.key}>
            <legend className="text-ds-15 font-semibold">{t(BLANK_LABEL[b.key])}</legend>
            <div className="flex flex-wrap gap-2">
              {(blankIn(b, jobBlankLang(description, b) ?? "en").choices ?? b.choices).map((c, j) => {
                const on = value === c;
                return (
                  <ChoiceChip key={c} pressed={on}
                    onClick={() => setDescription(fillSellForMeBlank(description, b, on ? "" : c))}>
                    {SIZE_CHOICE[j] ? t(SIZE_CHOICE[j]) : c}
                  </ChoiceChip>
                );
              })}
            </div>
            {missing}
          </fieldset>
        );
      })}
    </div>
  );
}

/**
 * POST-H2 (owner 10-31 ~9:35 PM): on the price step of a "Have a Helpr list it for me" job, a suggested range from the
 * item count the poster gave ("How many items"), with one tap to use the middle of it. The price box above stays the
 * poster's: any price can still be typed. Nothing shows when the count has no number in it.
 */
export function SellForMePriceSuggestion({ description, budget, onUse }: {
  description: string;
  budget: number;
  onUse: (dollars: number) => void;
}) {
  useLanguage();
  const count = sellForMeItemCount(sellForMeBlankValue(description, SELL_FOR_ME_BLANKS[0]));
  const range = sellForMePriceRange(count);
  if (!range || count == null) return null;
  return (
    <section aria-label={t("sf.bl.suggestedAria")} className="rounded-2xl border border-border bg-card p-4" data-sell-for-me-price="">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-semibold text-foreground">{count === 1 ? t("sf.bl.suggestedOne") : t("sf.bl.suggestedN", { n: count })}</p>
        <p className="shrink-0 whitespace-nowrap font-semibold tabular-nums" style={{ color: "hsl(var(--burnt-sienna))" }}>
          ${range.low}–${range.high}
        </p>
      </div>
      <p className="mt-1 text-ds-13 text-muted-foreground">{t("sf.bl.perItem")}</p>
      {budget !== range.pick && (
        <Button type="button" size="sm" className="btn-grad-primary mt-3" onClick={() => onUse(range.pick)}>
          {t("sf.bl.use", { n: range.pick })}
        </Button>
      )}
    </section>
  );
}

/**
 * FTUD-99 (Declutter first-time-user audit 12-11): the moving-day job was three [placeholders] in one text box. Each
 * is its own field now, as Sell it for me's are: a box for what needs moving, chips for stairs and for the truck. Each
 * answer is written into its own line of the description (fillJobBlank, in the line's own language), so the
 * description stays the one thing that is posted and Continue still refuses a blank left as its [placeholder].
 * Shown only while the description still has all three lines.
 */
export function MovingDayBlanks({ description, setDescription, refused = false }: {
  description: string;
  setDescription: (v: string) => void;
  refused?: boolean;
}) {
  const { lang } = useLanguage();
  const answerThis = t("sf.bl.missing");
  const values = MOVING_DAY_BLANKS.map((b) => jobBlankValue(description, b));
  if (values.some((v) => v === null)) return null;
  return (
    <div className="space-y-4 rounded-[20px] border border-border bg-card p-card" data-moving-day-blanks="">
      {MOVING_DAY_BLANKS.map((b, i) => {
        const value = values[i] ?? "";
        const id = `moving-day-${b.key}`;
        const shown = blankIn(b, lang);
        const missing = value === "" && refused ? <FieldError id={`${id}-missing`}>{answerThis}</FieldError> : null;
        if (!("choices" in b)) {
          return (
            <div key={b.key} data-blank={b.key} className="space-y-1.5">
              <label htmlFor={id} className="block text-ds-15 font-semibold">{shown.label}</label>
              <Input id={id} maxLength={120} value={value}
                aria-invalid={missing ? true : undefined} aria-describedby={missing ? `${id}-missing` : undefined}
                onChange={(e) => setDescription(fillJobBlank(description, b, e.target.value))} />
              {missing}
            </div>
          );
        }
        // The chips write the choice in the line's own language; they read in the member's.
        const written = blankIn(b, jobBlankLang(description, b) ?? "en").choices ?? b.choices;
        return (
          <fieldset key={b.key} className="space-y-1.5" data-blank={b.key}>
            <legend className="text-ds-15 font-semibold">{shown.label}</legend>
            <div className="flex flex-wrap gap-2">
              {written.map((c, j) => {
                const on = value === c;
                return (
                  <ChoiceChip key={c} pressed={on} onClick={() => setDescription(fillJobBlank(description, b, on ? "" : c))}>
                    {shown.choices?.[j] ?? c}
                  </ChoiceChip>
                );
              })}
            </div>
            {missing}
          </fieldset>
        );
      })}
    </div>
  );
}
