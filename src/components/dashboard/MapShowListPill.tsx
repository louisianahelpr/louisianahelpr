import { List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MAP_DOCK_CLEARANCE } from "@/components/browseMap/config";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * Back to the list from the map, on the map itself (design audit area 04 #9, 11-18): the only way back was
 * Filters › View, and the choice is remembered, so a Helpr who tried the map came back to it with no visible exit.
 * Bottom-left, one step above the my-location control's floor: Apple's "Maps" logo and Legal link sit on that floor, and
 * the pill covered the logo (JFI-24). The top-left holds the shaded-areas key.
 */
export function MapShowListPill({ onClick }: { onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="wrapSm"
      data-testid="browse-map-show-list"
      onClick={onClick}
      className="btn-press absolute left-6 z-[420] gap-1.5 text-ds-13 font-semibold tracking-normal [&_svg]:size-4"
      style={{ bottom: `calc(${MAP_DOCK_CLEARANCE} + 2rem)`, background: "hsl(var(--card))", border: "1px solid hsl(var(--olivewood) / 0.22)", color: "hsl(var(--olivewood))", boxShadow: "0 4px 14px -4px hsl(var(--olivewood) / 0.22)" }}
    >
      <List className="w-4 h-4" aria-hidden="true" />
      {wordInLang("jh.v.list", "List")}
    </Button>
  );
}
