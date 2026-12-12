/**
 * Vinted vs Declutter part 2 #7 (owner 12-12): while a search is typed, a quiet row of phrases from live listing
 * titles (titleSuggestions), each running that search. Its own chunk (lazy from DeclutterBrowseView); it reads the
 * list Browse already loaded and asks the server nothing. Nothing when there is no suggestion.
 */
import { titleSuggestions } from "@/lib/declutter/titleSuggest";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";

export default function DeclutterSearchSuggest({ query, titles, onPick }: { query: string; titles: readonly (string | null | undefined)[]; onPick: (q: string) => void }) {
  const { t } = useLanguage();
  const list = titleSuggestions(query, titles);
  if (list.length === 0) return null;
  const label = t("decl.suggest");
  return (
    <nav aria-label={label} data-search-suggest="" className="flex flex-wrap items-center gap-2">
      <span className="text-ds-13 text-muted-foreground">{label}</span>
      {list.map((p) => (
        <button key={p} type="button" data-search-suggestion={p} onClick={() => onPick(p)}
          className="min-h-11 rounded-full border border-border bg-card px-3 text-ds-14 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {p}
        </button>
      ))}
    </nav>
  );
}
