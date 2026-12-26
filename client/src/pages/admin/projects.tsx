import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, formatBytes } from "@/lib/api";
import type { AdminProject } from "@/types";
import {
  AdminPagination,
  PageHeader,
  StatusBadge,
} from "@/components/admin/widgets";
import { AdminTableSkeleton } from "@/components/admin/loading";
import { useAdminList } from "@/hooks/useAdminList";
import { formatDate, formatNumber } from "@/lib/format";

export default function AdminProjects() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [actionError, setActionError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const filters = new URLSearchParams({ status, search: search.trim() });
  const { result, setPage, loading, error, reload } = useAdminList<AdminProject>(
    "/admin/projects", filters.toString(), search.trim() ? 300 : 0,
  );
  const projects = result?.data ?? [];

  const deleteProject = async (project: AdminProject) => {
    if (
      !window.confirm(
        `Remove "${project.name}"? This deletes the deployment, nginx site and logs.`,
      )
    ) {
      return;
    }
    setDeletingId(project._id);
    setActionError(null);
    try {
      await api(`/admin/projects/${project._id}`, { method: "DELETE" });
      reload();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Projects"
        description={`${formatNumber(result?.pagination.total ?? 0)} projects across all users.`}
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 basis-52">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Search project, user or URL"
            className="pl-9"
          />
        </div>
        <Select
          value={status}
          onValueChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[150px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="stopped">Stopped</SelectItem>
            <SelectItem value="failed">Failed</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {(error || actionError) && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
          {error || actionError}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Project</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Type</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Version</TableHead>
              <TableHead>Deploys</TableHead>
              <TableHead>Traffic</TableHead>
              <TableHead>Size</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <AdminTableSkeleton columns={9} label="Loading projects" />
            ) : projects.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={9}
                  className="py-12 text-center text-muted-foreground"
                >
                  No projects match these filters
                </TableCell>
              </TableRow>
            ) : (
              projects.map((project) => (
                <TableRow key={project._id}>
                  <TableCell>
                    <Link
                      to={`/dashboard/projects/${project._id}`}
                      className="font-medium hover:underline"
                    >
                      {project.name}
                    </Link>
                    <p className="max-w-[220px] truncate text-xs text-muted-foreground">
                      {project.production_url || project.clone_url}
                    </p>
                  </TableCell>
                  <TableCell className="text-sm">@{project.username}</TableCell>
                  <TableCell className="capitalize">{project.type}</TableCell>
                  <TableCell>
                    <StatusBadge status={project.status} />
                  </TableCell>
                  <TableCell className="font-mono text-xs">
                    {project.version ?? "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatNumber(project.deploymentCount)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatBytes(project.stats?.bytes)}
                  </TableCell>
                  <TableCell className="text-sm">
                    {formatBytes(project.stats?.size_bytes)}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/dashboard/projects/${project._id}`}>
                          View
                        </Link>
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        className="text-destructive"
                        disabled={deletingId === project._id}
                        onClick={() => deleteProject(project)}
                      >
                        {deletingId === project._id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Trash2 className="h-4 w-4" />
                        )}
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {result && <AdminPagination pagination={result.pagination} loading={loading} onPageChange={setPage} />}
      <p className="mt-2 text-xs text-muted-foreground">
        Last updated {formatDate(projects[0]?.updatedAt)}
      </p>
    </div>
  );
}
