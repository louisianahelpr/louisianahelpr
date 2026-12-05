import React from "react";
import { useLocation } from "react-router-dom";
import { report } from "@/lib/errorLogger";
import { currentScreen, USER_ERROR_SCREEN } from "@/lib/currentScreen";
import { getChunkRecoveryDecline, isChunkLoadError, isRecoveryReloadInFlight, recoverFromChunkError } from "@/lib/chunkReload";

/**
 * QuietBoundary: the error catcher for one piece of app chrome (FTU-1605, fix queue 1203).
 *
 * App.tsx mounts the dock, the desktop rail and top bar, the banners and the small always-on mounts beside the
 * routes. Before this, a crash in any of them went up to the app-wide ErrorBoundary and replaced the WHOLE app,
 * the page included, with the crash screen. Reload and Go to Home re-mounted the same chrome, so a crash that
 * happens every time put the member straight back on the crash screen.
 *
 * Here a crash in one piece draws nothing for that piece and the page keeps working. It is reported once per piece
 * and message (severity error, kind user-error-screen, so the ops alert ledger sees it), so a piece that crashes on
 * every route does not flood the log. Moving to another route tries the piece again.
 *
 * A stale chunk (a lazy chrome piece whose file a deploy replaced) is not a crash: it starts the same bounded chunk
 * recovery the other boundaries use and is not reported. Anything that breaks while a recovery reload is already
 * leaving the page is a symptom, also not reported.
 *
 * Not for gates (AppLockGate, ForceUpdateGate, Terms re-consent): drawing nothing there would let a member past the
 * gate, so those stay under the app-wide boundary.
 */
interface InnerProps {
  source: string;
  resetKey: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  resetKey: string;
}

const reported = new Set<string>();

class QuietBoundaryInner extends React.Component<InnerProps, State> {
  state: State = { hasError: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError(): Partial<State> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(props: InnerProps, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) return { hasError: false, resetKey: props.resetKey };
    return null;
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    if (isRecoveryReloadInFlight()) return;
    if (isChunkLoadError(error) && recoverFromChunkError()) return;
    const key = `${this.props.source}\u0000${error?.message ?? String(error)}`;
    if (reported.has(key)) return;
    reported.add(key);
    report(error, {
      severity: "error",
      tags: { source: this.props.source, kind: USER_ERROR_SCREEN, boundary: "QuietBoundary", screen: currentScreen() },
      context: { componentStack: errorInfo.componentStack, ...(isChunkLoadError(error) ? { chunkRecovery: getChunkRecoveryDecline() } : {}) },
    });
  }

  render() {
    return this.state.hasError ? null : this.props.children;
  }
}

export function QuietBoundary({ source, children }: { source: string; children: React.ReactNode }) {
  const { pathname } = useLocation();
  return (
    <QuietBoundaryInner source={source} resetKey={pathname}>
      {children}
    </QuietBoundaryInner>
  );
}

/** Tests only: forget which crashes were reported. */
export function resetQuietBoundaryReportsForTests() {
  reported.clear();
}
