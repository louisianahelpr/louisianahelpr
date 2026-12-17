import { Input } from "@/components/ui/input";

/** JOB-567: find a job by title or id (a report used to leave the admin scrolling All by hand), and say when the list is capped (JOB-571). */
export function AdminJobsSearch({ search, onSearch, capped, limit }: { search: string; onSearch: (v: string) => void; capped: boolean; limit: number }) {
  return (
    <>
      <Input
        type="search"
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        placeholder="Search jobs by title or id"
        aria-label="Search jobs by title or id"
        className="h-9 text-ds-13"
      />
      {capped && (
        <p className="text-ds-11 text-muted-foreground" data-admin-jobs-capped="">
          Showing the newest {limit} jobs. An older job opens from its link (Open in Jobs).
        </p>
      )}
    </>
  );
}
