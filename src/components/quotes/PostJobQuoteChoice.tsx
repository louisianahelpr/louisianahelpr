/**
 * Post a Job, chosen at the top of the form (owner Q1, Q4; moved to the top
 * as pills 2026-10-19): "Set a price" (today's flow: a budget, then Review &
 * Pay) or "Get quotes" (no price; Helprs near you send
 * theirs for 24 hours, 48 hours or 3 days, 48 hours by default). Shown only
 * while the hidden 'quotes' switch is on for the member, and only for a
 * one-time job with no direct offer (a series, a crew job or an offer to one
 * Helpr keep today's flow).
 *
 * Get quotes has its own Review (A2-C32): "Ask for quotes" there sends the same details, address and schedule the form
 * holds to create_quote_request; nothing is charged. The poster pays later,
 * when they book a quote, through the one escrow checkout.
 */
import { hideUnopenedInApp } from "@/lib/hideUnopenedInApp";
import { raceVisibleDeadline } from "@/lib/visibleDeadline";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { CircleDollarSign } from "lucide-react";
import { SectionCard } from "@/components/postjob/SectionCard";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Button } from "@/components/ui/button";
import { formatJobDate } from "@/lib/dateUtils";
import { wordInLang } from "@/lib/i18n/inLang";
import { useQueryClient } from "@tanstack/react-query";
import { composeJobAddress, geocodeAddress } from "@/lib/geocode";
import { composeLocationString } from "@/pages/post-job/postJobFormHelpers";
import { report } from "@/lib/errorLogger";
import {
  QUOTE_WINDOWS,
  createQuoteRequest,
  quotePhotoUrl,
  removeQuotePhotos,
  uploadQuotePhoto,
  type QuoteWindowHours,
} from "@/lib/quotes/api";
import { quoteErrorMessage } from "@/lib/quotes/errors";
import "@/lib/i18n/enPostJob";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import { taxKindFor } from "@/lib/salesTax";
import { useCurrentUser } from "@/hooks/useCurrentUser";

export type PriceMode = "price" | "quotes";

/** What happens next, one line per choice (owner 2026-10-19: say it under the pills). Q2613 (Jobs audit 1102b row 27):
 * it says only what this choice means. Words: postJob.f.priceNext.* (design audit r2 #32: in Spanish too). */
const PRICE_MODE_NEXT: Record<PriceMode, MsgKey> = {
  price: "postJob.f.priceNext.price",
  quotes: "postJob.f.priceNext.quotes",
};

/**
 * The top of Post a Job (owner 2026-10-19: quotes live inside Post a Job):
 * "Set a price" or "Get quotes", as the app's pill choice (SegmentedControl:
 * olive gloss on the picked pill), with one line on what happens next.
 *
 * `quotesComingSoon` (everyone without the 'quotes' switch): "Get quotes" is
 * greyed with a small "Coming soon" under it (owner 10-31: the website keeps it), marked aria-disabled, and the
 * choice never moves off "Set a price". FTU-1596 / FTU-0896: with only one real answer there is no "How do you want
 * to price it?" question, and the line under the pills says so from the start, calling them Helprs ("local pros"
 * was a new word). A toast.info would be silenced by src/lib/toastPolicy.ts.
 */
