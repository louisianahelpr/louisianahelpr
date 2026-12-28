import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { AdminViewShell, AdminCard } from "@/components/admin/AdminViewShell";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, Send, Users, AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { userFacingError } from "@/lib/userFacingError";
import { functionInvokeError } from "@/lib/supabaseResult";
import { useQuery } from "@tanstack/react-query";
import { PARISHES, parishLabel } from "@/lib/parishes";
import { InlineTextButton } from "@/components/ui/InlineTextButton";

type Segment = "all" | "helpers" | "posters" | "by_parish";
type BodyMode = "text" | "html";

const escapeHtml = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** FTU-1672: plain words become paragraphs (a blank line starts a new one), so the owner never has to write markup. */
function plainTextToHtml(text: string): string {
  return text
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/**
 * ADM-13 (audit 2026-12-27): how many people a send would reach, counted by the function that sends, so the number and the
 * send can't disagree. The empty subject is on purpose: a copy of the function that does not know `count_only` yet refuses
 * a message with no subject, so asking for a count can never send one.
 */
async function countAudience(segment: Segment): Promise<{ count: number; byParish: Record<string, number> }> {
  const { data, error } = await supabase.functions.invoke("send-marketing-blast", {
    body: { count_only: true, subject: "", html: "", segment },
  });
  if (error) throw await functionInvokeError(error);
  if (typeof data?.count !== "number") throw new Error("No count came back.");
  return { count: data.count, byParish: data.by_parish ?? {} };
}

const PARISHES_A_TO_Z = [...PARISHES].sort((a, b) => a.name.localeCompare(b.name));
const people = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "person" : "people"}`;

const AdminMarketing = () => {
  const [subject, setSubject] = useState("");
  const [html, setHtml] = useState(
    // AUD31-46: the site is Louisiana Helpr (the composer said "on Helpr" and "The Helpr team").
    `<p>Hey {{name}},</p>\n<p>We've got something new for you on Louisiana Helpr…</p>\n<p>— The Louisiana Helpr team</p>`
  );
  // FTU-1672: plain text by default, with HTML kept for anyone who wants it.
  const [mode, setMode] = useState<BodyMode>("text");
  const [plain, setPlain] = useState(
    "Hey {{name}},\n\nWe've got something new for you on Louisiana Helpr.\n\nThe Louisiana Helpr team",
  );
  const bodyHtml = mode === "text" ? plainTextToHtml(plain) : html;
  const [segment, setSegment] = useState<Segment>("all");
  const [parish, setParish] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [lastResult, setLastResult] = useState<{ sent: number; failed: number; total: number } | null>(null);
  // Gates the irreversible "send to full segment" action behind a
  // branded confirm dialog (native confirm() is off-brand in the
  // Capacitor iOS WebView). The test send stays unguarded.
  const [confirmSendOpen, setConfirmSendOpen] = useState(false);
  const audience = useQuery({ queryKey: ["marketing-audience", segment], queryFn: () => countAudience(segment), staleTime: 60_000, retry: false });
  const needsParish = segment === "by_parish" && !parish;
  const reach = !audience.data || needsParish ? null : segment === "by_parish" ? audience.data.byParish[parish] ?? 0 : audience.data.count;
  const who = segment === "by_parish" ? ` in ${parish} Parish` : segment === "helpers" ? " who applied to a job" : segment === "posters" ? " who posted a job" : "";

  // Shared validation for both test and full sends. Returns false (with
  // a toast) when the form isn't ready.
  const validate = (asTest: boolean): boolean => {
    if (!subject.trim() || !bodyHtml.trim()) {
      toast.error("Subject and body are required.");
      return false;
    }
    if (asTest && !testEmail.trim()) {
      toast.error("Enter a test email.");
      return false;
    }
    if (segment === "by_parish" && !parish) {
      toast.error("Pick a parish.");
      return false;
    }
    return true;
  };

  // Tap handler for "Send campaign" — validates then opens the confirm
  // dialog. The actual send runs in send(false) after confirmation.
  const requestSend = () => {
    if (!validate(false)) return;
    setConfirmSendOpen(true);
  };

  const send = async (asTest: boolean) => {
    if (!validate(asTest)) return;
    setSending(true);
    setLastResult(null);
    try {
      const { data, error } = await supabase.functions.invoke("send-marketing-blast", {
        body: {
          subject: subject.trim(),
          html: bodyHtml.trim(),
          segment,
          parish: segment === "by_parish" ? parish : undefined,
          test_email: asTest ? testEmail.trim() : undefined,
        },
      });
      if (error) throw await functionInvokeError(error);
      setLastResult({ sent: data?.sent ?? 0, failed: data?.failed ?? 0, total: data?.total ?? 0 });
    } catch (e: unknown) {
      toast.error(userFacingError(e, "Couldn’t send that. Try again."));
    } finally {
      setSending(false);
    }
  };

  return (
    <AdminViewShell>
      <Alert>
        <AlertTriangle className="w-4 h-4" />
        <AlertDescription>
          Always send a <strong>test</strong> first. Use <code className="px-1 rounded bg-muted">{`{{name}}`}</code> in the body to personalize with the recipient's first name.
        </AlertDescription>
      </Alert>

      {/* shadcn `<Card>` was a THIRD card material in the admin console,
          alongside the liquid-glass hand-rolls and AdminCard — and its
          `CardTitle` set its own `text-ds-15`, so this screen's section
          headings were a different size from every other admin screen's.
          The stranded lead sentence becomes the first card's subtitle. */}
      <AdminCard
        title="Compose"
        subtitle="One-off announcement email. Keep it short; most people read it on a phone."
        contentClassName="space-y-4"
      >
          <div className="space-y-2">
            <Label htmlFor="subject">Subject</Label>
            <Input
              id="subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              maxLength={150}
            />
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor={mode === "text" ? "plain" : "html"}>Message</Label>
              <div className="flex gap-1" role="group" aria-label="How to write it">
                <Button type="button" size="sm" variant={mode === "text" ? "default" : "outline"} aria-pressed={mode === "text"} onClick={() => setMode("text")}>
                  Plain text
                </Button>
                <Button type="button" size="sm" variant={mode === "html" ? "default" : "outline"} aria-pressed={mode === "html"} onClick={() => setMode("html")}>
                  HTML
                </Button>
              </div>
            </div>
            {mode === "text" ? (
              <Textarea
                id="plain"
                value={plain}
                onChange={(e) => setPlain(e.target.value)}
                rows={10}
                className="text-base sm:text-ds-13"
              />
            ) : (
            <Textarea
              id="html"
              value={html}
              onChange={(e) => setHtml(e.target.value)}
              rows={10}
              /* 16px on the native surface, the compact 11px only from `sm` up.
                 iOS WKWebView ZOOMS the whole page when a focused field's text
                 is under 16px, and it does not zoom back out — so tapping into
                 this composer on an iPhone threw the admin out of the layout
                 mid-edit. Measured in the simulator: this was the only sub-16px
                 field in the whole admin console (11px). The mono face is what
                 signals "this is markup"; the size is not load-bearing on a
                 phone, where there is no room for ten dense rows anyway. */
              className="font-mono text-base sm:text-ds-11"
            />
            )}
          </div>
          <div className="space-y-2">
            <p className="text-ds-12 font-medium">Preview</p>
            {/* FTU-1672: a live look at the message, with {{name}} filled in. sandbox="" runs no script from the body. */}
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={bodyHtml.replace(/\{\{name\}\}/g, "Sam")}
              className="w-full h-48 rounded-ds-sm border border-border bg-white"
              data-testid="marketing-preview"
            />
          </div>
      </AdminCard>

      <AdminCard
        title={<span className="flex items-center gap-2"><Users className="w-4 h-4 text-primary" /> Audience</span>}
        subtitle="Goes to members who confirmed their email, said yes to promotional email and haven't turned it off."
        contentClassName="space-y-4"
      >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Segment</Label>
              <Select value={segment} onValueChange={(v) => setSegment(v as Segment)}>
                <SelectTrigger aria-label="Segment"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All users</SelectItem>
                  <SelectItem value="helpers">Helprs only</SelectItem>
                  <SelectItem value="posters">Posters only</SelectItem>
                  <SelectItem value="by_parish">By parish</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {segment === "by_parish" && (
              <div className="space-y-2">
                <Label>Parish</Label>
                <Select value={parish} onValueChange={setParish}>
                  <SelectTrigger aria-label="Parish"><SelectValue placeholder="Pick a parish" /></SelectTrigger>
                  <SelectContent>
                    {PARISHES_A_TO_Z.map((p) => (
                      <SelectItem key={p.slug} value={p.name}>
                        {parishLabel(p)}{audience.data ? ` (${audience.data.byParish[p.name] ?? 0})` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          <p className="text-ds-13 text-foreground" role="status" data-testid="marketing-reach">
            {audience.isError
              ? <>Couldn’t count who gets this. <InlineTextButton onClick={() => void audience.refetch()}>Try again</InlineTextButton></>
              : needsParish ? "Pick a parish to see how many people get this."
              : reach === null ? "Counting…"
              : reach === 0 ? `No one${who} gets promotional email yet.`
              : `This goes to ${people(reach)}${who}.`}
          </p>
      </AdminCard>

      <AdminCard
        title="Send"
        contentClassName="space-y-4"
      >
          <div className="space-y-2">
            <Label htmlFor="test">Test email</Label>
            <div className="flex gap-2">
              <Input
                id="test"
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
              />
              <Button variant="outline" disabled={sending} onClick={() => send(true)}>
                {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : "Send Test"}
              </Button>
            </div>
          </div>

          <Button
            className="w-full"
            size="lg"
            // Never sent to an audience nobody has counted. A parish not picked yet stays pressable: it says what is missing.
            disabled={sending || (!needsParish && !reach)}
            onClick={requestSend}
          >
            {sending ? (
              <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Sending…</>
            ) : (
              <><Send className="w-4 h-4 mr-2" /> Send Campaign</>
            )}
          </Button>

          <BrandConfirmDialog
            open={confirmSendOpen}
            onOpenChange={setConfirmSendOpen}
            title={`Send to ${people(reach ?? 0)}?`}
            description={`This emails ${people(reach ?? 0)}${who} right away. It can't be undone.`}
            callout={{ text: "Did you send a test first? This goes straight to real inboxes." }}
            primaryLabel="Send Campaign"
            primaryTone="sienna"
            primaryHaptic="warning"
            onPrimary={() => { setConfirmSendOpen(false); void send(false); }}
            secondaryLabel="Cancel"
          />

          {lastResult && (
            <div className="rounded-ds-sm border bg-muted/40 p-4 text-ds-13">
              <p className="font-semibold">Last send result</p>
              <p className="text-muted-foreground">
                {lastResult.sent} delivered · {lastResult.failed} failed · {lastResult.total} total
              </p>
            </div>
          )}
      </AdminCard>
    </AdminViewShell>
  );
};

export default AdminMarketing;
