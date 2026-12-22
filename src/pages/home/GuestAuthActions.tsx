import { Link } from "react-router-dom";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The signed-out header's right end: the words "Join / Log in" and nothing else (owner 12-21, quiet list, DECISIONS.md),
 * a 44px-tall text link in the app's green. The gift icon that sat before it is a link in the "How it works" sheet now.
 * It never shrinks to an icon and never drops below 13px: it is the screen's only way in.
 * Guards: src/test/quietJobRows1221.test.tsx, src/test/phoneCompactBrowse1125.test.tsx.
 */
export function GuestAuthActions({ to }: { to: string }) {
  return (
    <Link
      to={to}
      data-testid="top-bar-join"
      className="inline-flex h-11 shrink-0 items-center whitespace-nowrap rounded-sm font-sans text-ds-15 min-[375px]:text-ds-16 font-semibold text-[hsl(var(--bark))] btn-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring group-has-[[data-search-open]]/top:hidden"
    >
      {wordInLang("g.joinOrLogIn", "Join / Log in")}
    </Link>
  );
}
