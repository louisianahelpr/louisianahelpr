/**
 * Vinted vs Declutter part 2 (owner 12-12): Browse's two extras, each its own chunk, off Browse's critical path (Q178).
 *   #10 "Because you looked at <category>" (DeclutterLookedRow), fetched only when the row shows;
 *   #7 search suggestions from live titles (DeclutterSearchSuggest), fetched only once a search is typed.
 */
import { lazy } from "react";

export const DeclutterLookedRow = lazy(() => import("./DeclutterLookedRow"));
export const DeclutterSearchSuggest = lazy(() => import("./DeclutterSearchSuggest"));
