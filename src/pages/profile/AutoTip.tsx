import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ChoicePill } from "@/components/ui/ChoicePill";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { hapticLight } from "@/lib/haptics";
import { wordInLang } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { formatPriceExact } from "@/lib/format";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { centsLabel, tipQuoteForDollars } from "@/components/TipCostBreakdown";
import { GUARANTEE_ROW_ANCHOR } from "@/lib/guarantee/rules";
import { AUTO_APPROVE_LABEL } from "@/lib/autoApproveLabel";
import { autoTipDollarsEach } from "@/lib/autoTipForJob";
import { AutoTipExample } from "./AutoTipExample";

type Mode = "off" | "percent" | "fixed";

/** Board 182's default-tip pills. A saved value that is none of these shows
 *  as "Other" with its own field, so nothing a poster set before is lost. */
const CHIPS = [
  { mode: "percent", value: 10, label: "10%" },
  { mode: "percent", value: 15, label: "15%" },
  { mode: "percent", value: 20, label: "20%" },
  { mode: "fixed", value: 5, label: "$5 flat" },
] as const;
/** Mirrors the CHECK constraint in 20260811180000. Kept in sync deliberately:
 *  the form should refuse a bad value before the database has to. */
// Fixed amounts and caps start at the $3 tip minimum (TIP_MIN_CENTS); a
// percent tip that works out under it is not charged and the poster is asked.
const LIMITS = { percent: { min: 1, max: 50 }, fixed: { min: 3, max: 500 }, cap: { min: 3, max: 500 } };

const UNIT_MARK =
  "absolute top-1/2 -translate-y-1/2 text-ds-13 font-sans font-semibold pointer-events-none text-muted-foreground";

/** Q2709: both amount boxes are the shared Input (48 px, the shared field look); only the unit padding and the
 *  out-of-range border are theirs. */
const INVALID_FIELD = "border-[hsl(var(--burnt-sienna)/0.6)]";

/**
 * "After a Job" — everything that happens automatically once a job is finished.
 *
 * TWO settings, one question. The screen was called "Auto-Tip" while carrying
 * the Instant Release toggle as well (owner, 2026-08-31: "title is auto tip but
 * it's also auto release"), so the title named half its own contents. Renamed
 * to cover both rather than split them: they answer the same question — what
 * should happen by itself when the work is done — and a poster setting one is
 * exactly the poster who wants to consider the other. Each now carries its own
 * `h2` beneath the page title, so the screen reads as two named sections rather
 * than one settings page with a stray toggle at the bottom.
 *
 * The tip is a standing preference charged AFTER completion — Lyft's model. It
 * is NOT bundled into the job's original charge: Helpr captures the job in full
 * at checkout, so a bundled tip would have to be REFUNDED whenever the poster
 * adjusted it down, and Stripe keeps the processing fee on refunds. A separate
 * post-completion charge costs less overall and only ever charges for work that
 * actually happened.
 *
 * A Profile tab, not a route. Was the standalone `/auto-tip` until 2026-09-02,
 * reached only from Profile's own chrome. It renders the canonical tab body —
 * <ProfileTabBody> under a ProfileTabHeader — and NOT AppPage: AppPage is AppShell
 * + that header, and Profile.tsx already owns the AppShell, so keeping it here
 * would nest two 100dvh viewport locks.
 */
