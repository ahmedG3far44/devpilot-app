import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { LoadingStatus, Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export function RepoCardSkeleton() {
  return (
    <Card className="h-full gap-0 overflow-hidden border-border/70 py-0">
      <CardHeader className="px-5 pt-5 pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <Skeleton className="h-4 w-28 sm:w-36" />
              <Skeleton className="h-5 w-12 rounded-full" />
            </div>
            <div className="flex items-center gap-1.5">
              <Skeleton className="size-4 rounded-full" />
              <Skeleton className="h-3 w-28" />
            </div>
          </div>
          <Skeleton className="size-8 shrink-0" />
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4 px-5 pb-5">
        <div className="h-10 space-y-2 pt-1">
          <Skeleton className="h-3 w-11/12" />
          <Skeleton className="h-3 w-3/5" />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-4 w-10" />
          <Skeleton className="h-4 w-16" />
        </div>
        <div className="mt-auto space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/40 py-1 pl-2.5 pr-1">
            <Skeleton className="size-3.5 shrink-0" />
            <Skeleton className="h-3 max-w-64 flex-1" />
            <Skeleton className="ml-auto size-8 shrink-0" />
          </div>
          <Skeleton className="h-9 w-full rounded-lg bg-primary/20" />
        </div>
      </CardContent>
    </Card>
  );
}

export function RepositoriesSkeleton() {
  return (
    <LoadingStatus label="Loading repositories">
      <div className="my-10">
        <Skeleton className="h-[42px] w-full rounded-lg" />
      </div>
      <div className="mb-6 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-[42px] w-full rounded-lg" />
            </div>
          ))}
        </div>
        <Skeleton className="h-5 w-44" />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-5">
        {Array.from({ length: 4 }, (_, index) => <RepoCardSkeleton key={index} />)}
      </div>
    </LoadingStatus>
  );
}

export function ProjectsTableHeader() {
  return (
    <TableHeader className="rounded-md bg-accent text-foreground">
      <TableRow>
        <TableHead className="w-[250px]">Project Name</TableHead>
        <TableHead>Type</TableHead>
        <TableHead>Status</TableHead>
        <TableHead>Port Number</TableHead>
        <TableHead>URL</TableHead>
        <TableHead className="text-right">Actions</TableHead>
      </TableRow>
    </TableHeader>
  );
}

