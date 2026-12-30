import { wordInLang } from "@/lib/i18n/inLang";
import { declutterErrorMessage } from "./errors";

/** Which photos weren't added and why, in one line; null when none. */
export function unusablePhotosNote(unusable: readonly { name: string; error: unknown }[]): string | null {
  if (unusable.length === 0) return null;
  const names = unusable.slice(0, 5).map((u) => u.name || wordInLang("dph.aPhoto", "A photo")).join(", ");
  const extra = unusable.length - 5;
  const more = extra > 0 ? wordInLang("dph.more", ` and ${extra} more`, { n: extra }) : "";
  const subject = unusable.length === 1 ? wordInLang("dph.one", `This photo wasn't added (${names}):`, { names })
    : wordInLang("dph.many", `${unusable.length} photos weren't added (${names}${more}):`, { n: unusable.length, names, more });
  return `${subject} ${declutterErrorMessage(unusable[0].error)}`;
}
