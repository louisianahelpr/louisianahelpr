/**
 * A bell row's message (AUD31-19): two lines, and a "More" that opens the rest IN PLACE. Before, every message was
 * clamped to two lines and the row's tap navigated, so the end of a long notice was never shown: "You missed your
 * pickup" lost "Miss again and the sale is cancelled with a strike", the very line that matters. Prod, last 30 days:
 * p95 220 characters, longest 1166, so the clamp stays for the list and the toggle shows the whole text.
 * "More" stops the tap from reaching the row, like the row's other pills. V-285: "Read more" at 14px (it was an 11px "More"). Guard: notificationMessageShowsAll.test.tsx.
 */
import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enNotifications";
import { listNoticeText } from "./notificationPanelHelpers";

/**
 * Used only until the text can be measured (MNO-30). Past this a 3-line clamp can cut the text on a phone (about 36 characters a line at 375 in 16px).
 * V-283 (visual audit 12-3): two 13px light lines cut the key fact mid-word ("Your Helpr is paid F..."); the body is
 * now three lines of 16px in the full olive, still with More for the rest.
 */
const MESSAGE_FITS_THREE_LINES = 100;

export function NotificationMessage({ text: raw, time }: { text: string; time?: string }) {
  const [open, setOpen] = useState(false);
  const { t } = useLanguage();
  // V-279: no Stripe id in the list text.
  const text = listNoticeText(raw);
  // MNO-30 (messages audit 12-27): whether the text is really cut is measured, at this width and text size. On a small
  // phone a 100-character rule left short notices cut with no "Read more" ("... cancelled. Don't go." lost its end).
  const textRef = useRef<HTMLParagraphElement>(null);
  const [cut, setCut] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el || open) return; // opened, it is whole by definition: the last answer stands
    const measure = () => setCut(el.clientHeight > 0 ? el.scrollHeight > el.clientHeight + 1 : null);
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [text, open]);
  const long = cut ?? text.length > MESSAGE_FITS_THREE_LINES;
  return (
    <>
      <p
        ref={textRef}
        data-notif-message=""
        className={`font-sans mt-0.5 text-ds-15 leading-snug whitespace-pre-line [overflow-wrap:anywhere]${open ? "" : " line-clamp-3"}`}
        style={{ color: "hsl(var(--olivewood))" }}
      >
        {text}
      </p>
      {/* V-283 (visual audit 12-3): the time beside the title took its own column and wrapped every title to two lines at
          375. It sits under the text now, on the same line as "Read more". */}
      {(time || long) && (
        <div data-notif-foot="" className="mt-1 flex items-center gap-3">
          {time && (
            <span data-notif-time="" className="shrink-0 font-sans text-ds-12 tabular-nums" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {time}
            </span>
          )}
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
              className="relative z-[1] -my-3 px-0 justify-start font-sans text-ds-14 font-semibold tracking-normal underline decoration-current decoration-auto underline-offset-2"
              style={{ color: "hsl(var(--bark))" }}
            >
              {open ? t("notif.less") : t("notif.more")}
            </Button>
          )}
        </div>
      )}
    </>
  );
}
