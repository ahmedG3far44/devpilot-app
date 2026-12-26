import { AdminTableSkeleton } from "@/components/admin/loading";
import { AdminPagination, PageHeader, StatCard, StatusBadge } from "@/components/admin/widgets";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAdminList } from "@/hooks/useAdminList";
import { formatNumber } from "@/lib/format";

type Domain = {
  name: string;
  status: "active" | "pending" | "unverified";
  recordTypes: string[];
  appCount: number;
};

type ZoneSummary = { baseDomain: string; appCount: number; dnsError: string | null };

export default function AdminDomains() {
  const { result, loading, error, setPage, reload } = useAdminList<Domain, ZoneSummary>("/admin/domains");

  return (
    <>
      <PageHeader
        title="Domains"
        description="Cloudflare DNS records and application hostnames."
        actions={<Button variant="outline" onClick={reload} disabled={loading}>Refresh DNS</Button>}
      />
      {(error || result?.dnsError) && (
        <Alert variant="destructive" className="mb-4">
          <AlertTitle>DNS status unavailable</AlertTitle>
          <AlertDescription>{error || result?.dnsError}</AlertDescription>
        </Alert>
      )}
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {loading && !result ? (
          Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-24" />)
        ) : (
          <>
            <StatCard label="Base domain" value={result?.baseDomain || "—"} />
            <StatCard label="Apps on this domain" value={formatNumber(result?.appCount)} />
            <StatCard label="Hostnames" value={formatNumber(result?.pagination.total)} />
          </>
        )}
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Hostname</TableHead>
              <TableHead>DNS status</TableHead>
              <TableHead>Records</TableHead>
              <TableHead className="text-right">Apps</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? <AdminTableSkeleton columns={4} label="Loading domains" /> : (
              result?.data.length ? result.data.map((domain) => (
                <TableRow key={domain.name}>
                  <TableCell className="font-mono text-xs">{domain.name}</TableCell>
                  <TableCell><StatusBadge status={domain.status} /></TableCell>
                  <TableCell>{domain.recordTypes.join(", ") || "—"}</TableCell>
                  <TableCell className="text-right">{formatNumber(domain.appCount)}</TableCell>
                </TableRow>
              )) : (
                <TableRow>
                  <TableCell colSpan={4} className="py-10 text-center text-muted-foreground">
                    {error ? "Could not load domains." : "No domain records or app hostnames."}
                  </TableCell>
                </TableRow>
              )
            )}
          </TableBody>
        </Table>
      </div>
      {result && <AdminPagination pagination={result.pagination} loading={loading} onPageChange={setPage} />}
    </>
  );
}