export function ProjectsSkeleton() {
  return (
    <LoadingStatus label="Loading projects">
      <div className="container mx-auto my-20 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-6 w-64 max-w-full sm:w-80" />
          </div>
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index}>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <Skeleton className="h-5 w-28" />
                <Skeleton className="size-4" />
              </CardHeader>
              <CardContent className="space-y-1">
                <Skeleton className="h-8 w-9" />
                <Skeleton className="h-4 w-36 max-w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div>
          <CardHeader className="my-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-5 w-64 max-w-full" />
          </CardHeader>
          <div className="overflow-hidden rounded-md border">
            <Table>
              <ProjectsTableHeader />
              <TableBody>
                {Array.from({ length: 5 }, (_, index) => (
                  <TableRow key={index} className="h-[60px] hover:bg-transparent">
                    <TableCell>
                      <div className="space-y-1.5">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-3 w-36" />
                      </div>
                    </TableCell>
                    <TableCell><Skeleton className="h-5 w-14 rounded-full" /></TableCell>
                    <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                    <TableCell><Skeleton className="h-3 w-10" /></TableCell>
                    <TableCell><Skeleton className="h-3 w-24" /></TableCell>
                    <TableCell><Skeleton className="ml-auto size-8" /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </LoadingStatus>
  );
}

function MachineSpecSkeletons() {
  return (
    <div className="grid grid-cols-3 gap-2">
      {Array.from({ length: 3 }, (_, index) => (
        <div key={index} className="flex flex-col items-center gap-1 rounded-md border p-2">
          <Skeleton className="size-4" />
          <Skeleton className="h-3 w-8" />
          <Skeleton className="h-4 w-12 max-w-full" />
        </div>
      ))}
    </div>
  );
}

function MachineCardSkeleton() {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2">
              <Skeleton className="size-4 shrink-0" />
              <Skeleton className="h-4 w-28" />
            </div>
            <Skeleton className="h-4 w-36 max-w-full" />
          </div>
          <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <MachineSpecSkeletons />
        <div className="flex flex-wrap gap-2">
          <Skeleton className="h-8 w-24 bg-primary/20" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-8 w-20" />
        </div>
      </CardContent>
    </Card>
  );
}

export function MachineCardsSkeleton() {
  return (
    <LoadingStatus label="Loading machines">
      <div className="grid gap-4 lg:grid-cols-2">
        <MachineCardSkeleton />
        <MachineCardSkeleton />
      </div>
    </LoadingStatus>
  );
}

export function MachinesSkeleton() {
  return (
    <div className="container mx-auto my-20 space-y-6">
      <div aria-hidden="true" className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <Skeleton className="h-8 w-32" />
          <Skeleton className="h-6 w-full max-w-2xl" />
        </div>
        <Skeleton className="h-9 w-32 bg-primary/20" />
      </div>
      <MachineCardsSkeleton />
    </div>
  );
}

export function DeploymentDetailsSkeleton() {
  return (
    <LoadingStatus label="Loading deployment details">
      <div className="border-b">
        <div className="container mx-auto py-8">
          <div className="flex flex-wrap items-center gap-2">
            <Skeleton className="size-6 rounded-full" />
            <Skeleton className="mr-2 h-8 w-36 sm:w-48" />
            <Skeleton className="h-6 w-14 rounded-full" />
            <Skeleton className="h-6 w-14 rounded-full" />
            <Skeleton className="ml-auto hidden h-8 w-24 sm:block" />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Skeleton className="h-8 w-24 bg-primary/20" />
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-8 w-20" />
          </div>
        </div>
      </div>
      <div className="container mx-auto py-8">
        <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
          <div className="space-y-4 lg:col-span-2">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Card key={index} className="gap-2 py-4">
                  <CardHeader className="flex flex-row items-center justify-between px-4">
                    <Skeleton className="h-3 w-16" />
                    <Skeleton className="size-6 shrink-0" />
                  </CardHeader>
                  <CardContent className="space-y-1.5 px-4">
                    <Skeleton className="h-6 w-14" />
                    <Skeleton className="h-3 w-20 max-w-full" />
                  </CardContent>
                </Card>
              ))}
            </div>
            <Card>
              <CardHeader><Skeleton className="h-4 w-40" /></CardHeader>
              <CardContent className="space-y-3">
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="flex gap-3 rounded-lg border p-3">
                    <Skeleton className="size-7 shrink-0 rounded-full" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <Skeleton className="h-4 w-28" />
                        <Skeleton className="h-4 w-14 shrink-0 rounded-full" />
                      </div>
                      <Skeleton className="h-3 w-20" />
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
          <div className="space-y-6">
            <Card>
              <CardHeader><Skeleton className="h-5 w-40" /></CardHeader>
              <CardContent className="space-y-3">
                {Array.from({ length: 5 }, (_, index) => (
                  <div key={index} className="flex justify-between gap-3">
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-4 w-20" />
                  </div>
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><Skeleton className="h-5 w-40" /></CardHeader>
              <CardContent className="space-y-3">
                <Skeleton className="h-4 w-4/5" />
                <Skeleton className="h-8 w-full" />
              </CardContent>
            </Card>
            <Card>
              <CardHeader><Skeleton className="h-5 w-28" /></CardHeader>
              <CardContent><MachineSpecSkeletons /></CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-3">
                <Skeleton className="h-5 w-36" />
                <Skeleton className="h-8 w-16 shrink-0" />
              </CardHeader>
              <CardContent><Skeleton className="h-4 w-4/5" /></CardContent>
            </Card>
          </div>
        </div>
      </div>
    </LoadingStatus>
  );
}
