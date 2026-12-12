/**
 * Vinted vs Declutter part 2 #7, #10, #13 (owner 12-12): how the feed is sorted, the "Because you looked at" row and the
 * search suggestions' label. Their own file, not enDeclBrowse.ts: enDeclBrowse sits on the item page's first load
 * (declutterLightActions) and these are Browse-only (critical-path budget, Q178). Importing this file registers them with
 * t() (enRegistry.ts). Spanish: esDeclBrowseHow.ts.
 */
import { addEnglish } from "./enRegistry";

export const enDeclBrowseHow = {
  "decl.how.closest": "How we sort: closest to you first.",
  "decl.how.newest": "How we sort: newest first.",
  "decl.how.price_low": "How we sort: lowest price first.",
  "decl.how.price_high": "How we sort: highest price first.",
  "decl.how.words": "Items with your words in the title come first.",
  "decl.how.held": "Items on hold for someone else go last.",
  "decl.lookedAt": "Because you looked at {category}",
  "decl.suggest": "Try",
} as const;

addEnglish(enDeclBrowseHow);
