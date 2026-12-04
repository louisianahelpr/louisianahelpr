import { XCircle } from "lucide-react";
import AppShell from "@/components/AppShell";
import { Link } from "react-router-dom";

interface BannedScreenProps {
  banStatus: "permanently_banned" | "temp_banned";
}

/**
 * Banned-account stop screen. `/home` is a fixed-shell route; an inline
 * `min-h-screen` would be clipped by html.app-shell's overflow:hidden.
 * AppShell gives this short message a 100dvh container with an internal
 * scroll surface so the text never escapes the viewport.
 */
export const DashboardBannedScreen = ({ banStatus }: BannedScreenProps) => (
  <AppShell reserveBottomNav={false} className="bg-premium-page">
    <div className="flex-1 flex items-center justify-center px-4">
      <div className="max-w-md text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center mx-auto">
          <XCircle className="w-8 h-8 text-destructive-ink" />
        </div>
        <h1 className="text-page-title text-foreground">
          {banStatus === "permanently_banned" ? "Account banned" : "Account suspended"}
        </h1>
        <p className="text-muted-foreground">
          {banStatus === "permanently_banned"
            ? <>Your account has been permanently banned for breaking the rules. If you think this is a mistake, <Link to="/support" className="text-primary underline underline-offset-2">contact support</Link>.</>
            : "Your account has been temporarily suspended. You'll regain access once the suspension period ends."}
        </p>
      </div>
    </div>
  </AppShell>
);
