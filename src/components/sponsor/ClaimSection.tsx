/**
 * Section L, the sign-up ("Join the Giveaways"): the advent calendar (days 1-25, every day
 * selectable, counts only, never names; "Full" at the per-day cap), the
 * sign-up form and the thank-you. The page checks the form for instant
 * messages with the SAME validator the server runs
 * (supabase/functions/_shared/sponsorSignup.ts); the server decides.
 */
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { sponsorPage as C } from "@/content/sponsorPage";
import { dayStartUtc, daysLabel } from "@/lib/sponsor/dates";
import type { SponsorPublicState, SponsorSignupPayload, SponsorSubmitResult } from "@/lib/sponsor/types";
import { checkLogo, closedGiveawayDays, giveawaysOver, validateSponsorSignup } from "../../../supabase/functions/_shared/sponsorSignup";
import { Icon, StarRule } from "./Decor";
import { lineupCount } from "./Sections";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { Input } from "@/components/ui/input";
import { NativeRadio } from "@/components/ui/NativeRadio";
import { Textarea } from "@/components/ui/textarea";
import { ToggleChip } from "@/components/ui/ToggleChip";
import { report } from "@/lib/errorLogger";

const E = C.claim.errors;
const F = C.claim.form;
const DAYS = Array.from({ length: C.event.lastDay - C.event.firstDay + 1 }, (_, i) => C.event.firstDay + i);

/** Field ids, each written once: the label (Field's htmlFor) and the control share it. */
const ID = {
  brand: "lh25-brand",
  contact: "lh25-contact",
  email: "lh25-email",
  phone: "lh25-phone",
  prize: "lh25-prize",
  website: "lh25-website",
  ig: "lh25-ig",
  fb: "lh25-fb",
  tt: "lh25-tt",
  logo: "lh25-logo",
  notes: "lh25-notes",
} as const;
/** The section's anchor (the hero and final buttons scroll to it); one of three exclusive branches renders it. */
const CLAIM_ID = "claim";

type FieldKey = keyof SponsorSignupPayload | "logo";

/** The message for a validator/server error code on a field. Exported for its test. */
export function errorMessage(code: string | undefined): string | null {
  switch (code) {
    case undefined: return null;
    case "required": return E.required;
    case "email": return E.email;
    case "days": return E.days;
    case "agree": return E.agree;
    case "url": return E.url;
    case "logoType": return E.logoType;
    case "logoSize": return E.logoSize;
    case "tooLong": return "That's a bit long. Please shorten it.";
    default: return E.generic;
  }
}

/**
 * FTU-1094 (audit 12-3): the picked days that fall in the next 3 days (Louisiana calendar days), so the page can say
 * a digital gift card or local pickup works best when a shipped prize may not arrive in time. Exported for its test.
 */
export function soonPickedDays(days: readonly number[], nowMs: number, within = 3): number[] {
  const today = Math.floor((nowMs - dayStartUtc(C.event.firstDay)) / 86_400_000) + C.event.firstDay;
  return days.filter((d) => d >= today && d - today <= within);
}

/** The "no longer open" banner for the closed days, singular or plural by how many (FTU-1474). Exported for its test. */
export function closedMessage(days: readonly number[]): string {
  return (days.length > 1 ? E.closedMany : E.closed).replace("{days}", daysLabel(days));
}

/** "3 brands joined" / "Full" for one calendar tile. Exported for its test. */
export function dayTileLabel(count: number, maxPerDay: number | null): { label: string; full: boolean } {
  if (maxPerDay !== null && count >= maxPerDay) return { label: C.claim.full, full: true };
  if (count <= 0) return { label: C.claim.dayCount.none, full: false };
  const tpl = count === 1 ? C.claim.dayCount.one : C.claim.dayCount.many;
  return { label: tpl.replace("{n}", String(count)), full: false };
}

/**
 * A tile's brand count: the sign-ups the server counts, or the published lineup's brands for that day when it
 * lists more (owner 2026-11-16: some lineup brands joined outside the form), so a day the lineup shows as taken
 * never reads "Open". It changes only the label: whether a day is full stays the server's count, which the
 * sign-up function enforces. Exported for its test.
 */
