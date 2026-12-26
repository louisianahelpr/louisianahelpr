import { fromTheme, validators, type createTailwindMerge } from "tailwind-merge";

/**
 * The class table `cn()` (src/lib/utils.ts) resolves conflicts with: tailwind-merge 3.7's own getDefaultConfig, less the
 * class families this app cannot or does not use (DEC-606, 2026-12-25). Every page downloads this before its first
 * screen; the library's table was 21 KB of minified code, about half of it for Tailwind 4 (masks, inset and text
 * shadows, 3D transforms, logical block spacing) while tailwind.config.ts is Tailwind 3.
 *
 * The answers are the library's: same groups, same order, same validators. src/lib/twMergeConfig.test.ts runs every
 * class in src/ through both tables and fails if any pair resolves differently, so a class from a family left out here
 * fails there by name: copy its group back from node_modules/tailwind-merge/dist/bundle-mjs.mjs (getDefaultConfig).
 */
const {
  isAny,
  isAnyNonArbitrary,
  isArbitraryFamilyName,
  isArbitraryImage,
  isArbitraryLength,
  isArbitraryNumber,
  isArbitraryPosition,
  isArbitraryShadow,
  isArbitrarySize,
  isArbitraryValue,
  isArbitraryVariable,
  isArbitraryVariableFamilyName,
  isArbitraryVariableImage,
  isArbitraryVariableLength,
  isArbitraryVariablePosition,
  isArbitraryVariableShadow,
  isArbitraryVariableSize,
  isArbitraryVariableWeight,
  isArbitraryWeight,
  isFraction,
  isInteger,
  isNumber,
  isPercent,
  isTshirtSize,
} = validators;

type Config = ReturnType<Parameters<typeof createTailwindMerge>[0]>;
type Scale = Config["classGroups"][string];

/** One group per class prefix, the group named after the prefix. */
const same = (prefixes: string, scale: Scale): Record<string, Scale> => sides("", "", prefixes, scale);
/** One group per side: group `<id><side>` is the class prefix `<prefix><side>`. */
const sides = (id: string, prefix: string, list: string, scale: Scale): Record<string, Scale> =>
  Object.fromEntries(list.split(" ").map((side) => [id + side, [{ [prefix + side]: scale }]]));

