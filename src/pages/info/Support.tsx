// /support — the contact form every screen links to.
import { wordInLang as wl } from "@/lib/i18n/inLang";
import { useLanguage } from "@/lib/i18n/language";
import { PublicHeaderPage } from "@/components/marketing/PublicHeaderPage";
import { SupportForm } from "@/components/support/SupportForm";
import { FORM_HEADER_COLUMN } from "@/lib/publicContainer";
import { usePageMeta } from "@/hooks/usePageMeta";
import { PUBLIC_PAGE_META } from "@/lib/publicPageMeta.mjs";

/**
 * /support — the public contact-support page.
 *
 * This is the ONLY contact surface a logged-OUT visitor has. Legal pages and
 * the Help Center all say
 * "contact support"; before this page existed those links either bounced to
 * a static FAQ or to a raw `mailto:`
 * (which does nothing at all inside the native app, where no mail client is
 * wired up). /support used to `<Navigate to="/help">` for the same reason —
 * the real form lived behind auth in the Profile tab.
 *
 * Shape notes:
 *   • Renders inside PublicLayout, matching /help — the
 *     compact header below carries the canonical BackButton, which is the
 *     page's only back affordance.
 *   • The standard `page-measure` container, with the form itself capped at
 *     640px and centred on a white card (F044, owner UI audit 11-09: at 1440
 *     the fields ran the full width). The rail inset is NOT applied here — it
 *     comes from the global `#root` padding rule for document-scroll routes
 *     (see CLAUDE.md).
 *   • The form itself is SupportForm, the same one the You tab draws (FTU-0926).
 *
 * Backend: `supabase.functions.invoke("contact-support")`. A guest cannot
 * write to `reports` (its only INSERT policy checks `auth.uid() = reporter_id`,
 * which is NULL for a guest, so the check fails), so the edge function files
 * the row with the service role, so every sender lands in one admin queue.
 */
const Support = () => {
  useLanguage();
  // Same table api/share.ts serves pre-JS (src/lib/publicPageMeta.mjs).
  usePageMeta(PUBLIC_PAGE_META["/support"]);

  return (
    // Shared shell (PublicHeaderPage): the same component Legal, Jobs and the Help Center render through (owner,
    // 2026-08-30), so the header and the form share one gutter.
    <PublicHeaderPage phoneAppChrome guestJoin title={wl("fd.sup.title", "Contact support")} bottomPaddingClassName="pb-8" headerWrapperClassName={FORM_HEADER_COLUMN}>
      <section>
        <div className="page-measure mx-auto">
          {/* F044 (owner UI audit 11-09): capped at 640px and centred; at 1440 a name or subject field ran the full width. */}
          <div className="w-full max-w-[640px] mx-auto" data-support-measure="">
            <SupportForm />
          </div>
        </div>
      </section>
    </PublicHeaderPage>
  );
};

export default Support;
