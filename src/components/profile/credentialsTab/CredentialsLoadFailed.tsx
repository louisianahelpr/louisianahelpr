import { ProfileTabHeader } from "@/components/profile/ProfileTabHeader";
import { WhoItsFor } from "@/components/profile/WhoItsFor";
import { ProfileTabBody } from "@/components/profile/ProfileTabBody";
import { ErrorState } from "@/components/ui/ErrorState";
import { wordInLang } from "@/lib/i18n/inLang";
import { TAB_TITLES } from "@/pages/profile/types";
import { ProfileTabBodyReserve } from "@/components/profile/ProfileTabFallback";

/**
 * FTU-0656 / FTU-1406 (fix queue 12-3 Q4-09): the Licenses screen's title is the one the Jobs settings row, the
 * browser tab and the loading header use (TAB_TITLES), not "Licensed & Insured", which swapped in once it loaded.
 */
export const credentialsTitle = () => wordInLang("jset.credentials.label", TAB_TITLES.credentials);

/**
 * FTU-1404: a failed credentials read with nothing cached is UNKNOWN, not "no documents". The cards would read
 * "Add license" to a Helpr whose license is verified, and push a re-upload, so this stands in for them.
 */
export function CredentialsLoadFailed({ onBack, onRetry }: { onBack: () => void; onRetry: () => void }) {
  return (
    <ProfileTabBody>
      <ProfileTabHeader title={credentialsTitle()} onBack={onBack} />
      <WhoItsFor tab="credentials" />
      <ErrorState
        variant="inline"
        title={wordInLang("cred.loadFailedTitle", "We couldn't load your documents.")}
        body={wordInLang("cred.loadFailedBody", "Anything you sent is still on file.")}
        onRetry={onRetry}
      />
    </ProfileTabBody>
  );
}

/**
 * FTU-0659 (fix queue 12-3 Q3-03): before the row loads the cards would read "Add license" and "Add insurance" to a
 * Helpr whose license is verified, then switch. Until the row is here the screen waits in the tab's own shape.
 */
export function CredentialsLoading({ onBack }: { onBack: () => void }) {
  return (
    <ProfileTabBody>
      <ProfileTabHeader title={credentialsTitle()} onBack={onBack} />
      <WhoItsFor tab="credentials" />
      <div data-credentials-loading="">
        <ProfileTabBodyReserve tab="credentials" />
      </div>
    </ProfileTabBody>
  );
}