/** `fontSizes` / `radii`: this project's own ds-* scales (see utils.ts). */
export function twMergeConfig(fontSizes: readonly string[], radii: readonly string[]): Config {
  const themeColor = fromTheme("color");
  const themeFont = fromTheme("font");
  const themeText = fromTheme("text");
  const themeFontWeight = fromTheme("font-weight");
  const themeTracking = fromTheme("tracking");
  const themeLeading = fromTheme("leading");
  const themeBreakpoint = fromTheme("breakpoint");
  const themeContainer = fromTheme("container");
  const themeSpacing = fromTheme("spacing");
  const themeRadius = fromTheme("radius");
  const themeShadow = fromTheme("shadow");
  const themeDropShadow = fromTheme("drop-shadow");
  const themeBlur = fromTheme("blur");
  const themeAspect = fromTheme("aspect");
  const themeEase = fromTheme("ease");
  const themeAnimate = fromTheme("animate");
  const scalePosition = () => ["center", "top", "bottom", "left", "right", "top-left", "left-top", "top-right", "right-top", "bottom-right", "right-bottom", "bottom-left", "left-bottom"];
  const scalePositionWithArbitrary = () => [...scalePosition(), isArbitraryVariable, isArbitraryValue];
  const scaleOverflow = () => ["auto", "hidden", "clip", "visible", "scroll"];
  const scaleOverscroll = () => ["auto", "contain", "none"];
  const scaleUnambiguousSpacing = () => [isArbitraryVariable, isArbitraryValue, themeSpacing];
  const scaleInset = () => [isFraction, "full", "auto", ...scaleUnambiguousSpacing()];
  const scaleGridTemplateColsRows = () => [isInteger, "none", "subgrid", isArbitraryVariable, isArbitraryValue];
  const scaleGridColRowStartAndEnd = () => ["auto", { span: ["full", isInteger, isArbitraryVariable, isArbitraryValue] }, isInteger, isArbitraryVariable, isArbitraryValue];
  const scaleGridColRowStartOrEnd = () => [isInteger, "auto", isArbitraryVariable, isArbitraryValue];
  const scaleGridAutoColsRows = () => ["auto", "min", "max", "fr", isArbitraryVariable, isArbitraryValue];
  const scaleAlignPrimaryAxis = () => ["start", "end", "center", "between", "around", "evenly", "stretch", "baseline", "center-safe", "end-safe"];
  const scaleAlignSecondaryAxis = () => ["start", "end", "center", "stretch", "center-safe", "end-safe"];
  const scaleMargin = () => ["auto", ...scaleUnambiguousSpacing()];
  const scaleSizing = () => [isFraction, "auto", "full", "dvw", "dvh", "lvw", "lvh", "svw", "svh", "min", "max", "fit", ...scaleUnambiguousSpacing()];
  const scaleColor = () => [themeColor, isArbitraryVariable, isArbitraryValue];
  const scaleBgPosition = () => [...scalePosition(), isArbitraryVariablePosition, isArbitraryPosition, { position: [isArbitraryVariable, isArbitraryValue] }];
  const scaleBgRepeat = () => ["no-repeat", { repeat: ["", "x", "y", "space", "round"] }];
  const scaleBgSize = () => ["auto", "cover", "contain", isArbitraryVariableSize, isArbitrarySize, { size: [isArbitraryVariable, isArbitraryValue] }];
  const scaleGradientStopPosition = () => [isPercent, isArbitraryVariableLength, isArbitraryLength];
  const scaleRadius = () => ["", "none", "full", themeRadius, isArbitraryVariable, isArbitraryValue];
  const scaleBorderWidth = () => ["", isNumber, isArbitraryVariableLength, isArbitraryLength];
  const scaleLineStyle = () => ["solid", "dashed", "dotted", "double"];
  const scaleBlendMode = () => ["normal", "multiply", "screen", "overlay", "darken", "lighten", "color-dodge", "color-burn", "hard-light", "soft-light", "difference", "exclusion", "hue", "saturation", "color", "luminosity"];
  const scaleBlur = () => ["", "none", themeBlur, isArbitraryVariable, isArbitraryValue];
  const scaleRotate = () => ["none", isNumber, isArbitraryVariable, isArbitraryValue];
  const scaleScale = () => ["none", isNumber, isArbitraryVariable, isArbitraryValue];
  const scaleTranslate = () => [isFraction, "full", ...scaleUnambiguousSpacing()];
  return {
    cacheSize: 500,
    theme: {
      animate: ["spin", "ping", "pulse", "bounce"],
      aspect: ["video"],
      blur: [isTshirtSize],
      breakpoint: [isTshirtSize],
      color: [isAny],
      container: [isTshirtSize],
      "drop-shadow": [isTshirtSize],
      ease: ["in", "out", "in-out"],
      font: [isAnyNonArbitrary],
      "font-weight": ["thin", "extralight", "light", "normal", "medium", "semibold", "bold", "extrabold", "black"],
      leading: ["none", "tight", "snug", "normal", "relaxed", "loose"],
      radius: [isTshirtSize],
      shadow: [isTshirtSize],
      spacing: ["px", isNumber],
      text: [isTshirtSize],
      tracking: ["tighter", "tight", "normal", "wide", "wider", "widest"]
    },
    classGroups: {
      aspect: [{ aspect: ["auto", "square", isFraction, isArbitraryValue, isArbitraryVariable, themeAspect] }],
      container: ["container"],
      "container-type": [{ "@container": ["", "normal", "size", isArbitraryVariable, isArbitraryValue] }],
      box: [{ box: ["border", "content"] }],
      display: ["block", "inline-block", "inline", "flex", "inline-flex", "table", "inline-table", "table-caption", "table-cell", "table-column", "table-column-group", "table-footer-group", "table-header-group", "table-row-group", "table-row", "flow-root", "grid", "inline-grid", "contents", "list-item", "hidden"],
      sr: ["sr-only", "not-sr-only"],
      float: [{ float: ["right", "left", "none", "start", "end"] }],
      clear: [{ clear: ["left", "right", "both", "none", "start", "end"] }],
      isolation: ["isolate", "isolation-auto"],
      "object-fit": [{ object: ["contain", "cover", "fill", "none", "scale-down"] }],
      "object-position": [{ object: scalePositionWithArbitrary() }],
      ...same("overflow overflow-x overflow-y", scaleOverflow()),
      ...same("overscroll overscroll-x overscroll-y", scaleOverscroll()),
      position: ["static", "fixed", "absolute", "relative", "sticky"],
      ...same("inset inset-x inset-y", scaleInset()),
      start: [{ "inset-s": scaleInset(), start: scaleInset() }],
      end: [{ "inset-e": scaleInset(), end: scaleInset() }],
      ...same("top right bottom left", scaleInset()),
      visibility: ["visible", "invisible", "collapse"],
      z: [{ z: [isInteger, "auto", isArbitraryVariable, isArbitraryValue] }],
      basis: [{ basis: [isFraction, "full", "auto", themeContainer, ...scaleUnambiguousSpacing()] }],
      "flex-direction": [{ flex: ["row", "row-reverse", "col", "col-reverse"] }],
      "flex-wrap": [{ flex: ["nowrap", "wrap", "wrap-reverse"] }],
      flex: [{ flex: [isNumber, isFraction, "auto", "initial", "none", isArbitraryValue] }],
      grow: [{ grow: ["", isNumber, isArbitraryVariable, isArbitraryValue] }],
      shrink: [{ shrink: ["", isNumber, isArbitraryVariable, isArbitraryValue] }],
      order: [{ order: [isInteger, "first", "last", "none", isArbitraryVariable, isArbitraryValue] }],
      "grid-cols": [{ "grid-cols": scaleGridTemplateColsRows() }],
      "col-start-end": [{ col: scaleGridColRowStartAndEnd() }],
      ...same("col-start col-end", scaleGridColRowStartOrEnd()),
      "grid-rows": [{ "grid-rows": scaleGridTemplateColsRows() }],
      "row-start-end": [{ row: scaleGridColRowStartAndEnd() }],
      ...same("row-start row-end", scaleGridColRowStartOrEnd()),
      "grid-flow": [{ "grid-flow": ["row", "col", "dense", "row-dense", "col-dense"] }],
      ...same("auto-cols auto-rows", scaleGridAutoColsRows()),
      ...same("gap gap-x gap-y", scaleUnambiguousSpacing()),
      "justify-content": [{ justify: [...scaleAlignPrimaryAxis(), "normal"] }],
      "justify-items": [{ "justify-items": [...scaleAlignSecondaryAxis(), "normal"] }],
      "justify-self": [{ "justify-self": ["auto", ...scaleAlignSecondaryAxis()] }],
      "align-content": [{ content: ["normal", ...scaleAlignPrimaryAxis()] }],
      "align-items": [{ items: [...scaleAlignSecondaryAxis(), { baseline: ["", "last"] }] }],
      "align-self": [{ self: ["auto", ...scaleAlignSecondaryAxis(), { baseline: ["", "last"] }] }],
      "place-content": [{ "place-content": scaleAlignPrimaryAxis() }],
      "place-items": [{ "place-items": [...scaleAlignSecondaryAxis(), "baseline"] }],
      "place-self": [{ "place-self": ["auto", ...scaleAlignSecondaryAxis()] }],
      ...same("p px py ps pe pt pr pb pl", scaleUnambiguousSpacing()),
      ...same("m mx my ms me mt mr mb ml", scaleMargin()),
      ...same("space-x space-y", scaleUnambiguousSpacing()),
      size: [{ size: scaleSizing() }],
      w: [{ w: [themeContainer, "screen", ...scaleSizing()] }],
      "min-w": [{ "min-w": [themeContainer, "screen", "none", ...scaleSizing()] }],
      "max-w": [{ "max-w": [themeContainer, "screen", "none", "prose", { screen: [themeBreakpoint] }, ...scaleSizing()] }],
      h: [{ h: ["screen", "lh", ...scaleSizing()] }],
      "min-h": [{ "min-h": ["screen", "lh", "none", ...scaleSizing()] }],
      "max-h": [{ "max-h": ["screen", "lh", "none", ...scaleSizing()] }],
      "font-size": [{ text: ["base", themeText, isArbitraryVariableLength, isArbitraryLength] }, { text: [...fontSizes] }],
      "font-smoothing": ["antialiased", "subpixel-antialiased"],
      "font-style": ["italic", "not-italic"],
      "font-weight": [{ font: [themeFontWeight, isArbitraryVariableWeight, isArbitraryWeight] }],
      "font-family": [{ font: [isArbitraryVariableFamilyName, isArbitraryFamilyName, themeFont] }],
      "fvn-ordinal": ["ordinal"],
      "fvn-spacing": ["proportional-nums", "tabular-nums"],
      tracking: [{ tracking: [themeTracking, isArbitraryVariable, isArbitraryValue] }],
      "line-clamp": [{ "line-clamp": [isNumber, "none", isArbitraryVariable, isArbitraryNumber] }],
      leading: [{ leading: ["none", themeLeading, ...scaleUnambiguousSpacing()] }],
      "list-style-position": [{ list: ["inside", "outside"] }],
      "list-style-type": [{ list: ["disc", "decimal", "none", isArbitraryVariable, isArbitraryValue] }],
      "text-alignment": [{ text: ["left", "center", "right", "justify", "start", "end"] }],
      "placeholder-color": [{ placeholder: scaleColor() }],
      "text-color": [{ text: scaleColor() }],
      "text-decoration": ["underline", "overline", "line-through", "no-underline"],
      "text-decoration-style": [{ decoration: [...scaleLineStyle(), "wavy"] }],
      "text-decoration-thickness": [{ decoration: [isNumber, "from-font", "auto", isArbitraryVariable, isArbitraryLength] }],
      "text-decoration-color": [{ decoration: scaleColor() }],
      "underline-offset": [{ "underline-offset": [isNumber, "auto", isArbitraryVariable, isArbitraryValue] }],
      "text-transform": ["uppercase", "lowercase", "capitalize", "normal-case"],
      "text-overflow": ["truncate", "text-ellipsis", "text-clip"],
      "text-wrap": [{ text: ["wrap", "nowrap", "balance", "pretty"] }],
      "vertical-align": [{ align: ["baseline", "top", "middle", "bottom", "text-top", "text-bottom", "sub", "super", isArbitraryVariable, isArbitraryValue] }],
      whitespace: [{ whitespace: ["normal", "nowrap", "pre", "pre-line", "pre-wrap", "break-spaces"] }],
      break: [{ break: ["normal", "words", "all", "keep"] }],
      hyphens: [{ hyphens: ["none", "manual", "auto"] }],
      content: [{ content: ["none", isArbitraryVariable, isArbitraryValue] }],
      "bg-clip": [{ "bg-clip": ["border", "padding", "content", "text"] }],
      "bg-position": [{ bg: scaleBgPosition() }],
      "bg-repeat": [{ bg: scaleBgRepeat() }],
      "bg-size": [{ bg: scaleBgSize() }],
      "bg-image": [{ bg: ["none", { linear: [{ to: ["t", "tr", "r", "br", "b", "bl", "l", "tl"] }, isInteger, isArbitraryVariable, isArbitraryValue], radial: ["", isArbitraryVariable, isArbitraryValue], conic: ["", isInteger, isArbitraryVariable, isArbitraryValue] }, isArbitraryVariableImage, isArbitraryImage] }],
      "bg-color": [{ bg: scaleColor() }],
      "gradient-from-pos": [{ from: scaleGradientStopPosition() }],
      "gradient-via-pos": [{ via: scaleGradientStopPosition() }],
      "gradient-to-pos": [{ to: scaleGradientStopPosition() }],
      "gradient-from": [{ from: scaleColor() }],
      "gradient-via": [{ via: scaleColor() }],
      "gradient-to": [{ to: scaleColor() }],
      rounded: [{ rounded: scaleRadius() }, { rounded: [...radii] }],
      ...same("rounded-s rounded-e rounded-t rounded-r rounded-b rounded-l rounded-ss rounded-se rounded-ee rounded-es rounded-tl rounded-tr rounded-br rounded-bl", scaleRadius()),
      "border-w": [{ border: scaleBorderWidth() }],
      ...sides("border-w", "border", "-x -y -s -e -t -r -b -l", scaleBorderWidth()),
      ...same("divide-x divide-y", scaleBorderWidth()),
      "border-style": [{ border: [...scaleLineStyle(), "hidden", "none"] }],
      "divide-style": [{ divide: [...scaleLineStyle(), "hidden", "none"] }],
      "border-color": [{ border: scaleColor() }],
      ...sides("border-color", "border", "-x -y -s -e -t -r -b -l", scaleColor()),
      "divide-color": [{ divide: scaleColor() }],
      "outline-style": [{ outline: [...scaleLineStyle(), "none", "hidden"] }],
      "outline-offset": [{ "outline-offset": [isNumber, isArbitraryVariable, isArbitraryValue] }],
      "outline-w": [{ outline: ["", isNumber, isArbitraryVariableLength, isArbitraryLength] }],
      "outline-color": [{ outline: scaleColor() }],
      shadow: [{ shadow: ["", "inner", "none", themeShadow, isArbitraryVariableShadow, isArbitraryShadow] }],
      "shadow-color": [{ shadow: scaleColor() }],
      "ring-w": [{ ring: scaleBorderWidth() }],
      "ring-w-inset": ["ring-inset"],
      "ring-color": [{ ring: scaleColor() }],
      "ring-offset-w": [{ "ring-offset": [isNumber, isArbitraryLength] }],
      "ring-offset-color": [{ "ring-offset": scaleColor() }],
      opacity: [{ opacity: [isNumber, isArbitraryVariable, isArbitraryValue] }],
      "mix-blend": [{ "mix-blend": [...scaleBlendMode(), "plus-darker", "plus-lighter"] }],
      filter: [{ filter: ["", "none", isArbitraryVariable, isArbitraryValue] }],
      blur: [{ blur: scaleBlur() }],
      ...same("brightness contrast", [isNumber, isArbitraryVariable, isArbitraryValue]),
      "drop-shadow": [{ "drop-shadow": ["", "none", themeDropShadow, isArbitraryVariableShadow, isArbitraryShadow] }],
      grayscale: [{ grayscale: ["", isNumber, isArbitraryVariable, isArbitraryValue] }],
      invert: [{ invert: ["", isNumber, isArbitraryVariable, isArbitraryValue] }],
      "backdrop-filter": [{ "backdrop-filter": ["", "none", isArbitraryVariable, isArbitraryValue] }],
      "backdrop-blur": [{ "backdrop-blur": scaleBlur() }],
      "backdrop-saturate": [{ "backdrop-saturate": [isNumber, isArbitraryVariable, isArbitraryValue] }],
      "border-collapse": [{ border: ["collapse", "separate"] }],
      "table-layout": [{ table: ["auto", "fixed"] }],
      transition: [{ transition: ["", "all", "colors", "opacity", "shadow", "transform", "none", isArbitraryVariable, isArbitraryValue] }],
      duration: [{ duration: [isNumber, "initial", isArbitraryVariable, isArbitraryValue] }],
      ease: [{ ease: ["linear", "initial", themeEase, isArbitraryVariable, isArbitraryValue] }],
      delay: [{ delay: [isNumber, isArbitraryVariable, isArbitraryValue] }],
      animate: [{ animate: ["none", themeAnimate, isArbitraryVariable, isArbitraryValue] }],
      rotate: [{ rotate: scaleRotate() }],
      ...same("scale scale-x scale-y", scaleScale()),
      transform: [{ transform: [isArbitraryVariable, isArbitraryValue, "", "none", "gpu", "cpu"] }],
      "transform-origin": [{ origin: scalePositionWithArbitrary() }],
      ...same("translate translate-x translate-y", scaleTranslate()),
      zoom: [{ zoom: [isInteger, isArbitraryVariable, isArbitraryValue] }],
      accent: [{ accent: scaleColor() }],
      appearance: [{ appearance: ["none", "auto"] }],
      "caret-color": [{ caret: scaleColor() }],
      cursor: [{ cursor: ["auto", "default", "pointer", "wait", "text", "move", "help", "not-allowed", "none", "context-menu", "progress", "cell", "crosshair", "vertical-text", "alias", "copy", "no-drop", "grab", "grabbing", "all-scroll", "col-resize", "row-resize", "n-resize", "e-resize", "s-resize", "w-resize", "ne-resize", "nw-resize", "se-resize", "sw-resize", "ew-resize", "ns-resize", "nesw-resize", "nwse-resize", "zoom-in", "zoom-out", isArbitraryVariable, isArbitraryValue] }],
      "pointer-events": [{ "pointer-events": ["auto", "none"] }],
      resize: [{ resize: ["none", "", "y", "x"] }],
      "scroll-behavior": [{ scroll: ["auto", "smooth"] }],
      "scrollbar-w": [{ scrollbar: ["auto", "thin", "none"] }],
      ...same("scroll-mt scroll-mb scroll-px", scaleUnambiguousSpacing()),
      "snap-align": [{ snap: ["start", "end", "center", "align-none"] }],
      "snap-type": [{ snap: ["none", "x", "y", "both"] }],
      "snap-strictness": [{ snap: ["mandatory", "proximity"] }],
      touch: [{ touch: ["auto", "none", "manipulation"] }],
      "touch-y": [{ "touch-pan": ["y", "up", "down"] }],
      select: [{ select: ["none", "text", "all", "auto"] }],
      "will-change": [{ "will-change": ["auto", "scroll", "contents", "transform", isArbitraryVariable, isArbitraryValue] }],
      fill: [{ fill: ["none", ...scaleColor()] }],
      "stroke-w": [{ stroke: [isNumber, isArbitraryVariableLength, isArbitraryLength, isArbitraryNumber] }],
      stroke: [{ stroke: ["none", ...scaleColor()] }],
    },
    conflictingClassGroups: {
      overflow: ["overflow-x", "overflow-y"],
      overscroll: ["overscroll-x", "overscroll-y"],
      inset: ["inset-x", "inset-y", "start", "end", "top", "right", "bottom", "left"],
      "inset-x": ["start", "end", "right", "left"],
      "inset-y": ["top", "bottom"],
      flex: ["basis", "grow", "shrink"],
      gap: ["gap-x", "gap-y"],
      p: ["px", "py", "ps", "pe", "pt", "pr", "pb", "pl"],
      px: ["ps", "pe", "pr", "pl"],
      py: ["pt", "pb"],
      m: ["mx", "my", "ms", "me", "mt", "mr", "mb", "ml"],
      mx: ["ms", "me", "mr", "ml"],
      my: ["mt", "mb"],
      size: ["w", "h"],
      "font-size": ["leading"],
      "line-clamp": ["display", "overflow"],
      rounded: ["rounded-s", "rounded-e", "rounded-t", "rounded-r", "rounded-b", "rounded-l", "rounded-ss", "rounded-se", "rounded-ee", "rounded-es", "rounded-tl", "rounded-tr", "rounded-br", "rounded-bl"],
      "rounded-s": ["rounded-ss", "rounded-es"],
      "rounded-e": ["rounded-se", "rounded-ee"],
      "rounded-t": ["rounded-tl", "rounded-tr"],
      "rounded-r": ["rounded-tr", "rounded-br"],
      "rounded-b": ["rounded-br", "rounded-bl"],
      "rounded-l": ["rounded-tl", "rounded-bl"],
      "border-w": ["border-w-x", "border-w-y", "border-w-s", "border-w-e", "border-w-t", "border-w-r", "border-w-b", "border-w-l"],
      "border-w-x": ["border-w-s", "border-w-e", "border-w-r", "border-w-l"],
      "border-w-y": ["border-w-t", "border-w-b"],
      "border-color": ["border-color-x", "border-color-y", "border-color-s", "border-color-e", "border-color-t", "border-color-r", "border-color-b", "border-color-l"],
      "border-color-x": ["border-color-s", "border-color-e", "border-color-r", "border-color-l"],
      "border-color-y": ["border-color-t", "border-color-b"],
      translate: ["translate-x", "translate-y"],
      touch: ["touch-y"],
      "touch-y": ["touch"],
    },
    conflictingClassGroupModifiers: {
      "font-size": ["leading"]
    },
    postfixLookupClassGroups: ["container-type"],
    orderSensitiveModifiers: ["*", "**", "after", "backdrop", "before", "details-content", "file", "first-letter", "first-line", "marker", "placeholder", "selection"]
  };
}
