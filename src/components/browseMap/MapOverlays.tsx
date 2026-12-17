import { BellRing, MapPin, MapPinOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { wordInLang } from "@/lib/i18n/inLang";

/*
 * BrowseMap's overlays, moved out of src/components/BrowseMap.tsx unchanged (Q806, the god-component ratchet):
 * the empty-board caption, the "map isn't available" panel and the pin preview's caret. Same DOM, classes and
 * copy as before; BrowseMap still decides WHEN each shows (see the comments at each call site there).
 */

/**
 * Empty board: a soft frosted caption over the real Louisiana map. The wrapper passes pointer events through so the
 * map stays pannable; only the caption card itself is interactive, so the guest signup CTA still works. An empty
 * board because the viewer narrowed it is a different message from an empty marketplace.
 */
export function MapEmptyState({
  filtersActive,
  onClearFilters,
  emptyStateCta,
}: {
  filtersActive: boolean;
  onClearFilters?: () => void;
  emptyStateCta?: { label: string; onClick: () => void };
}) {
  return (
    <div className="absolute inset-0 z-[350] flex items-center justify-center pointer-events-none px-6">
      <div
        className="pointer-events-auto flex flex-col items-center text-center gap-3 rounded-2xl px-6 py-6 max-w-[300px]"
        style={{
          backgroundColor: "hsl(var(--surface-band) / 0.92)",
          border: "0.5px solid hsl(var(--olivewood) / 0.18)",
          boxShadow:
            "inset 0 1px 1px 0 hsl(var(--card) / 0.7), " +
            "0 10px 30px -10px hsl(var(--olivewood) / 0.32)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
        }}
      >
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center"
          style={{
            backgroundColor: "hsl(var(--card) / 0.6)",
            border: "1px solid hsl(var(--olivewood) / 0.10)",
            boxShadow:
              "inset 0 1px 1px 0 hsl(var(--card) / 0.7), " +
              "0 1px 2px hsl(var(--olivewood) / 0.05), " +
              "0 6px 14px -4px hsl(var(--olivewood) / 0.10)",
          }}
        >
          <MapPin className="w-6 h-6" style={{ color: "hsl(var(--bark))" }} />
        </div>
        <div className="space-y-1">
          {/* An empty board because the viewer narrowed it is a
              different message from an empty marketplace — saying "no
              posts yet" while a category filter is on is simply false,
              and it hides the one action that fixes it. */}
          <p
            className="font-display font-bold leading-tight text-headline-card"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}
          >
            {filtersActive ? wordInLang("jh.map.noMatch", "No jobs match.") : wordInLang("jh.map.nothing", "Nothing posted yet.")}
          </p>
          <p
            className="font-sans text-ds-13"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            {filtersActive
              ? wordInLang("jh.map.noMatchBody", "Nothing on the board fits those filters. Widen them and the jobs come back.")
              : wordInLang("jh.empty.newJobsShowUp", "New jobs show up here as people post them.")}
          </p>
        </div>
        {filtersActive && onClearFilters && (
          <Button variant="outline" onClick={onClearFilters} className="mt-1">
            {wordInLang("jh.map.clear", "Clear filters")}
          </Button>
        )}
        {/* Optional CTA — passed by the guest dashboard so the empty
            map still nudges signup ("get pinged when one lands")
            rather than dead-ending the user. */}
        {emptyStateCta && (
          <Button
            variant="primary"
            onClick={emptyStateCta.onClick}
            className="mt-1"
          >
            <BellRing className="w-4 h-4 mr-2" /> {emptyStateCta.label}
          </Button>
        )}
      </div>
    </div>
  );
}

/** MapKit can't authorize (no token, script blocked, Apple rejected the key): say so plainly; the list is one tap away. */
export function MapUnavailable() {
  return (
    <div
      role="status"
      data-testid="browse-map-unavailable"
      className="absolute inset-0 z-[360] flex flex-col items-center justify-center gap-2 px-6 text-center"
      style={{ background: "hsl(var(--surface-band) / 0.96)" }}
    >
      <MapPinOff className="w-6 h-6" style={{ color: "hsl(var(--olivewood) / 0.7)" }} aria-hidden="true" />
      <p className="font-sans font-semibold text-ds-13" style={{ color: "hsl(var(--bark))" }}>
        {wordInLang("jh.map.unavailable", "The map isn't available right now.")}
      </p>
      <p className="text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.85)" }}>
        {wordInLang("jh.map.stillOnList", "Every open job is still on the list.")}
      </p>
    </div>
  );
}

/**
 * The pin preview's caret: two stacked triangles, the back one the card's border colour, the front one the card's
 * fill, 1px nearer the card (a border-drawn caret without an SVG). "up" = the card is BELOW the pin (flipped);
 * "down" = the card is ABOVE the pin (the default).
 */
export function PreviewCaret({ dir, left }: { dir: "up" | "down"; left: number }) {
  // "up" draws the caret on the card's top edge pointing up; "down" on its bottom edge pointing down.
  const edge = dir === "up" ? "top" : "bottom";
  const tip = dir === "up" ? "borderBottom" : "borderTop";
  return (
    <span aria-hidden data-testid="browse-map-preview-caret" className={dir === "up" ? "absolute top-0 left-0 w-full h-0" : "absolute bottom-0 left-0 w-full h-0"}>
      <span
        className="absolute"
        style={{
          left,
          [edge]: -9,
          transform: "translateX(-50%)",
          width: 0,
          height: 0,
          borderLeft: "9px solid transparent",
          borderRight: "9px solid transparent",
          [tip]: "9px solid hsl(var(--border))",
        }}
      />
      <span
        className="absolute"
        style={{
          left,
          [edge]: -8,
          transform: "translateX(-50%)",
          width: 0,
          height: 0,
          borderLeft: "8px solid transparent",
          borderRight: "8px solid transparent",
          [tip]: "8px solid hsl(var(--card))",
        }}
      />
    </span>
  );
}

/**
 * The filters the narrow map row cannot test, named over the map (moved from BrowseMap.tsx unchanged, Q806).
 * Renders nothing when every active filter applies.
 */
export function IgnoredFiltersNote({ ignoredFilters }: { ignoredFilters: string[] }) {
  return (
    <>
    {/* Honest note when a filter the viewer turned on has no field on the
        map row to test (the RPC returns a narrow, PII-safe shape). Without
        this the map silently shows pins the list has already excluded and
        the two surfaces disagree for no visible reason. */}
    {ignoredFilters.length > 0 && (
      <div
        data-testid="browse-map-ignored-note"
        className="max-w-[60%] px-2.5 py-1.5 rounded-ds-md font-sans text-ds-11 leading-snug"
        style={{
          // Tokened, not a literal white — see the same fix on
          // `MyLocationControl`: `--olivewood` inverts in dark mode, so a
          // hard-coded white ground put near-white text on near-white.
          background: "hsl(var(--card) / 0.94)",
          color: "hsl(var(--olivewood))",
          border: "0.5px solid hsl(var(--olivewood) / 0.18)",
          boxShadow: "0 4px 14px -4px hsl(var(--olivewood) / 0.18)",
          backdropFilter: "blur(8px)",
          WebkitBackdropFilter: "blur(8px)",
        }}
      >
        {ignoredFilters.join(" and ")} {ignoredFilters.length === 1 ? "isn't" : "aren't"} applied on
        the map. Switch to the list for {ignoredFilters.length === 1 ? "it" : "those"}.
      </div>
    )}
    </>
  );
}
