import { lazy, Suspense } from "react";
import { useLocation } from "react-router-dom";
import { loadModule, untilReload } from "@/lib/loadModule";

/**
 * Declutter's two "What next" sheets, loaded only when one is due (Q178 critical-path budget, land #5149). Each opens
 * once, after a step taken somewhere else: ListedWhatNext when DeclutterSellView hands the Selling tab `justListed`
 * router state after a publish, BoughtWhatNext when checkout comes back with `?paid=1`. Imported as-is, both sheets, the
 * shared WhatNextSheet and their share and booking code rode on every member's Selling and Buying first load, where
 * neither draws anything. The same check each sheet makes first decides whether its chunk is fetched at all; the sheet
 * itself still reads its item or order and decides what to show.
 */
const ListedWhatNextSheet = lazy(() => loadModule(() => import("./ListedWhatNext")).then((m) => (m ? { default: m.ListedWhatNext } : untilReload())));
const BoughtWhatNextSheet = lazy(() => loadModule(() => import("./BoughtWhatNext")).then((m) => (m ? { default: m.BoughtWhatNext } : untilReload())));

/** The "Your listing is live" sheet, only while the Selling tab holds a publish's `justListed` state. */
export function ListedWhatNext() {
  const location = useLocation();
  if (!(location.state as { justListed?: unknown } | null)?.justListed) return null;
  return <Suspense fallback={null}><ListedWhatNextSheet /></Suspense>;
}

/** The "You bought it" sheet, only while the URL says a checkout just paid (`?paid=1`). */
export function BoughtWhatNext() {
  const location = useLocation();
  if (new URLSearchParams(location.search).get("paid") !== "1") return null;
  return <Suspense fallback={null}><BoughtWhatNextSheet /></Suspense>;
}
