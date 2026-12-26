/**
 * V-364 (first-time user audit 12-03): on a phone the two switch columns took the right half of each row, so the words
 * beside them were about 130 px wide and every description ran 4 to 7 lines. Every switch row on Notification settings
 * (CategoryRow, Job reminders, Quote reminders, Message preview; since UI-16, audit 12-25, Quiet hours, Send a test and the
 * saved-Helpr nudge) shares this grid: the title sits beside the switches,
 * and below 768 px the description runs full width under both. From 768 px the description stays under the title and
 * the switches span both lines, as before.
 */
export const NOTIF_ROW_GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center";
/** The switch cell: beside the title on a phone, centred across title and description from 768 px. */
export const NOTIF_ROW_SWITCHES = "md:row-span-2";
/** The description: full width on a phone (indented to the title past the 28 px glyph from 360 px). */
export const NOTIF_ROW_DESC = "col-span-2 md:col-span-1 md:col-start-1 min-[360px]:pl-[38px]";