export function tileCount(state: Pick<SponsorPublicState, "dayCounts">, day: number): number {
  return Math.max(state.dayCounts[day] ?? 0, lineupCount(day));
}

/** The blank form. Exported for its test: shipping to Louisiana Helpr is the default choice (owner 11-09, 11-17). */
export const EMPTY: SponsorSignupPayload = {
  brandName: "", contactName: "", email: "", phone: "", website: "", instagram: "", facebook: "", tiktok: "",
  prizeDescription: "", shipTo: "helpr", notes: "", days: [], anyDay: false, agree: false, showOnWall: false,
  ref: null, company_fax: "",
};

const D = F.delivery;
/** The sponsor's prize delivery choice (owner 11-17): four ways, shipping to us first. */
export type PrizeDelivery = (typeof D.options)[number]["value"];

/**
 * What the sign-up sends for a delivery choice. The server's ship_to accepts only "helpr" and "winner"
 * (sponsor_signups CHECK, sponsorSignup.ts SponsorShipTo), so the server is unchanged: a digital gift card and local
 * pickup go out as "winner" (the sponsor gets it to the winner) and name the exact choice on the notes' first line.
 * Exported for its test.
 */
export function withDelivery(form: SponsorSignupPayload, delivery: PrizeDelivery): SponsorSignupPayload {
  if (delivery === "helpr" || delivery === "winner") return { ...form, shipTo: delivery };
  const option = D.options.find((o) => o.value === delivery)?.label ?? delivery;
  const line = D.noteLine.replace("{option}", option);
  const notes = form.notes.trim() ? `${line}\n${form.notes}` : line;
  return { ...form, shipTo: "winner", notes };
}

