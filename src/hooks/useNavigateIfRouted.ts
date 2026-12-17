import { useContext } from "react";
import { UNSAFE_NavigationContext } from "react-router-dom";

/**
 * A route change for code that may run outside a <Router> (hooks rendered alone in tests, a widget): the router's own
 * navigator when there is one, else undefined so the caller can fall back to a page load. useNavigate() throws
 * outside a router, and a hook cannot call it conditionally. JOB-232.
 */
export function useNavigateIfRouted(): ((to: string) => void) | undefined {
  const ctx = useContext(UNSAFE_NavigationContext) as { navigator?: { push: (to: string) => void } } | null;
  const navigator = ctx?.navigator;
  return navigator ? (to: string) => navigator.push(to) : undefined;
}
