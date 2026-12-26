import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LoadingStatus, Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table";

export function AdminTableSkeleton({ columns, label }: { columns: number; label: string }) {
  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableCell colSpan={columns} className="p-0">
          <span role="status" className="sr-only">{label}</span>
        </TableCell>
      </TableRow>
      {Array.from({ length: 5 }, (_, index) => (
        <TableRow key={index} aria-hidden="true" className="h-14 hover:bg-transparent">
          {Array.from({ length: columns }, (_, column) => (
            <TableCell key={column}>
              <Skeleton className={column === 0 ? "h-4 w-28 max-w-full" : "h-4 w-16 max-w-full"} />
            </TableCell>
          ))}
        </TableRow>
      ))}
    </>
  );
}

export function AdminMachineCardsSkeleton() {
  return (
    <LoadingStatus label="Loading machines">
      <div className="grid gap-4 xl:grid-cols-2">
        {Array.from({ length: 2 }, (_, index) => (
          <Card key={index} className="gap-3 py-4">
            <CardHeader className="flex justify-between px-4">
              <div className="space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-5 w-14 rounded-full" />
            </CardHeader>
            <CardContent className="space-y-3 px-4">
              <Skeleton className="h-10 w-full" />
              <div className="grid grid-cols-3 gap-2">
                <Skeleton className="h-11" />
                <Skeleton className="h-11" />
                <Skeleton className="h-11" />
              </div>
              <Skeleton className="h-8 w-24" />
            </CardContent>
          </Card>
        ))}
      </div>
    </LoadingStatus>
  );
}

export function AdminPageSkeleton({ variant }: { variant: "insights" | "table" | "detail" | "form" }) {
  const columns = variant === "table" ? 5 : 4;
  return (
    <LoadingStatus label="Loading dashboard content">
      <div className="space-y-5">
        <div className="space-y-2">
          <Skeleton className="h-8 w-36" />
          <Skeleton className="h-4 w-64 max-w-full" />
        </div>
        {(variant === "insights" || variant === "detail") && (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <Card key={index} className="gap-3 p-4">
                <Skeleton className="h-4 w-20 max-w-full" />
                <Skeleton className="h-7 w-14" />
              </Card>
            ))}
          </div>
        )}
        {variant === "insights" && (
          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="p-4"><Skeleton className="h-56 w-full" /></Card>
            <Card className="p-4"><Skeleton className="h-56 w-full" /></Card>
          </div>
        )}
        {variant === "form" ? (
          <Card className="max-w-3xl gap-4 p-5">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-9 w-28" />
          </Card>
        ) : (
          <div className="overflow-hidden rounded-xl border bg-card">
            <Table>
              <TableBody><AdminTableSkeleton columns={columns} label="Loading rows" /></TableBody>
            </Table>
          </div>
        )}
      </div>
    </LoadingStatus>
  );
}