export function PriceModeChoice({
  value,
  onChange,
  quotesComingSoon = false,
}: {
  value: PriceMode;
  onChange: (v: PriceMode) => void;
  quotesComingSoon?: boolean;
}) {
  const { t: tr } = useLanguage();
  // The iPhone app shows no disabled "Get quotes" (owner 10-31, src/lib/hideUnopenedInApp.ts): with quotes not open
  // the only choice is "Set a price", so the whole choice is left out and the job stays priced. The website keeps it.
  if (quotesComingSoon && hideUnopenedInApp()) return null;
  return (
    <div data-price-mode-choice>
      {!quotesComingSoon && (
        <p className="mb-2 text-sm font-semibold text-foreground">
          {tr("postJob.f.priceHow")}
        </p>
      )}
      <SegmentedControl
        ariaLabel={tr("postJob.f.priceHowAria")}
        // Q2611 (Jobs audit 1102b row 25): the shared control's 11 px labels were tiny in this full-width pill.
        // Guard: src/test/priceModeLabelsReadable.test.tsx.
        optionClassName="text-ds-15"
        value={value}
        onChange={(v) => {
          if (v === "quotes" && quotesComingSoon) {
            // A tap on the greyed pill changes nothing; the line under the pills already says why.
            return;
          }
          onChange(v as PriceMode);
        }}
        options={[
          { value: "price", label: tr("postJob.f.priceSet") },
          quotesComingSoon
            ? {
                value: "quotes",
                ariaLabel: tr("postJob.f.priceQuotesSoonAria"),
                unavailable: true,
                label: (
                  <span className="flex flex-col items-center leading-tight text-muted-foreground/60" data-quotes-coming-soon>
                    <span>{tr("postJob.f.priceQuotes")}</span>
                    <span className="text-ds-12 font-medium">{tr("postJob.f.comingSoon")}</span>
                  </span>
                ),
              }
            : { value: "quotes", label: tr("postJob.f.priceQuotes") },
        ]}
      />
      <p className="mt-2 text-sm text-muted-foreground" aria-live="polite">
        {quotesComingSoon ? tr("postJob.f.quotesSoonLine") : tr(PRICE_MODE_NEXT[value])}
      </p>
    </div>
  );
}

/** The quote window switch's label size: the price choice's own (Q2611). */
const QUOTE_WINDOW_OPTION_TEXT = "text-ds-15";

/** The windows' words, by length (QUOTE_WINDOWS holds the English). */
const WINDOW_KEY: Record<QuoteWindowHours, string> = { 24: "qt.ask.h24", 48: "qt.ask.h48", 72: "qt.ask.h72" };

interface QuoteRequestSectionProps {
  stepNumber: number;
  windowHours: QuoteWindowHours;
  onWindowChange: (h: QuoteWindowHours) => void;
  /** JPO-11: the days of an "Any day this week works" job. A quote is for one day, so the poster picks it here. */
  days?: string[];
  onPickDay?: (day: string) => void;
}