function Field({ id, label, error, hint, children }: { id: string; label: string; error: string | null; hint?: string; children: ReactNode }) {
  return (
    <div className={`lh25-field${error ? " lh25-field-error" : ""}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && !error ? <p className="lh25-hint" id={`${id}-hint`}>{hint}</p> : null}
      {error ? <p className="lh25-error" id={`${id}-error`} role="alert">{error}</p> : null}
    </div>
  );
}

export function ClaimSection({
  state,
  greetingBrand,
  refCode,
  onSubmit,
}: {
  state: SponsorPublicState;
  greetingBrand: string | null;
  refCode: string | null;
  onSubmit: (payload: SponsorSignupPayload, logo: File | null) => Promise<SponsorSubmitResult>;
}) {
  const [form, setForm] = useState<SponsorSignupPayload>(() => ({ ...EMPTY, brandName: greetingBrand ?? "", ref: refCode }));
  const [delivery, setDelivery] = useState<PrizeDelivery>("helpr");
  const [logo, setLogo] = useState<File | null>(null);
  const [errors, setErrors] = useState<Partial<Record<FieldKey, string>>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ days: number[]; anyDay: boolean; brand: string; delivery: PrizeDelivery; email: string } | null>(null);
  const [extraFull, setExtraFull] = useState<number[]>([]);
  // FTU-1104: days the server refused because their giveaway started while the form was open.
  const [extraClosed, setExtraClosed] = useState<number[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);

  const set = <K extends keyof SponsorSignupPayload>(k: K, v: SponsorSignupPayload[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const fullDays = useMemo(() => {
    const s = new Set(extraFull);
    // Full is the server's own count (it enforces the cap); the lineup only changes what a tile SAYS.
    for (const d of DAYS) if (dayTileLabel(state.dayCounts[d] ?? 0, state.maxPerDay).full) s.add(d);
    return s;
  }, [state, extraFull]);

  // FTU-1474 (audit 12-3): redraw every minute, so a page left open past 7 PM shows the day that just went up as Done.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  // audit 12-1 #12: a day whose post is up is closed (sponsor-25days refuses it too). FTU-1474 (audit 12-3): read on
  // every render, and again on a tap, so a page left open past 7 PM stops offering the day that just went up.
  // FTU-1104: plus days the server refused because their giveaway started while the form was open.
  const nowMs = Date.now();
  const closedDays = new Set([...closedGiveawayDays(DAYS, nowMs), ...extraClosed]);
  // FTU-1093 (audit 12-3): every December day is done: no calendar, no any-day box; the sign-up is for next December.
  const over = giveawaysOver(nowMs);

  const toggleDay = (d: number) => {
    if (fullDays.has(d) || closedDays.has(d) || (!form.days.includes(d) && closedGiveawayDays([d], Date.now()).length > 0)) return;
    const on = !form.days.includes(d);
    const days = on ? [...form.days, d].sort((a, b) => a - b) : form.days.filter((x) => x !== d);
    setForm((f) => ({ ...f, days, anyDay: days.length > 0 ? false : f.anyDay }));
    if (errors.days) setErrors((e) => ({ ...e, days: undefined }));
  };

  const pickLogo = (file: File | null) => {
    setLogo(null);
    setErrors((e) => ({ ...e, logo: undefined }));
    if (!file) return;
    const bad = checkLogo(file.type, file.size);
    if (bad) {
      setErrors((e) => ({ ...e, logo: errorMessage(bad) ?? undefined }));
      return;
    }
    setLogo(file);
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    if (busy) return;
    setBanner(null);
    const payload = withDelivery(over ? { ...form, days: [], anyDay: true } : form, delivery);
    const v = validateSponsorSignup({ ...payload });
    const errs: Partial<Record<FieldKey, string>> = {};
    if (!v.ok) for (const [k, code] of Object.entries(v.errors)) errs[k as FieldKey] = errorMessage(code) ?? undefined;
    if (errors.logo) errs.logo = errors.logo;
    if (Object.values(errs).some(Boolean)) {
      setErrors(errs);
      const first = Object.keys(errs).find((k) => errs[k as FieldKey]);
      const target = first === "days" ? document.getElementById("lh25-days") : (formRef.current?.querySelector<HTMLElement>(`[name="${first}"]:not([aria-hidden="true"])`) ?? document.getElementById(`lh25-${first}`));
      target?.focus({ preventScroll: false });
      return;
    }
    setBusy(true);
    try {
      const res = await onSubmit(payload, logo);
      if (res.ok) {
        setDone({ days: res.days, anyDay: res.anyDay, brand: form.brandName.trim(), delivery, email: form.email.trim() });
        requestAnimationFrame(() => doneRef.current?.focus());
        return;
      }
      if (res.kind === "full") {
        // FTU-1104: a day that started while the form was open is over, not full.
        const started = closedGiveawayDays(res.fullDays, Date.now());
        const filled = res.fullDays.filter((d) => !started.includes(d));
        setExtraFull((x) => [...new Set([...x, ...filled])]);
        setExtraClosed((x) => [...new Set([...x, ...started])]);
        setForm((f) => ({ ...f, days: f.days.filter((d) => !res.fullDays.includes(d)) }));
        setBanner([
          filled.length ? E.full.replace("{days}", daysLabel(filled)) : null,
          started.length ? E.started.replace("{days}", daysLabel(started)) : null,
        ].filter(Boolean).join(" "));
      } else if (res.kind === "closed") {
        // FTU-1474 (audit 12-3): the day's post went up while the form was open; say so, not "just filled up".
        setExtraClosed((x) => [...new Set([...x, ...res.closedDays])]);
        setForm((f) => ({ ...f, days: f.days.filter((d) => !res.closedDays.includes(d)) }));
        setBanner(closedMessage(res.closedDays));
      } else if (res.kind === "rateLimited") {
        setBanner(E.rateLimited);
      } else if (res.kind === "invalid") {
        const errs2: Partial<Record<FieldKey, string>> = {};
        for (const [k, code] of Object.entries(res.errors)) errs2[k as FieldKey] = errorMessage(code) ?? undefined;
        setErrors(errs2);
        // FTU-1105: say what to fix and take them to it, as the in-page check does.
        setBanner(E.fixField);
        const first2 = Object.keys(errs2).find((k) => errs2[k as FieldKey]);
        if (first2) {
          const target2 = first2 === "days" ? document.getElementById("lh25-days") : (formRef.current?.querySelector<HTMLElement>(`[name="${first2}"]:not([aria-hidden="true"])`) ?? document.getElementById(`lh25-${first2}`));
          target2?.focus({ preventScroll: false });
        }
      } else {
        // Not saved for a reason the page has no words for (network, server error): say so, keep the entries, log it.
        report(new Error("sponsor sign-up not saved"), { severity: "warning", tags: { source: "sponsor-signup", kind: res.kind } });
        setBanner(E.generic);
      }
    } catch (e) {
      // A send that throws (offline, a blocked request) must never look like success or lose the entries:
      // the form keeps every field and says so.
      report(e, { severity: "warning", tags: { source: "sponsor-signup", kind: "threw" } });
      setBanner(E.generic);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <section className="lh25-section" id={CLAIM_ID} aria-labelledby="lh25-thanks">
        <div className="lh25-thanks" ref={doneRef} tabIndex={-1} data-testid="sponsor-thanks">
          <StarRule />
          <h2 id="lh25-thanks">{over ? C.thankYou.nextYearTitle : C.thankYou.title}</h2>
          <p className="lh25-thanks-body">{over ? C.thankYou.nextYearBody : C.thankYou.body}</p>
          {done.email ? <p className="lh25-thanks-body" data-testid="sponsor-thanks-emailed">{C.thankYou.emailed.replace("{email}", done.email)}</p> : null}
          {over ? null : (
            <p className="lh25-thanks-days">
              <strong>{C.thankYou.yourDays}</strong> {done.anyDay ? C.thankYou.anyDay : daysLabel(done.days)}
            </p>
          )}
          <p className="lh25-thanks-days" data-testid="sponsor-thanks-ship">
            {done.delivery === "helpr" ? (
              <><strong>{C.thankYou.shipTo}</strong> {C.thankYou.shipInEmail}</>
            ) : (
              <><strong>{D.thankYou}</strong> {D.options.find((o) => o.value === done.delivery)?.label}</>
            )}
          </p>
          {/* Area 11b M10 (owner rule 11-17: don't confirm sponsors' days yet): the picked day is only a request, so the
              page says when the final day comes and offers no "Add to calendar" for a day that may still move. */}
          {over ? null : <p className="lh25-thanks-body" data-testid="sponsor-thanks-days-note">{C.thankYou.daysNote}</p>}
        </div>
      </section>
    );
  }

  // Sign-ups never close (owner 2026-11-18): the form always shows; the deadline line only welcomes late brands (audit 12-1 #11).
  const err = (k: FieldKey) => errors[k] ?? null;
  const describe = (id: string, k: FieldKey, hint?: boolean) => (errors[k] ? `${id}-error` : hint ? `${id}-hint` : undefined);

  return (
    <section className="lh25-section lh25-claim" id={CLAIM_ID} aria-labelledby="lh25-claim">
      <div className="lh25-section-title">
        <h2 id="lh25-claim">{over ? C.claim.nextYear.title : C.claim.title}</h2>
        <StarRule />
      </div>
      <p className="lh25-lede lh25-center">{over ? C.claim.nextYear.intro : C.claim.intro}</p>
      {over ? null : (
        <>
          <p className="lh25-deadline lh25-center">{C.claim.deadline}</p>
          <p className="lh25-hint lh25-center lh25-days-note" data-testid="claim-days-note">{C.claim.daysNote}</p>

          <div
            className={`lh25-calendar${err("days") ? " lh25-calendar-error" : ""}`}
            id="lh25-days"
            tabIndex={-1}
            role="group"
            aria-label="Pick your giveaway day or days in December"
            aria-describedby={err("days") ? "lh25-days-error" : undefined}
          >
            {DAYS.map((d) => {
              const atCap = dayTileLabel(state.dayCounts[d] ?? 0, state.maxPerDay).full;
              const { label } = dayTileLabel(tileCount(state, d), null);
              const closed = closedDays.has(d);
              const full = atCap || fullDays.has(d) || closed;
              const selected = form.days.includes(d);
              const shown = closed ? C.claim.done : full ? C.claim.full : label;
              return (
                <ToggleChip
                  key={d}
                  className={`lh25-tile min-h-[76px] sm:min-h-[96px]${selected ? " is-selected" : ""}${full ? " is-full" : ""}`}
                  pressed={selected}
                  disabled={full}
                  onClick={() => toggleDay(d)}
                  aria-label={`December ${d}, ${shown}${selected ? ", picked" : ""}`}
                >
                  {/* The space keeps the visible text "1 4 brands joined" inside the accessible name "December 1, 4 brands
                      joined" (axe label-content-name-mismatch read "14 brands joined"); a flex column draws no space. */}
                  <span className="lh25-tile-day">{d}</span>{" "}
                  <span className="lh25-tile-count">{shown}</span>
                  {selected ? <span className="lh25-tile-check" aria-hidden="true"><Icon name="check" size={14} /></span> : null}
                </ToggleChip>
              );
            })}
          </div>
          <label className="lh25-anyday min-h-11">
            <Checkbox
              checked={form.anyDay}
              onCheckedChange={(v) => {
                const on = v === true;
                setForm((f) => ({ ...f, anyDay: on, days: on ? [] : f.days }));
                if (errors.days) setErrors((x) => ({ ...x, days: undefined }));
              }}
            />
            <span>{C.claim.anyDay}</span>
          </label>
          {err("days") ? <p className="lh25-error lh25-center" id="lh25-days-error" role="alert">{err("days")}</p> : null}
          {form.days.length > 0 ? <p className="lh25-picked lh25-center">Picked: {daysLabel(form.days)}</p> : null}
          {soonPickedDays(form.days, nowMs).length > 0 ? <p className="lh25-hint lh25-center" data-testid="claim-soon-hint">{C.claim.soonHint}</p> : null}
        </>
      )}

      <form ref={formRef} className="lh25-form" onSubmit={submit} noValidate>
        {/* Honeypot: hidden from people and screen readers. The server only LOGS a filled one (it never drops a
            sign-up for it): browser autofill ignores autocomplete="off" and filled the old "Company fax" field for
            real sponsors (2026-11-17). So no name, id or label here may look like a contact field to autofill. */}
        <div className="lh25-hp" aria-hidden="true">
          <label htmlFor="lh25-hp-check">Leave this empty</label>
          <Input id="lh25-hp-check" name="lh25_hp_check" tabIndex={-1} autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other" value={form.company_fax} onChange={(e) => set("company_fax", e.target.value)} />
        </div>

        <div className="lh25-form-grid">
          <Field id={ID.brand} label={F.brandName} error={err("brandName")}>
            <Input id={ID.brand} name="brandName" autoComplete="organization" value={form.brandName} onChange={(e) => set("brandName", e.target.value)} aria-invalid={!!err("brandName")} aria-describedby={describe("lh25-brand", "brandName")} required />
          </Field>
          <Field id={ID.contact} label={F.contactName} error={err("contactName")}>
            <Input id={ID.contact} name="contactName" autoComplete="name" value={form.contactName} onChange={(e) => set("contactName", e.target.value)} aria-invalid={!!err("contactName")} aria-describedby={describe("lh25-contact", "contactName")} required />
          </Field>
          <Field id={ID.email} label={F.email} error={err("email")}>
            <Input id={ID.email} name="email" type="email" inputMode="email" autoComplete="email" value={form.email} onChange={(e) => set("email", e.target.value)} aria-invalid={!!err("email")} aria-describedby={describe("lh25-email", "email")} required />
          </Field>
          <Field id={ID.phone} label={F.phone} error={err("phone")}>
            <Input id={ID.phone} name="phone" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} aria-describedby={describe("lh25-phone", "phone")} />
          </Field>
          <Field id={ID.prize} label={F.prizeDescription} error={err("prizeDescription")} hint={F.prizeDescriptionHint}>
            <Textarea className="min-h-12" id={ID.prize} name="prizeDescription" rows={2} value={form.prizeDescription} onChange={(e) => set("prizeDescription", e.target.value)} aria-invalid={!!err("prizeDescription")} aria-describedby={describe("lh25-prize", "prizeDescription", true)} required />
          </Field>
          <Field id={ID.website} label={F.website} error={err("website")}>
            <Input id={ID.website} name="website" type="url" inputMode="url" autoComplete="url" value={form.website} onChange={(e) => set("website", e.target.value)} aria-describedby={describe("lh25-website", "website")} placeholder="https://" />
          </Field>
          <Field id={ID.ig} label={F.instagram} error={err("instagram")}>
            <Input id={ID.ig} name="instagram" value={form.instagram} onChange={(e) => set("instagram", e.target.value)} placeholder="@yourbrand" />
          </Field>
          <Field id={ID.fb} label={F.facebook} error={err("facebook")}>
            <Input id={ID.fb} name="facebook" value={form.facebook} onChange={(e) => set("facebook", e.target.value)} placeholder="your Facebook page" />
          </Field>
          <Field id={ID.tt} label={F.tiktok} error={err("tiktok")}>
            <Input id={ID.tt} name="tiktok" value={form.tiktok} onChange={(e) => set("tiktok", e.target.value)} placeholder="@yourbrand" />
          </Field>
          <Field id={ID.logo} label={F.logo} error={err("logo")} hint={logo ? `${logo.name} ✓` : F.logoHint}>
            <HiddenFileInput peer id={ID.logo} name="logo" accept="image/png,image/jpeg,image/svg+xml" onChange={(e) => { pickLogo(e.target.files?.[0] ?? null); e.target.value = ""; }} aria-describedby={describe("lh25-logo", "logo", true)} />
            <label htmlFor={ID.logo} className="lh25-file-pick" aria-hidden="true">{logo ? "Choose another file" : "Choose a file"}</label>
          </Field>
          <fieldset className="lh25-field lh25-delivery" data-testid="sponsor-delivery">
            <legend>{D.legend}</legend>
            {D.options.map((o) => (
              <label key={o.value} className="min-h-11 lh25-check" data-testid={`sponsor-delivery-${o.value}`}>
                <NativeRadio className="mt-1" name="delivery" value={o.value} checked={delivery === o.value} onChange={() => setDelivery(o.value)} />
                <span>
                  {o.label}
                  {delivery === o.value ? <span className="lh25-hint" data-testid={o.value === "helpr" ? "sponsor-ship-address" : undefined}>{o.hint}</span> : null}
                </span>
              </label>
            ))}
          </fieldset>
          <Field id={ID.notes} label={F.notes} error={err("notes")}>
            <Textarea className="min-h-12" id={ID.notes} name="notes" rows={3} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
          </Field>
        </div>

        <label className={`min-h-11 lh25-check${err("agree") ? " lh25-check-error" : ""}`}>
          <Checkbox id="lh25-agree" name="agree" checked={form.agree} onCheckedChange={(v) => set("agree", v === true)} aria-invalid={!!err("agree")} aria-describedby={err("agree") ? "lh25-agree-error" : undefined} />
          {/* Design audit area 01 #14: no lone "*" here; no other field marks itself required. */}
          <span>{F.agree}</span>
        </label>
        {err("agree") ? <p className="lh25-error" id="lh25-agree-error" role="alert">{err("agree")}</p> : null}
        <label className="min-h-11 lh25-check">
          <Checkbox name="showOnWall" checked={form.showOnWall} onCheckedChange={(v) => set("showOnWall", v === true)} />
          <span>{F.showOnWall}</span>
        </label>

        {banner ? <p className="lh25-banner-error" role="alert">{banner}</p> : null}
        <Button type="submit" variant="ghost" className="lh25-btn lh25-btn-primary lh25-submit" disabled={busy} aria-busy={busy}>
          {busy ? F.submitting : F.submit}
        </Button>
      </form>
    </section>
  );
}
