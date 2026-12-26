import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifPrefs";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Loader2, Send } from "lucide-react";
import { NOTIF_ROW_DESC, NOTIF_ROW_GRID, NOTIF_ROW_SWITCHES } from "./rowLayout";

/** The Notifications tab's "Send a test" card (moved out of NotificationPreferences.tsx, Q806); the send is useSendTestPush. */
export function TestSendCard({ loaded, sendingTest, sendTestPush, pushTokenCount }: {
  loaded: boolean;
  sendingTest: boolean;
  sendTestPush: () => void | Promise<void>;
  pushTokenCount: number | null;
}) {
  return (
    <>
    {/* Test button — proves push + email + in-app end-to-end (see
        sendTestPush above). Zero registered push devices no longer
        disables the whole thing — email and the in-app bell still
        fire, so the copy just narrows what to expect. V-368: placed with the push
        and text setup it tests, above the list — it's a diagnostic action, not a
        preference, so it shouldn't compete with the settings above it
        for the user's first glance. */}
    <div
      className={`${NOTIF_ROW_GRID} px-3 min-[360px]:px-4 py-2.5 shrink-0`}
    >
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <span
          className="shrink-0 w-7 h-7 rounded-full hidden min-[360px]:flex items-center justify-center"
          style={{
            background: "hsl(var(--bark) / 0.10)",
            color: "hsl(var(--bark))",
          }}
        >
          <Send className="w-3.5 h-3.5" />
        </span>
        <div className="min-w-0">
          <Label
            className="font-sans font-semibold block text-ds-14 mb-0"
            style={{ color: "hsl(var(--ink-deep))" }}
          >
            {t("np.test.label")}
          </Label>
        </div>
      </div>
      {/* JOB-556 (audit 1216): a hand-made 22px button with 10px text, under the 44px tap floor; the shared Button now
          (Q2709), outline so it doesn't compete with the settings. */}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={sendTestPush}
        disabled={!loaded || sendingTest}
        className={`shrink-0 ml-2 ${NOTIF_ROW_SWITCHES}`}
        aria-label={t("np.test.aria")}
        data-test-send=""
      >
        {sendingTest ? (
          <>
            <Loader2 className="animate-spin motion-reduce:animate-none" aria-hidden /> {t("np.test.sending")}
          </>
        ) : (
          <>
            <Send aria-hidden /> {t("np.test.button")}
          </>
        )}
      </Button>
      {/* UI-16 (audit 12-25): full width under the title on a phone (rowLayout.ts). */}
      <p className={`font-sans mt-0.5 text-ds-11 ${NOTIF_ROW_DESC}`} style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {pushTokenCount === null
          ? t("np.test.unknown")
          : pushTokenCount === 0
          ? t("np.test.none")
          : pushTokenCount === 1 ? t("np.test.one") : t("np.test.many", { n: pushTokenCount })}
      </p>
    </div>
    </>
  );
}