function QuoteWindowSection({ stepNumber, windowHours, onWindowChange, days = [], onPickDay }: QuoteRequestSectionProps) {
  const takeFor = wordInLang("qt.ask.window", "Take quotes for");
  return (
    <SectionCard stepNumber={stepNumber} title={wordInLang("qt.ask.section", "Quotes")} icon={CircleDollarSign} complete={days.length === 0}>
      {days.length > 0 && (
        <div className="mb-4 space-y-2" data-quote-one-day="">
          <p className="text-sm font-semibold text-foreground" id="quote-day-label">{wordInLang("qt.ask.oneDay", "Quotes need one day. Which day works best?")}</p>
          <div role="group" aria-labelledby="quote-day-label" className="flex flex-wrap gap-2">
            {days.map((day) => (
              <Button key={day} type="button" size="sm" variant="outline" onClick={() => onPickDay?.(day)}>{formatJobDate(day)}</Button>
            ))}
          </div>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        {wordInLang("qt.ask.how", "Each quote comes with a note and when they can do it. You can pick one, counter, or set your own price instead.")}
      </p>
      <p className="mt-4 text-sm font-medium text-foreground" id="quote-window-label">
        {takeFor}
      </p>
      <div className="mt-2" aria-labelledby="quote-window-label">
        <SegmentedControl
          ariaLabel={takeFor}
          // Polish audit 11-27 #116: the same 15px labels as the Set a price / Get quotes switch above it (it was the
          // shared control's 11px). Guard: src/test/quoteWindowLabelsReadable1127.test.tsx.
          optionClassName={QUOTE_WINDOW_OPTION_TEXT}
          value={String(windowHours)}
          onChange={(v) => onWindowChange(Number(v) as QuoteWindowHours)}
          options={QUOTE_WINDOWS.map((w) => ({ value: String(w.value), label: wordInLang(WINDOW_KEY[w.value], w.label) }))}
        />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">{wordInLang("qt.ask.early", "Quotes close earlier if the job starts sooner.")}</p>
    </SectionCard>
  );
}

/** The fields of the Post a Job form a quote request uses. */
interface QuoteRequestFormFields {
  title: string;
  description: string;
  category: string;
  streetAddress: string;
  city: string;
  addrState: string;
  zipCode: string;
  dateNeeded: string;
  startTime: string;
  isFlexibleSchedule: boolean;
  estimatedHours: string;
  parish: string | null;
  /** The poster's taxed-kind answer from Details (TaxKindQuestion; jobs.tax_kind, Q2083). */
  taxKind: "item_repair" | "fabric_cleaning" | "clothes_cleaning" | "clothing_alterations" | null;
  /** JOBS-18: what Review lists and the request now carries. */
  imageFiles: File[];
  credentialTier: number;
  requirePhotoProof: boolean;
}

/** Sends the quote request from Review (A2-C32: Get quotes has a Review screen too, then "Ask for quotes"). */
export function useAskForQuotes(windowHours: QuoteWindowHours) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useCurrentUser();
  const { t } = useLanguage();
  const [sending, setSending] = useState(false);

  async function ask(f: QuoteRequestFormFields) {
    if (sending) return;
    setSending(true);
    // JOBS-18: the photos go up first, to the poster's own quotes folder; a request that is then refused takes them back.
    const uploaded: string[] = [];
    let photosFailed = 0;
    try {
      if (user) {
        for (const file of f.imageFiles) {
          try {
            uploaded.push(await uploadQuotePhoto(user.id, file));
          } catch (photoErr) {
            photosFailed += 1;
            report(photoErr, { severity: "warning", tags: { source: "quotes.askForQuotes.photo" } });
          }
        }
      }
      const location = composeLocationString(f);
      // Best effort and capped like Post a Job's: a request without a map
      // point still takes quotes.
      // 2.5 s of VISIBLE time (raceVisibleDeadline): a backgrounded app does
      // not burn the wait; past it the request goes without a map point.
      let coords: { latitude: number; longitude: number } | null = null;
      try {
        coords = await raceVisibleDeadline(
          geocodeAddress(composeJobAddress({ streetAddress: f.streetAddress, city: f.city, state: f.addrState, zipCode: f.zipCode })),
          2500,
          "geocode_timeout",
        );
      } catch (geoErr) {
        report(geoErr, { severity: "warning", tags: { source: "quotes.askForQuotes.geocode" } });
      }
      const hours = f.estimatedHours ? Number.parseFloat(f.estimatedHours) : NaN;
      const id = await createQuoteRequest({
        title: f.title.trim(),
        description: f.description.trim(),
        category: f.category,
        dateNeeded: f.dateNeeded,
        // JPO-11: a start the poster picked goes with the request even when they are flexible about it (Review shows
        // "9:00 AM · Flexible"); it was dropped. "Any time that day" holds no start.
        startTime: f.startTime || null,
        estimatedHours: Number.isFinite(hours) && hours > 0 ? hours : null,
        location,
        latitude: coords?.latitude ?? null,
        longitude: coords?.longitude ?? null,
        parish: f.parish,
        windowHours,
        // Q2083 (b): the booked job's checkout prices sales tax at this ZIP; cut like Post a Job's (jobSubmitHelpers).
        zipCode: f.zipCode.replace(/\D/g, "").slice(0, 5),
        // Audit 11-21 (S32): only an answer this category offers, as buildJobInsertPayload does.
        taxKind: taxKindFor(f.category, f.taxKind),
        photos: uploaded.map(quotePhotoUrl),
        credentialTier: f.credentialTier,
        requirePhotoProof: f.requirePhotoProof,
      });
      if (photosFailed > 0) toast.error(t(photosFailed === 1 ? "postJob.m.quotePhotoFailedOne" : "postJob.m.quotePhotosFailed", { n: photosFailed }));
      void qc.invalidateQueries({ queryKey: ["quotes"] });
      toast(wordInLang("qt.ask.up", "Your request is up"), { description: wordInLang("qt.ask.upBody", "We'll let you know when quotes come in.") });
      navigate(`/quotes/request/${id}`);
    } catch (err) {
      void removeQuotePhotos(uploaded);
      toast.error(quoteErrorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return { sending, ask };
}

/**
 * The quote window section, mounted only while "Get quotes" is picked. The window lives in the form
 * (usePostJobForm) so Review reads it; the ask goes out from Review (useAskForQuotes).
 */
export function QuoteRequestSection(props: QuoteRequestSectionProps) {
  return <QuoteWindowSection {...props} />;
}
