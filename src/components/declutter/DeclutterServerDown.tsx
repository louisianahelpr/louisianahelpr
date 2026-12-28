import { ErrorState } from "@/components/ui/ErrorState";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * BDQ-03: we could not ask whether Declutter is open to this member, because the server did not answer. In the section's
 * own frame, with a way to try again; it also opens by itself when the server is back (queryClient.ts, onServerBack).
 */
export default function DeclutterServerDown({ onRetry }: { onRetry: () => void }) {
  return (
    <SectionScreen section="declutter" title={wordInLang("nav.declutter", "Declutter")} showAdd={false} globalSearch={false} search={null}>
      <div className="flex" data-declutter-server-down="">
        <ErrorState
          variant="inline"
          title={wordInLang("core.serverDownTitle", "We can’t reach the server")}
          body={wordInLang("core.serverDownBody", "The problem is on our end. This page opens by itself when we’re back, or you can try again now.")}
          onRetry={onRetry}
        />
      </div>
    </SectionScreen>
  );
}
