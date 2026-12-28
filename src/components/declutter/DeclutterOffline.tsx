import { useQueryClient } from "@tanstack/react-query";
import { OfflineEmptyState } from "@/components/ui/OfflineEmptyState";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";

/** Declutter opened with no signal and nothing kept from before (DeclutterGate, IPH-11): the card Jobs shows, not bones. */
export default function DeclutterOffline() {
  const { t } = useLanguage();
  const qc = useQueryClient();
  return (
    <div className="min-h-screen bg-premium-page flex items-center justify-center px-5 pb-safe-nav" data-declutter-offline="">
      <OfflineEmptyState body={t("decl.offline")} onRetry={() => void qc.refetchQueries({ type: "active" })} />
    </div>
  );
}
