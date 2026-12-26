import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { APP_STORE_URL, APP_STORE_LISTING_LIVE } from "@/lib/appStore";
import { capacitorApp, useVersionCheck, type VersionCheck } from "@/hooks/useVersionCheck";
import { useLanguage } from "@/lib/i18n/language";
import { loadModule } from "@/lib/loadModule";
import { isNativeIos } from "@/lib/nativeInit";

/**
 * ForceUpdateScreen — "Update Helpr to continue", the one lever that works while
 * a bad build sits in App Review.
 *
 * The rest of the reasoning lives where the decision is made
 * (hooks/useVersionCheck.ts for the build number and the web carve-out,
 * lib/minSupportedBuild.ts for why every failure fails OPEN). This file is
 * only the screen, and it has exactly two jobs beyond looking right.
 *
 * ── 1. IT DOES NOT RENDER THE APP BEHIND IT ──────────────────────────────
 * `AppLockGate` keeps its children mounted at `opacity-0` so unlocking
 * restores the exact prior screen and its in-flight queries. This does the
 * opposite and unmounts them, because the two covers are not the same kind of
 * thing. A lock is a pause in a session the user will resume in seconds; this
 * is terminal — the only way past it is installing a new binary, which
 * restarts the process anyway. Keeping the tree alive underneath would buy
 * nothing and cost real things: a blocked build is a build we have decided is
 * broken, and leaving it mounted lets it keep polling, keep writing, keep
 * firing realtime handlers, and keep showing account data in the iOS
 * app-switcher snapshot.
 *
 * ── 2. IT IS NOT A DEAD END ──────────────────────────────────────────────
 * A blocked user has no nav, no tabs, no route anywhere. If the only thing on
 * screen were the word "update", every edge case — a wrong threshold, a
 * region where the listing is unavailable, an install that genuinely cannot
 * update — becomes a support call with nothing to say. So the screen carries
 * three things a person can actually use:
 *   · the App Store link (the primary, glossy action);
 *   · Contact support, the website's support form with the diagnosis in the
 *     subject (FTU-1624: a mailto does nothing in the app), so the first reply
 *     does not have to be "what version are you on?", and the address as text;
 *   · the two numbers themselves, in plain text, because the user may be
 *     reading them out over the phone.
 * There is deliberately no "continue anyway" — the owner asked for a hard
 * block, and an escape hatch on the screen would defeat the point. The escape
 * hatch is on the operator's side: set the threshold back to 0.
 *
 * ── 3. THE APP STORE MAY HAVE NOTHING NEWER (IOS-03, audit 2026-12-25) ────
 * A "compat" block says the web bundle inside the app is behind the database,
 * and a live update (docs/OTA_UPDATES.md) can fix that where the App Store
 * cannot: on 2026-12-25 the floor was 4 and the store's newest build carried 3.
 * So on iPhone a compat block first gets the published live update and restarts
 * into it; the App Store button alone shows only when there is none to install.
 * An update that could not be fetched (no signal, a server error) is not "none":
 * the store may still have nothing that helps, so the screen offers Try again
 * and tries by itself when the person comes back to the app or the connection
 * returns. "None" is only the answer of that moment: a live update can be published
 * while the phone sits on this screen, so coming back to the app asks again there too.
 *
 * Loaded by ForceUpdateGate in the app only: the website never downloads this.
 */
type Blocked = Extract<VersionCheck, { status: "blocked" }>;

/** Runs the check; draws the block and tells the gate to unmount the app while it is up. */
export function ForceUpdateWatch({ onBlocked }: { onBlocked: (blocked: boolean) => void }) {
  const check = useVersionCheck();
  // `checking` counts as fine. The gate must never be the reason a launch
  // feels slow, and it must never flash a block screen at someone who turns
  // out to be up to date.
  const blocked = check.status === "blocked";
  useEffect(() => onBlocked(blocked), [blocked, onBlocked]);
  return check.status === "blocked" ? <ForceUpdateScreen check={check} /> : null;
}

