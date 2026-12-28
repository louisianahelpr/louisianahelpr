/**
 * Vinted vs Declutter part 2 #7 (owner 12-12): while a search is typed, a quiet row of phrases from live listing
 * titles (titleSuggestions), on one sideways row on a phone (DBR-12), each running that search. Its own chunk (lazy from DeclutterBrowseView); it reads the
 * list Browse already loaded and asks the server nothing. Nothing when there is no suggestion.
 */
import { Button } from "@/components/ui/button";
import { titleSuggestions } from "@/lib/declutter/titleSuggest";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";
import "@/lib/i18n/enDeclBrowseHow";

export default function DeclutterSearchSuggest({ query, titles, onPick }: { query: string; titles: readonly (string | null | undefined)[]; onPick: (q: string) => void }) {
  const { t } = useLanguage();
  const list = titleSuggestions(query, titles);
  if (list.length === 0) return null;
  const label = t("decl.suggest");
  return (
    <nav aria-label={label} data-search-suggest="" className="-mx-3 flex items-center gap-2 overflow-x-auto px-3 [scrollbar-width:none] lg:mx-0 lg:flex-wrap lg:px-0">
      <span className="shrink-0 text-ds-13 text-muted-foreground">{label}</span>
      {list.map((p) => (
        <Button key={p} type="button" variant="outline" size="sm" className="shrink-0 rounded-full" data-search-suggestion={p} onClick={() => onPick(p)}>
          {p}
        </Button>
      ))}
    </nav>
  );
}
