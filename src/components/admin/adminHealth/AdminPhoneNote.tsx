import { useQuery } from "@tanstack/react-query";
import { BellOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Notice } from "@/components/ui/Notice";
import { fetchSeedUserIds } from "@/components/admin/seedRows";
import { unwrap } from "@/lib/supabaseResult";

/** How many phones real admins have alerts on. A failed read throws: "none" is only said when it was read. */
async function adminPhoneCount(): Promise<number> {
  const ids = (unwrap(await supabase.from("user_roles").select("user_id").eq("role", "admin")) ?? []).map((r) => r.user_id);
  const test = await fetchSeedUserIds(ids);
  const real = ids.filter((id) => !test.has(id));
  if (real.length === 0) return 0;
  const res = await supabase.from("push_tokens").select("id", { count: "exact", head: true }).in("user_id", real);
  unwrap(res);
  return res.count ?? 0;
}

/** ADM-07: the one thing the owner can fix herself was only on Health. It is on the home now, with the steps. */
export function AdminPhoneNote() {
  const { data } = useQuery({ queryKey: ["admin-phone-count"], queryFn: adminPhoneCount, staleTime: 5 * 60_000 });
  if (data !== 0) return null;
  return (
    <Notice title="Your phone gets no alerts from the app" tone="warn" icon={BellOff} data-admin-phone-note="">
      On your iPhone, open the Louisiana Helpr app and sign in. Go to You, Settings, Notifications, and turn alerts on. New
      support messages, member reports and disputes still come to you by text.
    </Notice>
  );
}