const AutoTip = ({ onBack }: { onBack?: () => void }) => {
  const { user, profile, refresh } = useCurrentUser();
  useLanguage(); // UI-25 (audit 12-25): draws again when the language, or the Spanish words, arrive

  const [mode, setMode] = useState<Mode>("off");
  const [autoRelease, setAutoRelease] = useState(false);
  const [value, setValue] = useState<string>("15");
  const [cap, setCap] = useState<string>("");
  const [saving, setSaving] = useState(false);
  // The inline "Saved" beat on the button itself — the same confirmation the
  // profile editor's SaveBar gives (src/components/profile/profileEditForm/SaveBar.tsx).
  // Without it a successful save changed NOTHING on screen: success toasts are
  // suppressed app-wide (toastPolicy.ts), the haptic is a no-op on web, and
  // re-seeding writes back the values already showing. press-every-control run
  // 35813177418 scored "Save" here "no observable change" for both accounts —
  // exactly this file's own quoted report, "when I click save nothing happens
  // like it didn't work".
  const [justSaved, setJustSaved] = useState(false);
  const justSavedTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(justSavedTimer.current), []);
  const [loaded, setLoaded] = useState(false);
  // "Other" is chosen explicitly (or seeded from a value no pill matches), so
  // tapping it with 15% still selected opens the field instead of doing nothing.
  const [other, setOther] = useState(false);
  // The mode the switch turns back on to: whatever was set before it went off.
  const lastOnMode = useRef<Exclude<Mode, "off">>("percent");
  // The custom amount typed under Other, kept while a pill is tried instead.
  const otherDraft = useRef<{ mode: Exclude<Mode, "off">; value: string } | null>(null);
  // JOB-384: what the profile holds now (seeded, then moved by every write that lands), so the explicit Save
  // shows only while the typed amount or maximum differs from it.
  const [saved, setSaved] = useState<{ mode: Mode; value: number | null; cap: number | null }>({ mode: "off", value: null, cap: null });
  // JOB-384: the "Saved" check beside the pills after a pill tap lands.
  const [pillSaved, setPillSaved] = useState(false);
  const pillSavedTimer = useRef<number>();
  useEffect(() => () => window.clearTimeout(pillSavedTimer.current), []);

  // Seed from the profile once it arrives. Guarded by `loaded` so a later
  // profile refetch can't stomp edits the user is in the middle of making.
  useEffect(() => {
    if (!profile || loaded) return;
    const p = profile as unknown as {
      auto_tip_mode?: Mode | null;
      auto_tip_value?: number | null;
      auto_tip_cap?: number | null;
      auto_release_on_complete?: boolean | null;
    };
    setMode(p.auto_tip_mode ?? "off");
    setAutoRelease(p.auto_release_on_complete ?? false);
    if (p.auto_tip_value != null) setValue(String(p.auto_tip_value));
    if (p.auto_tip_cap != null) setCap(String(p.auto_tip_cap));
    setSaved({ mode: p.auto_tip_mode ?? "off", value: p.auto_tip_value ?? null, cap: p.auto_tip_cap ?? null });
    const seededMode = p.auto_tip_mode ?? "off";
    if (seededMode !== "off") {
      lastOnMode.current = seededMode;
      const custom = !CHIPS.some((c) => c.mode === seededMode && c.value === p.auto_tip_value);
      setOther(custom);
      if (custom && p.auto_tip_value != null) otherDraft.current = { mode: seededMode, value: String(p.auto_tip_value) };
    }
    setLoaded(true);
  }, [profile, loaded]);

  const numericValue = Number(value);
  const numericCap = cap.trim() ? Number(cap) : null;
  const limits = mode === "percent" ? LIMITS.percent : LIMITS.fixed;
  const valueValid =
    mode === "off" ||
    (Number.isFinite(numericValue) && numericValue >= limits.min && numericValue <= limits.max);
  const capValid =
    mode !== "percent" ||
    numericCap === null ||
    (Number.isFinite(numericCap) && numericCap >= LIMITS.cap.min && numericCap <= LIMITS.cap.max);

  const save = async () => {
    // Never return silently. The button is disabled while any of these hold,
    // so reaching here means something is out of sync between the disabled
    // state and the guard — say so rather than swallowing the tap, which is
    // indistinguishable from a dead button ("when I click save nothing
    // happens like it didn't work").
    if (!user?.id) {
      toast.error(wordInLang("aut.signedOut", "You’re signed out. Sign in again to change this."));
      return;
    }
    if (!valueValid || !capValid) {
      toast.error(wordInLang("aut.checkAmount", "Check the highlighted amount before saving."));
      return;
    }
    setSaving(true);
    // `.select()` is load-bearing, not decoration. A bare
    // `.update().eq(...)` resolves with `{ data: null, error: null }` whether
    // it changed one row or NONE — so an update that RLS filters out, or one
    // whose `user_id` matches nothing, is indistinguishable from success. The
    // screen then toasted "Auto-tip saved" over a write that never landed, and
    // the setting was simply gone on the next visit. Asking for the changed
    // rows back is the only way to know.
    const { data: updated, error } = await supabase
      .from("profiles")
      .update({
        auto_tip_mode: mode,
        // Null when off, so the row can never carry a stale amount behind a
        // disabled preference — the CHECK constraint enforces this too.
        auto_tip_value: mode === "off" ? null : numericValue,
        auto_tip_cap: mode === "percent" ? numericCap : null,
      })
      .eq("user_id", user.id)
      .select("user_id");
    setSaving(false);
    if (error) {
      report(error, { tags: { source: "AutoTip.save" } });
      toast.error(wordInLang("aut.saveFailed", "Couldn’t save these settings. Try again."));
      return;
    }
    if (!updated || updated.length === 0) {
      report(new Error("AutoTip update matched no rows"), {
        tags: { source: "AutoTip.save" },
        context: { user_id: user.id, mode },
      });
      // Save persists only the tip amount and cap (the switches save on flip).
      toast.error(wordInLang("aut.amountFailed", "Couldn’t save your tip amount"), {
        description: wordInLang("aut.amountFailedWhy", "Couldn’t reach your profile. Try again in a moment."),
      });
      return;
    }
    // NO success toast here, deliberately — checked 2026-08-31 before adding
    // one. `applyToastPolicy()` (src/lib/toastPolicy.ts) neuters every
    // action-less `toast.success` app-wide by owner decision (2026-08-13:
    // confirmations read as clutter and covered the page header), so a
    // "Saved." here would be dead code that looks live. The confirmation on
    // this screen is the haptic below plus the re-seeded values; that is the
    // app-wide convention, not a gap in this page.
    // Pull the profile back through so the value the page re-seeds from next
    // time is the value that actually persisted, not the local state that
    // happened to be on screen. The realtime `profiles` subscription in
    // useCurrentUser usually invalidates this already, but it is best-effort
    // (and drops on a cold native socket) — this makes the read-back certain.
    void refresh();
    setSaved({ mode, value: mode === "off" ? null : numericValue, cap: mode === "percent" ? numericCap : null });
    void hapticLight();
    setJustSaved(true);
    window.clearTimeout(justSavedTimer.current);
    justSavedTimer.current = window.setTimeout(() => setJustSaved(false), 2500);
  };

  // A worked example beats a description. $150 is close to the median job.
  const uncapped = mode === "percent" && valueValid ? (150 * numericValue) / 100 : null;
  const example =
    uncapped != null
      ? Math.min(Math.round(uncapped), numericCap ?? Infinity)
      : mode === "fixed" && valueValid
        ? numericValue
        : null;
  // When the maximum is what produced the figure, SAY so. Without this the
  // sentence reads like broken arithmetic: 15% of $150 is $22.50, not $15,
  // and a money screen that appears to miscalculate is a trust problem.
  const cappedByMax = uncapped != null && example != null && example < Math.round(uncapped);

  const isPercent = mode === "percent";
  const on = mode !== "off";
  // V-334 (audit 12-3): while the switch is off, it says what turning it on would tip (the mode it turns back on to and
  // the amount on screen, which toggleOn saves), so nobody agrees to an open-ended charge.
  // JOB-392: a crew job tips each Helpr on their own part, so the customer sees the full total before turning it on.
  const crewMode = on ? mode : lastOnMode.current;
  const crewCap = crewMode === "percent" && numericCap !== null && Number.isFinite(numericCap) ? numericCap : null;
  const crewEach = !Number.isFinite(numericValue) || numericValue <= 0 ? null : autoTipDollarsEach(
    { auto_tip_mode: crewMode, auto_tip_value: numericValue, auto_tip_cap: crewCap, auto_tip_enabled_at: "on" }, 150, 3);
  const crewEachLabel = `$${formatPriceExact(crewEach ?? 0)}`;
  const crewTotalLabel = centsLabel(3 * tipQuoteForDollars(crewEach ?? 0).chargeCents);
  const offPreview = !Number.isFinite(numericValue) || numericValue <= 0 ? ""
    : lastOnMode.current === "percent"
      ? wordInLang("aut.offPercent", "Turned on, it tips {percent}% of the job price ({amount} on a $150 job). You can pick another amount.", { percent: numericValue, amount: `$${formatPriceExact(Math.round((150 * numericValue) / 100))}` })
      : wordInLang("aut.offFixed", "Turned on, it tips {amount} per job. You can pick another amount.", { amount: `$${formatPriceExact(numericValue)}` });
  const chosenChip = other ? null : CHIPS.find((c) => c.mode === mode && String(c.value) === value) ?? null;
  const captionClass = "font-sans text-ds-12 text-muted-foreground";
  const typedDiffers =
    mode !== saved.mode || numericValue !== saved.value || (isPercent && numericCap !== saved.cap);
  // FTU-0419: the switch says what is SAVED, never a half-typed Other amount or maximum that waits for Save.
  const savedValue = saved.value ?? NaN;
  const savedUncapped = saved.mode === "percent" && Number.isFinite(savedValue) ? (150 * savedValue) / 100 : null;
  const savedExample = savedUncapped != null
    ? Math.min(Math.round(savedUncapped), saved.cap ?? Infinity)
    : saved.mode === "fixed" && Number.isFinite(savedValue) ? savedValue : null;
  const savedCapped = savedUncapped != null && savedExample != null && savedExample < Math.round(savedUncapped);
  const savedLine = saved.mode === "off" || savedExample == null ? null
    : saved.mode === "percent"
      ? wordInLang("aut.onPercent", "Tips {percent}%, rounded to the dollar ({amount} on a $150 job{held}).", { percent: savedValue, amount: `$${formatPriceExact(savedExample)}`, held: savedCapped ? wordInLang("aut.held", ", held to your max") : "" })
      : wordInLang("aut.onFixed", "Tips {amount} per job.", { amount: `$${formatPriceExact(savedValue)}` });

  // JOB-384: a pill tap SAVES, the same way the switch does (it used to change only the screen, and the only Save
  // sat under the Instant release card). Optimistic, put back on failure; one write in flight.
  const [pillBusy, setPillBusy] = useState(false);
  const pickChip = async (c: (typeof CHIPS)[number]) => {
    void hapticLight();
    if (pillBusy || tipBusy) return;
    const before = { mode, value, other };
    // Keep what was typed under Other, so tapping a pill to compare and then
    // Other again brings it back instead of the pill's number.
    if (other) otherDraft.current = { mode: mode === "fixed" ? "fixed" : "percent", value };
    setOther(false);
    setMode(c.mode);
    setValue(String(c.value));
    // A dollar tip has no maximum. A percent pill keeps the maximum on screen when it is a valid one; a half-typed
    // one is left out of this write (it still waits for Save tip amount).
    const capOk = numericCap === null || (Number.isFinite(numericCap) && numericCap >= LIMITS.cap.min && numericCap <= LIMITS.cap.max);
    const patch: SwitchPatch = { auto_tip_mode: c.mode, auto_tip_value: c.value };
    if (c.mode !== "percent") patch.auto_tip_cap = null;
    else if (capOk) patch.auto_tip_cap = numericCap;
    setPillBusy(true);
    const ok = await writeNow(patch, "AutoTip.pill");
    setPillBusy(false);
    if (!ok) {
      setOther(before.other);
      setMode(before.mode);
      setValue(before.value);
      return;
    }
    setSaved((prev) => ({ mode: c.mode, value: c.value, cap: "auto_tip_cap" in patch ? patch.auto_tip_cap ?? null : prev.cap }));
    setPillSaved(true);
    window.clearTimeout(pillSavedTimer.current);
    pillSavedTimer.current = window.setTimeout(() => setPillSaved(false), 2500);
  };
  const pickOther = () => {
    void hapticLight();
    if (other) return;
    setOther(true);
    if (otherDraft.current) {
      setMode(otherDraft.current.mode);
      setValue(otherDraft.current.value);
    }
  };
  // Changing the unit clears the number: "25" typed as a percent must never
  // quietly become $25 a job (or $40 become 40% of every job).
  const pickUnit = (m: Exclude<Mode, "off">) => {
    void hapticLight();
    if (m === mode) return;
    setMode(m);
    setValue("");
  };
  // Audit #41 (lead 2026-10-21): the two SWITCHES save the moment they flip,
  // like every other settings switch; the tip AMOUNT and cap keep the explicit
  // Save below (money is never saved on blur). Optimistic, reverted on failure.
  type SwitchPatch = { auto_tip_mode?: Mode; auto_tip_value?: number | null; auto_tip_cap?: number | null; auto_release_on_complete?: boolean };
  const writeNow = async (patch: SwitchPatch, source: string): Promise<boolean> => {
    if (!user?.id) {
      toast.error(wordInLang("aut.signedOut", "You’re signed out. Sign in again to change this."));
      return false;
    }
    const { data: updated, error } = await supabase
      .from("profiles")
      .update(patch)
      .eq("user_id", user.id)
      .select("user_id");
    if (error || !updated || updated.length === 0) {
      report(error ?? new Error("AutoTip switch update matched no rows"), { tags: { source }, context: { user_id: user.id } });
      toast.error(wordInLang("aut.changeFailed", "Couldn’t save that change. Try again."));
      return false;
    }
    void refresh();
    return true;
  };

  // One write in flight per switch: a second flip waits for the first to land,
  // so the screen and the database can never end up disagreeing (money review).
  const [tipBusy, setTipBusy] = useState(false);
  const [releaseBusy, setReleaseBusy] = useState(false);

  const toggleOn = async (next: boolean) => {
    void hapticLight();
    // JOB-384 review: a pill write in flight owns the profile row; flipping now would race it.
    if (pillBusy) return;
    const nextMode: Mode = next ? lastOnMode.current : "off";
    if (next) {
      // Turning on saves the amount shown. If it (or the cap) is not a valid
      // amount, the switch stays OFF and says why: never "on" over a database
      // that says off (money review).
      const onLimits = nextMode === "percent" ? LIMITS.percent : LIMITS.fixed;
      const amountOk = Number.isFinite(numericValue) && numericValue >= onLimits.min && numericValue <= onLimits.max;
      const capOk = nextMode !== "percent" || numericCap === null
        || (Number.isFinite(numericCap) && numericCap >= LIMITS.cap.min && numericCap <= LIMITS.cap.max);
      if (!amountOk || !capOk) {
        toast.error(!amountOk ? wordInLang("aut.pickFirst", "Pick a tip amount first.") : wordInLang("aut.fixMax", "Fix the maximum per job first."));
        return;
      }
    }
    const before = mode;
    if (!next) lastOnMode.current = mode === "off" ? lastOnMode.current : mode;
    setMode(nextMode);
    setTipBusy(true);
    const ok = await writeNow(
      next
        ? { auto_tip_mode: nextMode, auto_tip_value: numericValue, auto_tip_cap: nextMode === "percent" ? numericCap : null }
        : { auto_tip_mode: "off", auto_tip_value: null, auto_tip_cap: null },
      "AutoTip.toggle",
    );
    setTipBusy(false);
    if (!ok) setMode(before);
    else setSaved(next ? { mode: nextMode, value: numericValue, cap: nextMode === "percent" ? numericCap : null } : { mode: "off", value: null, cap: null });
  };

  const toggleRelease = async (next: boolean) => {
    void hapticLight();
    setAutoRelease(next);
    setReleaseBusy(true);
    const ok = await writeNow({ auto_release_on_complete: next }, "AutoTip.release");
    setReleaseBusy(false);
    if (!ok) setAutoRelease(!next);
  };

  return (
    <ProfileTabBody>
      <ProfileTabHeader title={wordInLang("aut.title", "Tips and approvals")} onBack={onBack} />
      <WhoItsFor tab="auto_tip" />
      {/* Profile.tsx owns the shell — AppShell plus the single centered content
          column. This tab contributes nothing but its own vertical rhythm. */}
      <div className="space-y-section">
        <div className="space-y-4">
          {/* Board 182: one switch card, then the default tip as pills. The
              switch IS the old "Off" tile; "Percent"/"Fixed" became the chips
              themselves (10% 15% 20% $5 flat) with "Other" for anything else. */}
          <section className="liquid-glass rounded-ds-md p-card flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id="auto-tip-heading" className="font-sans font-semibold text-ds-14 text-foreground">
                {wordInLang("aut.heading", "Tip automatically after each job")}
              </h2>
              {/* F265a (audit 11-10): the switch said nothing about HOW MUCH it tips; the worked example sat below
                  the chips. While on, its first line names the amount on the same $150 job the example uses. */}
              <p id="auto-tip-desc" className="font-sans text-ds-12 leading-snug text-muted-foreground">
                {on ? (savedLine ?? "") : offPreview}{" "}
                {wordInLang("aut.chargedAfter", "Charged after the job is finished, never before.")}
              </p>
              {/* V-334: which card. auto-tip-charge charges only the wallet's DEFAULT card, the card saved most recently
                  (Q2138/Q2139); with none it charges nothing and asks the poster to tip by hand.
                  V-335 (audit 12-16): inside this card, under its line, so it is not read as part of Instant release. */}
              <p className={`${captionClass} mt-1.5`} data-auto-tip-card="">
                {wordInLang("aut.card", `Your Helpr gets 100% of every tip. It goes on the card you saved most recently. If you haven't saved a card, we'll ask you to confirm the tip instead of charging it. To save one, tick the "next time" box when you pay for your next job.`)}
              </p>
              {crewEach !== null && (
                <p className={`${captionClass} mt-1.5`} data-auto-tip-crew="">
                  {crewEach >= LIMITS.fixed.min
                    ? wordInLang("aut.crewTotal", `On a crew job, each Helpr gets their own tip. On a $150 job with 3 Helprs that's ${crewEachLabel} each, and you pay ${crewTotalLabel} in total.`, { each: crewEachLabel, total: crewTotalLabel })
                    : wordInLang("aut.crewUnderMin", "On a crew job, each Helpr gets their own tip. If it comes to less than $3 each, we don't charge it and ask you instead.")}
                  {crewCap !== null && <> {wordInLang("aut.crewMax", "Your maximum covers the whole crew.")}</>}
                </p>
              )}
            </div>
            <Switch
              checked={on}
              onCheckedChange={(v) => void toggleOn(v)}
              disabled={tipBusy || pillBusy}
              aria-labelledby="auto-tip-heading"
              aria-describedby="auto-tip-desc"
              className="shrink-0"
            />
          </section>

          {on && (
            <div className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p id="auto-tip-amount-label" className="font-sans text-ds-14 font-semibold text-foreground">
                    {wordInLang("aut.defaultTip", "Default tip")}
                  </p>
                  {pillSaved && (
                    <span role="status" className="inline-flex items-center gap-1 font-sans text-ds-12 text-muted-foreground" data-pill-saved="">
                      <Check className="w-3.5 h-3.5" aria-hidden /> {wordInLang("pef.saved", "Saved")}
                    </span>
                  )}
                </div>
                <div role="radiogroup" aria-labelledby="auto-tip-amount-label" className="flex flex-wrap gap-2">
                  {/* px-3, not the pill's px-4: all five fit one row at 375. */}
                  {CHIPS.map((c) => (
                    <ChoicePill key={c.label} selected={chosenChip === c} onClick={() => void pickChip(c)} disabled={tipBusy || pillBusy} className="px-3">
                      {c.mode === "fixed" ? wordInLang("aut.flat", "$5 flat") : c.label}
                    </ChoicePill>
                  ))}
                  <ChoicePill selected={other} onClick={pickOther} className="px-3">
                    {wordInLang("aut.other", "Other")}
                  </ChoicePill>
                </div>
              </div>

              {other && (
                <div className="space-y-2">
                  <div role="radiogroup" aria-label={wordInLang("aut.tipAs", "Tip as")} className="flex gap-2">
                    {(["percent", "fixed"] as const).map((m) => (
                      <ChoicePill key={m} selected={mode === m} onClick={() => pickUnit(m)}>
                        {m === "percent" ? wordInLang("aut.unitPercent", "Percent of the job") : wordInLang("aut.unitDollars", "Dollar amount")}
                      </ChoicePill>
                    ))}
                  </div>
                  <label htmlFor="auto-tip-custom" className={`block ${captionClass}`}>
                    {isPercent ? wordInLang("aut.yourPercent", "Your percent") : wordInLang("aut.yourAmount", "Your amount per job")}
                  </label>
                  {/* The unit lives ON the field, not only in the caption above it.
                      `aria-hidden` on the marker so the accessible name stays the
                      visible `<label>` rather than gaining a stray "$". */}
                  <div className="relative">
                    {!isPercent && (
                      <span aria-hidden="true" className={`${UNIT_MARK} left-3`}>$</span>
                    )}
                    <Input
                      id="auto-tip-custom"
                      type="number"
                      inputMode="numeric"
                      min={limits.min}
                      max={limits.max}
                      value={value}
                      placeholder={wordInLang("aut.typeAmount", "Type an amount")}
                      onChange={(e) => setValue(e.target.value)}
                      aria-invalid={!(valueValid || value.trim() === "")}
                      className={`${isPercent ? "pl-3 pr-9" : "pl-8 pr-3"} ${valueValid || value.trim() === "" ? "" : INVALID_FIELD}`}
                    />
                    {isPercent && (
                      <span aria-hidden="true" className={`${UNIT_MARK} right-3`}>%</span>
                    )}
                  </div>
                  {!valueValid && value.trim() !== "" && (
                    <p className="font-sans text-ds-11" style={{ color: "hsl(var(--burnt-sienna))" }}>
                      {isPercent ? wordInLang("aut.rangePercent", "Pick between 1% and 50%.") : wordInLang("aut.rangeDollars", "Pick between {min} and {max}.", { min: `$${LIMITS.fixed.min}`, max: `$${LIMITS.fixed.max}` })}
                    </p>
                  )}
                </div>
              )}

              {isPercent && (
                <div className="space-y-2">
                  <label htmlFor="auto-tip-cap" className={`block ${captionClass}`}>
                    {wordInLang("aut.max", "Maximum per job (optional)")}
                  </label>
                  {/* `$`, always. This field sits directly under a row of
                      percentages, so a bare "15" here and a "15%" there made the
                      same two digits mean two different things on one screen. */}
                  <div className="relative">
                    <span aria-hidden="true" className={`${UNIT_MARK} left-3`}>$</span>
                    <Input
                      id="auto-tip-cap"
                      type="number"
                      inputMode="numeric"
                      min={LIMITS.cap.min}
                      max={LIMITS.cap.max}
                      value={cap}
                      placeholder={wordInLang("aut.noMax", "No maximum")}
                      onChange={(e) => setCap(e.target.value)}
                      aria-invalid={!capValid}
                      className={`pl-8 pr-3 ${capValid ? "" : INVALID_FIELD}`}
                    />
                  </div>
                  {/* The cap is the whole reason percentage mode is safe to offer:
                      15% of a $600 job is $90, which is not what most people
                      picture when they set "15%". */}
                  <p className="font-sans text-ds-11 text-muted-foreground">
                    {wordInLang("aut.maxWhy", "A percentage of a large job adds up. A maximum keeps it predictable.")}
                  </p>
                </div>
              )}

              {/* JOB-384: Save sits right under the two typed fields (Other's amount, the maximum), above Instant
                  release, and shows only while what is typed differs from what is saved. Pills save on their own. */}
              {!justSaved && (other || isPercent) && typedDiffers && (
                <p data-tip-not-saved="" role="status" className="font-sans text-ds-12 font-semibold" style={{ color: "hsl(var(--amber-ink))" }}>
                  {wordInLang("aut.notSaved", "Not saved yet. Tap Save tip amount to use it.")}
                </p>
              )}
              {(justSaved || ((other || isPercent) && typedDiffers)) && (
                <Button
                  variant="primary"
                  onClick={() => void save()}
                  disabled={saving || justSaved || tipBusy || pillBusy || !valueValid || !capValid}
                  className="w-full rounded-full"
                >
                  {saving ? wordInLang("pef.saving", "Saving…") : justSaved ? (<><Check className="w-4 h-4 mr-1.5" aria-hidden /> {wordInLang("pef.saved", "Saved")}</>) : wordInLang("aut.save", "Save tip amount")}
                </Button>
              )}

              {example != null && (
                <AutoTipExample
                  example={example}
                  isPercent={isPercent}
                  cappedByMax={cappedByMax}
                  numericValue={numericValue}
                  uncapped={uncapped}
                  numericCap={numericCap}
                />
              )}
            </div>
          )}

        </div>

        {/* Instant release: its own card, same row shape as the auto-tip switch
            above. It saves the moment it flips (audit #41). Safe to offer because completion is DB-gated (photos + 30-min
            floor, 20260824235000); release fires on the next auto-release pass,
            which runs every 30 minutes. */}
        <section className="liquid-glass rounded-ds-md p-card flex items-center justify-between gap-3">
          <div className="min-w-0">
            {/* V-333 (audit 12-3): "Instant release" named neither what is released nor that it is the approval, and
                read against "paid 3 days later". The switch now says what it does, the guarantee is a plain promise
                with a link to its row in the Terms, and the Helpr's real wait stays (instantReleaseSaysThreeDays). */}
            <h2 id="instant-release-heading" className="font-sans font-semibold text-ds-14 text-foreground">
              {wordInLang("aut.approve", AUTO_APPROVE_LABEL)}
            </h2>
            <p id="instant-release-desc" className="font-sans text-ds-12 leading-snug text-muted-foreground">
              {wordInLang("aut.approveBody", "When your Helpr marks the job done with photo proof, we approve it for you right away. You still have 48 hours to report a problem. They're paid 3 days later.")}
            </p>
            <Link to={`/legal?tab=terms#${GUARANTEE_ROW_ANCHOR}`} className="link-standard tap-44 inline-block font-sans text-ds-12 font-semibold" data-auto-approve-guarantee="">
              {wordInLang("aut.guarantee", "What's the Helpr Guarantee?")}
            </Link>
          </div>
          <Switch
            checked={autoRelease}
            onCheckedChange={(v) => void toggleRelease(v)}
            disabled={releaseBusy}
            aria-labelledby="instant-release-heading"
            aria-describedby="instant-release-desc"
            className="shrink-0"
          />
        </section>

      </div>
    </ProfileTabBody>
  );
};

export default AutoTip;
