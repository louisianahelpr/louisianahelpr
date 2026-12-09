/**
 * A bell row's message (AUD31-19): two lines, and a "More" that opens the rest IN PLACE. Before, every message was
 * clamped to two lines and the row's tap navigated, so the end of a long notice was never shown: "You missed your
 * pickup" lost "Miss again and the sale is cancelled with a strike", the very line that matters. Prod, last 30 days:
 * p95 220 characters, longest 1166, so the clamp stays for the list and the toggle shows the whole text.
 * "More" stops the tap from reaching the row, like the row's other pills. Guard: notificationMessageShowsAll.test.tsx.
 */
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifications";
import { listNoticeText } from "./notificationPanelHelpers";

/**
 * Past this a 3-line clamp can cut the text on a phone (about 36 characters a line at 375 in 16px).
 * V-283 (visual audit 12-3): two 13px light lines cut the key fact mid-word ("Your Helpr is paid F..."); the body is
 * now three lines of 16px in the full olive, still with More for the rest.
 */
const MESSAGE_FITS_THREE_LINES = 100;

/**
 * V-283 (visual audit 12-3, the rest): the time sat in its own column at the end of the title row, so phone titles
 * wrapped ("Your card was / not charged"). It rides the line under the text now, with More, and the title has the
 * row's full width. Guard: src/test/fixQueue1203/q4-25.test.tsx.
 */
export function NotificationMessage({ text: raw, time }: { text: string; time?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { t } = useLanguage();
  // V-279: no Stripe id in the list text.
  const text = listNoticeText(raw);
  const long = text.length > MESSAGE_FITS_THREE_LINES;
  return (
    <>
      <p
        data-notif-message=""
        className={`font-sans mt-0.5 text-ds-15 leading-snug [overflow-wrap:anywhere]${open ? "" : " line-clamp-3"}`}
        style={{ color: "hsl(var(--olivewood))" }}
      >
        {text}
      </p>
      <div data-notif-foot="" className="flex items-center gap-3 mt-1">
      {time}
      {long && (
        <Button
          type="button"
          variant="link"
          size="sm"
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          onKeyDown={(e) => e.stopPropagation()}
          className="-my-2.5 px-0 justify-start font-sans text-ds-12 font-semibold tracking-normal underline decoration-current decoration-auto underline-offset-2"
          style={{ color: "hsl(var(--bark))" }}
        >
          {open ? t("notif.less") : t("notif.more")}
        </Button>
      )}
      </div>
    </>
  );
}