function ForceUpdateScreen({ check }: { check: Blocked }) {
  const { t } = useLanguage();
  // "fetching": a published live update may still replace this bundle. "failed": it could not be fetched this time.
  // "none": there is no update to install, or a live update cannot help.
  const [update, setUpdate] = useState<"fetching" | "failed" | "none">(check.reason === "compat" && isNativeIos ? "fetching" : "none");
  const fetching = update === "fetching";
  useEffect(() => {
    if (!fetching) return;
    let gone = false;
    void (async () => {
      let outcome: "restarting" | "none" | "failed" = "failed";
      try {
        const m = await loadModule(() => import("@/lib/ota/otaUpdater"));
        if (m) outcome = await m.applyPublishedUpdateNow();
      } catch (err) {
        // otaUpdater reports its own failures; whatever went wrong, the buttons below are the way out.
        console.warn("[force-update] the live update could not be applied", err);
      }
      // Restarting into the new bundle: this screen stays as it is.
      if (!gone && outcome !== "restarting") setUpdate(outcome);
    })();
    return () => {
      gone = true;
    };
  }, [fetching]);

  // Coming back to the app asks again, whether the update was not fetched or there was none yet (one may be published
  // since). The connection returning asks again only when it was not fetched.
  const liveUpdateCanHelp = check.reason === "compat" && isNativeIos;
  useEffect(() => {
    if (fetching || !liveUpdateCanHelp) return;
    let gone = false;
    let remove: (() => void) | null = null;
    const retry = () => {
      if (!gone) setUpdate("fetching");
    };
    if (update === "failed") window.addEventListener("online", retry);
    void (async () => {
      try {
        const { App } = await capacitorApp();
        const handle = await App.addListener("resume", retry);
        if (gone) void handle.remove();
        else remove = () => void handle.remove();
      } catch {
        /* plugin unavailable: Try again and the connection event still work */
      }
    })();
    return () => {
      gone = true;
      window.removeEventListener("online", retry);
      remove?.();
    };
  }, [update, fetching, liveUpdateCanHelp]);

  const { installedBuild, requiredBuild, reason, compat } = check;

  // The numbers a user reads out to support. "build": the operator raised
  // min_supported_build. "compat": a migration narrowed what this bundle reads
  // (client_compat_floor, src/lib/clientCompat.ts).
  // FTU-1583: one plain line for both reasons; "data version" meant nothing to
  // a member. The compat detail stays in the support email body below.
  const diagnosis = t("update.diagnosis", { build: installedBuild ?? t("update.unknownBuild") });
  // FTU-1582: the dark-iron H vanishes on charcoal, as #boot-loader knows.
  const darkTheme = typeof document !== "undefined" && document.documentElement.getAttribute("data-theme") === "dark";

  // FTU-1624: the support form on the website (topic "other", supportTopics.ts), with the numbers support needs in
  // the subject; the diagnosis line below shows them too.
  const supportSubject = encodeURIComponent(
    `Helpr update required (build ${installedBuild ?? "unknown"}, ` +
      (reason === "compat" && compat ? `data ${compat.epoch} needs ${compat.floor})` : `needs ${requiredBuild})`),
  );
  const supportUrl = `https://www.louisianahelpr.com/support?topic=other&subject=${supportSubject}`;

  return (
    // bg-premium-page is a CLASS, not a design token — there is no
    // `--premium-page` variable, so an inline hsl(var(--premium-page)) would
    // render transparent and leak the (unmounted, but still) page beneath.
    // Same note as AppLockGate, same trap.
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-update-title"
      data-force-update="blocked"
      // Layout copied from AppLockGate rather than re-derived: `min-h-full` on
      // the inner column instead of `justify-center` on this scroller, because
      // centring a flex container's child directly makes overflow unreachable
      // above the top edge. The column grows past the viewport instead, so a
      // very short window scrolls normally rather than clipping the heading
      // away. `px-6` plus the safe-area padding is the only horizontal inset,
      // so there is nothing here that can exceed the viewport width.
      className="bg-premium-page fixed inset-0 z-[110] overflow-y-auto px-6"
      style={{
        paddingTop: "max(var(--safe-area-top, 0px), 1rem)",
        paddingBottom: "max(var(--safe-area-bottom, 0px), 1rem)",
      }}
    >
      {/* z-[110], one step above AppLockGate's z-[100]. They can both be up at
          once — an install with the app lock enabled that is also too old — and
          in that pairing this one must win. Demanding Face ID before telling
          someone their app is dead is a worse first screen, and there is
          nothing behind this cover to protect: it shows no account data. */}
      <div className="flex min-h-full w-full flex-col items-center justify-center gap-8 py-8">
        <div className="flex w-full max-w-sm shrink-0 flex-col items-center text-center">
          {/* The real Helpr mark, same asset the lock and the splash use, so a
              user who lands here still recognises the app they opened. */}
          <img
            src={darkTheme ? "/boot-h-dark.webp" : "/helpr-splash-icon.png"}
            alt=""
            aria-hidden
            className="h-16 w-16 object-contain"
          />
          <h1 id="force-update-title" className="text-page-title mt-4">
            {t(fetching ? "update.gettingTitle" : "update.title")}
          </h1>
          <p
            className="mt-2 max-w-[32ch] font-sans text-ds-13"
            style={{ color: "hsl(var(--olivewood) / 0.85)" }}
          >
            {/* App Store only. This said "Open TestFlight..." while the
                listing 404'd (Q1124), and 1.0.4 (build 8502) shipped to the
                App Store with that copy baked in, so a blocked store user would
                be told to use an app they never installed (audit NL-05,
                2026-11-23). Nothing in the app can tell a TestFlight install
                from a store install, so there is one message, for the store. */}
            {t(fetching ? "update.gettingBody" : update === "failed" ? "update.failedBody" : "update.body")}
          </p>
        </div>

        <div className="flex w-full max-w-sm shrink-0 flex-col items-center gap-4">
          {/* First and glossy when it shows: the store may have nothing newer, so the App Store steps back to outline. */}
          {update === "failed" && (
            <Button type="button" variant="primary" className="w-full" onClick={() => setUpdate("fetching")}>
              {t("core.tryAgain")}
            </Button>
          )}

          {/* Glossy primary via variant="primary" (btn-grad-primary). `asChild`
              because this is a real external navigation, not a click handler —
              a blocked app must not depend on its own JS to get the user out.
              Default size is h-14, comfortably over the 44px target. */}
          {/* Was hidden while the listing 404'd (owner, 2026-10-04, Q1124);
              live since 2026-11-19 (Q1289). */}
          {APP_STORE_LISTING_LIVE && !fetching && (
            <Button variant={update === "failed" ? "outline" : "primary"} className="w-full" asChild>
              <a href={APP_STORE_URL} target="_blank" rel="noopener noreferrer">
                {t("update.cta")}
              </a>
            </Button>
          )}

          {/* FTU-1624/FTU-1138: this screen only shows in the app, where a mailto does nothing. A full-size button opens
              the support form in an in-app browser sheet (Browser.open, so the /support universal link cannot route
              back into this blocked app). The address stays as plain text anyone can copy. */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full"
            data-force-update-support=""
            onClick={async () => {
              const m = await loadModule(() => import("@/lib/openExternalUrl"));
              return m ? m.openExternalUrl(supportUrl) : undefined;
            }}
          >
            {t("update.contactSupport")}
          </Button>
          <p
            className="text-center font-sans text-ds-12"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            {t("update.cantUpdate")}{" "}
            <span className="select-text" style={{ color: "hsl(var(--ink-deep))" }}>
              admin@louisianahelpr.com
            </span>
          </p>

          {/* The numbers, in plain readable text. Not debug output — this is
              what a user reads out to support, and what tells them at a glance
              that the app is not simply broken. */}
          <p
            className="text-center font-mono text-ds-11 tabular-nums"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            {t("update.forSupport", { diagnosis })}
          </p>
        </div>
      </div>
    </div>
  );
}
