/**
 * SHO-372: on a download problem, the admin opens the very file the buyer got before deciding the report.
 * shops_admin_queue lists the order's checked files (20261208005306); shop-digital mints a fresh 10-minute link per tap,
 * and shop_digital_download_path lets an admin through, logged to admin_audit_log.
 */
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { digitalDownloadUrl, openDigitalDownload } from "@/lib/shops/digitalFiles";
import { shopsErrorMessage } from "@/lib/shops/errors";

export interface ProblemFile { file_id: string; file_name: string }

export function ProblemFiles({ files }: { files: ProblemFile[] | null | undefined }) {
  const open = useMutation({
    mutationFn: async (fileId: string) => openDigitalDownload(await digitalDownloadUrl(fileId)),
    onError: (err) => toast.error(shopsErrorMessage(err)),
  });
  const list = files ?? [];
  if (list.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2" data-testid="admin-shops-problem-files">
      {list.map((f) => (
        <Button key={f.file_id} type="button" size="sm" variant="outline" disabled={open.isPending} onClick={() => open.mutate(f.file_id)}>
          {list.length === 1 ? "Open the file" : `Open ${f.file_name}`}
        </Button>
      ))}
    </div>
  );
}
