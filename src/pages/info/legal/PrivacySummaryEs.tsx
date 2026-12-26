import { useContext } from "react";
import { ChevronDown, Languages } from "lucide-react";
import { SHARE_JOB_PHOTOS_LABEL } from "@/lib/jobPhotosConsent";
import { PolicySearchContext } from "@/components/policy/CollapsedPolicy";

/**
 * Audit 11-30 High #1: the Privacy tab's Spanish summary, the twin of TermsSummaryEs (F260r). Marked as a courtesy
 * translation: the English Privacy Policy stays the legal text, and this card says so in its first line. It mirrors
 * "The short version" (PrivacyShortVersion in PrivacySection.tsx) point for point, with the same live input (the ID
 * check switch read for this viewer), so it never states an ID rule the English does not.
 *
 * Always on the Privacy tab; open when the reader has chosen Spanish. Guard: src/test/frontDoorSpanish1130.test.tsx.
 */
const PRIVACY_COURTESY_NOTE_ES = "Traducción de cortesía. La versión en inglés de la Política de Privacidad es la que rige.";

function privacySummaryEsItems(idOn: boolean, signedIn: boolean): string[] {
  return [
    `Recopilamos lo que necesitamos para los trabajos, Declutter y los pagos: nombre, correo electrónico, teléfono, ubicación, fotos, mensajes, datos de uso (cómo usa el sitio) y ${
      idOn
        ? "una identificación con foto, verificada una sola vez por cuenta: la primera vez que envía una oferta a un Helpr, lo contratan o hace una entrega"
        : "su identificación, si decide verificarla"
    }.`,
    idOn
      ? "Stripe verifica su identificación con foto, y nunca se muestra a otros miembros."
      : "Si verifica una identificación con foto, Stripe la revisa y nunca se muestra a otros miembros.",
    "Stripe procesa los pagos. Nunca guardamos números completos de tarjetas.",
    `Podemos compartir fotos de antes y después de los trabajos, solo mientras las dos personas tengan activada esta opción. Viene activada. Para decir que no, apague “${SHARE_JOB_PHOTOS_LABEL}” en Settings (Ajustes).`,
    "Nuestro sistema revisa los mensajes en busca de números de teléfono y otros datos de contacto, para mantener los pagos seguros en la app.",
    "Usamos un servicio de inteligencia artificial (Anthropic) para ayudar a escribir publicaciones y anuncios de Declutter y a responder preguntas de soporte.",
    "Nuestro sitio web (no la app) usa un rastreador de Meta, la empresa de Facebook, para medir visitas y mostrar anuncios. “Meta Pixel”, más abajo, dice cómo apagarlo.",
    // FTU-1546: the card only downloads and is hidden signed out; deletion is You > Settings > Delete account.
    signedIn
      ? "Descargue sus datos con la tarjeta Download your data (Descargar sus datos) más abajo, y elimine su cuenta en You › Settings › Delete account. No tiene que esperar a soporte."
      : "Inicie sesión para descargar sus datos o eliminar su cuenta (You › Settings). No tiene que esperar a soporte.",
  ];
}

export function PrivacySummaryEs({ open, idOn, signedIn = false }: { open: boolean; idOn: boolean; signedIn?: boolean }) {
  const query = useContext(PolicySearchContext);
  if (query.trim()) return null;
  return (
    <details lang="es" open={open} data-privacy-summary-es="" className="group rounded-[20px] border border-border bg-card p-5">
      <summary className="flex cursor-pointer items-center gap-2 text-ds-13 font-sans font-semibold min-h-11" style={{ color: "hsl(var(--ink-deep))" }}>
        <Languages className="w-4 h-4 shrink-0" aria-hidden style={{ color: "hsl(var(--bark))" }} />
        Resumen de Privacidad en español
        {/* V-040 (visual audit 12-03): closed, the card read as an empty heading. It says what a tap does and
            wears the app's open/close chevron. */}
        <span aria-hidden className="ml-auto inline-flex shrink-0 items-center gap-1 text-ds-12 font-semibold" data-summary-es-open="" style={{ color: "hsl(var(--bark))" }}>
          <span className="group-open:hidden">Leer en español</span>
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <p className="mt-2 text-ds-13 font-sans font-semibold" data-courtesy-note="" style={{ color: "hsl(var(--ink-deep))" }}>
        {PRIVACY_COURTESY_NOTE_ES}
      </p>
      <ul className="mt-3 space-y-1.5 text-ds-13 font-sans" style={{ color: "hsl(var(--ink-deep))" }}>
        {privacySummaryEsItems(idOn, signedIn).map((item) => (
          <li key={item} className="flex gap-2.5 leading-relaxed">
            <span className="shrink-0 w-1.5 h-1.5 rounded-full mt-[8px]" style={{ background: "hsl(var(--bark))" }} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
